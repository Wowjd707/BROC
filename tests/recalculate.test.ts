/**
 * Recalculating entries at current factors (lib/recalc-core.ts), through the
 * real server path: a site with no grid gets its subregion set, the stored
 * entries are previewed, then corrected, and a closed year is left alone.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { bootDatabase, type Harness } from './rls-harness';
import { fakeSupabase } from './postgrest-fake';

vi.mock('server-only', () => ({}));
const ctx: { h?: Harness; userId: string; orgId: string } = { userId: '', orgId: '' };
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: async () => fakeSupabase(ctx.h!, { kind: 'user', userId: ctx.userId }),
  createServiceClient: () => fakeSupabase(ctx.h!, { kind: 'service' }),
}));
vi.mock('@/lib/org-context', () => ({
  resolveOrgContext: async () => ({
    ok: true,
    data: { userId: ctx.userId, activeOrganizationId: ctx.orgId, homeOrganizationId: ctx.orgId, role: 'admin', inPracticeMode: false },
  }),
}));

import { createEmissionEntry, recalculateEmissionEntries } from '@/lib/entries';
import { pricedAtNationalAverage } from '@/lib/grid-core';

let siteId: string;
const KWH = [['2024-12-31', 100_000], ['2025-03-31', 200_000], ['2025-06-30', 200_000]] as const;

async function rows() {
  return (await ctx.h!.db.query<{
    entry_date: string; location_factor_used: string; location_factor_source: string;
    co2e_kg: string; corrected_at: string | null; correction_reason: string | null; id: string;
  }>(`SELECT id, entry_date::text, location_factor_used, location_factor_source, co2e_kg, corrected_at, correction_reason
      FROM emission_entries ORDER BY entry_date`)).rows;
}

beforeAll(async () => {
  const h = await bootDatabase();
  ctx.h = h;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  ctx.orgId = (await h.db.query<{ id: string }>(`INSERT INTO organizations (name) VALUES ('Recalc Co') RETURNING id`)).rows[0].id;
  ctx.userId = (await h.db.query<{ id: string }>(
    `INSERT INTO users (organization_id, email, role) VALUES ($1, 'a@recalc.example', 'admin') RETURNING id`, [ctx.orgId])).rows[0].id;
  // 37902 is not in the ZIP table and the site names no grid.
  siteId = (await h.db.query<{ id: string }>(
    `INSERT INTO sites (organization_id, name, zip_code, country) VALUES ($1, 'Knoxville warehouse', '37902', 'USA') RETURNING id`,
    [ctx.orgId])).rows[0].id;
  for (const [date, q] of KWH) {
    const r = await createEmissionEntry({ siteId, entryDate: date, scope: 'scope2', sourceType: 'electricity', quantity: q, unit: 'kWh' });
    if (!r.ok) throw new Error(r.error);
  }
  // 2024 is closed: its figures are final.
  await h.asServiceRole();
  await h.db.query(
    `INSERT INTO reporting_period_events (organization_id, year, action, entries, entry_count) VALUES ($1, 2024, 'close', '[]'::jsonb, 1)`,
    [ctx.orgId]);
}, 180_000);
afterAll(async () => { await ctx.h?.db.close(); });

describe('recalculating at current factors', () => {
  it('starts with every entry priced at the US national average', async () => {
    for (const r of await rows()) expect(pricedAtNationalAverage(r.location_factor_source)).toBe(true);
  });

  it('finds nothing to change while nothing has changed', async () => {
    const r = await recalculateEmissionEntries({ from: '2024-01-01', to: '2025-12-31', siteIds: null, apply: false, reason: null });
    if (!r.ok) throw new Error(r.error);
    expect(r.data.summary.changed).toBe(0);
    expect(r.data.summary.unchanged).toBe(3);
  });

  it('previews the move once the site names its grid, and writes nothing', async () => {
    await ctx.h!.asServiceRole();
    await ctx.h!.db.query(`UPDATE sites SET egrid_subregion = 'SRTV' WHERE id = $1`, [siteId]);
    const before = await rows();

    const r = await recalculateEmissionEntries({ from: '2024-01-01', to: '2025-12-31', siteIds: [siteId], apply: false, reason: null });
    if (!r.ok) throw new Error(r.error);
    const s = r.data.summary;
    // The 2024 entry would move too, but its year is closed: the preview says so.
    expect(s.changed).toBe(2);
    expect(s.locked).toBe(1);
    expect(r.data.outcomes.find((o) => o.status === 'locked')!.entryDate).toBe('2024-12-31');
    expect(s.applied).toBe(false);
    const srtv = Number((await ctx.h!.db.query<{ f: string }>(
      `SELECT co2e_factor::text f FROM scope2_emission_factors WHERE geographic_identifier = 'SRTV'`)).rows[0].f);
    const us = Number(before[0].location_factor_used);
    // Only the open year's 400,000 kWh move the totals.
    expect(s.after.scope2LocationKg - s.before.scope2LocationKg).toBeCloseTo((srtv - us) * 400_000, 2);
    expect(r.data.outcomes.every((o) => o.after?.factorSource.includes('eGRID subregion SRTV'))).toBe(true);

    expect(await rows()).toEqual(before);
  });

  it('corrects the open year with the reason given, and leaves the closed year alone', async () => {
    const r = await recalculateEmissionEntries({
      from: '2024-01-01', to: '2025-12-31', siteIds: [siteId], apply: true, reason: 'Site grid set to SRTV',
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.data.summary.changed).toBe(2);
    expect(r.data.summary.locked).toBe(1);
    expect(r.data.summary.failed).toBe(0);

    const [y2024, ...y2025] = await rows();
    expect(pricedAtNationalAverage(y2024.location_factor_source)).toBe(true);
    expect(y2024.corrected_at).toBeNull();
    for (const e of y2025) {
      expect(e.location_factor_source).toContain('eGRID subregion SRTV');
      expect(e.correction_reason).toBe('Site grid set to SRTV');
      expect(e.corrected_at).not.toBeNull();
    }

    // The audit log holds each figure before and after.
    const audit = (await ctx.h!.db.query<{ changes: { old: { co2e_kg: number }; new: { co2e_kg: number } } }>(
      `SELECT changes FROM audit_log WHERE table_name = 'emission_entries' AND action = 'update' AND record_id = $1`,
      [y2025[0].id])).rows;
    expect(audit.length).toBe(1);
    expect(Number(audit[0].changes.new.co2e_kg)).toBeGreaterThan(Number(audit[0].changes.old.co2e_kg));
  });

  it('then finds only the closed year still different', async () => {
    const r = await recalculateEmissionEntries({ from: '2024-01-01', to: '2025-12-31', siteIds: null, apply: false, reason: null });
    if (!r.ok) throw new Error(r.error);
    expect(r.data.summary.changed).toBe(0);
    expect(r.data.summary.locked).toBe(1);
  });

  it('would write the closed year once it is reopened, and the database still guards it meanwhile', async () => {
    // The skip is a courtesy: the lock itself is the trigger (051).
    await ctx.h!.asServiceRole();
    const id = (await rows())[0].id;
    await expect(ctx.h!.db.query(`UPDATE emission_entries SET notes = 'x' WHERE id = $1`, [id])).rejects.toThrow(/closed/);
  });
});
