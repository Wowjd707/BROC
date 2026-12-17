'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fmtFactor } from '@/lib/utils';
import { sourceLabel } from '@/lib/source-labels';
import { RECALC_MAX_ENTRIES, signedKg, type RecalcOutcome, type RecalcSummary } from '@/lib/recalc-core';

/** How many moved entries the preview lists; the totals cover all of them. */
const LIST_LIMIT = 50;

const t = (kg: number) => (kg / 1000).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

/**
 * Recalculate stored Scope 1 and 2 entries at the factors in force now: after
 * a site's grid is set, a custom factor added, or a reference factor
 * corrected. Preview first; nothing is written until Apply, and then each
 * moved entry is corrected with the reason given.
 *
 * Opened from data review with ?recalc=1&site=…&from=…&to=….
 */
export function RecalculatePanel({ sites }: { sites: { id: string; name: string }[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const year = new Date().getFullYear();

  const [siteId, setSiteId] = useState(params.get('site') ?? '');
  const [from, setFrom] = useState(params.get('from') ?? `${year - 1}-01-01`);
  const [to, setTo] = useState(params.get('to') ?? `${year}-12-31`);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; summary: RecalcSummary; outcomes: RecalcOutcome[] } | null>(null);
  // A preview describes one range; once the range changes it no longer applies.
  const key = `${siteId}|${from}|${to}`;
  const shown = result?.key === key ? result : null;

  useEffect(() => {
    if (params.get('recalc') === '1') ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [params]);

  async function run(apply: boolean) {
    setBusy(apply ? 'apply' : 'preview');
    setError(null);
    try {
      const res = await fetch('/api/entries/emission/recalculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, siteIds: siteId ? [siteId] : null, apply, reason: apply ? reason : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error ?? 'The recalculation failed.'); return; }
      setResult({ key, ...body });
      if (apply) router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const s = shown?.summary;
  const moved = (shown?.outcomes ?? []).filter((o) => o.status === 'changed');
  const failed = (shown?.outcomes ?? []).filter((o) => o.status === 'failed');

  return (
    <div ref={ref} id="recalculate">
      <Card>
        <CardContent className="p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-gray-900">Recalculate entries at current factors</h2>
            <p className="text-sm text-gray-500 mt-0.5 max-w-3xl">
              Each entry keeps the factor it was saved with, so a new site grid, a new custom factor or a
              corrected reference factor changes nothing already entered. Preview what recalculating would
              move; applying corrects each moved entry, keeps the figure before and after in its history,
              and leaves closed reporting years alone.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <Label>Site</Label>
              <Select value={siteId || '__all__'} onValueChange={(v) => setSiteId(v === '__all__' ? '' : v)}>
                <SelectTrigger aria-label="Site"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All sites</SelectItem>
                  {sites.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="recalc-from">From</Label>
              <Input id="recalc-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="recalc-to">To</Label>
              <Input id="recalc-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <Button variant="outline" onClick={() => run(false)} disabled={busy !== null}>
              {busy === 'preview' ? 'Pricing…' : 'Preview'}
            </Button>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          {s && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge variant={s.changed > 0 ? 'default' : 'secondary'}>
                  {s.changed} {s.applied ? 'corrected' : 'would change'}
                </Badge>
                <Badge variant="secondary">{s.unchanged} unchanged</Badge>
                {s.locked > 0 && <Badge variant="warning">{s.locked} in closed years, left as they are</Badge>}
                {s.failed > 0 && <Badge variant="destructive">{s.failed} could not be {s.applied ? 'written' : 'priced'}</Badge>}
                {s.truncated && (
                  <span className="text-amber-700">
                    Only the first {RECALC_MAX_ENTRIES.toLocaleString()} entries were priced. Narrow the range and run again for the rest.
                  </span>
                )}
              </div>

              <table className="text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <th className="pr-6 py-1 font-medium">t CO₂e</th>
                    <th className="pr-6 py-1 font-medium text-right">Stored</th>
                    <th className="pr-6 py-1 font-medium text-right">At current factors</th>
                    <th className="py-1 font-medium text-right">Change (kg)</th>
                  </tr>
                </thead>
                <tbody>
                  {([
                    ['Scope 1', 'scope1Kg'],
                    ['Scope 2, location-based', 'scope2LocationKg'],
                    ['Scope 2, market-based', 'scope2MarketKg'],
                    ['Outside the scopes', 'outsideScopesKg'],
                  ] as const).map(([label, k]) => (
                    <tr key={k}>
                      <td className="pr-6 py-1 text-gray-700">{label}</td>
                      <td className="pr-6 py-1 text-right tabular-nums">{t(s.before[k])}</td>
                      <td className="pr-6 py-1 text-right tabular-nums">{t(s.after[k])}</td>
                      <td className="py-1 text-right tabular-nums">{signedKg(s.after[k] - s.before[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {moved.length > 0 && (
                <div className="overflow-x-auto border border-gray-100 rounded-lg">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-gray-500 border-b border-gray-100">
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Site</th>
                        <th className="px-3 py-2 font-medium">Source</th>
                        <th className="px-3 py-2 font-medium">Factor</th>
                        <th className="px-3 py-2 font-medium text-right">kg CO₂e</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moved.slice(0, LIST_LIMIT).map((o) => (
                        <tr key={o.id} className="border-b border-gray-50 align-top">
                          <td className="px-3 py-2 whitespace-nowrap">{o.entryDate}</td>
                          <td className="px-3 py-2">{o.siteName}</td>
                          <td className="px-3 py-2">{sourceLabel(o.sourceType)}</td>
                          <td className="px-3 py-2">
                            <span className="text-gray-400 line-through">{fmtFactor(o.before.factor)}</span>{' '}
                            {fmtFactor(o.after!.factor)}
                            <div className="text-gray-400">{o.after!.factorSource}</div>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            {Math.round(o.before.co2eKg).toLocaleString('en-US')} → {Math.round(o.after!.co2eKg).toLocaleString('en-US')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {moved.length > LIST_LIMIT && (
                    <p className="px-3 py-2 text-xs text-gray-500">and {moved.length - LIST_LIMIT} more, all counted in the totals above.</p>
                  )}
                </div>
              )}

              {failed.length > 0 && (
                <ul className="text-xs text-red-700 list-disc pl-5 space-y-0.5">
                  {failed.slice(0, 10).map((o) => (
                    <li key={o.id}>{o.entryDate} · {o.siteName} · {o.sourceType}: {o.error}</li>
                  ))}
                  {failed.length > 10 && <li>and {failed.length - 10} more.</li>}
                </ul>
              )}

              {!s.applied && s.changed > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-1">
                  <div className="sm:col-span-3">
                    <Label htmlFor="recalc-reason">Reason, kept on every corrected entry</Label>
                    <Input
                      id="recalc-reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="e.g. Site grid set to SRTV; recalculated at current factors"
                    />
                  </div>
                  <Button onClick={() => run(true)} disabled={busy !== null || reason.trim().length < 5}>
                    {busy === 'apply' ? 'Correcting…' : `Correct ${s.changed} ${s.changed === 1 ? 'entry' : 'entries'}`}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
