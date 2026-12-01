'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Dialog, DrawerContent } from '@/components/ui/dialog';
import { DrawerShell } from '@/components/ui/drawer-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DataQualityPicker } from '@/components/forms/DataQualityPicker';
import { getUnitsForSource, WATER_UNITS, WASTE_UNITS } from '@/lib/conversions';
import { sourceLabel } from '@/lib/source-labels';
import { formatDate } from '@/lib/utils';
import type { EntryDataQuality } from '@/lib/entry-data-quality';
import {
  correctionHistory, MIN_REASON_LENGTH, type CorrectableTable, type FieldChange, type HistoryItem,
} from '@/lib/entry-correction-core';
import { History } from 'lucide-react';

/**
 * Correct an entry in place. Only the activity data can change (date, site,
 * quantity, unit, the contractual factor, data quality, notes); the server
 * recalculates the rest through the same path that created the entry. The
 * entry keeps its id, so its documents stay attached. Below the form is the
 * entry's history from the audit log: who entered it, each correction with
 * its reason, and what it changed.
 */

type Row = Record<string, unknown> & { id: string };

interface Props {
  table: CorrectableTable;
  entry: Row | null;
  sites: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (entry: Row, changes: FieldChange[]) => void;
}

const ENDPOINT: Record<CorrectableTable, string> = {
  emission_entries: '/api/entries/emission',
  ehs_entries: '/api/entries/ehs',
  scope3_entries: '/api/entries/scope3',
};

const S3_QUALITY = [
  { v: 'primary', t: 'Primary', d: 'Supplier-specific data' },
  { v: 'secondary', t: 'Secondary', d: 'Industry-average data' },
  { v: 'estimated', t: 'Estimated', d: 'Spend-based or proxy' },
];

const str = (v: unknown) => (v == null ? '' : String(v));

function personName(u: { first_name: string | null; last_name: string | null; email: string } | undefined): string {
  if (!u) return 'Someone no longer in the workspace';
  const n = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
  return n || u.email;
}

function show(v: unknown): string {
  if (v == null || v === '') return '—';
  const n = Number(v);
  return typeof v !== 'boolean' && String(v).trim() !== '' && Number.isFinite(n) && !/^\d{4}-\d{2}-\d{2}/.test(String(v))
    ? n.toLocaleString('en-US', { maximumFractionDigits: 4 }) : String(v);
}

export function CorrectEntryDialog({ table, entry, sites, onClose, onSaved }: Props) {
  return (
    <Dialog open={!!entry} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DrawerContent>
        {entry && <CorrectForm key={entry.id} table={table} entry={entry} sites={sites} onClose={onClose} onSaved={onSaved} />}
      </DrawerContent>
    </Dialog>
  );
}

/** A stored NUMERIC as a person would type it: 182000, not 182000.0000. */
const numStr = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? str(v) : String(Number(v)));

function initialValues(table: CorrectableTable, entry: Row): Record<string, string> {
  const isScope3 = table === 'scope3_entries';
  return {
    entryDate: str(entry.entry_date),
    siteId: str(entry.site_id),
    quantity: numStr(isScope3 ? entry.activity_value : entry.quantity),
    unit: str(isScope3 ? entry.activity_unit : entry.unit),
    supplierFactor: numStr(entry.supplier_emission_factor),
    dataQuality: str(entry.data_quality) || (isScope3 ? 'secondary' : table === 'ehs_entries' ? 'measured' : 'calculated'),
    estimationMethod: str(entry.estimation_method),
    notes: str(entry.notes),
    description: str(entry.description),
  };
}

function CorrectForm({ table, entry, sites, onClose, onSaved }: Omit<Props, 'entry'> & { entry: Row }) {
  const supabase = useMemo(() => createClient(), []);
  // The values the form opened with: only fields that differ are sent, so a
  // column the page did not load can never be overwritten with a default.
  const [initial] = useState(() => initialValues(table, entry));
  const [entryDate, setEntryDate] = useState(initial.entryDate);
  const [siteId, setSiteId] = useState(initial.siteId);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [unit, setUnit] = useState(initial.unit);
  const [supplierFactor, setSupplierFactor] = useState(initial.supplierFactor);
  const [dataQuality, setDataQuality] = useState(initial.dataQuality);
  const [estimationMethod, setEstimationMethod] = useState(initial.estimationMethod);
  const [notes, setNotes] = useState(initial.notes);
  const [description, setDescription] = useState(initial.description);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[] | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [people, setPeople] = useState<Map<string, { first_name: string | null; last_name: string | null; email: string }>>(new Map());

  const isEmission = table === 'emission_entries';
  const isScope3 = table === 'scope3_entries';
  const metric = str(entry?.metric_type);
  const hasSite = !isScope3 && entry?.site_id != null;
  const contract = isEmission && entry?.accounting_method === 'market_based' && entry?.supplier_emission_factor != null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: rows, error: historyError } = await supabase
        .from('audit_log')
        .select('created_at, user_id, action, changes')
        .eq('table_name', table)
        .eq('record_id', entry.id)
        .order('created_at')
        .limit(200);
      if (cancelled) return;
      if (historyError) { setHistoryFailed(true); return; }
      const items = correctionHistory(table, (rows ?? []) as never);
      setHistory(items);
      const ids = [...new Set(items.map((i) => i.userId).filter((x): x is string => !!x))];
      if (ids.length) {
        const { data: users } = await supabase.from('users').select('id, first_name, last_name, email').in('id', ids);
        if (!cancelled) setPeople(new Map((users ?? []).map((u) => [u.id as string, u as never])));
      }
    })().catch(() => { if (!cancelled) setHistoryFailed(true); });
    return () => { cancelled = true; };
  }, [entry.id, table, supabase]);

  const unitOptions = useMemo(() => {
    if (isScope3) return [];
    if (isEmission) return getUnitsForSource(str(entry.scope), str(entry.source_type));
    if (metric === 'water') return WATER_UNITS;
    if (metric === 'waste') return WASTE_UNITS;
    return []; // social and governance metrics have one unit
  }, [entry, isEmission, isScope3, metric]);

  const siteName = (id: unknown) => sites.find((s) => s.id === id)?.name ?? (id ? 'Another site' : 'Organization-wide');
  const what = isScope3
    ? `Scope 3 category ${str(entry.category_number)}${entry.description ? ` · ${str(entry.description)}` : ''}`
    : `${sourceLabel(str(entry.source_type))}${isEmission ? ` · ${str(entry.scope) === 'scope1' ? 'Scope 1' : 'Scope 2'}` : ''}`;

  async function save() {
    if (reason.trim().length < MIN_REASON_LENGTH) { setError('Say why the entry is being corrected.'); return; }
    const q = Number(quantity);
    if (!quantity.trim() || !Number.isFinite(q) || q < 0 || (!isScope3 && q === 0)) { setError(isScope3 ? 'Enter the activity as a number.' : 'Enter a positive quantity.'); return; }
    if (!entryDate) { setError('Enter the date.'); return; }
    if (dataQuality === 'estimated' && !isScope3 && !estimationMethod.trim()) { setError('Say how the estimate was made.'); return; }
    const body: Record<string, unknown> = { reason: reason.trim() };
    const changed = (k: string, v: string) => v.trim() !== (initial[k] ?? '').trim();
    if (changed('entryDate', entryDate)) body.entryDate = entryDate;
    if (Number(initial.quantity) !== q) body.quantity = q;
    if (changed('dataQuality', dataQuality)) body.dataQuality = dataQuality;
    if (changed('notes', notes)) body.notes = notes.trim() || null;
    if (!isScope3) {
      if (changed('unit', unit)) body.unit = unit;
      const method = dataQuality === 'estimated' ? estimationMethod.trim() : '';
      if (method !== (initial.estimationMethod ?? '').trim()) body.estimationMethod = method || null;
      if (hasSite && changed('siteId', siteId)) body.siteId = siteId;
    }
    if (contract && changed('supplierFactor', supplierFactor)) body.supplierFactor = supplierFactor.trim() === '' ? null : Number(supplierFactor);
    if (isScope3 && changed('description', description)) body.description = description.trim() || null;
    if (Object.keys(body).length === 1) { setError('Nothing has changed yet. Edit a value, then save the correction.'); return; }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${ENDPOINT[table]}/${entry.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { setError(out.error ?? 'The correction could not be saved.'); return; }
      onSaved(out.entry as Row, (out.changes ?? []) as FieldChange[]);
    } catch {
      setError('Could not reach the server.');
    } finally {
      setSaving(false);
    }
  }

  return (
          <DrawerShell
            title="Correct entry"
            subtitle={<>{what}. {isScope3 ? 'CO₂e is recalculated with the factor this entry already uses.' : 'Everything derived from these values, CO₂e included, is recalculated on save with the factors that apply to that date and site.'} Attached documents stay with the entry.</>}
            footer={<>
              {/* In the footer, which is always on screen: an error shown above
                  the fold on a phone made Save look like it did nothing. */}
              {error && <p className="w-full text-sm text-red-600" role="alert">{error}</p>}
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save correction'}</Button>
            </>}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label required>Date</Label>
                <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              </div>
              {hasSite && (
                <div>
                  <Label required>Site</Label>
                  <Select value={siteId} onValueChange={setSiteId}>
                    <SelectTrigger><SelectValue placeholder="Select site…" /></SelectTrigger>
                    <SelectContent>{sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label required>{isScope3 ? 'Activity' : 'Quantity'}</Label>
                <Input type="number" step="any" min="0" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div>
                <Label>Unit</Label>
                {unitOptions.length > 1 ? (
                  <Select value={unit} onValueChange={setUnit}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{unitOptions.map((u) => <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <p className="h-10 flex items-center text-sm text-gray-700">{unitOptions[0]?.label ?? unit}</p>
                )}
              </div>
              {contract && (
                <div className="sm:col-span-2">
                  <Label>Contractual factor (kg CO₂e/kWh)</Label>
                  <Input type="number" step="any" min="0" inputMode="decimal" value={supplierFactor} onChange={(e) => setSupplierFactor(e.target.value)} />
                </div>
              )}
              {isScope3 && (
                <div className="sm:col-span-2">
                  <Label>Description</Label>
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>
              )}
            </div>

            {isScope3 ? (
              <div>
                <Label>Data quality</Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {S3_QUALITY.map((q) => (
                    <button key={q.v} type="button" onClick={() => setDataQuality(q.v)}
                      className={`text-left rounded-lg border px-3 py-2 text-sm ${dataQuality === q.v ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
                      <span className="font-medium text-gray-900">{q.t}</span>
                      <span className="block text-xs text-gray-500">{q.d}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <DataQualityPicker
                value={dataQuality as EntryDataQuality}
                onChange={(v) => setDataQuality(v)}
                estimationMethod={estimationMethod}
                onEstimationMethodChange={setEstimationMethod}
              />
            )}

            <div>
              <Label>Notes</Label>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div>
              <Label required>Reason for the correction</Label>
              <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Utility rebilled March after a meter misread" />
              <p className="text-xs text-gray-500 mt-1">Kept on the entry and in the audit log with your name and the time.</p>
            </div>
            <div className="border-t border-gray-100 pt-4">
              <h3 className="text-sm font-medium text-gray-900 flex items-center gap-1.5"><History className="w-4 h-4 text-gray-400" />History</h3>
              {historyFailed ? <p className="text-xs text-gray-500 mt-2">The history could not be loaded. The audit trail export on Reports has it.</p>
                : history == null ? <p className="text-xs text-gray-500 mt-2">Loading…</p> : history.length === 0 ? (
                <p className="text-xs text-gray-500 mt-2">No recorded history for this entry.</p>
              ) : (
                <ol className="mt-2 space-y-3">
                  {history.map((h, i) => (
                    <li key={i} className="text-xs text-gray-600">
                      <p>
                        <span className="font-medium text-gray-800">{h.kind === 'created' ? 'Entered' : h.kind === 'corrected' ? 'Corrected' : h.kind === 'deleted' ? 'Deleted' : 'Changed'}</span>
                        {' '}{formatDate(h.at)} by {personName(h.userId ? people.get(h.userId) : undefined)}
                      </p>
                      {h.reason && <p className="mt-0.5 italic">“{h.reason}”</p>}
                      {h.changes.length > 0 && (
                        <ul className="mt-1 space-y-0.5">
                          {h.changes.map((c) => (
                            <li key={c.key}>
                              {c.label}: <span className="line-through text-gray-400">{c.key === 'site_id' ? siteName(c.before) : show(c.before)}</span>
                              {' → '}<span className="text-gray-800">{c.key === 'site_id' ? siteName(c.after) : show(c.after)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </DrawerShell>
  );
}
