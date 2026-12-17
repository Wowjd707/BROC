/**
 * Correcting an entry in place: the rules shared by the server path
 * (lib/entries.ts) and the Correct dialog.
 *
 * A correction changes the activity data an entry was entered with — date,
 * site, quantity, unit, the contractual factor, data quality, notes — and the
 * server recalculates everything derived from it through the same path that
 * created the entry. What an entry IS (its scope, source or Scope 3 category)
 * is not corrected: a fuel entered as the wrong fuel is a different entry, and
 * deleting it and entering the right one leaves the clearer trail.
 */

export type CorrectableTable = 'emission_entries' | 'ehs_entries' | 'scope3_entries';

export const MIN_REASON_LENGTH = 5;

export interface CorrectionPatch {
  reason: string;
  entryDate?: string;
  siteId?: string | null;
  /** quantity for emission and EHS entries; activity value for Scope 3. */
  quantity?: number;
  unit?: string;
  /** Market-based electricity on a contract: the contractual factor. */
  supplierFactor?: number | null;
  dataQuality?: string;
  estimationMethod?: string | null;
  notes?: string | null;
  /** Scope 3 only. */
  description?: string | null;
}

export function reasonProblem(reason: unknown): string | null {
  if (typeof reason !== 'string' || reason.trim().length < MIN_REASON_LENGTH) {
    return 'Say why the entry is being corrected (a few words at least). The reason stays on the entry and in the audit log.';
  }
  return null;
}

/** Read a patch from a request body, keeping only the fields a correction may change. */
export function parsePatch(body: unknown): { patch: CorrectionPatch } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Invalid request body.' };
  const b = body as Record<string, unknown>;
  const problem = reasonProblem(b.reason);
  if (problem) return { error: problem };
  const patch: CorrectionPatch = { reason: String(b.reason).trim() };
  if (b.entryDate !== undefined) {
    if (typeof b.entryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.entryDate)) return { error: 'The date must be YYYY-MM-DD.' };
    patch.entryDate = b.entryDate;
  }
  if (b.siteId !== undefined) patch.siteId = b.siteId === null ? null : String(b.siteId);
  if (b.quantity !== undefined) {
    const q = Number(b.quantity);
    if (!Number.isFinite(q)) return { error: 'The quantity must be a number.' };
    patch.quantity = q;
  }
  if (b.unit !== undefined) patch.unit = String(b.unit);
  if (b.supplierFactor !== undefined) {
    if (b.supplierFactor === null) patch.supplierFactor = null;
    else {
      const f = Number(b.supplierFactor);
      if (!Number.isFinite(f) || f < 0) return { error: 'The contractual factor must be zero or more.' };
      patch.supplierFactor = f;
    }
  }
  if (b.dataQuality !== undefined) patch.dataQuality = String(b.dataQuality);
  if (b.estimationMethod !== undefined) patch.estimationMethod = b.estimationMethod === null ? null : String(b.estimationMethod);
  if (b.notes !== undefined) patch.notes = b.notes === null ? null : String(b.notes);
  if (b.description !== undefined) patch.description = b.description === null ? null : String(b.description);
  return { patch };
}

/** The fields shown when describing a change, per table, with labels. */
export const CHANGE_FIELDS: Record<CorrectableTable, { key: string; label: string }[]> = {
  emission_entries: [
    { key: 'entry_date', label: 'Date' }, { key: 'site_id', label: 'Site' },
    { key: 'quantity', label: 'Quantity' }, { key: 'unit', label: 'Unit' },
    { key: 'supplier_emission_factor', label: 'Contractual factor' },
    { key: 'co2e_kg', label: 'CO₂e (kg)' }, { key: 'co2e_kg_location_based', label: 'CO₂e location-based (kg)' },
    { key: 'emission_factor_used', label: 'Factor' }, { key: 'emission_factor_source', label: 'Factor source' },
    { key: 'location_factor_used', label: 'Location-based factor' },
    { key: 'location_factor_source', label: 'Location-based factor source' },
    { key: 'co2e_kg_outside_scopes', label: 'Outside the scopes (kg)' },
    { key: 'data_quality', label: 'Data quality' }, { key: 'estimation_method', label: 'Estimation basis' },
    { key: 'notes', label: 'Notes' },
  ],
  ehs_entries: [
    { key: 'entry_date', label: 'Date' }, { key: 'site_id', label: 'Site' },
    { key: 'quantity', label: 'Quantity' }, { key: 'unit', label: 'Unit' },
    { key: 'quantity_normalized', label: 'Normalised quantity' },
    { key: 'data_quality', label: 'Data quality' }, { key: 'estimation_method', label: 'Estimation basis' },
    { key: 'notes', label: 'Notes' },
  ],
  scope3_entries: [
    { key: 'entry_date', label: 'Date' }, { key: 'activity_value', label: 'Activity' },
    { key: 'co2e_kg', label: 'CO₂e (kg)' }, { key: 'description', label: 'Description' },
    { key: 'data_quality', label: 'Data quality' }, { key: 'notes', label: 'Notes' },
  ],
};

/** Numbers compare as numbers (the API returns NUMERIC as strings or numbers); blanks as null. */
export function sameValue(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v === undefined || v === '' ? null : v);
  const x = norm(a), y = norm(b);
  if (x === null || y === null) return x === y;
  const nx = Number(x), ny = Number(y);
  if (typeof x !== 'boolean' && typeof y !== 'boolean' && Number.isFinite(nx) && Number.isFinite(ny)
      && String(x).trim() !== '' && String(y).trim() !== '') {
    return Math.abs(nx - ny) <= 1e-9 * Math.max(1, Math.abs(nx), Math.abs(ny));
  }
  return String(x) === String(y);
}

export interface FieldChange { key: string; label: string; before: unknown; after: unknown }

export function changedFields(table: CorrectableTable, before: Record<string, unknown>, after: Record<string, unknown>): FieldChange[] {
  return CHANGE_FIELDS[table]
    .filter((f) => !sameValue(before[f.key], after[f.key]))
    .map((f) => ({ key: f.key, label: f.label, before: before[f.key] ?? null, after: after[f.key] ?? null }));
}

/** The input fields of a patch that would change nothing. */
export function patchChangesNothing(table: CorrectableTable, row: Record<string, unknown>, p: CorrectionPatch): boolean {
  const pairs: [unknown, unknown][] = [
    [p.entryDate, row.entry_date],
    [p.quantity, table === 'scope3_entries' ? row.activity_value : row.quantity],
    [p.dataQuality, row.data_quality],
    [p.notes, row.notes],
  ];
  if (table !== 'scope3_entries') pairs.push([p.siteId, row.site_id], [p.unit, row.unit], [p.estimationMethod, row.estimation_method]);
  if (table === 'emission_entries') pairs.push([p.supplierFactor, row.supplier_emission_factor]);
  if (table === 'scope3_entries') pairs.push([p.description, row.description]);
  return pairs.every(([given, current]) => given === undefined || sameValue(given, current));
}

export interface AuditRowLike {
  created_at: string;
  user_id: string | null;
  action: string;
  changes: { old?: Record<string, unknown>; new?: Record<string, unknown> } | Record<string, unknown> | null;
}

export interface HistoryItem {
  at: string;
  userId: string | null;
  kind: 'created' | 'corrected' | 'deleted' | 'changed';
  reason: string | null;
  changes: FieldChange[];
}

/**
 * An entry's history from its audit rows, oldest first: when it was created,
 * each correction with its reason and what it changed, and a deletion.
 */
export function correctionHistory(table: CorrectableTable, rows: AuditRowLike[]): HistoryItem[] {
  return [...rows]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((r): HistoryItem | null => {
      if (r.action === 'insert') return { at: r.created_at, userId: r.user_id, kind: 'created', reason: null, changes: [] };
      if (r.action !== 'update' || !r.changes) return null;
      const c = r.changes as { old?: Record<string, unknown>; new?: Record<string, unknown> };
      const before = c.old ?? {}, after = c.new ?? {};
      if (!before.deleted_at && after.deleted_at) return { at: r.created_at, userId: r.user_id, kind: 'deleted', reason: null, changes: [] };
      const corrected = !sameValue(before.corrected_at, after.corrected_at) && !!after.corrected_at;
      return {
        at: r.created_at, userId: r.user_id,
        kind: corrected ? 'corrected' : 'changed',
        reason: corrected ? String(after.correction_reason ?? '') || null : null,
        changes: changedFields(table, before, after),
      };
    })
    .filter((x): x is HistoryItem => x !== null && (x.kind !== 'changed' || x.changes.length > 0));
}
