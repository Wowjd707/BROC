/**
 * Migration 061 — a row may only point at its own organization's rows, on
 * the older tables too. Against the real migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, editorA: string, siteA: string, siteB: string, supplierB: string, surveyA: string, buB: string;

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
  siteA = await id(`INSERT INTO sites (organization_id, name) VALUES ($1,'A1') RETURNING id`, [orgA]);
  siteB = await id(`INSERT INTO sites (organization_id, name) VALUES ($1,'B1') RETURNING id`, [orgB]);
  supplierB = await id(`INSERT INTO suppliers (organization_id, name) VALUES ($1,'B supplier') RETURNING id`, [orgB]);
  buB = await id(`INSERT INTO business_units (organization_id, name) VALUES ($1,'B unit') RETURNING id`, [orgB]);
  surveyA = await id(`INSERT INTO supplier_surveys (organization_id, title, regulation_type) VALUES ($1,'A survey','general_carbon') RETURNING id`, [orgA]);
});
afterAll(async () => { await h.db.close(); });

describe('references stay inside the organization', () => {
  it('a project can name its own site, or none, but not another organization\'s', async () => {
    await h.signIn(editorA);
    await id(`INSERT INTO projects (name, category, site_id) VALUES ('Own', 'energy_efficiency', $1) RETURNING id`, [siteA]);
    const p = await id(`INSERT INTO projects (name, category) VALUES ('None', 'energy_efficiency') RETURNING id`);
    expect(await errorOf(`INSERT INTO projects (name, category, site_id) VALUES ('Other', 'energy_efficiency', $1)`, [siteB]))
      .toMatch(/row-level security/);
    expect(await errorOf(`UPDATE projects SET site_id = $2 WHERE id = $1`, [p, siteB])).toMatch(/row-level security/);
  });

  it('a site cannot join another organization\'s business unit', async () => {
    await h.signIn(editorA);
    expect(await errorOf(`UPDATE sites SET business_unit_id = $2 WHERE id = $1`, [siteA, buB])).toMatch(/row-level security/);
  });

  it('a survey invitation cannot name another organization\'s supplier', async () => {
    await h.signIn(editorA);
    expect(await errorOf(
      `INSERT INTO supplier_survey_invitations (survey_id, supplier_id, email) VALUES ($1, $2, 'x@b.test')`, [surveyA, supplierB],
    )).toMatch(/row-level security/);
  });

  it('covers every reference the review listed', async () => {
    await h.asServiceRole();
    const { rows } = await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_policies WHERE policyname LIKE '%\\_own\\_org\\_insert' OR policyname LIKE '%\\_own\\_org\\_update'`,
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(36);
  });
});
