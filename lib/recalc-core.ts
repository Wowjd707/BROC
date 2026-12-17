/**
 * Recalculating stored emission entries at the factors in force now.
 *
 * Every entry keeps the factor it was priced with, so correcting a reference
 * factor (migrations 038, 063, 064) or naming a site's grid changes nothing
 * already entered. That is deliberate: last year's figures must not move on
 * their own. But the remedy the docs gave, "re-save the entry", did not work:
 * a correction that changes no input is refused as changing nothing.
 *
 * This is the remedy. A preview prices each entry again through the same path
 * that created it and reports what would move, by how much, per scope. Apply
 * writes each moved entry as a correction with a reason, so the audit log
 * holds the figure before and after, and a closed reporting year refuses it
 * in the database as it refuses any other edit.
 */
import { reasonProblem } from './entry-correction-core';

/** One run prices at most this many entries; narrow the range for more. */
export const RECALC_MAX_ENTRIES = 1000;

/** Longest date range one run covers, in days. */
export const RECALC_MAX_DAYS = 366 * 3;

export interface RecalcRequest {
  from: string;
  to: string;
  /** null: every site the caller can see. */
  siteIds: string[] | null;
  apply: boolean;
  /** Required to apply; stored on every corrected entry. */
  reason: string | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export function parseRecalcRequest(body: unknown): { request: RecalcRequest } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Invalid request body.' };
  const b = body as Record<string, unknown>;
  const from = typeof b.from === 'string' ? b.from : '';
  const to = typeof b.to === 'string' ? b.to : '';
  if (!DATE.test(from) || !DATE.test(to)) return { error: 'Give a date range as YYYY-MM-DD.' };
  if (from > to) return { error: 'The start date is after the end date.' };
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (!Number.isFinite(days)) return { error: 'Give a date range as YYYY-MM-DD.' };
  if (days > RECALC_MAX_DAYS) return { error: 'Recalculate at most three years at a time.' };

  let siteIds: string[] | null = null;
  if (b.siteIds != null) {
    if (!Array.isArray(b.siteIds) || b.siteIds.some((s) => typeof s !== 'string' || !UUID.test(s))) {
      return { error: 'siteIds must be a list of site ids.' };
    }
    siteIds = b.siteIds.length > 0 ? (b.siteIds as string[]) : null;
  }

  const apply = b.apply === true;
  let reason: string | null = null;
  if (apply) {
    const problem = reasonProblem(b.reason);
    if (problem) return { error: 'Say why these entries are being recalculated (a few words at least). The reason stays on each entry and in the audit log.' };
    reason = String(b.reason).trim();
  }
  return { request: { from, to, siteIds, apply, reason } };
}

/** The figures of an entry that recalculation can move. */
export interface PricedFigures {
  co2eKg: number;
  /** Scope 2: the location-based figure. Scope 1: the same as co2eKg. */
  co2eKgLocationBased: number;
  outsideScopesKg: number;
  factor: number;
  factorSource: string;
}

/**
 * locked: the figures would move, but the entry is in a closed reporting year,
 * so it is left as it is (and counted at its stored figures in both totals).
 */
export type RecalcStatus = 'changed' | 'unchanged' | 'failed' | 'locked';

export interface RecalcOutcome {
  id: string;
  siteId: string;
  siteName: string;
  entryDate: string;
  scope: 'scope1' | 'scope2';
  sourceType: string;
  status: RecalcStatus;
  before: PricedFigures;
  /** Absent when the entry could not be priced. Set for a locked entry: what it would be. */
  after?: PricedFigures;
  /** Why it could not be priced, or could not be written. */
  error?: string;
}

export interface ScopeTotals { scope1Kg: number; scope2LocationKg: number; scope2MarketKg: number; outsideScopesKg: number }

export interface RecalcSummary {
  entries: number;
  changed: number;
  unchanged: number;
  failed: number;
  /** Would move, but sit in a closed reporting year. */
  locked: number;
  /** Over every entry priced; a failed entry counts at its stored figures in both. */
  before: ScopeTotals;
  after: ScopeTotals;
  /** True if the run stopped at RECALC_MAX_ENTRIES. */
  truncated: boolean;
  /** Whether the changes were written. */
  applied: boolean;
}

function add(t: ScopeTotals, scope: string, f: PricedFigures): void {
  if (scope === 'scope1') t.scope1Kg += f.co2eKg;
  if (scope === 'scope2') {
    t.scope2LocationKg += f.co2eKgLocationBased;
    t.scope2MarketKg += f.co2eKg;
  }
  t.outsideScopesKg += f.outsideScopesKg;
}

export function summariseRecalc(outcomes: RecalcOutcome[], opts: { truncated: boolean; applied: boolean }): RecalcSummary {
  const zero = (): ScopeTotals => ({ scope1Kg: 0, scope2LocationKg: 0, scope2MarketKg: 0, outsideScopesKg: 0 });
  const before = zero();
  const after = zero();
  const counts = { changed: 0, unchanged: 0, failed: 0, locked: 0 };
  for (const o of outcomes) {
    counts[o.status] += 1;
    add(before, o.scope, o.before);
    add(after, o.scope, o.status === 'changed' && o.after ? o.after : o.before);
  }
  return { entries: outcomes.length, ...counts, before, after, truncated: opts.truncated, applied: opts.applied };
}

/** Read a stored row's figures. NUMERIC columns arrive as strings or numbers. */
export function storedFigures(row: Record<string, unknown>): PricedFigures {
  const n = (v: unknown) => (v == null ? 0 : Number(v));
  return {
    co2eKg: n(row.co2e_kg),
    co2eKgLocationBased: row.co2e_kg_location_based == null ? n(row.co2e_kg) : n(row.co2e_kg_location_based),
    outsideScopesKg: n(row.co2e_kg_outside_scopes),
    factor: n(row.emission_factor_used),
    factorSource: String(row.emission_factor_source ?? ''),
  };
}

/**
 * The stored columns are rounded (CO₂e to 0.1 g, factors to six decimals), so
 * a fresh calculation is rounded the same way before it is compared, or every
 * entry would look changed by a rounding residue.
 */
export function asStored(f: PricedFigures): PricedFigures {
  const r = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;
  return {
    co2eKg: r(f.co2eKg, 4),
    co2eKgLocationBased: r(f.co2eKgLocationBased, 4),
    outsideScopesKg: r(f.outsideScopesKg, 4),
    factor: r(f.factor, 6),
    factorSource: f.factorSource,
  };
}

/** Decimal places of the emission_entries columns a calculation fills. */
const COLUMN_DP: Record<string, number> = {
  co2e_kg: 4, co2e_kg_location_based: 4, co2e_kg_outside_scopes: 4,
  emission_factor_used: 6, location_factor_used: 6, supplier_emission_factor: 6,
  quantity_normalized: 6,
};

/** A freshly calculated row, rounded as the database would store it. */
export function roundLikeColumns(fields: Record<string, unknown>): Record<string, unknown> {
  const out = { ...fields };
  for (const [k, dp] of Object.entries(COLUMN_DP)) {
    const v = out[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 10 ** dp) / 10 ** dp;
  }
  return out;
}

/** Kilograms with a sign, for "+1,234 kg" in a preview. */
export function signedKg(kg: number): string {
  const v = Math.round(kg);
  const s = Math.abs(v).toLocaleString('en-US');
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : '0';
}
