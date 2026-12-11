/**
 * The shipped US spend-based pack (factor-packs/useeio-sef-1.4.0) loads
 * through the real Scope 3 importer and into a fresh install, as an editor
 * would load it: every row maps, every row inserts under the user's own
 * organization, and nothing is cut short. The values themselves were checked
 * row by row against the publisher's workbook when the pack was built
 * (factor-packs/useeio-sef-1.4.0/ATTRIBUTION.md); this pins the loading path.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';
import { parseCsvToObjects } from '@/lib/csv';
import { mapFactorCsvRow, type MappedFactorRow } from '@/lib/factor-import-core';
import { searchFactors } from '@/lib/scope3-factor-search';

const PACK = path.join(__dirname, '..', 'factor-packs', 'useeio-sef-1.4.0', 'scope3-factors.csv');
let h: Harness;
let rows: MappedFactorRow[];

beforeAll(async () => {
  h = await bootDatabase();
  const org = (await h.db.query<{ id: string }>(`INSERT INTO organizations (name) VALUES ('Pack Co') RETURNING id`)).rows[0].id;
  const user = (await h.db.query<{ id: string }>(`INSERT INTO users (organization_id, email, role) VALUES ($1, 'e@pack.test', 'editor') RETURNING id`, [org])).rows[0].id;
  const parsed = parseCsvToObjects(fs.readFileSync(PACK, 'utf8')).rows.map(mapFactorCsvRow);
  const failures = parsed.flatMap((r, i) => (r.ok ? [] : [`line ${i + 2}: ${r.error}`]));
  expect(failures).toEqual([]);
  rows = parsed.flatMap((r) => (r.ok ? [r.row] : []));
  await h.signIn(user);
}, 120_000);
afterAll(async () => { await h?.db.close(); });

describe('factor-packs/useeio-sef-1.4.0', () => {
  it('maps every row: Categories 1 and 2, spend-based, per USD, 1,016 industries each', () => {
    expect(rows).toHaveLength(2032);
    expect(new Set(rows.map((r) => r.category_number))).toEqual(new Set([1, 2]));
    expect(new Set(rows.map((r) => `${r.method}|${r.activity_unit}|${r.region}`))).toEqual(new Set(['spend_based|USD|US']));
    expect(rows.every((r) => r.factor_value > 0 && r.factor_value < 15)).toBe(true);
    expect(rows.every((r) => (r.notes ?? '').includes('2024'))).toBe(true);
  });

  it('inserts as an editor of the organization, every row', async () => {
    const cols = ['category_number', 'method', 'activity_key', 'label', 'factor_value', 'activity_unit', 'region',
      'factor_source', 'data_year', 'effective_from', 'effective_to', 'notes'] as const;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const values = chunk.map((_, j) => `(${cols.map((__, k) => `$${j * cols.length + k + 1}`).join(',')})`).join(',');
      await h.db.query(`INSERT INTO scope3_factors (${cols.join(',')}) VALUES ${values}`, chunk.flatMap((r) => cols.map((c) => r[c])));
    }
    const n = await h.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM scope3_factors`);
    expect(n.rows[0].n).toBe(2032);
  });

  it('can be found by code or by name', () => {
    const cat1 = rows.filter((r) => r.category_number === 1).map((r) => ({ ...r, id: r.activity_key }));
    expect(searchFactors(cat1, '327310')[0].label).toBe('Cement Manufacturing');
    expect(searchFactors(cat1, 'cement').map((r) => r.activity_key)).toContain('327310');
  });
});
