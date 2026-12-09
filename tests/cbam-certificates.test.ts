/**
 * Migration 054 — CBAM certificates: the transaction record and the
 * registry's quarterly figures. Tenancy, roles, and the rules the schema
 * enforces. Against the real migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, adminA: string, editorA: string, viewerA: string, editorB: string;

async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
async function errorOf(sql: string, p: unknown[] = []): Promise<string | null> {
  try { await h.db.query(sql, p); return null; } catch (e) { return (e as Error).message; }
}
const BUY = `INSERT INTO cbam_certificate_transactions (kind, transaction_date, emissions_year, quantity, price_eur)
  VALUES ($1, $2, $3, $4, $5) RETURNING id`;

beforeAll(async () => {
  h = await bootDatabase();
  orgA = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  orgB = await id(`INSERT INTO organizations (name) VALUES ('B') RETURNING id`);
  adminA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'a@a.test','admin') RETURNING id`, [orgA]);
  editorA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@a.test','editor') RETURNING id`, [orgA]);
  viewerA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'v@a.test','viewer') RETURNING id`, [orgA]);
  editorB = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@b.test','editor') RETURNING id`, [orgB]);
});
afterAll(async () => { await h.db.close(); });

describe('certificate transactions', () => {
  it('an editor records a purchase in their own organization; viewers cannot', async () => {
    await h.signIn(editorA);
    const t = await id(BUY, ['purchase', '2027-03-01', 2026, 100, 75.36]);
    expect((await h.db.query<{ o: string }>(`SELECT organization_id AS o FROM cbam_certificate_transactions WHERE id = $1`, [t])).rows[0].o).toBe(orgA);
    await h.signIn(viewerA);
    expect(await errorOf(BUY, ['purchase', '2027-03-01', 2026, 1, 75])).toMatch(/row-level security/);
  });

  it('another organization sees none of it and cannot write into it', async () => {
    await h.signIn(editorB);
    expect((await h.db.query(`SELECT 1 FROM cbam_certificate_transactions`)).rows).toHaveLength(0);
    expect(await errorOf(`INSERT INTO cbam_certificate_transactions (organization_id, kind, transaction_date, emissions_year, quantity, price_eur)
      VALUES ($1, 'purchase', '2027-03-01', 2026, 1, 1)`, [orgA])).toMatch(/row-level security/);
  });

  it('refuses a record before sales open, a purchase without a price, and buying for a year not yet started', async () => {
    await h.signIn(editorA);
    expect(await errorOf(BUY, ['purchase', '2027-01-31', 2026, 1, 75])).toMatch(/not_before_sales/);
    expect(await errorOf(BUY, ['purchase', '2027-03-01', 2026, 1, null])).toMatch(/purchase_priced/);
    expect(await errorOf(BUY, ['purchase', '2027-03-01', 2028, 1, 75])).toMatch(/year_started/);
    expect(await errorOf(BUY, ['purchase', '2027-03-01', 2026, 0, 75])).toMatch(/check/);
    expect(await errorOf(BUY, ['bonus', '2027-03-01', 2026, 1, 75])).toMatch(/check/);
  });

  it('only an admin deletes one', async () => {
    await h.signIn(editorA);
    const t = await id(BUY, ['surrender', '2027-09-15', 2026, 10, null]);
    await h.db.query(`DELETE FROM cbam_certificate_transactions WHERE id = $1`, [t]);
    expect((await h.db.query(`SELECT 1 FROM cbam_certificate_transactions WHERE id = $1`, [t])).rows).toHaveLength(1);
    await h.signIn(adminA);
    await h.db.query(`DELETE FROM cbam_certificate_transactions WHERE id = $1`, [t]);
    expect((await h.db.query(`SELECT 1 FROM cbam_certificate_transactions WHERE id = $1`, [t])).rows).toHaveLength(0);
  });

  it('cannot be moved into another organization', async () => {
    await h.signIn(editorA);
    const t = await id(BUY, ['purchase', '2027-04-01', 2027, 5, 80]);
    expect(await errorOf(`UPDATE cbam_certificate_transactions SET organization_id = $2 WHERE id = $1`, [t, orgB])).toMatch(/row-level security/);
  });

  it('is audited', async () => {
    await h.asServiceRole();
    const n = await h.db.query(`SELECT 1 FROM audit_log WHERE table_name = 'cbam_certificate_transactions'`);
    expect(n.rows.length).toBeGreaterThan(0);
  });
});

describe('registry holding figures', () => {
  const INS = `INSERT INTO cbam_holding_checks (year, quarter, required_certificates, source) VALUES ($1, $2, $3, $4) RETURNING id`;

  it('need a source, start in 2027, and are one per quarter', async () => {
    await h.signIn(editorA);
    await id(INS, [2027, 2, 85.2, 'Registry, 30 June 2027']);
    expect(await errorOf(INS, [2027, 3, 10, '  '])).toMatch(/check/);
    expect(await errorOf(INS, [2026, 4, 10, 'Registry'])).toMatch(/check/);
    expect(await errorOf(INS, [2027, 5, 10, 'Registry'])).toMatch(/check/);
    expect(await errorOf(INS, [2027, 2, 90, 'Registry again'])).toMatch(/unique|duplicate/i);
  });

  it('are private to the organization and need an editor', async () => {
    await h.signIn(editorB);
    expect((await h.db.query(`SELECT 1 FROM cbam_holding_checks`)).rows).toHaveLength(0);
    await h.signIn(viewerA);
    expect(await errorOf(INS, [2027, 1, 10, 'Registry'])).toMatch(/row-level security/);
  });
});

it('describes the certificates on the capability map', async () => {
  await h.asServiceRole();
  const r = await h.db.query<{ d: string }>(`SELECT description AS d FROM regulatory_capabilities WHERE item_code = 'CBAM' AND capability_key = 'cbam_calculator'`);
  expect(r.rows[0].d).toMatch(/quarterly 50% holding check/);
});

it('can be applied twice', async () => {
  await h.asServiceRole();
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '054_cbam_certificates.sql'), 'utf8');
  await h.db.exec(sql);
  await h.db.exec(sql);
  await h.signIn(editorA);
  expect((await h.db.query(`SELECT 1 FROM cbam_certificate_transactions`)).rows.length).toBeGreaterThan(0);
  await h.signIn(viewerA);
  expect(await errorOf(BUY, ['purchase', '2027-03-01', 2026, 1, 75])).toMatch(/row-level security/);
});
