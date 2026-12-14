/**
 * Migration 059 — site data contacts and monthly data requests. Against the
 * real migrations: the organization's own sites only, one live request per
 * site and month, accepted and cancelled requests frozen, who accepted taken
 * from the session.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, editorA: string, viewerA: string, editorB: string, siteA: string, siteA2: string, siteB: string;

async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
/** The link's writes: the service role, with no session. */
async function asLink() {
  await h.asServiceRole();
  await h.db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
}
async function errorOf(sql: string, p: unknown[] = []): Promise<string | null> {
  try { await h.db.query(sql, p); return null; } catch (e) { return (e as Error).message; }
}
const LINES = JSON.stringify([{ key: 'scope2:electricity', label: 'Electricity (Scope 2)', unit: 'kWh' }]);
const REQUEST = `INSERT INTO site_data_requests (site_id, period, contact_email, lines) VALUES ($1, $2, 'plant@a.test', $3::jsonb) RETURNING id`;

beforeAll(async () => {
  h = await bootDatabase();
  orgA = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  orgB = await id(`INSERT INTO organizations (name) VALUES ('B') RETURNING id`);
  editorA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@a.test','editor') RETURNING id`, [orgA]);
  viewerA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'v@a.test','viewer') RETURNING id`, [orgA]);
  editorB = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@b.test','editor') RETURNING id`, [orgB]);
  siteA = await id(`INSERT INTO sites (organization_id, name) VALUES ($1,'Plant A') RETURNING id`, [orgA]);
  siteA2 = await id(`INSERT INTO sites (organization_id, name) VALUES ($1,'Plant A2') RETURNING id`, [orgA]);
  siteB = await id(`INSERT INTO sites (organization_id, name) VALUES ($1,'Plant B') RETURNING id`, [orgB]);
});
afterAll(async () => { await h.db.close(); });

describe('site data contacts', () => {
  it('an editor sets a contact; an address that is not one is refused', async () => {
    await h.signIn(editorA);
    await h.db.query(`UPDATE sites SET data_contact_name = 'Jo', data_contact_email = 'jo@plant.test' WHERE id = $1`, [siteA]);
    expect(await errorOf(`UPDATE sites SET data_contact_email = 'Jo Smith' WHERE id = $1`, [siteA])).toMatch(/data_contact_email_shape/);
  });
});

describe('site data requests', () => {
  let req: string;

  it('an editor makes a request for one of the organization\'s sites', async () => {
    await h.signIn(editorA);
    req = await id(REQUEST, [siteA, '2026-11', LINES]);
    const row = (await h.db.query<{ o: string; status: string; token: string; by: string }>(
      `SELECT organization_id AS o, status, token, created_by AS by FROM site_data_requests WHERE id = $1`, [req],
    )).rows[0];
    expect(row.o).toBe(orgA);
    expect(row.status).toBe('pending');
    expect(row.token).toMatch(/^[0-9a-f]{64}$/);
    expect(row.by).toBe(editorA);
  });

  it('refuses another organization\'s site, bad periods and empty line lists', async () => {
    await h.signIn(editorA);
    expect(await errorOf(REQUEST, [siteB, '2026-11', LINES])).toMatch(/row-level security/);
    expect(await errorOf(REQUEST, [siteA2, '2026-13', LINES])).toMatch(/check/);
    expect(await errorOf(REQUEST, [siteA2, '2026-11', '[]'])).toMatch(/check/);
  });

  it('allows one live request per site and month, and a new one after cancelling', async () => {
    await h.signIn(editorA);
    expect(await errorOf(REQUEST, [siteA, '2026-11', LINES])).toMatch(/uq_site_data_requests_live/);
    const other = await id(REQUEST, [siteA2, '2026-11', LINES]);
    await h.db.query(`UPDATE site_data_requests SET status = 'cancelled' WHERE id = $1`, [other]);
    await id(REQUEST, [siteA2, '2026-11', LINES]);
    expect(await errorOf(`UPDATE site_data_requests SET status = 'sent' WHERE id = $1`, [other])).toMatch(/cancelled/);
  });

  it('viewers read requests but cannot make or change one; other organizations see none', async () => {
    await h.signIn(viewerA);
    expect((await h.db.query(`SELECT 1 FROM site_data_requests`)).rows.length).toBeGreaterThan(0);
    expect(await errorOf(REQUEST, [siteA2, '2026-10', LINES])).toMatch(/row-level security/);
    await h.db.query(`UPDATE site_data_requests SET status = 'sent' WHERE id = $1`, [req]);
    await h.signIn(editorB);
    expect((await h.db.query(`SELECT 1 FROM site_data_requests`)).rows).toHaveLength(0);
    await h.db.query(`UPDATE site_data_requests SET status = 'sent' WHERE id = $1`, [req]);
    await h.asServiceRole();
    expect((await h.db.query<{ status: string }>(`SELECT status FROM site_data_requests WHERE id = $1`, [req])).rows[0].status).toBe('pending');
  });

  it('only the link writes the submission', async () => {
    await h.signIn(editorA);
    expect(await errorOf(
      `UPDATE site_data_requests SET status = 'submitted', submitted_at = now(), submission = '{"values":[]}' WHERE id = $1`, [req],
    )).toMatch(/Only the site contact submits/);
    await asLink();
    await h.db.query(
      `UPDATE site_data_requests SET status = 'submitted', submitted_at = now(),
         submission = '{"values":[{"key":"scope2:electricity","quantity":1200,"unit":"kWh"}]}' WHERE id = $1`, [req],
    );
    // An editor's session cannot rewrite what the contact sent.
    await h.signIn(editorA);
    await h.db.query(`UPDATE site_data_requests SET submission = '{"values":[]}', due_date = '2026-12-20' WHERE id = $1`, [req]);
    const row = (await h.db.query<{ submission: { values: unknown[] }; due: Date }>(
      `SELECT submission, due_date AS due FROM site_data_requests WHERE id = $1`, [req],
    )).rows[0];
    expect(row.submission.values).toHaveLength(1);
    expect(row.due).not.toBeNull();
  });

  it('accepts in two steps: a claim stamped from the session, then the record; then it is frozen', async () => {
    await h.signIn(editorA);
    await h.db.query(`UPDATE site_data_requests SET status = 'accepted', period = '2020-01', accepted_by = $2 WHERE id = $1`, [req, viewerA]);
    let row = (await h.db.query<{ status: string; period: string; by: string; at: Date | null }>(
      `SELECT status, period, accepted_by AS by, accepted_at AS at FROM site_data_requests WHERE id = $1`, [req],
    )).rows[0];
    expect(row).toMatchObject({ status: 'accepted', period: '2026-11', by: editorA });
    expect(row.at).not.toBeNull();
    // A second claim finds nothing to claim.
    const second = await h.db.query(`UPDATE site_data_requests SET status = 'accepted' WHERE id = $1 AND status = 'submitted' RETURNING id`, [req]);
    expect(second.rows).toHaveLength(0);
    // Mid-acceptance, only recording or rolling back is allowed.
    expect(await errorOf(`UPDATE site_data_requests SET status = 'cancelled' WHERE id = $1`, [req])).toMatch(/in progress/);
    await h.db.query(`UPDATE site_data_requests SET status = 'submitted' WHERE id = $1`, [req]);
    row = (await h.db.query<{ status: string; period: string; by: string; at: Date | null }>(
      `SELECT status, period, accepted_by AS by, accepted_at AS at FROM site_data_requests WHERE id = $1`, [req],
    )).rows[0];
    expect(row).toMatchObject({ status: 'submitted', by: null, at: null });
    await h.db.query(`UPDATE site_data_requests SET status = 'accepted' WHERE id = $1`, [req]);
    await h.db.query(`UPDATE site_data_requests SET acceptance = '{"scope2:electricity":{"entryId":"x"}}' WHERE id = $1`, [req]);
    expect(await errorOf(`UPDATE site_data_requests SET due_date = '2026-12-31' WHERE id = $1`, [req])).toMatch(/accepted/);
  });

  it('refuses accepting what was never submitted', async () => {
    await h.signIn(editorA);
    const fresh = await id(REQUEST, [siteA2, '2026-09', LINES]);
    expect(await errorOf(`UPDATE site_data_requests SET status = 'accepted' WHERE id = $1`, [fresh])).toMatch(/Only a submitted|submitted_has_values/);
  });

  it('nobody deletes a request', async () => {
    await h.signIn(editorA);
    const before = (await h.db.query(`SELECT id FROM site_data_requests`)).rows.length;
    await errorOf(`DELETE FROM site_data_requests`);
    expect((await h.db.query(`SELECT id FROM site_data_requests`)).rows.length).toBe(before);
  });
});

describe('automatic reminders (migration 060)', () => {
  it('stores a schedule within the same bounds as supplier surveys', async () => {
    await h.signIn(editorA);
    const r = await id(
      `INSERT INTO site_data_requests (site_id, period, contact_email, lines, reminder_interval_days, reminder_max)
       VALUES ($1, '2026-08', 'plant@a.test', $2::jsonb, 7, 3) RETURNING id`, [siteA, LINES],
    );
    expect(await errorOf(`UPDATE site_data_requests SET reminder_interval_days = 0 WHERE id = $1`, [r])).toMatch(/reminder_interval/);
    expect(await errorOf(`UPDATE site_data_requests SET reminder_max = 21 WHERE id = $1`, [r])).toMatch(/reminder_max/);
    await h.db.query(`UPDATE site_data_requests SET reminder_interval_days = NULL WHERE id = $1`, [r]);
  });
});
