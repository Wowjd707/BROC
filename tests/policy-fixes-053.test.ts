/**
 * Migration 053 — the cross-organization CBAM factor write, and business
 * metric values that could not be deleted, and the import commit claim.
 * Against the real migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, editorA: string, viewerA: string, supplierA: string, supplierB: string;
let factorA: string, metricA: string;

async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
async function errorOf(sql: string, p: unknown[] = []): Promise<string | null> {
  try { await h.db.query(sql, p); return null; } catch (e) { return (e as Error).message; }
}

beforeAll(async () => {
  h = await bootDatabase();
  orgA = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  orgB = await id(`INSERT INTO organizations (name) VALUES ('B') RETURNING id`);
  editorA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@a.test','editor') RETURNING id`, [orgA]);
  viewerA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'v@a.test','viewer') RETURNING id`, [orgA]);
  await h.asServiceRole();
  supplierA = await id(`INSERT INTO suppliers (organization_id, name) VALUES ($1, 'Mill A') RETURNING id`, [orgA]);
  supplierB = await id(`INSERT INTO suppliers (organization_id, name) VALUES ($1, 'Mill B') RETURNING id`, [orgB]);
  await h.signIn(editorA);
  factorA = await id(`INSERT INTO cbam_supplier_factors (organization_id, supplier_id, supplier_name, cn_code, commodity_name, emission_factor)
    VALUES ($1, $2, 'Mill A', '72081000', 'Hot-rolled coil', 1.9) RETURNING id`, [orgA, supplierA]);
  await h.asServiceRole();
  const hasRevenue = (await h.db.query(`SELECT 1 FROM business_metrics WHERE metric_key = 'revenue' LIMIT 1`)).rows.length > 0;
  if (!hasRevenue) {
    await h.db.query(`INSERT INTO business_metrics (organization_id, metric_key, label, unit, category, aggregation)
                      VALUES ($1, 'revenue', 'Revenue', 'USD', 'financial', 'sum')`, [orgA]);
  }
  await h.signIn(editorA);
  metricA = await id(`INSERT INTO business_metric_values (organization_id, metric_key, reporting_year, value) VALUES ($1, 'revenue', 2026, 1000000) RETURNING id`, [orgA]);
});
afterAll(async () => { await h.db.close(); });

describe('CBAM supplier factors', () => {
  it('cannot be moved into another organization', async () => {
    await h.signIn(editorA);
    expect(await errorOf(`UPDATE cbam_supplier_factors SET organization_id = $2 WHERE id = $1`, [factorA, orgB])).toMatch(/row-level security/);
    await h.asServiceRole();
    expect((await h.db.query<{ o: string }>(`SELECT organization_id AS o FROM cbam_supplier_factors WHERE id = $1`, [factorA])).rows[0].o).toBe(orgA);
  });

  it('cannot name another organization\'s supplier', async () => {
    await h.signIn(editorA);
    expect(await errorOf(`UPDATE cbam_supplier_factors SET supplier_id = $2 WHERE id = $1`, [factorA, supplierB])).toMatch(/row-level security/);
    expect(await errorOf(`INSERT INTO cbam_supplier_factors (organization_id, supplier_id, supplier_name, cn_code, commodity_name, emission_factor)
      VALUES ($1, $2, 'Mill B', '72081000', 'Hot-rolled coil', 1.9)`, [orgA, supplierB])).toMatch(/row-level security/);
  });

  it('can still be edited normally, but not by a viewer', async () => {
    await h.signIn(editorA);
    expect(await errorOf(`UPDATE cbam_supplier_factors SET emission_factor = 2.1 WHERE id = $1`, [factorA])).toBeNull();
    await h.signIn(viewerA);
    await errorOf(`UPDATE cbam_supplier_factors SET emission_factor = 9 WHERE id = $1`, [factorA]);
    await h.asServiceRole();
    expect(Number((await h.db.query<{ f: string }>(`SELECT emission_factor AS f FROM cbam_supplier_factors WHERE id = $1`, [factorA])).rows[0].f)).toBe(2.1);
  });
});

describe('business metric values', () => {
  it('can be deleted by an editor, once, and stays deleted', async () => {
    await h.signIn(viewerA);
    expect(await errorOf(`SELECT delete_business_metric_value($1)`, [metricA])).toMatch(/Only an admin or editor/);
    await h.signIn(editorA);
    expect(await errorOf(`SELECT delete_business_metric_value($1)`, [metricA])).toBeNull();
    expect(await errorOf(`SELECT delete_business_metric_value($1)`, [metricA])).toMatch(/already been deleted/);
    await errorOf(`UPDATE business_metric_values SET deleted_at = NULL WHERE id = $1`, [metricA]);
    await h.asServiceRole();
    expect((await h.db.query<{ d: string | null }>(`SELECT deleted_at AS d FROM business_metric_values WHERE id = $1`, [metricA])).rows[0].d).not.toBeNull();
    const a = await h.db.query<{ user_id: string }>(`SELECT user_id FROM audit_log WHERE record_id = $1 AND action = 'update'`, [metricA]);
    expect(a.rows[0].user_id).toBe(editorA);
  });

  it('cannot be deleted in another organization', async () => {
    await h.asServiceRole();
    const b = await id(`INSERT INTO business_metric_values (organization_id, metric_key, reporting_year, value) VALUES ($1, 'revenue', 2026, 7) RETURNING id`, [orgB]);
    await h.signIn(editorA);
    expect(await errorOf(`SELECT delete_business_metric_value($1)`, [b])).toMatch(/does not exist/);
  });

  it('respects a closed reporting year', async () => {
    await h.asServiceRole();
    const adminA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'a@a.test','admin') RETURNING id`, [orgA]);
    await h.signIn(editorA);
    const m = await id(`INSERT INTO business_metric_values (organization_id, metric_key, reporting_year, value) VALUES ($1, 'revenue', 2024, 9) RETURNING id`, [orgA]);
    await h.signIn(adminA);
    await h.db.query(`SELECT close_reporting_year(2024, NULL)`);
    expect(await errorOf(`SELECT delete_business_metric_value($1)`, [m])).toMatch(/2024 reporting year is closed/);
  });

  it('cannot be moved into another organization', async () => {
    await h.signIn(editorA);
    const m = await id(`INSERT INTO business_metric_values (organization_id, metric_key, reporting_year, value) VALUES ($1, 'revenue', 2025, 5) RETURNING id`, [orgA]);
    expect(await errorOf(`UPDATE business_metric_values SET organization_id = $2 WHERE id = $1`, [m, orgB])).toMatch(/row-level security/);
  });
});

describe('Import commit claim', () => {
  // The same conditional update commitBatch() makes. Only the first wins; a
  // second commit started straight after is refused, so rows are written once.
  const claim = `UPDATE import_batches SET commit_started_at = now()
                  WHERE id = $1 AND status = 'draft'
                    AND (commit_started_at IS NULL OR commit_started_at < now() - interval '10 minutes')
                  RETURNING id`;

  it('lets exactly one commit claim a batch, and a stale claim be taken over', async () => {
    await h.signIn(editorA);
    const b = await id(`INSERT INTO import_batches (organization_id, family) VALUES ($1, 'emissions') RETURNING id`, [orgA]);
    expect((await h.db.query(claim, [b])).rows).toHaveLength(1);
    expect((await h.db.query(claim, [b])).rows).toHaveLength(0);
    await h.db.query(`UPDATE import_batches SET commit_started_at = now() - interval '11 minutes' WHERE id = $1`, [b]);
    expect((await h.db.query(claim, [b])).rows).toHaveLength(1);
  });
});

it('can be applied twice', async () => {
  await h.asServiceRole();
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '053_policy_fixes_from_review.sql'), 'utf8');
  await h.db.exec(sql);
  await h.db.exec(sql);
  await h.signIn(editorA);
  expect(await errorOf(`UPDATE cbam_supplier_factors SET organization_id = $2 WHERE id = $1`, [factorA, orgB])).toMatch(/row-level security/);
});
