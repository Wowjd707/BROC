import { describe, it, expect } from 'vitest';
import {
  parseRecalcRequest, summariseRecalc, storedFigures, asStored, roundLikeColumns, signedKg,
  type RecalcOutcome,
} from './recalc-core';

const SITE = '11111111-1111-1111-1111-111111111111';

describe('parseRecalcRequest', () => {
  it('accepts a preview without a reason', () => {
    const r = parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31' });
    expect('request' in r && r.request).toEqual({ from: '2025-01-01', to: '2025-12-31', siteIds: null, apply: false, reason: null });
  });

  it('needs a reason to apply, because it is kept on every corrected entry', () => {
    expect('error' in parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31', apply: true })).toBe(true);
    expect('error' in parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31', apply: true, reason: 'x' })).toBe(true);
    const r = parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31', apply: true, reason: '  Grid set  ' });
    expect('request' in r && r.request.reason).toBe('Grid set');
  });

  it('refuses a bad or reversed range, and more than three years', () => {
    expect('error' in parseRecalcRequest({ from: '2025-1-1', to: '2025-12-31' })).toBe(true);
    expect('error' in parseRecalcRequest({ from: '2025-12-31', to: '2025-01-01' })).toBe(true);
    expect('error' in parseRecalcRequest({ from: '2020-01-01', to: '2025-12-31' })).toBe(true);
  });

  it('takes site ids, and treats an empty list as every site', () => {
    const one = parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31', siteIds: [SITE] });
    expect('request' in one && one.request.siteIds).toEqual([SITE]);
    const all = parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31', siteIds: [] });
    expect('request' in all && all.request.siteIds).toBeNull();
    expect('error' in parseRecalcRequest({ from: '2025-01-01', to: '2025-12-31', siteIds: ["x'; drop"] })).toBe(true);
  });
});

describe('figures', () => {
  it('reads NUMERIC columns whether they arrive as strings or numbers', () => {
    const f = storedFigures({ co2e_kg: '10.5', co2e_kg_location_based: 12, co2e_kg_outside_scopes: null, emission_factor_used: '0.35', emission_factor_source: 'eGRID' });
    expect(f).toEqual({ co2eKg: 10.5, co2eKgLocationBased: 12, outsideScopesKg: 0, factor: 0.35, factorSource: 'eGRID' });
  });

  it('rounds a fresh calculation as the columns store it, so a residue is not a change', () => {
    expect(asStored({ co2eKg: 1.23456789, co2eKgLocationBased: 1.23456789, outsideScopesKg: 0, factor: 0.2704889236, factorSource: '' }))
      .toMatchObject({ co2eKg: 1.2346, factor: 0.270489 });
    expect(roundLikeColumns({ co2e_kg: 0.000049, location_factor_used: 0.4097327, notes: 'kept' }))
      .toEqual({ co2e_kg: 0, location_factor_used: 0.409733, notes: 'kept' });
  });

  it('signs a change', () => {
    expect(signedKg(1234.4)).toBe('+1,234');
    expect(signedKg(-5)).toBe('−5');
    expect(signedKg(0.2)).toBe('0');
  });
});

describe('summariseRecalc', () => {
  const fig = (co2eKg: number, loc = co2eKg) => ({ co2eKg, co2eKgLocationBased: loc, outsideScopesKg: 0, factor: 1, factorSource: '' });
  const o = (status: RecalcOutcome['status'], scope: 'scope1' | 'scope2', before: number, after?: number): RecalcOutcome => ({
    id: Math.random().toString(), siteId: 's', siteName: 'S', entryDate: '2025-01-31', scope, sourceType: 'x',
    status, before: fig(before), after: after === undefined ? undefined : fig(after),
  });

  it('totals before and after by scope, counting a failed entry at its stored figure in both', () => {
    const s = summariseRecalc(
      [o('changed', 'scope2', 100, 120), o('unchanged', 'scope1', 50, 50), o('failed', 'scope2', 30), o('locked', 'scope2', 10, 99)],
      { truncated: false, applied: false });
    expect(s).toMatchObject({ entries: 4, changed: 1, unchanged: 1, failed: 1, locked: 1 });
    expect(s.before.scope2LocationKg).toBe(140);
    // A locked entry stays at its stored figure: it will not move.
    expect(s.after.scope2LocationKg).toBe(160);
    expect(s.after.scope1Kg).toBe(50);
  });
});
