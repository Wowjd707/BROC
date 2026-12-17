/**
 * "008 onward is re-runnable" is a promise docs/INSTALL.md makes to anyone
 * recovering a half-finished install. This holds it to the stronger reading:
 * re-applying every one of those migrations to a fully installed database
 * fails on none, and leaves the reference content exactly as it was.
 *
 * It caught migration 024 re-seeding September's regulatory tracker over the
 * content 033, 055 and 057 had since moved on (fixed December 2026).
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase } from './rls-harness';

const DIR = path.resolve(__dirname, '..', 'supabase', 'migrations');

/** Reference tables a re-run must not touch, compared without ids and timestamps. */
const REFERENCE = [
  'regulatory_items', 'regulatory_updates', 'regulatory_capabilities',
  'scope1_emission_factors', 'scope2_emission_factors', 'refrigerant_factors',
  'disclosure_frameworks', 'disclosure_requirements', 'sustainability_metrics', 'business_metrics',
] as const;

async function snapshot(db: { query: <T>(sql: string) => Promise<{ rows: T[] }> }) {
  const out: Record<string, unknown[]> = {};
  for (const table of REFERENCE) {
    const exists = await db.query<{ t: string | null }>(`SELECT to_regclass('public.${table}')::text AS t`);
    if (!exists.rows[0].t) continue;
    const { rows } = await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`);
    out[table] = rows
      .map((r) => {
        const copy = { ...r };
        for (const k of ['created_at', 'updated_at']) delete copy[k];
        return JSON.stringify(copy);
      })
      .sort();
  }
  return out;
}

describe('re-running migrations 008 onward', () => {
  it('fails on none and changes no reference content', async () => {
    const h = await bootDatabase();
    const before = await snapshot(h.db);
    expect(Object.keys(before).length).toBeGreaterThan(5);

    const files = fs.readdirSync(DIR).filter((f) => /^\d{3}_.*\.sql$/.test(f) && Number(f.slice(0, 3)) >= 8).sort();
    for (const f of files) {
      try {
        await h.db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
      } catch (e) {
        throw new Error(`${f} failed on re-run: ${(e as Error).message}`);
      }
    }

    expect(await snapshot(h.db)).toEqual(before);
    await h.db.close();
  }, 240_000);
});
