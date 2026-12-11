/**
 * Migration 057 — the December 2026 re-verification of the regulatory
 * tracker. Against the real migrations: every seeded entry that was still at
 * the seed's verification date is re-dated with sources, untouched entries
 * stay untouched, and the feed entries land once.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '057_tracker_refresh_2026_12.sql'), 'utf8');

interface Row { code: string; stage: string; last_verified: string; next_date: string | null; summary: string; n: number; undated: number }
const rows = async () => (await h.db.query<Row>(`
  SELECT code, stage, last_verified::text, next_milestone_date::text AS next_date, status_summary AS summary,
         jsonb_array_length(sources) AS n,
         (SELECT count(*)::int FROM jsonb_array_elements(sources) s WHERE coalesce(s->>'url', '') = '' OR coalesce(s->>'dated', '') = '') AS undated
  FROM regulatory_items ORDER BY code`)).rows;
const one = async (code: string) => (await rows()).find((r) => r.code === code)!;

beforeAll(async () => { h = await bootDatabase(); await h.asServiceRole(); });
afterAll(async () => { await h.db.close(); });

describe('tracker refresh, December 2026', () => {
  it('leaves no seeded entry at the September verification date', async () => {
    const r = await rows();
    expect(r.length).toBeGreaterThanOrEqual(23);
    expect(r.filter((x) => x.last_verified === '2026-09-04').map((x) => x.code)).toEqual([]);
    expect(r.filter((x) => x.last_verified === '2026-12-11')).toHaveLength(20);
  });

  it('gives every refreshed entry dated, linked sources', async () => {
    for (const r of (await rows()).filter((x) => x.last_verified === '2026-12-11')) {
      expect(r.n, r.code).toBeGreaterThan(0);
      expect(r.undated, r.code).toBe(0);
    }
  });

  it('carries the changes that matter', async () => {
    expect((await one('CA-SB261')).summary).toMatch(/9 November 2026/);
    expect((await one('CA-SB253')).summary).toMatch(/Scope 3/);
    expect((await one('EPA-GHGRP')).next_date).toBe('2027-03-10');
    expect((await one('EPA-PFAS-TSCA')).next_date).toBe('2027-01-31');
    expect((await one('EU-TAXONOMY')).next_date).toBe('2028-01-01');
    expect((await one('CSRD-ESRS')).summary).toMatch(/2026\/1563/);
    expect((await one('CBAM')).summary).toMatch(/417/);
    expect((await one('EU-PFAS')).next_date).toBeNull();
  });

  it('adds each feed entry once, however often it runs', async () => {
    await h.db.exec(sql);
    await h.db.exec(sql);
    const n = await h.db.query(`SELECT 1 FROM regulatory_updates WHERE update_date BETWEEN '2026-09-21' AND '2026-12-04'
      AND item_code IN ('CA-SB253','CA-SB261','EPA-GHGRP','CSRD-ESRS','IFRS-S1S2','EU-PFAS','EU-TAXONOMY','CBAM')`);
    expect(n.rows).toHaveLength(10);
  });

  it('leaves an entry someone has reviewed alone', async () => {
    await h.db.query(`UPDATE regulatory_items SET status_summary = 'Reviewed by us', last_verified = '2026-09-04' WHERE code = 'SEC-CLIMATE'`);
    await h.db.query(`UPDATE regulatory_items SET status_summary = 'Ours', last_verified = '2026-10-01' WHERE code = 'CSDDD'`);
    await h.db.exec(sql);
    expect((await one('CSDDD')).summary).toBe('Ours');
    expect((await one('CSDDD')).last_verified).toBe('2026-10-01');
    // A row still at the seed date is, by design, rewritten.
    expect((await one('SEC-CLIMATE')).last_verified).toBe('2026-12-11');
  });
});
