/**
 * Acting on data review findings: dismissing one with a reason, reopening
 * it, and getting from a finding to the entries behind it or to the form
 * that fills the gap it reports.
 *
 * The decisions themselves live in `data_review_decisions` (migration 058),
 * append-only. The latest event for a finding is its state.
 *
 * Pure and dependency-free so it is unit-testable.
 */
import { ANOMALY_KIND_LABELS, shiftMonth, type AnomalyKind, type Finding, type Severity } from './anomaly-core';

// ─── Decisions ───────────────────────────────────────────────────────────────

export type DecisionAction = 'dismiss' | 'reopen';

export interface DecisionEvent {
  findingId: string;
  action: DecisionAction;
  reason: string | null;
  createdBy: string | null;
  createdAt: string;
  seq: number;
}

/** The database floor for a dismissal reason (migration 058). */
export const MIN_REASON_LENGTH = 5;
export const MAX_REASON_LENGTH = 2000;

/** The latest event per finding, whatever order the rows arrived in. */
export function latestDecisions(events: DecisionEvent[]): Map<string, DecisionEvent> {
  const latest = new Map<string, DecisionEvent>();
  for (const e of events) {
    const seen = latest.get(e.findingId);
    if (!seen || e.seq > seen.seq) latest.set(e.findingId, e);
  }
  return latest;
}

export interface DismissedFinding {
  finding: Finding;
  decision: DecisionEvent;
}

/**
 * Splits the current findings into those still to look at and those a
 * reviewer has dismissed. A decision for a finding that no longer appears
 * (the data was fixed, or the month moved on) is simply not shown: there is
 * nothing left to dismiss.
 */
export function splitFindings(
  findings: Finding[],
  latest: Map<string, DecisionEvent>,
): { open: Finding[]; dismissed: DismissedFinding[] } {
  const open: Finding[] = [];
  const dismissed: DismissedFinding[] = [];
  for (const f of findings) {
    const d = latest.get(f.id);
    if (d?.action === 'dismiss') dismissed.push({ finding: f, decision: d });
    else open.push(f);
  }
  return { open, dismissed };
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export interface DecisionInput {
  findingId: string;
  action: DecisionAction;
  reason: string | null;
  kind: AnomalyKind;
  headline: string;
  period: string | null;
}

/** Checks a request body before it goes near the database. */
export function parseDecisionInput(
  raw: unknown,
): { ok: true; value: DecisionInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid request.' };
  const b = raw as Record<string, unknown>;

  const findingId = typeof b.findingId === 'string' ? b.findingId : '';
  if (findingId.length < 1 || findingId.length > 400) return { ok: false, error: 'Which finding?' };

  if (b.action !== 'dismiss' && b.action !== 'reopen') return { ok: false, error: 'Dismiss or reopen?' };
  const action = b.action;

  const kind = b.kind;
  if (typeof kind !== 'string' || !(kind in ANOMALY_KIND_LABELS)) return { ok: false, error: 'Unknown finding type.' };

  const headline = typeof b.headline === 'string' ? b.headline.trim() : '';
  if (!headline) return { ok: false, error: 'The finding has no headline.' };

  const period = b.period == null || b.period === '' ? null : b.period;
  if (period !== null && (typeof period !== 'string' || !/^\d{4}-\d{2}$/.test(period))) {
    return { ok: false, error: 'The period must be YYYY-MM.' };
  }

  const reasonRaw = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (reasonRaw.length > MAX_REASON_LENGTH) {
    return { ok: false, error: `Keep the reason under ${MAX_REASON_LENGTH.toLocaleString('en-US')} characters.` };
  }
  if (action === 'dismiss' && reasonRaw.length < MIN_REASON_LENGTH) {
    return { ok: false, error: 'Say why this finding does not need action — an assurance reviewer will ask.' };
  }

  return {
    ok: true,
    value: {
      findingId,
      action,
      reason: reasonRaw || null,
      kind: kind as AnomalyKind,
      headline: headline.slice(0, 500),
      period,
    },
  };
}

// ─── Where a finding's data lives ────────────────────────────────────────────

export type DataTab = 'emissions' | 'water' | 'waste';

/**
 * Streams are `scope1:<source>` / `scope2:<source>` for emissions and
 * `<metric_type>:<source>` for everything in ehs_entries. Water and waste are
 * entered on /data; social and governance metrics on /social.
 */
export function streamHome(stream: string | null): { page: 'data'; tab: DataTab } | { page: 'social' } | null {
  if (!stream) return null;
  const prefix = stream.slice(0, stream.indexOf(':'));
  if (prefix === 'scope1' || prefix === 'scope2') return { page: 'data', tab: 'emissions' };
  if (prefix === 'water' || prefix === 'waste') return { page: 'data', tab: prefix };
  return prefix ? { page: 'social' } : null;
}

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(d).padStart(2, '0')}`;
}

/** Most entries a link will ask the data page to highlight. */
export const MAX_FOCUS_IDS = 20;

/**
 * Link to the entries a finding concerns, on the page where they can be
 * corrected: the site, the tab, the month, and the rows themselves
 * highlighted. Null when there is no single place to send the reader.
 */
export function entriesHref(f: Finding): string | null {
  const home = streamHome(f.stream);
  if (f.kind === 'never_reported') {
    return f.siteId ? `/data?site=${encodeURIComponent(f.siteId)}` : '/data';
  }
  if (!home) return null;
  if (home.page === 'social') return '/social';

  const params = new URLSearchParams();
  if (f.siteId) params.set('site', f.siteId);
  params.set('tab', home.tab);
  if (f.period) {
    params.set('from', `${f.period}-01`);
    // A gap or a stopped stream concerns what came after the period, so the
    // range stays open-ended for those.
    if (f.kind !== 'reporting_gap' && f.kind !== 'stream_stopped') params.set('to', lastDayOfMonth(f.period));
  }
  if (f.entryIds.length > 0) params.set('focus', f.entryIds.slice(0, MAX_FOCUS_IDS).join(','));
  return `/data?${params.toString()}`;
}

/**
 * Link that opens the entry form for the month a gap or a stopped stream is
 * missing, with the site, the source and the date filled in. The date is the
 * month's last day, the usual date of a monthly bill, and never later than
 * today. Null for anything else, and for streams entered elsewhere.
 */
export function addMissingHref(f: Finding, today: string): string | null {
  if (f.kind !== 'reporting_gap' && f.kind !== 'stream_stopped') return null;
  if (!f.siteId || !f.period || !f.stream) return null;
  const home = streamHome(f.stream);
  if (!home || home.page !== 'data') return null;

  const missing = shiftMonth(f.period, 1);
  const date = lastDayOfMonth(missing) > today ? today : lastDayOfMonth(missing);
  if (date.slice(0, 7) !== missing) return null; // the month has not started yet

  const params = new URLSearchParams({ site: f.siteId, tab: home.tab, add: f.stream, date });
  return `/data?${params.toString()}`;
}

/**
 * For a finding a recalculation resolves: the Emission factors page with the
 * site and the entries' dates filled in. Null for anything else.
 */
export function recalcHref(f: Finding): string | null {
  if (f.kind !== 'grid_national_average' || !f.siteId || !f.range) return null;
  const params = new URLSearchParams({ recalc: '1', site: f.siteId, from: f.range.from, to: f.range.to });
  return `/data/factors?${params.toString()}#recalculate`;
}

/** Where a site's settings are edited, for a finding a site setting resolves. */
export function siteSettingsHref(f: Finding): string | null {
  if (f.kind !== 'grid_national_average') return null;
  return '/settings?tab=sites';
}

// ─── Reading a prefill back on the data page ────────────────────────────────

export interface EntryPrefill {
  tab: DataTab;
  siteId: string;
  /** emissions only */
  scope?: 'scope1' | 'scope2';
  sourceType: string;
  entryDate: string;
}

/**
 * Turns `?add=<stream>&site=…&date=…` back into what the entry form needs.
 * Anything malformed gives null and the page opens as usual.
 */
export function parsePrefill(params: { get(name: string): string | null }): EntryPrefill | null {
  const stream = params.get('add');
  const siteId = params.get('site');
  const date = params.get('date');
  if (!stream || !siteId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const sep = stream.indexOf(':');
  if (sep <= 0) return null;
  const prefix = stream.slice(0, sep);
  const sourceType = stream.slice(sep + 1);
  if (!sourceType) return null;

  if (prefix === 'scope1' || prefix === 'scope2') {
    return { tab: 'emissions', siteId, scope: prefix, sourceType, entryDate: date };
  }
  if (prefix === 'water' || prefix === 'waste') {
    return { tab: prefix, siteId, sourceType, entryDate: date };
  }
  return null;
}
