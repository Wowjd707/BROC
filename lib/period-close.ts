import 'server-only';
import { createServerClient } from './supabase/server';
import { resolveOrgContext } from './org-context';
import { fetchAll } from './fetch-all';
import { getInventoryForYear } from './disclosure-metrics';
import { reportingYearRange } from './utils';
import {
  closedYears, headlineFigures, compareFigures, diffSnapshots, yearStatuses,
  SNAPSHOT_SOURCES, type PeriodEventLike, type Snapshot, type SnapshotKind, type SnapshotRow,
  type FigureComparison, type EntryChange, type YearStatus,
} from './period-close-core';

/**
 * Closing and reopening reporting years (migration 051), on the server.
 *
 * The lock and the entry snapshot are taken in one database transaction by
 * close_reporting_year(). The headline figures are then computed by the same
 * code every report uses (getInventoryForYear) and recorded once; because the
 * year is already locked, nothing can change between the two.
 */

export type PeriodEvent = PeriodEventLike & { action: 'close' | 'reopen' };

const EVENT_COLUMNS = 'id, seq, year, action, note, entry_count, figures, created_by, created_at';

/** The organization's reporting year start month and every close and reopen, oldest first. */
export async function loadPeriods(): Promise<{ fyStart: number; events: PeriodEvent[]; closed: number[] }> {
  const supabase = await createServerClient();
  const ctx = await resolveOrgContext();
  if (!ctx.ok) return { fyStart: 1, events: [], closed: [] };
  const [{ data: org }, { data: events }] = await Promise.all([
    supabase.from('organizations').select('reporting_year_start').eq('id', ctx.data.activeOrganizationId).maybeSingle(),
    supabase.from('reporting_period_events').select(EVENT_COLUMNS).order('seq'),
  ]);
  const list = (events ?? []) as unknown as PeriodEvent[];
  return { fyStart: org?.reporting_year_start ?? 1, events: list, closed: closedYears(list) };
}

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

function rpcError(message: string): { ok: false; status: number; error: string } {
  const status = /Only an admin/.test(message) ? 403 : /already closed|not closed|Say why|Not a reporting year/.test(message) ? 409 : 500;
  return { ok: false, status, error: message };
}

/** Record a close's headline figures. Safe to retry: a close that has them is left alone. */
async function recordFigures(eventId: string, year: number, fyStart: number): Promise<string | null> {
  const supabase = await createServerClient();
  try {
    const inv = await getInventoryForYear(year, fyStart);
    const { error } = await supabase.rpc('record_close_figures', { p_event: eventId, p_figures: headlineFigures(inv) as never });
    return error ? error.message : null;
  } catch (e) {
    return e instanceof Error ? e.message : 'The figures could not be calculated.';
  }
}

export async function closeYear(year: number, note: string | null): Promise<Result<{ eventId: string; figuresError: string | null }>> {
  const ctx = await resolveOrgContext(['admin']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.status === 403 ? 'Only an admin can close a reporting year.' : ctx.error };
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc('close_reporting_year', { p_year: year, p_note: note ?? null });
  if (error) return rpcError(error.message);
  const { fyStart } = await loadPeriods();
  const figuresError = await recordFigures(String(data), year, fyStart);
  return { ok: true, data: { eventId: String(data), figuresError } };
}

export async function reopenYear(year: number, reason: string): Promise<Result<{ eventId: string }>> {
  const ctx = await resolveOrgContext(['admin']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.status === 403 ? 'Only an admin can reopen a reporting year.' : ctx.error };
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc('reopen_reporting_year', { p_year: year, p_reason: reason });
  if (error) return rpcError(error.message);
  return { ok: true, data: { eventId: String(data) } };
}

/** The year's entries now, in the shape a close records them. */
async function currentSnapshot(year: number, fyStart: number): Promise<Snapshot> {
  const supabase = await createServerClient();
  const { startDate, endDate } = reportingYearRange(year, fyStart);
  const out: Snapshot = {};
  await Promise.all((Object.keys(SNAPSHOT_SOURCES) as SnapshotKind[]).map(async (kind) => {
    const src = SNAPSHOT_SOURCES[kind];
    const { data } = await fetchAll((from, to) => {
      let q = supabase.from(src.table as 'emission_entries').select(src.columns).is('deleted_at', null);
      q = src.byYearColumn ? q.eq('reporting_year' as never, year as never) : q.gte('entry_date', startDate).lte('entry_date', endDate);
      return q.order('id').range(from, to);
    });
    out[kind] = (data ?? []) as unknown as SnapshotRow[];
  }));
  return out;
}

export interface YearCloseView {
  fyStart: number;
  status: YearStatus<PeriodEvent> | null;
  figures: FigureComparison[];
  /** The latest close has no figures recorded (they failed to calculate at the time). */
  figuresMissing: boolean;
  changes: EntryChange[];
  entriesNow: number;
}

/**
 * A year's close and what has changed since: the latest close's figures and
 * entries against today's. If that close is missing its figures and the year
 * is still closed, an admin viewing the page records them now (the lock means
 * they are still what they were at close).
 */
export async function yearCloseView(year: number): Promise<YearCloseView> {
  const supabase = await createServerClient();
  const ctx = await resolveOrgContext();
  const { fyStart, events } = await loadPeriods();
  const status = yearStatuses(events).get(year) ?? null;
  const last = status?.lastClose ?? null;

  if (last && !last.figures && status?.closed && ctx.ok && ctx.data.role === 'admin') {
    const err = await recordFigures(last.id, year, fyStart);
    if (!err) {
      const { data } = await supabase.from('reporting_period_events').select('figures').eq('id', last.id).maybeSingle();
      last.figures = data?.figures ?? null;
    }
  }

  const [inv, now] = await Promise.all([getInventoryForYear(year, fyStart), currentSnapshot(year, fyStart)]);
  let atCloseEntries: Snapshot | null = null;
  if (last) {
    const { data } = await supabase.from('reporting_period_events').select('entries').eq('id', last.id).maybeSingle();
    atCloseEntries = (data?.entries ?? null) as Snapshot | null;
  }
  const figuresNow = headlineFigures(inv);
  return {
    fyStart,
    status,
    figures: compareFigures((last?.figures ?? null) as Record<string, unknown> | null, figuresNow),
    figuresMissing: !!last && !last.figures,
    changes: atCloseEntries ? diffSnapshots(atCloseEntries, now) : [],
    entriesNow: Object.values(now).reduce((s, rows) => s + (rows?.length ?? 0), 0),
  };
}
