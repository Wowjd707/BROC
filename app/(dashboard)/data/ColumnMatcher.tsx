'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sparkles } from 'lucide-react';
import {
  applyMapping, mappingProblems, mappableFields, requiredFields, fieldLabel, displayHeader, detectPeriodColumns,
  FIELD_HINTS, type ColumnMapping, type DateOrder, type DateColumnInfo,
} from '@/lib/column-mapping-core';
import type { EntryFamily } from '@/lib/staged-import-core';

export interface MappingInfo {
  headers: string[];
  sample: Record<string, string>[];
  suggestion: ColumnMapping;
  dates: Record<string, DateColumnInfo>;
  rowCount: number;
}

const NOT_IN_FILE = '__none__';
const SAME_FOR_ALL = '__constant__';

/**
 * Matching an unfamiliar file's columns to BROC's fields, before anything is
 * staged. The first guess comes from the column names (and, if asked, the AI
 * layer); the person confirms or changes every match, sees the first rows as
 * they will be read, and only then stages the file.
 */
export function ColumnMatcher({ family, info, aiEnabled, busy, onBack, onConfirm }: {
  family: EntryFamily;
  info: MappingInfo;
  aiEnabled: boolean;
  busy: boolean;
  onBack: () => void;
  onConfirm: (mapping: ColumnMapping) => void;
}) {
  const months = useMemo(() => detectPeriodColumns(info.headers), [info.headers]);
  const [mapping, setMapping] = useState<ColumnMapping>(() => {
    const s = info.suggestion;
    const dateCol = s.columns.entry_date;
    const d = dateCol ? info.dates[dateCol] : undefined;
    const order = d?.order !== 'unknown' ? d?.order : d?.suggested?.order;
    return { ...s, dateOrder: order ?? s.dateOrder };
  });
  const [fromAi, setFromAi] = useState<Set<string>>(new Set());
  const [constantFields, setConstantFields] = useState<Set<string>>(new Set(Object.keys(info.suggestion.constants)));
  // A suggestion from another date column counts as a choice until the person
  // changes it; they see it, with its evidence, next to the first rows.
  const [dateOrderChosen, setDateOrderChosen] = useState(() => {
    const c = info.suggestion.columns.entry_date;
    return !!(c && info.dates[c]?.suggested);
  });
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState('');

  const wide = mapping.periodColumns.length > 0;
  const required = requiredFields(family);
  const fields = mappableFields(family).filter((f) => !(wide && (f === 'entry_date' || f === 'quantity')));
  const usedColumns = new Set(Object.values(mapping.columns));
  const dateCol = mapping.columns.entry_date;
  const dateInfo = dateCol ? info.dates[dateCol] : undefined;
  const needsDateOrder = !wide && !!dateInfo && dateInfo.order === 'unknown' && dateInfo.ambiguous;

  const problems = mappingProblems(mapping, info.headers, family);
  if (needsDateOrder && !dateOrderChosen) problems.push('Say how the dates are written: some, such as 03/04/2024, read differently either way.');
  const preview = useMemo(() => applyMapping(info.sample, mapping, family).slice(0, 4), [info.sample, mapping, family]);
  const previewFields = ['site', 'entry_date', family === 'emissions' ? 'source_type' : 'metric', 'quantity', 'unit'];

  function setColumn(field: string, value: string) {
    setMapping((m) => {
      const columns = { ...m.columns };
      const constants = { ...m.constants };
      delete columns[field];
      if (value !== NOT_IN_FILE && value !== SAME_FOR_ALL) { columns[field] = value; delete constants[field]; }
      if (value !== SAME_FOR_ALL) delete constants[field];
      // A new date column brings its own order: the label beside the picker
      // and the conversion must not disagree.
      if (field === 'entry_date') {
        const d = info.dates[value];
        const order = d?.order !== 'unknown' ? d?.order : d?.suggested?.order;
        if (order) return { ...m, columns, constants, dateOrder: order };
      }
      return { ...m, columns, constants };
    });
    setConstantFields((s) => { const n = new Set(s); if (value === SAME_FOR_ALL) n.add(field); else n.delete(field); return n; });
    setFromAi((s) => { const n = new Set(s); n.delete(field); return n; });
    if (field === 'entry_date') setDateOrderChosen(!!info.dates[value]?.suggested);
  }

  function setLayout(toWide: boolean) {
    setMapping((m) => {
      if (!toWide) return { ...m, periodColumns: [] };
      const columns = { ...m.columns };
      delete columns.entry_date; delete columns.quantity;
      return { ...m, columns, periodColumns: months };
    });
  }

  async function suggestWithAi() {
    setAiBusy(true); setAiNote('');
    const columns = info.headers.filter((h) => !usedColumns.has(h) && !mapping.periodColumns.includes(h)).map((h) => ({
      name: h,
      values: info.sample.map((r) => r[h] ?? '').filter((v) => v.trim() !== '').slice(0, 3),
    }));
    const res = await fetch('/api/ai/match-columns', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ family, columns }),
    });
    setAiBusy(false);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setAiNote(body.error ?? 'The suggestion did not come back.'); return; }
    const proposed = (body.columns ?? {}) as Record<string, string>;
    // Only fields still unmatched: a match already made, by name or by a person, stays.
    const added = Object.entries(proposed).filter(([f, h]) => fields.includes(f) && !mapping.columns[f] && !constantFields.has(f) && !usedColumns.has(h));
    if (added.length === 0) { setAiNote('No further matches suggested. Choose the remaining columns yourself.'); return; }
    setMapping((m) => ({ ...m, columns: { ...m.columns, ...Object.fromEntries(added) }, suggestedBy: 'ai' }));
    setFromAi(new Set(added.map(([f]) => f)));
    setAiNote(`${added.length} match${added.length === 1 ? '' : 'es'} suggested. Check ${added.length === 1 ? 'it' : 'each one'} before you continue.`);
  }

  function confirm() {
    // Who proposed the matches, as the batch will record it.
    const anyAi = Object.keys(mapping.columns).some((f) => fromAi.has(f));
    const anyRule = Object.entries(mapping.columns).some(([f, h]) => info.suggestion.columns[f] === h);
    onConfirm({ ...mapping, suggestedBy: anyAi ? 'ai' : anyRule ? 'rules' : 'person' });
  }

  const unmatched = fields.filter((f) => !mapping.columns[f] && !constantFields.has(f)).length;

  return (
    <div className="space-y-4 text-sm">
      <p className="text-gray-600">
        This file is not laid out like BROC&rsquo;s template, so match its columns first. {info.rowCount.toLocaleString()} row{info.rowCount === 1 ? '' : 's'} in the file.
        Nothing is saved until you have reviewed the rows on the next screen.
      </p>

      {months.length >= 2 && (
        <div className="rounded-md border border-gray-200 px-3 py-2 space-y-1.5">
          <p className="text-xs font-medium text-gray-700">How is the file laid out?</p>
          <label className="flex items-center gap-2 text-xs text-gray-700">
            <input type="radio" checked={!wide} onChange={() => setLayout(false)} /> One row per reading, with a date column
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-700">
            <input type="radio" checked={wide} onChange={() => setLayout(true)} />
            One column per month ({months.length} columns, {displayHeader(months[0])} to {displayHeader(months[months.length - 1])}): each becomes a row
          </label>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-gray-700">BROC field → column in your file</p>
        {aiEnabled && unmatched > 0 && (
          <Button size="sm" variant="outline" onClick={suggestWithAi} disabled={aiBusy}>
            <Sparkles size={13} className="mr-1.5" />{aiBusy ? 'Asking…' : 'Suggest with AI'}
          </Button>
        )}
      </div>
      {aiEnabled && unmatched > 0 && !aiNote && (
        <p className="text-[11px] text-gray-500 -mt-2">Sends the column names and up to three values from each unmatched column to your AI provider.</p>
      )}
      {aiNote && <p className="text-xs text-gray-600 -mt-2">{aiNote}</p>}

      <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
        {fields.map((f) => {
          const isConst = constantFields.has(f);
          const value = mapping.columns[f] ?? (isConst ? SAME_FOR_ALL : NOT_IN_FILE);
          return (
            <div key={f} className="grid grid-cols-1 sm:grid-cols-[11rem_1fr] gap-x-3 gap-y-1 items-start">
              <div className="pt-1.5">
                <p className="text-xs font-medium text-gray-800">
                  {fieldLabel(f)}{required.includes(f) && <span className="text-red-500"> *</span>}
                  {fromAi.has(f) && <Badge variant="outline" className="ml-1.5 text-[10px] px-1 py-0">AI</Badge>}
                </p>
                <p className="text-[11px] text-gray-400 leading-snug">{FIELD_HINTS[f]}</p>
              </div>
              <div className="space-y-1">
                <Select value={value} onValueChange={(v) => setColumn(f, v)}>
                  <SelectTrigger className="h-8 text-xs" aria-label={fieldLabel(f)}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NOT_IN_FILE}>Not in this file</SelectItem>
                    <SelectItem value={SAME_FOR_ALL}>Same for every row…</SelectItem>
                    {info.headers.filter((h) => !mapping.periodColumns.includes(h) && (!usedColumns.has(h) || mapping.columns[f] === h)).map((h) => (
                      <SelectItem key={h} value={h}>{displayHeader(h)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {isConst && (
                  <Input className="h-8 text-xs" placeholder={`${fieldLabel(f)} for every row`} value={mapping.constants[f] ?? ''}
                    onChange={(e) => setMapping((m) => ({ ...m, constants: { ...m.constants, [f]: e.target.value } }))} />
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {!wide && dateCol && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-gray-700">Dates like 03/04/2024 mean</p>
            {dateInfo && dateInfo.order !== 'unknown' ? (
              <p className="text-xs text-gray-600">{dateInfo.order === 'dmy' ? '3 April (day first)' : '4 March (month first)'}, as the file&rsquo;s other dates show.</p>
            ) : (
              <Select value={needsDateOrder && !dateOrderChosen ? '' : mapping.dateOrder}
                onValueChange={(v) => { setMapping((m) => ({ ...m, dateOrder: v as DateOrder })); setDateOrderChosen(true); }}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Choose…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mdy">4 March (month first, as in the US)</SelectItem>
                  <SelectItem value="dmy">3 April (day first)</SelectItem>
                </SelectContent>
              </Select>
            )}
            {dateInfo?.suggested && dateInfo.order === 'unknown' && mapping.dateOrder === dateInfo.suggested.order && (
              <p className="text-xs text-gray-500">Suggested because &ldquo;{displayHeader(dateInfo.suggested.column)}&rdquo; has {dateInfo.suggested.example}. Check the first rows below.</p>
            )}
          </div>
        )}
        <div className="space-y-1">
          <p className="text-xs font-medium text-gray-700">Numbers are written like</p>
          <Select value={mapping.decimal} onValueChange={(v) => setMapping((m) => ({ ...m, decimal: v as '.' | ',' }))}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value=".">1,234.5</SelectItem>
              <SelectItem value=",">1.234,5</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-700 mb-1">The first rows, as they will be read</p>
        <div className="border border-gray-100 rounded-md overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>{previewFields.map((f) => <th key={f} className="px-2 py-1.5 font-medium whitespace-nowrap">{fieldLabel(f)}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {preview.length === 0 ? (
                <tr><td colSpan={previewFields.length} className="px-2 py-2 text-gray-400">No figures in the first rows read this way.</td></tr>
              ) : preview.map((r, i) => (
                <tr key={i}>
                  {previewFields.map((f) => (
                    <td key={f} className="px-2 py-1.5 text-gray-800 whitespace-nowrap">
                      {r.values[f] || <span className="text-gray-300">—</span>}
                      {r.fileValues[f] && r.fileValues[f] !== r.values[f] && <span className="block text-[10px] text-gray-400">file: {r.fileValues[f]}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {problems.length > 0 && <p className="text-xs text-amber-700">{problems[0]}</p>}

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" onClick={onBack} disabled={busy}>Back</Button>
        <Button onClick={confirm} disabled={busy || problems.length > 0}>{busy ? 'Checking…' : 'Check and review'}</Button>
      </div>
    </div>
  );
}
