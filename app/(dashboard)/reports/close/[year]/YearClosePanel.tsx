import Link from 'next/link';
import { yearLabel, KIND_LABEL, type EntryChange, type FigureComparison } from '@/lib/period-close-core';
import type { YearCloseView } from '@/lib/period-close';
import { sourceLabel } from '@/lib/source-labels';
import { formatDate } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Lock, LockOpen } from 'lucide-react';

/**
 * What a reporting year held when it was last closed, against what it holds
 * now: the headline figures, every entry added, removed or changed, and the
 * year's close and reopen history with who and why. Presentational: the page
 * loads the data (lib/period-close.ts yearCloseView).
 */

const MAX_ROWS = 500;

function figure(v: number | null, unit: string): string {
  if (v == null) return '—';
  if (unit === 'kg CO₂e') return `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })} t CO₂e`;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`;
}

function delta(f: FigureComparison): string {
  if (f.atClose == null || f.now == null) return f.changed ? 'changed' : '';
  const d = f.now - f.atClose;
  if (Math.abs(d) < 1e-9) return '';
  const pct = f.atClose !== 0 ? ` (${d > 0 ? '+' : ''}${((d / f.atClose) * 100).toFixed(1)}%)` : '';
  return `${d > 0 ? '+' : ''}${figure(d, f.unit)}${pct}`;
}

function value(v: unknown): string {
  if (v == null || v === '') return '—';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const n = Number(s);
  return Number.isFinite(n) && s.trim() !== '' ? n.toLocaleString('en-US', { maximumFractionDigits: 4 }) : s;
}

export function YearClosePanel({ year, view, people, sites }: {
  year: number;
  view: YearCloseView;
  /** Display names by user id. */
  people: Record<string, string>;
  /** Site names by id. */
  sites: Record<string, string>;
}) {
  const label = yearLabel(year, view.fyStart);
  const { status } = view;
  const who = new Map(Object.entries(people));
  const siteName = new Map(Object.entries(sites));

  const describe = (c: EntryChange): string => {
    const r = c.row as Record<string, unknown>;
    const site = r.site_id ? siteName.get(String(r.site_id)) ?? 'a site' : null;
    const what = c.kind === 'scope3' ? `Category ${value(r.category_number)}`
      : c.kind === 'metric' ? String(r.metric_key ?? '')
      : sourceLabel(String(r.source_type ?? ''));
    return [r.entry_date ? formatDate(String(r.entry_date)) : null, what, site].filter(Boolean).join(' · ');
  };

  const counts = { changed: 0, added: 0, removed: 0 };
  for (const c of view.changes) counts[c.change]++;
  const shown = view.changes.slice(0, MAX_ROWS);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div>
        <Link href="/reports" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="w-4 h-4" /> Reports
        </Link>
        <div className="mt-2 flex items-center gap-3 flex-wrap">
          <h1 className="text-xl sm:text-2xl font-semibold text-gray-900">The {label} reporting year since close</h1>
          {status && (
            <Badge variant={status.closed ? 'secondary' : 'default'} className="inline-flex items-center gap-1">
              {status.closed ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
              {status.closed ? 'Closed' : 'Reopened'}
            </Badge>
          )}
        </div>
        {status?.lastClose ? (
          <p className="text-sm text-gray-500 mt-1">
            Compared with the close of {formatDate(status.lastClose.created_at)} by {who.get(status.lastClose.created_by ?? '') ?? 'an admin'}, which recorded {(status.lastClose.entry_count ?? 0).toLocaleString('en-US')} entries. The year holds {view.entriesNow.toLocaleString('en-US')} now.
          </p>
        ) : (
          <p className="text-sm text-gray-500 mt-1">This year has never been closed, so there is nothing to compare with. Close it from Reports.</p>
        )}
      </div>

      {status?.lastClose && (
        <>
          <Card>
            <CardHeader><CardTitle className="text-base">Headline figures</CardTitle></CardHeader>
            <CardContent className="p-0">
              {view.figuresMissing && (
                <p className="px-6 pb-3 text-sm text-amber-700">
                  The figures at close were not recorded. An admin opening this page records them while the year is closed; until then only today&apos;s figures are shown.
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-gray-100 text-xs text-gray-500">
                      <th className="text-left px-6 py-2 font-medium">Figure</th>
                      <th className="text-right px-4 py-2 font-medium">At close</th>
                      <th className="text-right px-4 py-2 font-medium">Now</th>
                      <th className="text-right px-6 py-2 font-medium">Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {view.figures.map((f) => (
                      <tr key={f.key} className={f.changed ? 'bg-amber-50/50' : ''}>
                        <td className="px-6 py-2 text-gray-700">{f.label}</td>
                        <td className="px-4 py-2 text-right text-gray-600 whitespace-nowrap">{view.figuresMissing ? '—' : figure(f.atClose, f.unit)}</td>
                        <td className="px-4 py-2 text-right text-gray-900 whitespace-nowrap">{figure(f.now, f.unit)}</td>
                        <td className={`px-6 py-2 text-right whitespace-nowrap ${f.changed ? 'text-amber-700 font-medium' : 'text-gray-400'}`}>{delta(f)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="px-6 py-3 text-xs text-gray-500">
                Figures are for the whole organization, on the boundary the reports use. A figure can move without any entry changing, for example when a site&apos;s ownership share or the consolidation approach changes.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Entries since close</CardTitle>
              <p className="text-sm text-gray-500">
                {view.changes.length === 0
                  ? 'No entry has been added, removed or changed since the close.'
                  : `${counts.changed} changed, ${counts.added} added, ${counts.removed} removed.`}
              </p>
            </CardHeader>
            {view.changes.length > 0 && (
              <CardContent className="p-0">
                <ul className="divide-y divide-gray-50">
                  {shown.map((c) => (
                    <li key={`${c.kind}:${c.id}`} className="px-4 sm:px-6 py-3 text-sm">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={c.change === 'added' ? 'default' : c.change === 'removed' ? 'destructive' : 'warning'}>
                          {c.change === 'added' ? 'Added' : c.change === 'removed' ? 'Removed' : 'Changed'}
                        </Badge>
                        <span className="text-gray-900">{describe(c)}</span>
                        <span className="text-xs text-gray-400">{KIND_LABEL[c.kind]}</span>
                      </div>
                      {c.fields.length > 0 && (
                        <ul className="mt-1 text-xs text-gray-600 space-y-0.5">
                          {c.fields.map((f) => (
                            <li key={f.key}>
                              {f.label}: <span className="line-through text-gray-400">{f.key === 'site_id' ? siteName.get(String(f.before)) ?? value(f.before) : value(f.before)}</span>
                              {' → '}<span className="text-gray-900">{f.key === 'site_id' ? siteName.get(String(f.after)) ?? value(f.after) : value(f.after)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
                {view.changes.length > MAX_ROWS && (
                  <p className="px-6 py-3 text-xs text-gray-500">The first {MAX_ROWS} of {view.changes.length} are shown. The audit trail export on Reports has every change.</p>
                )}
              </CardContent>
            )}
          </Card>
        </>
      )}

      {status && (
        <Card>
          <CardHeader><CardTitle className="text-base">History</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-3">
              {[...status.events].reverse().map((e) => (
                <li key={e.id} className="text-sm">
                  <p className="text-gray-900">
                    {e.action === 'close' ? 'Closed' : 'Reopened'} {formatDate(e.created_at)} by {who.get(e.created_by ?? '') ?? 'an admin'}
                    {e.action === 'close' && e.entry_count != null && <span className="text-gray-500"> · {e.entry_count.toLocaleString('en-US')} entries</span>}
                  </p>
                  {e.note && <p className="text-gray-600 italic">“{e.note}”</p>}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
