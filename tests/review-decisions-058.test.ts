/**
 * Migration 058 — decisions on data review findings. Append-only, scoped to
 * the organization, editors and admins only, a reason on every dismissal,
 * and the state has to follow: dismiss an open finding, reopen a dismissed
 * one. Against the real migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, adminA: string, editorA: string, viewerA: string, editorB: string;

async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
async function errorOf(sql: string, p: unknown[] = []): Promise<string | null> {
  try { await h.db.query(sql, p); return null; } catch (e) { return (e as Error).message; }
}
const DECIDE = `INSERT INTO data_review_decisions (finding_id, action, reason, finding_kind, finding_headline, finding_period)
  VALUES ($1, $2, $3, 'reporting_gap', '1 month missing for Electricity (Scope 2)', '2026-10') RETURNING id`;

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

describe('data review decisions', () => {
  it('an editor dismisses a finding with a reason; who is taken from the session', async () => {
    await h.signIn(editorA);
    const d = await id(
      `INSERT INTO data_review_decisions (finding_id, action, reason, finding_kind, finding_headline, created_by, created_at)
       VALUES ('gap:1', 'dismiss', 'Meter retired in October', 'reporting_gap', 'Gap', $1, '2001-01-01') RETURNING id`,
      [adminA],
    );
    const row = (await h.db.query<{ o: string; by: string; at: Date }>(
      `SELECT organization_id AS o, created_by AS by, created_at AS at FROM data_review_decisions WHERE id = $1`, [d],
    )).rows[0];
    expect(row.o).toBe(orgA);
    expect(row.by).toBe(editorA);
    expect(new Date(row.at).getFullYear()).toBeGreaterThan(2001);
  });

  it('refuses a dismissal without a real reason', async () => {
    await h.signIn(editorA);
    expect(await errorOf(DECIDE, ['gap:2', 'dismiss', null])).toMatch(/dismiss_reason/);
    expect(await errorOf(DECIDE, ['gap:2', 'dismiss', '  ok  '])).toMatch(/dismiss_reason/);
  });

  it('follows the state: no second dismissal, no reopening what is open', async () => {
    await h.signIn(editorA);
    await h.db.query(DECIDE, ['gap:3', 'dismiss', 'New line commissioned']);
    expect(await errorOf(DECIDE, ['gap:3', 'dismiss', 'Again, twice'])).toMatch(/already dismissed/);
    await h.db.query(DECIDE, ['gap:3', 'reopen', null]);
    expect(await errorOf(DECIDE, ['gap:3', 'reopen', null])).toMatch(/Only a dismissed finding/);
    expect(await errorOf(DECIDE, ['gap:never', 'reopen', null])).toMatch(/Only a dismissed finding/);
    await h.db.query(DECIDE, ['gap:3', 'dismiss', 'Confirmed with the plant']);
    const rows = await h.db.query<{ action: string }>(
      `SELECT action FROM data_review_decisions WHERE finding_id = 'gap:3' ORDER BY seq`,
    );
    expect(rows.rows.map((r) => r.action)).toEqual(['dismiss', 'reopen', 'dismiss']);
  });

  it('viewers read but cannot decide', async () => {
    await h.signIn(viewerA);
    expect((await h.db.query(`SELECT 1 FROM data_review_decisions`)).rows.length).toBeGreaterThan(0);
    expect(await errorOf(DECIDE, ['gap:4', 'dismiss', 'Viewer tries'])).toMatch(/row-level security/);
  });

  it('is append-only, even for an admin', async () => {
    await h.signIn(adminA);
    const before = (await h.db.query(`SELECT id, reason, action FROM data_review_decisions ORDER BY seq`)).rows;
    // Refused outright on Supabase (privilege revoked); with no policy, RLS
    // would match no row anyway. Either way nothing changes.
    await errorOf(`UPDATE data_review_decisions SET reason = 'rewritten'`);
    await errorOf(`DELETE FROM data_review_decisions`);
    const after = (await h.db.query(`SELECT id, reason, action FROM data_review_decisions ORDER BY seq`)).rows;
    expect(after).toEqual(before);
    expect(before.length).toBeGreaterThan(0);
  });

  it('another organization sees none of it and cannot write into it', async () => {
    await h.signIn(editorB);
    expect((await h.db.query(`SELECT 1 FROM data_review_decisions`)).rows).toHaveLength(0);
    expect(await errorOf(
      `INSERT INTO data_review_decisions (organization_id, finding_id, action, reason, finding_kind, finding_headline)
       VALUES ($1, 'gap:1', 'reopen', null, 'reporting_gap', 'Gap')`, [orgA],
    )).toMatch(/row-level security/);
    // The same finding id in B is B's own: A's dismissal does not reach it.
    await h.db.query(DECIDE, ['gap:1', 'dismiss', 'B has its own reasons']);
  });

  it('refuses a malformed period and is audited', async () => {
    await h.signIn(editorA);
    expect(await errorOf(
      `INSERT INTO data_review_decisions (finding_id, action, reason, finding_kind, finding_headline, finding_period)
       VALUES ('gap:5', 'dismiss', 'A reason here', 'reporting_gap', 'Gap', 'Oct 2026')`,
    )).toMatch(/check/);
    await h.asServiceRole();
    const n = await h.db.query(`SELECT 1 FROM audit_log WHERE table_name = 'data_review_decisions'`);
    expect(n.rows.length).toBeGreaterThan(0);
  });
});
