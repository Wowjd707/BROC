import { describe, it, expect } from 'vitest';
import {
  parsePatch, reasonProblem, sameValue, changedFields, patchChangesNothing, correctionHistory,
} from './entry-correction-core';

describe('a correction request', () => {
  it('needs a reason', () => {
    expect(reasonProblem('')).not.toBeNull();
    expect(reasonProblem('   ab ')).not.toBeNull();
    expect(reasonProblem('Utility rebilled')).toBeNull();
    expect(parsePatch({ quantity: 5 })).toHaveProperty('error');
  });

  it('keeps only the fields a correction may change, and checks them', () => {
    const r = parsePatch({ reason: 'Meter misread', quantity: '1200', co2e_kg: 0, scope: 'scope1', entryDate: '2025-06-30' });
    expect(r).toEqual({ patch: { reason: 'Meter misread', quantity: 1200, entryDate: '2025-06-30' } });
    expect(parsePatch({ reason: 'Meter misread', entryDate: '30/06/2025' })).toHaveProperty('error');
    expect(parsePatch({ reason: 'Meter misread', quantity: 'twelve' })).toHaveProperty('error');
    expect(parsePatch({ reason: 'Contract updated', supplierFactor: -1 })).toHaveProperty('error');
    expect(parsePatch({ reason: 'Notes cleared', notes: null })).toEqual({ patch: { reason: 'Notes cleared', notes: null } });
  });
});

describe('comparing values', () => {
  it('treats the API\'s numeric strings and numbers alike, and blanks as empty', () => {
    expect(sameValue('1000.0000', 1000)).toBe(true);
    expect(sameValue(null, '')).toBe(true);
    expect(sameValue('2025-06-30', '2025-06-30')).toBe(true);
    expect(sameValue(0, null)).toBe(false);
    expect(sameValue('400.1', 400)).toBe(false);
  });

  it('lists what changed, by label', () => {
    const c = changedFields('emission_entries',
      { quantity: '1000.0000', co2e_kg: '400.0000', notes: null, entry_date: '2025-06-30' },
      { quantity: 1200, co2e_kg: 480, notes: '', entry_date: '2025-06-30' });
    expect(c.map((x) => x.label)).toEqual(['Quantity', 'CO₂e (kg)']);
    expect(c[0]).toMatchObject({ before: '1000.0000', after: 1200 });
  });

  it('knows when a patch would change nothing', () => {
    const row = { entry_date: '2025-06-30', quantity: '1000.0000', unit: 'kWh', site_id: 's1', data_quality: 'calculated', notes: null, estimation_method: null, supplier_emission_factor: null };
    expect(patchChangesNothing('emission_entries', row, { reason: 'x', quantity: 1000, unit: 'kWh', notes: '' })).toBe(true);
    expect(patchChangesNothing('emission_entries', row, { reason: 'x', quantity: 1001 })).toBe(false);
    expect(patchChangesNothing('scope3_entries', { activity_value: '5', entry_date: '2025-01-01', description: 'Flights' }, { reason: 'x', description: 'Rail' })).toBe(false);
  });
});

describe('an entry\'s history', () => {
  it('reads creation, corrections with their reason, and deletion from the audit log', () => {
    const h = correctionHistory('emission_entries', [
      { created_at: '2026-03-02T10:00:00Z', user_id: 'u2', action: 'update', changes: {
        old: { quantity: 1000, co2e_kg: 400, corrected_at: null },
        new: { quantity: 1200, co2e_kg: 480, corrected_at: '2026-03-02T10:00:00Z', correction_reason: 'Utility rebilled' } } },
      { created_at: '2026-01-05T09:00:00Z', user_id: 'u1', action: 'insert', changes: { quantity: 1000 } },
      { created_at: '2026-04-01T09:00:00Z', user_id: 'u3', action: 'update', changes: {
        old: { deleted_at: null }, new: { deleted_at: '2026-04-01T09:00:00Z' } } },
    ]);
    expect(h.map((x) => x.kind)).toEqual(['created', 'corrected', 'deleted']);
    expect(h[1].reason).toBe('Utility rebilled');
    expect(h[1].changes.map((c) => c.label)).toEqual(['Quantity', 'CO₂e (kg)']);
  });

  it('leaves out updates that changed nothing a reader would see', () => {
    const h = correctionHistory('ehs_entries', [
      { created_at: '2026-01-05T09:00:00Z', user_id: 'u1', action: 'update', changes: { old: { updated_at: 'a' }, new: { updated_at: 'b' } } },
    ]);
    expect(h).toEqual([]);
  });
});
