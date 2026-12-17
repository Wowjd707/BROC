/**
 * Migration 063: a site names its eGRID subregion, and refrigerant blends are
 * computed from their components without rounding.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let org: string;

const SQL = fs.readFileSync(
  path.resolve(__dirname, '..', 'supabase', 'migrations', '063_site_grid_subregion.sql'), 'utf8');

beforeAll(async () => {
  h = await bootDatabase();
  org = (await h.db.query<{ id: string }>(`INSERT INTO organizations (name) VALUES ('Grid Co') RETURNING id`)).rows[0].id;
}, 120_000);
afterAll(async () => { await h?.db.close(); });

async function addSite(subregion: string | null): Promise<string | null> {
  const r = await h.db.query<{ egrid_subregion: string | null }>(
    `INSERT INTO sites (organization_id, name, egrid_subregion) VALUES ($1, $2, $3) RETURNING egrid_subregion`,
    [org, `Site ${Math.random()}`, subregion]);
  return r.rows[0].egrid_subregion;
}

describe('sites.egrid_subregion', () => {
  it('accepts a subregion the factor table holds', async () => {
    expect(await addSite('SRTV')).toBe('SRTV');
  });

  it('tidies case and spacing, and stores a blank as null', async () => {
    expect(await addSite(' srtv ')).toBe('SRTV');
    expect(await addSite('  ')).toBeNull();
    expect(await addSite(null)).toBeNull();
  });

  it('refuses a subregion with no factor, rather than pricing on something else', async () => {
    await expect(addSite('XXXX')).rejects.toThrow(/Unknown eGRID subregion "XXXX"/);
    // A national average is not a subregion.
    await expect(addSite('US')).rejects.toThrow(/Unknown eGRID subregion/);
  });

  it('checks an update too', async () => {
    const id = (await h.db.query<{ id: string }>(
      `INSERT INTO sites (organization_id, name) VALUES ($1, 'Later') RETURNING id`, [org])).rows[0].id;
    await expect(h.db.query(`UPDATE sites SET egrid_subregion = 'NOPE' WHERE id = $1`, [id])).rejects.toThrow(/Unknown/);
    await h.db.query(`UPDATE sites SET egrid_subregion = 'nwpp' WHERE id = $1`, [id]);
    const r = await h.db.query<{ egrid_subregion: string }>(`SELECT egrid_subregion FROM sites WHERE id = $1`, [id]);
    expect(r.rows[0].egrid_subregion).toBe('NWPP');
  });
});

describe('refrigerant blends', () => {
  async function gwp(code: string): Promise<number> {
    const r = await h.db.query<{ g: string }>(`SELECT gwp_100_year::text g FROM refrigerant_factors WHERE refrigerant_code = $1`, [code]);
    return Number(r.rows[0].g);
  }

  it('stores HFO-1234yf at 0.501, which two decimals could not hold', async () => {
    expect(await gwp('R-1234yf')).toBe(0.501);
  });

  it('computes each blend from the pure gases in the table, unrounded', async () => {
    const [r32, r125, r134a, r143a, r1234yf] = await Promise.all(
      ['R-32', 'R-125', 'R-134a', 'R-143a', 'R-1234yf'].map(gwp));
    expect(await gwp('R-410A')).toBeCloseTo(0.5 * r32 + 0.5 * r125, 4);            // 2255.5
    expect(await gwp('R-404A')).toBeCloseTo(0.44 * r125 + 0.52 * r143a + 0.04 * r134a, 4);
    expect(await gwp('R-407C')).toBeCloseTo(0.23 * r32 + 0.25 * r125 + 0.52 * r134a, 4);
    expect(await gwp('R-407A')).toBeCloseTo(0.2 * r32 + 0.4 * r125 + 0.4 * r134a, 4);
    expect(await gwp('R-507A')).toBeCloseTo(0.5 * r125 + 0.5 * r143a, 4);
    expect(await gwp('R-513A')).toBeCloseTo(0.56 * r1234yf + 0.44 * r134a, 4);
    expect(await gwp('R-410A')).toBe(2255.5);
  });

  it('leaves R-422D alone: R-600a is not in the table', async () => {
    expect(await gwp('R-422D')).toBe(2915);
  });
});

describe('re-running 063', () => {
  it('changes nothing', async () => {
    const snap = async () => (await h.db.query(
      `SELECT refrigerant_code, gwp_100_year::text FROM refrigerant_factors ORDER BY 1`)).rows;
    const before = await snap();
    await h.db.exec(SQL);
    expect(await snap()).toEqual(before);
    // Existing subregions still satisfy the trigger.
    expect(await addSite('SRVC')).toBe('SRVC');
  });
});
