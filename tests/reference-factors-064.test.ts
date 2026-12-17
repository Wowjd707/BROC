/**
 * Migration 064: the reference factors generated from the publishers' own
 * files by factor-packs/reference/build_reference.py. Checks that the
 * database holds exactly what the script read and computed, and that the
 * unit conversions BROC applies before those factors use the same heat
 * contents as the same publication.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';
import { toMMBtu } from '@/lib/conversions';
import { FLEET_FACTORS } from '@/lib/calculations';

const ref = JSON.parse(fs.readFileSync(
  path.resolve(__dirname, '..', 'factor-packs', 'reference', 'reference-factors.json'), 'utf8')) as {
  scope1: Record<string, { kg_co2e_per_mmbtu: string; biogenic_kg_co2_per_mmbtu: string | null; heat_content: number; heat_unit: string; kg_co2: string; g_ch4: string; g_n2o: string }>;
  heat_only: Record<string, { heat_content: number }>;
  scope2: Record<string, { kg_per_kwh: string; co2e_lb_per_mwh: string }>;
};

let h: Harness;
beforeAll(async () => { h = await bootDatabase(); }, 120_000);
afterAll(async () => { await h?.db.close(); });

describe('064: the database holds what the script generated', () => {
  it('for every Scope 1 fuel', async () => {
    const rows = (await h.db.query<{ fuel_type: string; co2e_factor: string; biogenic_co2_factor: string | null; factor_source: string }>(
      `SELECT fuel_type, co2e_factor::text, biogenic_co2_factor::text, factor_source FROM scope1_emission_factors WHERE unit = 'MMBtu'`)).rows;
    const by = Object.fromEntries(rows.map((r) => [r.fuel_type, r]));
    for (const [fuel, v] of Object.entries(ref.scope1)) {
      expect(Number(by[fuel].co2e_factor), fuel).toBe(Number(v.kg_co2e_per_mmbtu));
      expect(by[fuel].biogenic_co2_factor == null ? null : Number(by[fuel].biogenic_co2_factor), fuel)
        .toBe(v.biogenic_kg_co2_per_mmbtu == null ? null : Number(v.biogenic_kg_co2_per_mmbtu));
      expect(by[fuel].factor_source, fuel).toMatch(/^EPA_2025_AR6/);
    }
  });

  it('applies the non-fossil methane GWP to combustion (GHG Protocol AR6 table)', () => {
    for (const v of Object.values(ref.scope1)) {
      const nonCo2 = (Number(v.g_ch4) * 27.0 + Number(v.g_n2o) * 273) / 1000;
      const expected = v.biogenic_kg_co2_per_mmbtu ? nonCo2 : Number(v.kg_co2) + nonCo2;
      expect(Number(v.kg_co2e_per_mmbtu)).toBeCloseTo(expected, 6);
    }
    expect(Number(ref.scope1.natural_gas.kg_co2e_per_mmbtu)).toBe(53.1143);
  });

  it('for every eGRID subregion, the US average and the ZIPs that copy them', async () => {
    const rows = (await h.db.query<{ geographic_scope: string; geographic_identifier: string; co2e_factor: string }>(
      `SELECT geographic_scope, geographic_identifier, co2e_factor::text FROM scope2_emission_factors WHERE factor_type = 'electricity'`)).rows;
    const grid = rows.filter((r) => r.geographic_scope !== 'zip_code');
    expect(grid).toHaveLength(Object.keys(ref.scope2).length);
    for (const r of grid) expect(Number(r.co2e_factor), r.geographic_identifier).toBe(Number(ref.scope2[r.geographic_identifier].kg_per_kwh));
    const zip = Object.fromEntries(rows.filter((r) => r.geographic_scope === 'zip_code').map((r) => [r.geographic_identifier, Number(r.co2e_factor)]));
    expect(zip['28202']).toBe(Number(ref.scope2.SRVC.kg_per_kwh));
    expect(zip['98101']).toBe(Number(ref.scope2.NWPP.kg_per_kwh));
    // 596.326 lb/MWh × 0.45359237 / 1000
    expect(Number(ref.scope2.SRVC.kg_per_kwh)).toBe(0.270489);
  });
});

describe('heat contents in lib/conversions.ts match the same publication', () => {
  const UNIT: Record<string, string> = { 'mmBtu per gallon': 'gallons', 'mmBtu per short ton': 'short_tons', 'mmBtu per scf': 'scf' };
  it('for every seeded fuel converted by volume or mass', () => {
    for (const [fuel, v] of Object.entries(ref.scope1)) {
      if (fuel === 'other_combustion') continue; // a factor proxy; nothing converts to it
      expect(toMMBtu(1, UNIT[v.heat_unit], fuel), fuel).toBeCloseTo(v.heat_content, 9);
    }
  });
  it('and the fleet estimate uses the seeded gasoline and diesel factors', () => {
    expect(FLEET_FACTORS.gasolineCo2ePerMmbtu).toBe(Number(ref.scope1.gasoline.kg_co2e_per_mmbtu));
    expect(FLEET_FACTORS.dieselCo2ePerMmbtu).toBe(Number(ref.scope1.diesel.kg_co2e_per_mmbtu));
    expect(FLEET_FACTORS.gasolineMmbtuPerGal).toBe(ref.scope1.gasoline.heat_content);
    expect(FLEET_FACTORS.dieselMmbtuPerGal).toBe(ref.scope1.diesel.heat_content);
  });
  it('and for propane by the cubic foot, which is propane gas', () => {
    expect(toMMBtu(1, 'scf', 'propane')).toBeCloseTo(ref.heat_only.propane_gas_per_scf.heat_content, 9);
  });
});
