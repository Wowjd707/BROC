/**
 * What to look at before closing a reporting year.
 *
 * Shown in the close dialog as warnings with links, never as a block: closing
 * is the admin's call, and a year with no Scope 3 entries can be complete for
 * a company that reports none. The checks are the ones in docs/YEAR_END.md
 * that the data can answer; the rest of that guide (last bills, Data Review,
 * assurance) stays a human's job.
 */

export interface CloseReadinessFacts {
  emissionEntries: number;
  /** Scope 2 rows saved before migration 039, priced before the per-entry market-based hierarchy. */
  legacyScope2: number;
  estimatedEmissions: number;
  scope3Entries: number;
  businessMetricValues: number;
}

export interface CloseReadinessItem {
  key: 'empty' | 'legacy' | 'estimated' | 'scope3' | 'metrics';
  message: string;
  href: string;
}

export function closeReadiness(f: CloseReadinessFacts): CloseReadinessItem[] {
  const out: CloseReadinessItem[] = [];
  if (f.emissionEntries === 0) {
    out.push({ key: 'empty', href: '/data', message: 'There are no Scope 1 or 2 entries in this year. Closing locks it empty.' });
  }
  if (f.legacyScope2 > 0) {
    out.push({ key: 'legacy', href: '/data', message: `${f.legacyScope2} Scope 2 ${f.legacyScope2 === 1 ? 'entry was' : 'entries were'} saved before the market-based method was applied per entry (shown as "Legacy" on Data). Correct them first, or their market-based figure may stay at the grid average.` });
  }
  if (f.emissionEntries > 0 && f.estimatedEmissions > 0) {
    const pct = Math.round((f.estimatedEmissions / f.emissionEntries) * 100);
    out.push({ key: 'estimated', href: '/data', message: `${f.estimatedEmissions} of ${f.emissionEntries} entries (${pct}%) are estimates. If actual bills have arrived, replace them now; the report states the share either way.` });
  }
  if (f.scope3Entries === 0) {
    out.push({ key: 'scope3', href: '/scope3', message: 'There are no Scope 3 entries in this year. Fine if you do not report Scope 3; otherwise add them before closing.' });
  }
  if (f.businessMetricValues === 0) {
    out.push({ key: 'metrics', href: '/metrics', message: 'No business metrics (revenue, headcount, floor area) for this year, so intensity figures for it will be blank.' });
  }
  return out;
}
