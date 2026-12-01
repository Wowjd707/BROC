/**
 * Closing a reporting year: the pure logic shared by the server and the
 * screens. Migration 051 holds the lock and the history; this decides what a
 * year's status is, which dates fall in a closed year, which headline figures
 * a close records, and what changed between a close and now.
 */
import type { InventoryInput } from './disclosure-metrics-core';
import { sameValue } from './entry-correction-core';

export interface PeriodEventLike {
  id: string;
  seq: number;
  year: number;
  action: 'close' | 'reopen' | string;
  note: string | null;
  entry_count: number | null;
  figures: unknown;
  created_by: string | null;
  created_at: string;
}

export interface YearStatus<E extends PeriodEventLike = PeriodEventLike> {
  year: number;
  closed: boolean;
  /** The latest close, whether or not the year has since been reopened. */
  lastClose: E | null;
  /** The latest reopen, if the year was reopened after its latest close. */
  reopenedAfter: E | null;
  events: E[];
}

/** Status per year from the event history: a year is closed when its latest event is a close. */
export function yearStatuses<E extends PeriodEventLike>(events: E[]): Map<number, YearStatus<E>> {
  const out = new Map<number, YearStatus<E>>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    const s = out.get(e.year) ?? { year: e.year, closed: false, lastClose: null, reopenedAfter: null, events: [] };
    s.events.push(e);
    if (e.action === 'close') { s.closed = true; s.lastClose = e; s.reopenedAfter = null; }
    if (e.action === 'reopen') { s.closed = false; s.reopenedAfter = e; }
    out.set(e.year, s);
  }
  return out;
}

export function closedYears(events: PeriodEventLike[]): number[] {
  return [...yearStatuses(events).values()].filter((s) => s.closed).map((s) => s.year).sort((a, b) => a - b);
}

/** The reporting year a date falls in, named by the calendar year it starts in (as reportingYearRange). */
export function reportingYearOf(date: string, fyStart = 1): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return m >= fyStart ? y : y - 1;
}

export function isInClosedYear(date: string | null | undefined, closed: readonly number[], fyStart = 1): boolean {
  if (!date || closed.length === 0) return false;
  return closed.includes(reportingYearOf(date, fyStart));
}

/** "2025", or "2025/26" for a year that does not start in January. */
export function yearLabel(year: number, fyStart = 1): string {
  return fyStart === 1 ? String(year) : `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
}

// ─── Headline figures ────────────────────────────────────────────────────────

export const FIGURES_VERSION = 1;

/** The figures a close records, in the units the inventory carries them. */
export const HEADLINE_FIGURES: { key: string; label: string; unit: string; pick: (i: InventoryInput) => number | null }[] = [
  { key: 'scope1Kg', label: 'Scope 1', unit: 'kg CO₂e', pick: (i) => i.scope1Kg },
  { key: 'scope2LocationKg', label: 'Scope 2 (location-based)', unit: 'kg CO₂e', pick: (i) => i.scope2LocationKg },
  { key: 'scope2MarketKg', label: 'Scope 2 (market-based)', unit: 'kg CO₂e', pick: (i) => i.scope2MarketKg },
  { key: 'scope3Kg', label: 'Scope 3', unit: 'kg CO₂e', pick: (i) => i.scope3Kg },
  { key: 'biogenicCo2Kg', label: 'Biogenic CO₂ (outside the scopes)', unit: 'kg', pick: (i) => i.outsideScopes?.biogenicCo2Kg ?? null },
  { key: 'montrealGasesKg', label: 'Montreal Protocol gases (outside the scopes)', unit: 'kg CO₂e', pick: (i) => i.outsideScopes?.montrealGasesKg ?? null },
  { key: 'energyKwh', label: 'Energy consumed', unit: 'kWh', pick: (i) => i.energyKwh },
  { key: 'waterWithdrawalGallons', label: 'Water withdrawn', unit: 'US gal', pick: (i) => i.waterWithdrawalGallons },
  { key: 'waterDischargeGallons', label: 'Water discharged', unit: 'US gal', pick: (i) => i.waterDischargeGallons },
  { key: 'waterConsumptionGallons', label: 'Water consumed', unit: 'US gal', pick: (i) => i.waterConsumptionGallons },
  { key: 'wasteKg', label: 'Waste', unit: 'kg', pick: (i) => i.wasteKg },
  { key: 'intensityDenominator', label: 'Intensity denominator', unit: '', pick: (i) => i.intensityDenominator },
];

export function headlineFigures(inv: InventoryInput): Record<string, number | string | null> {
  const out: Record<string, number | null> = {};
  for (const f of HEADLINE_FIGURES) {
    const v = f.pick(inv);
    out[f.key] = v == null || !Number.isFinite(v) ? null : v;
  }
  return { ...out, _version: FIGURES_VERSION, _denominatorLabel: inv.intensityDenominatorLabel ?? inv.intensityDenominatorUnit ?? null };
}

export interface FigureComparison { key: string; label: string; unit: string; atClose: number | null; now: number | null; changed: boolean }

export function compareFigures(atClose: Record<string, unknown> | null, now: Record<string, unknown>): FigureComparison[] {
  return HEADLINE_FIGURES.map((f) => {
    const a = atClose?.[f.key], n = now[f.key];
    const toNum = (v: unknown) => (v == null ? null : Number(v));
    return { key: f.key, label: f.label, unit: f.unit, atClose: toNum(a), now: toNum(n), changed: atClose != null && !sameValue(a, n) };
  });
}

// ─── Entry snapshots ─────────────────────────────────────────────────────────

export type SnapshotKind = 'emission' | 'ehs' | 'scope3' | 'metric';
export type SnapshotRow = Record<string, unknown> & { id: string };
export type Snapshot = Partial<Record<SnapshotKind, SnapshotRow[]>>;

/** The fields recorded per entry at close: kept in step with reporting_year_snapshot() in migration 051. */
export const SNAPSHOT_FIELDS: Record<SnapshotKind, { key: string; label: string }[]> = {
  emission: [
    { key: 'entry_date', label: 'Date' }, { key: 'site_id', label: 'Site' }, { key: 'scope', label: 'Scope' },
    { key: 'source_type', label: 'Source' }, { key: 'quantity', label: 'Quantity' }, { key: 'unit', label: 'Unit' },
    { key: 'co2e_kg', label: 'CO₂e (kg)' }, { key: 'co2e_kg_location_based', label: 'CO₂e location-based (kg)' },
    { key: 'data_quality', label: 'Data quality' },
  ],
  ehs: [
    { key: 'entry_date', label: 'Date' }, { key: 'site_id', label: 'Site' }, { key: 'metric_type', label: 'Metric' },
    { key: 'source_type', label: 'Source' }, { key: 'quantity', label: 'Quantity' }, { key: 'unit', label: 'Unit' },
    { key: 'data_quality', label: 'Data quality' },
  ],
  scope3: [
    { key: 'entry_date', label: 'Date' }, { key: 'site_id', label: 'Site' }, { key: 'category_number', label: 'Category' },
    { key: 'activity_value', label: 'Activity' }, { key: 'activity_unit', label: 'Unit' }, { key: 'co2e_kg', label: 'CO₂e (kg)' },
    { key: 'data_quality', label: 'Data quality' },
  ],
  metric: [
    { key: 'metric_key', label: 'Metric' }, { key: 'site_id', label: 'Site' }, { key: 'value', label: 'Value' },
  ],
};

export const KIND_LABEL: Record<SnapshotKind, string> = {
  emission: 'Scope 1 and 2', ehs: 'Water, waste, social and governance', scope3: 'Scope 3', metric: 'Business metrics',
};

/** Where the live rows for each kind are read from, and with which columns. */
export const SNAPSHOT_SOURCES: Record<SnapshotKind, { table: string; columns: string; byYearColumn: boolean }> = {
  emission: { table: 'emission_entries', columns: 'id, ' + SNAPSHOT_FIELDS.emission.map((f) => f.key).join(', '), byYearColumn: false },
  ehs: { table: 'ehs_entries', columns: 'id, ' + SNAPSHOT_FIELDS.ehs.map((f) => f.key).join(', '), byYearColumn: false },
  scope3: { table: 'scope3_entries', columns: 'id, ' + SNAPSHOT_FIELDS.scope3.map((f) => f.key).join(', '), byYearColumn: false },
  metric: { table: 'business_metric_values', columns: 'id, ' + SNAPSHOT_FIELDS.metric.map((f) => f.key).join(', '), byYearColumn: true },
};

export interface EntryChange {
  kind: SnapshotKind;
  id: string;
  change: 'added' | 'removed' | 'changed';
  /** The row now (added, changed) or at close (removed). */
  row: SnapshotRow;
  fields: { key: string; label: string; before: unknown; after: unknown }[];
}

/** Entries added, removed or changed between a close's snapshot and now. */
export function diffSnapshots(atClose: Snapshot, now: Snapshot): EntryChange[] {
  const out: EntryChange[] = [];
  for (const kind of Object.keys(SNAPSHOT_FIELDS) as SnapshotKind[]) {
    const before = new Map((atClose[kind] ?? []).map((r) => [r.id, r]));
    const after = new Map((now[kind] ?? []).map((r) => [r.id, r]));
    for (const [id, r] of after) {
      const b = before.get(id);
      if (!b) { out.push({ kind, id, change: 'added', row: r, fields: [] }); continue; }
      const fields = SNAPSHOT_FIELDS[kind]
        .filter((f) => !sameValue(b[f.key], r[f.key]))
        .map((f) => ({ key: f.key, label: f.label, before: b[f.key] ?? null, after: r[f.key] ?? null }));
      if (fields.length) out.push({ kind, id, change: 'changed', row: r, fields });
    }
    for (const [id, r] of before) if (!after.has(id)) out.push({ kind, id, change: 'removed', row: r, fields: [] });
  }
  const order = { changed: 0, added: 1, removed: 2 };
  return out.sort((a, b) => order[a.change] - order[b.change] || String(a.row.entry_date ?? '').localeCompare(String(b.row.entry_date ?? '')));
}
