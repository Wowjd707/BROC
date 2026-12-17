/**
 * The worked example (docs/WORKED_EXAMPLE.md), end to end.
 *
 * A made-up company, Piedmont Valve Co., with two sites and a year of fuel,
 * electricity and refrigerant data. Every expected figure below was worked
 * out by hand from the published sources (EPA Emission Factors Hub, eGRID,
 * the GHG Protocol's AR6 GWP table) and the exact unit definitions; the
 * document shows the arithmetic and cites each number.
 *
 * The same data then goes through BROC as a user would put it in: each line
 * is saved through createEmissionEntry (lib/entries.ts), which looks up the
 * factors in the database, converts the units and calculates CO₂e, and the
 * stored rows are totalled by the same function every report uses
 * (lib/inventory-core.ts). The two must agree to the gram.
 *
 * The database is the real schema with every migration applied; only the
 * transport (Supabase's HTTP API) is replaced, by tests/postgrest-fake.ts.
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
    data: {
      userId: ctx.userId, organizationId: ctx.orgId, activeOrganizationId: ctx.orgId,
      homeOrganizationId: ctx.orgId, role: 'admin', inPracticeMode: false,
    },
  }),
}));

import { createEmissionEntry, recalculateEmissionEntries } from '@/lib/entries';
import { aggregateEmissions, type EmissionRow } from '@/lib/inventory-core';

// ── The hand calculation ────────────────────────────────────────────────────
// Published inputs, as printed (see the document for each citation).
const KG_PER_LB = 0.45359237;                 // exact, by definition
const GWP = { ch4: 27.0, n2o: 273 };          // GHG Protocol AR6 table: CH4 non-fossil (combustion), N2O
const NG = { co2: 53.06, ch4g: 1.0, n2og: 0.10 };      // EPA Hub Table 1, per MMBtu
const DIESEL = { co2: 73.96, ch4g: 3.0, n2og: 0.60, mmbtuPerGal: 0.138 };
const EGRID = { SRVC: 596.326, SRTV: 903.306 };        // eGRID2023 rev. 2, total output CO2e, lb/MWh
const GWP_R32 = 771, GWP_R125 = 3740, GWP_R22 = 1960;

const per = (c: { co2: number; ch4g: number; n2og: number }) => c.co2 + (c.ch4g * GWP.ch4 + c.n2og * GWP.n2o) / 1000;
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

const EXPECTED_FACTORS = {
  naturalGas: per(NG),                                  // 53.1143
  diesel: per(DIESEL),                                  // 74.2048
  srvc: round6((EGRID.SRVC * KG_PER_LB) / 1000),        // 0.270489
  srtv: round6((EGRID.SRTV * KG_PER_LB) / 1000),        // 0.409733
  r410a: 0.5 * GWP_R32 + 0.5 * GWP_R125,                // 2255.5
  r22: GWP_R22,
};

// The totals in the document, worked in exact decimal arithmetic.
const EXPECTED = {
  scope1Kg: 289_371.5508,
  scope2LocationKg: 1_509_103.42,
  scope2MarketKg: 1_255_068.96,
  montrealGasesKg: 4_445.2052,
  equityShare: { scope1Kg: 276_264.0149, scope2LocationKg: 1_407_489.636 },
};

// ── The activity data ───────────────────────────────────────────────────────
type Line = {
  site: 'charlotte' | 'knoxville'; date: string; scope: 'scope1' | 'scope2'; source: string;
  quantity: number; unit: string; category?: string; refrigerant?: string;
  market?: { instrument: string; factor: number };
};
const LINES: Line[] = [
  ...[['2025-03-31', 18_000], ['2025-06-30', 9_500], ['2025-09-30', 4_200], ['2025-12-31', 14_300]].map(
    ([date, q]) => ({ site: 'charlotte', date, scope: 'scope1', source: 'natural_gas', quantity: q, unit: 'therms', category: 'stationary_combustion' }) as Line),
  ...[['2025-03-31', 1_050_000], ['2025-06-30', 1_180_000], ['2025-09-30', 1_320_000], ['2025-12-31', 1_090_000]].map(
    ([date, q]) => ({ site: 'charlotte', date, scope: 'scope2', source: 'electricity', quantity: q, unit: 'kWh' }) as Line),
  { site: 'charlotte', date: '2025-07-15', scope: 'scope1', source: 'refrigerants', quantity: 12, unit: 'lbs', category: 'fugitive_emissions', refrigerant: 'R-410A' },
  { site: 'charlotte', date: '2025-08-20', scope: 'scope1', source: 'refrigerants', quantity: 5, unit: 'lbs', category: 'fugitive_emissions', refrigerant: 'R-22' },
  { site: 'knoxville', date: '2025-06-30', scope: 'scope1', source: 'diesel', quantity: 1_700, unit: 'gallons', category: 'mobile_combustion' },
  { site: 'knoxville', date: '2025-12-31', scope: 'scope1', source: 'diesel', quantity: 1_500, unit: 'gallons', category: 'mobile_combustion' },
  ...['2025-06-30', '2025-12-31'].map((date) =>
    ({ site: 'knoxville', date, scope: 'scope2', source: 'electricity', quantity: 310_000, unit: 'kWh', market: { instrument: 'rec', factor: 0 } }) as Line),
];

let sites: { charlotte: string; knoxville: string };

beforeAll(async () => {
  const h = await bootDatabase();
  ctx.h = h;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  await h.asServiceRole();
  ctx.orgId = (await h.db.query<{ id: string }>(
    `INSERT INTO organizations (name) VALUES ('Piedmont Valve Co.') RETURNING id`)).rows[0].id;
  ctx.userId = (await h.db.query<{ id: string }>(
    `INSERT INTO users (organization_id, email, role) VALUES ($1, 'analyst@piedmont.example', 'admin') RETURNING id`,
    [ctx.orgId])).rows[0].id;
  const site = async (name: string, zip: string, subregion: string | null, ownership: number) =>
    (await h.db.query<{ id: string }>(
      `INSERT INTO sites (organization_id, name, city, state, zip_code, country, site_type, egrid_subregion, ownership_percent, is_controlled)
       VALUES ($1, $2, $3, $4, $5, 'USA', $6, $7, $8, true) RETURNING id`,
      [ctx.orgId, name, name.split(' ')[0], zip === '28202' ? 'NC' : 'TN', zip,
        zip === '28202' ? 'manufacturing' : 'warehouse', subregion, ownership])).rows[0].id;
  sites = {
    // Priced through the ZIP table (28202 → SRVC).
    charlotte: await site('Charlotte plant', '28202', null, 100),
    // 37902 is not in the ZIP table; the site names its subregion. 60% owned.
    knoxville: await site('Knoxville warehouse', '37902', 'SRTV', 60),
  };

  for (const l of LINES) {
    const r = await createEmissionEntry({
      siteId: sites[l.site], entryDate: l.date, scope: l.scope, sourceType: l.source,
      quantity: l.quantity, unit: l.unit, scope1Category: l.category, refrigerantCode: l.refrigerant,
      accountingMethod: l.market ? 'market_based' : 'location_based',
      instrumentType: l.market?.instrument, supplierFactor: l.market?.factor,
      dataQuality: 'measured',
    } as never);
    if (!r.ok) throw new Error(`${l.site} ${l.source} ${l.date}: ${r.error}`);
  }
}, 180_000);

afterAll(async () => { await ctx.h?.db.close(); });

async function storedRows(): Promise<(EmissionRow & { source_type: string; source_detail: string | null; emission_factor_used: number; location_factor_used: number | null; location_factor_source: string | null })[]> {
  const { data } = await fakeSupabase(ctx.h!, { kind: 'user', userId: ctx.userId })
    .from('emission_entries').select('*').is('deleted_at', null).order('entry_date');
  return data as never;
}

async function boundary() {
  const { data } = await fakeSupabase(ctx.h!, { kind: 'user', userId: ctx.userId })
    .from('sites').select('id, ownership_percent, is_controlled');
  return (data as { id: string; ownership_percent: number; is_controlled: boolean }[]);
}

describe('the worked example', () => {
  it('stores every line', async () => {
    expect((await storedRows()).length).toBe(LINES.length);
  });

  it('prices each line with the factor worked out by hand', async () => {
    const rows = await storedRows();
    const factor = (source: string, detail?: string) =>
      rows.find((r) => r.source_type === source && (detail === undefined || r.source_detail === detail))!;
    expect(Number(factor('natural_gas').emission_factor_used)).toBeCloseTo(EXPECTED_FACTORS.naturalGas, 6);
    expect(Number(factor('diesel').emission_factor_used)).toBeCloseTo(EXPECTED_FACTORS.diesel, 6);
    expect(Number(factor('refrigerants', 'R-410A').emission_factor_used)).toBeCloseTo(EXPECTED_FACTORS.r410a, 6);
    expect(Number(factor('refrigerants', 'R-22').emission_factor_used)).toBeCloseTo(EXPECTED_FACTORS.r22, 6);

    const charlotteKwh = rows.find((r) => r.site_id === sites.charlotte && r.scope === 'scope2')!;
    expect(Number(charlotteKwh.location_factor_used)).toBeCloseTo(EXPECTED_FACTORS.srvc, 6);
    expect(charlotteKwh.location_factor_source).toContain('ZIP 28202');

    const knoxvilleKwh = rows.find((r) => r.site_id === sites.knoxville && r.scope === 'scope2')!;
    expect(Number(knoxvilleKwh.location_factor_used)).toBeCloseTo(EXPECTED_FACTORS.srtv, 6);
    expect(knoxvilleKwh.location_factor_source).toContain('eGRID subregion SRTV');
    // Certificates retired against it: zero market-based, under its contract.
    expect(Number(knoxvilleKwh.co2e_kg)).toBe(0);
    expect(knoxvilleKwh.scope2_market_basis).toBe('contractual');
  });

  it('agrees with the hand totals to the gram, under operational control', async () => {
    const t = aggregateEmissions(await storedRows(), await boundary(), 'operational_control');
    expect(Math.abs(t.scope1Kg - EXPECTED.scope1Kg)).toBeLessThan(0.001);
    expect(Math.abs(t.scope2LocationKg - EXPECTED.scope2LocationKg)).toBeLessThan(0.001);
    expect(Math.abs(t.scope2MarketKg - EXPECTED.scope2MarketKg)).toBeLessThan(0.001);
    // R-22 is a Montreal Protocol gas: reported, but outside the scopes.
    expect(Math.abs(t.outsideScopes.montrealGasesKg - EXPECTED.montrealGasesKg)).toBeLessThan(0.001);
  });

  it('takes 60% of the Knoxville warehouse under equity share', async () => {
    const t = aggregateEmissions(await storedRows(), await boundary(), 'equity_share');
    expect(Math.abs(t.scope1Kg - EXPECTED.equityShare.scope1Kg)).toBeLessThan(0.001);
    expect(Math.abs(t.scope2LocationKg - EXPECTED.equityShare.scope2LocationKg)).toBeLessThan(0.001);
    // Knoxville's market-based figure is zero, so the market total is unchanged.
    expect(Math.abs(t.scope2MarketKg - EXPECTED.scope2MarketKg)).toBeLessThan(0.001);
  });

  it('finds nothing to recalculate when every entry is at current factors', async () => {
    const r = await recalculateEmissionEntries({ from: '2025-01-01', to: '2025-12-31', siteIds: null, apply: false, reason: null });
    if (!r.ok) throw new Error(r.error);
    expect(r.data.summary.failed).toBe(0);
    expect(r.data.summary.changed).toBe(0);
    expect(r.data.summary.unchanged).toBe(LINES.length);
  });
});
