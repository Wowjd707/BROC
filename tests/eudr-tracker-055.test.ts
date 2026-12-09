/**
 * Migration 055 — the EUDR tracker entry is rewritten only where nobody has
 * reviewed it since the seed. Against the real migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '055_eudr_tracker_refresh.sql'), 'utf8');
const row = async () => (await h.db.query<{ stage: string; last_verified: string; n: number; summary: string }>(
  `SELECT stage, last_verified::text, jsonb_array_length(sources) AS n, status_summary AS summary FROM regulatory_items WHERE code = 'EUDR'`)).rows[0];

beforeAll(async () => { h = await bootDatabase(); await h.asServiceRole(); });
afterAll(async () => { await h.db.close(); });

describe('EUDR tracker refresh', () => {
  it('replaces the seed wording on a clean install', async () => {
    const r = await row();
    expect(r.last_verified).toBe('2026-12-08');
    expect(r.stage).toBe('in_force');
    expect(r.n).toBe(4);
    expect(r.summary).toMatch(/2026\/2102/);
    expect(r.summary).not.toMatch(/scrutiny/);
  });

  it('adds the amendment to the feed once, however often it runs', async () => {
    await h.db.exec(sql);
    await h.db.exec(sql);
    const n = await h.db.query(`SELECT 1 FROM regulatory_updates WHERE item_code = 'EUDR' AND update_date = '2026-09-17'`);
    expect(n.rows).toHaveLength(1);
    expect((await row()).last_verified).toBe('2026-12-08');
  });

  it('leaves an entry someone has reviewed alone', async () => {
    await h.db.query(`UPDATE regulatory_items SET status_summary = 'Reviewed by us', last_verified = '2026-10-01' WHERE code = 'EUDR'`);
    await h.db.exec(sql);
    const r = await row();
    expect(r.summary).toBe('Reviewed by us');
    expect(r.last_verified).toBe('2026-10-01');
  });
});
