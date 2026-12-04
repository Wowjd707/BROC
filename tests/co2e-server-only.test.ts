/**
 * Migration 052 — only the calculation writes a CO2e figure.
 *
 * Against the real migrations in PGlite: a signed-in user (the `authenticated`
 * role every API request runs as) cannot create an entry or change any of its
 * fields, only delete it; the server (service role) can; and the audit log
 * still names the person behind a server write.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let org: string, editor: string, admin: string, site: string, em: string, ehs: string, s3: string;

async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
/**
 * The server: the service role, with no signed-in user. (The harness's
 * asServiceRole() leaves the last user's id in place; Supabase's service role
 * never has one.)
 */
async function asServer() {
  await h.asServiceRole();
  await h.db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
}
async function errorOf(sql: string, p: unknown[] = []): Promise<string | null> {
  try { await h.db.query(sql, p); return null; } catch (e) { return (e as Error).message; }
}

const EMISSION = `INSERT INTO emission_entries (organization_id, site_id, entry_date, scope, source_type, quantity, unit,
  quantity_normalized, unit_normalized, co2e_kg, emission_factor_used, emission_factor_source, created_by)
  VALUES ($1, $2, '2026-03-31', 'scope2', 'electricity', 1000, 'kWh', 1000, 'kWh', 400, 0.4, 'eGRID2023', $3) RETURNING id`;
const EHS = `INSERT INTO ehs_entries (organization_id, site_id, entry_date, metric_type, source_type, quantity, unit,
  quantity_normalized, unit_normalized, created_by) VALUES ($1, $2, '2026-03-31', 'water', 'municipal', 10, 'gal', 10, 'gal', $3) RETURNING id`;
const SCOPE3 = `INSERT INTO scope3_entries (organization_id, category_number, entry_date, calculation_method, activity_value,
  activity_unit, factor_value, factor_unit, factor_source, co2e_kg, created_by)
  VALUES ($1, 6, '2026-03-31', 'distance_based', 100, 'km', 0.2, 'kg/km', 'DEFRA 2025', 20, $2) RETURNING id`;

beforeAll(async () => {
  h = await bootDatabase();
  org = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  admin = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'a@a.test','admin') RETURNING id`, [org]);
  editor = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@a.test','editor') RETURNING id`, [org]);
  site = await id(`INSERT INTO sites (organization_id, name) VALUES ($1, 'Plant') RETURNING id`, [org]);
  await asServer();
  em = await id(EMISSION, [org, site, editor]);
  ehs = await id(EHS, [org, site, editor]);
  s3 = await id(SCOPE3, [org, editor]);
});
afterAll(async () => { await h.db.close(); });

describe('a signed-in user', () => {
  it('cannot create an entry, in any of the three tables', async () => {
    await h.signIn(editor);
    expect(await errorOf(EMISSION, [org, site, editor])).toMatch(/created by the server/);
    expect(await errorOf(EHS, [org, site, editor])).toMatch(/created by the server/);
    expect(await errorOf(SCOPE3, [org, editor])).toMatch(/created by the server/);
  });

  it('cannot write a CO2e figure, a factor, or any other field', async () => {
    await h.signIn(admin);
    expect(await errorOf(`UPDATE emission_entries SET co2e_kg = 1 WHERE id = $1`, [em])).toMatch(/by the server/);
    expect(await errorOf(`UPDATE emission_entries SET emission_factor_used = 0.01 WHERE id = $1`, [em])).toMatch(/by the server/);
    expect(await errorOf(`UPDATE emission_entries SET quantity = 1 WHERE id = $1`, [em])).toMatch(/by the server/);
    expect(await errorOf(`UPDATE emission_entries SET corrected_at = now(), corrected_by = $2, correction_reason = 'Looks wrong' WHERE id = $1`, [em, admin])).toMatch(/by the server/);
    expect(await errorOf(`UPDATE ehs_entries SET quantity_normalized = 1 WHERE id = $1`, [ehs])).toMatch(/by the server/);
    expect(await errorOf(`UPDATE scope3_entries SET co2e_kg = 0 WHERE id = $1`, [s3])).toMatch(/by the server/);
    expect(await errorOf(`UPDATE scope3_entries SET deleted_at = now(), co2e_kg = 0 WHERE id = $1`, [s3])).toMatch(/by the server/);
    await h.asServiceRole();
    const r = await h.db.query<{ co2e_kg: string }>(`SELECT co2e_kg FROM emission_entries WHERE id = $1`, [em]);
    expect(Number(r.rows[0].co2e_kg)).toBe(400);
  });

  it('cannot delete an entry directly either: the server does', async () => {
    await h.signIn(editor);
    expect(await errorOf(`UPDATE ehs_entries SET deleted_at = now() WHERE id = $1`, [ehs])).not.toBeNull();
    await asServer();
    expect((await h.db.query<{ d: string | null }>(`SELECT deleted_at AS d FROM ehs_entries WHERE id = $1`, [ehs])).rows[0].d).toBeNull();
  });
});

describe('the server', () => {
  it('can create, correct and delete entries', async () => {
    await asServer();
    expect(await errorOf(`UPDATE emission_entries SET quantity = 1200, co2e_kg = 480, corrected_at = now(), corrected_by = $2,
      correction_reason = 'Utility rebilled' WHERE id = $1`, [em, admin])).toBeNull();
    expect(await errorOf(`UPDATE ehs_entries SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [ehs, editor])).toBeNull();
  });

  it('leaves the person behind each write in the audit log', async () => {
    await asServer();
    const rows = await h.db.query<{ action: string; user_id: string | null }>(
      `SELECT action, user_id FROM audit_log WHERE table_name = 'emission_entries' AND record_id = $1 ORDER BY created_at, action`, [em]);
    expect(rows.rows.find((r) => r.action === 'insert')?.user_id).toBe(editor);
    expect(rows.rows.find((r) => r.action === 'update')?.user_id).toBe(admin);
    const del = await h.db.query<{ user_id: string | null }>(
      `SELECT user_id FROM audit_log WHERE table_name = 'ehs_entries' AND record_id = $1 AND action = 'update'`, [ehs]);
    expect(del.rows[0].user_id).toBe(editor);
  });

  it('does not borrow a name for tables other than entries', async () => {
    await asServer();
    // projects is audited and carries created_by, like an entry.
    const g = await id(`INSERT INTO projects (organization_id, name, category, created_by)
      VALUES ($1, 'LED retrofit', 'energy_efficiency', $2) RETURNING id`, [org, editor]);
    const r = await h.db.query<{ user_id: string | null }>(`SELECT user_id FROM audit_log WHERE record_id = $1`, [g]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].user_id).toBeNull();
  });

  it('can be applied twice', async () => {
    await asServer();
    const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '052_co2e_written_by_server_only.sql'), 'utf8');
    await h.db.exec(sql);
    await h.db.exec(sql);
    await h.signIn(editor);
    expect(await errorOf(`UPDATE emission_entries SET co2e_kg = 1 WHERE id = $1`, [em])).toMatch(/by the server/);
  });
});
