/**
 * Migration 051 — closing a reporting year, and correction fields.
 *
 * Runs the real migrations in PGlite: who may close and reopen, what the lock
 * refuses (including moving an entry across the edge of a closed year), the
 * reporting-year boundaries for a non-January year, the snapshot, the
 * once-only figures, and that nobody can write the history by hand.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, adminA: string, editorA: string, viewerA: string, adminB: string;
let siteA: string, siteB: string;
let em2025: string, em2026: string, ehs2025: string, s3_2025: string, mv2025: string;

async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
/** The server, which since migration 052 is the only writer of entries: the service role, no signed-in user. */
async function asServer() {
  await h.asServiceRole();
  await h.db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
}
async function errorOf(sql: string, p: unknown[] = []): Promise<string | null> {
  try { await h.db.query(sql, p); return null; } catch (e) { return (e as Error).message; }
}

const EMISSION = `INSERT INTO emission_entries (organization_id, site_id, entry_date, scope, source_type, quantity, unit,
  quantity_normalized, unit_normalized, co2e_kg, emission_factor_used, emission_factor_source)
  VALUES ($1, $2, $3, 'scope2', 'electricity', 1000, 'kWh', 1000, 'kWh', 400, 0.4, 'test') RETURNING id`;
const EHS = `INSERT INTO ehs_entries (organization_id, site_id, entry_date, metric_type, source_type, quantity, unit,
  quantity_normalized, unit_normalized) VALUES ($1, $2, $3, 'water', 'municipal', 10, 'gal', 10, 'gal') RETURNING id`;
const SCOPE3 = `INSERT INTO scope3_entries (organization_id, category_number, entry_date, calculation_method, activity_value,
  activity_unit, factor_value, factor_unit, factor_source, co2e_kg) VALUES ($1, 6, $2, 'distance_based', 100, 'km', 0.2, 'kg/km', 'test', 20) RETURNING id`;
const METRIC = `INSERT INTO business_metric_values (organization_id, metric_key, reporting_year, value) VALUES ($1, 'revenue', $2, 1000000) RETURNING id`;

beforeAll(async () => {
  h = await bootDatabase();
  orgA = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  // B's reporting year starts in April: its 2025 year runs 1 April 2025 to 31 March 2026.
  orgB = await id(`INSERT INTO organizations (name, reporting_year_start) VALUES ('B', 4) RETURNING id`);
  adminA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'a@a.test','admin') RETURNING id`, [orgA]);
  editorA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@a.test','editor') RETURNING id`, [orgA]);
  viewerA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'v@a.test','viewer') RETURNING id`, [orgA]);
  adminB = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'a@b.test','admin') RETURNING id`, [orgB]);
  await h.asServiceRole();
  siteA = await id(`INSERT INTO sites (organization_id, name) VALUES ($1, 'Plant A') RETURNING id`, [orgA]);
  siteB = await id(`INSERT INTO sites (organization_id, name) VALUES ($1, 'Plant B') RETURNING id`, [orgB]);

  await asServer();
  em2025 = await id(EMISSION, [orgA, siteA, '2025-06-30']);
  em2026 = await id(EMISSION, [orgA, siteA, '2026-01-15']);
  ehs2025 = await id(EHS, [orgA, siteA, '2025-03-01']);
  s3_2025 = await id(SCOPE3, [orgA, '2025-12-31']);
  await h.asServiceRole();
  const hasRevenue = (await h.db.query(`SELECT 1 FROM business_metrics WHERE metric_key = 'revenue' LIMIT 1`)).rows.length > 0;
  if (!hasRevenue) {
    await h.db.query(`INSERT INTO business_metrics (organization_id, metric_key, label, unit, category, aggregation)
                      VALUES ($1, 'revenue', 'Revenue', 'USD', 'financial', 'sum')`, [orgA]);
  }
  mv2025 = await id(METRIC, [orgA, 2025]);
});
afterAll(async () => { await h.db.close(); });

describe('closing a year', () => {
  it('is an admin\'s act alone', async () => {
    await h.signIn(editorA);
    expect(await errorOf(`SELECT close_reporting_year(2025, 'Q4 numbers final')`)).toMatch(/Only an admin/);
    await h.signIn(viewerA);
    expect(await errorOf(`SELECT close_reporting_year(2025, NULL)`)).toMatch(/Only an admin/);
  });

  it('snapshots every entry of the year, and only that year', async () => {
    await h.signIn(adminA);
    const ev = await id(`SELECT close_reporting_year(2025, 'Assured figures') AS id`);
    const r = await h.db.query<{ entries: Record<string, { id: string }[]>; entry_count: number; created_by: string; note: string }>(
      `SELECT entries, entry_count, created_by, note FROM reporting_period_events WHERE id = $1`, [ev]);
    const e = r.rows[0];
    expect(e.entries.emission.map((x) => x.id)).toEqual([em2025]);
    expect(e.entries.ehs.map((x) => x.id)).toEqual([ehs2025]);
    expect(e.entries.scope3.map((x) => x.id)).toEqual([s3_2025]);
    expect(e.entries.metric.map((x) => x.id)).toEqual([mv2025]);
    expect(e.entry_count).toBe(4);
    expect(e.created_by).toBe(adminA);
    expect(e.note).toBe('Assured figures');
  });

  it('cannot close a closed year again', async () => {
    await h.signIn(adminA);
    expect(await errorOf(`SELECT close_reporting_year(2025, NULL)`)).toMatch(/already closed/);
  });
});

describe('the lock on a closed year', () => {
  it('refuses new, changed and deleted entries in it, for every entry table', async () => {
    await asServer();
    expect(await errorOf(EMISSION, [orgA, siteA, '2025-11-01'])).toMatch(/2025 reporting year is closed/);
    expect(await errorOf(`UPDATE emission_entries SET quantity = 2 WHERE id = $1`, [em2025])).toMatch(/closed/);
    expect(await errorOf(`UPDATE emission_entries SET deleted_at = now() WHERE id = $1`, [em2025])).toMatch(/closed/);
    expect(await errorOf(EHS, [orgA, siteA, '2025-01-01'])).toMatch(/closed/);
    expect(await errorOf(`UPDATE ehs_entries SET quantity = 2 WHERE id = $1`, [ehs2025])).toMatch(/closed/);
    expect(await errorOf(SCOPE3, [orgA, '2025-07-01'])).toMatch(/closed/);
    expect(await errorOf(`UPDATE scope3_entries SET activity_value = 2 WHERE id = $1`, [s3_2025])).toMatch(/closed/);
    expect(await errorOf(METRIC, [orgA, 2025])).toMatch(/closed/);
    expect(await errorOf(`UPDATE business_metric_values SET value = 1 WHERE id = $1`, [mv2025])).toMatch(/closed/);
  });

  it('refuses moving an entry into or out of the closed year', async () => {
    await asServer();
    expect(await errorOf(`UPDATE emission_entries SET entry_date = '2026-02-01' WHERE id = $1`, [em2025])).toMatch(/closed/);
    expect(await errorOf(`UPDATE emission_entries SET entry_date = '2025-12-31' WHERE id = $1`, [em2026])).toMatch(/closed/);
  });

  it('leaves other years and other organizations alone', async () => {
    await asServer();
    expect(await errorOf(`UPDATE emission_entries SET quantity = 5 WHERE id = $1`, [em2026])).toBeNull();
    expect(await errorOf(EMISSION, [orgA, siteA, '2026-03-01'])).toBeNull();
    await asServer();
    expect(await errorOf(EMISSION, [orgB, siteB, '2025-06-30'])).toBeNull();
  });

  it('follows a reporting year that does not start in January', async () => {
    await h.signIn(adminB);
    await h.db.query(`SELECT close_reporting_year(2025, NULL)`);
    await asServer();
    expect(await errorOf(EMISSION, [orgB, siteB, '2025-04-01'])).toMatch(/closed/);
    expect(await errorOf(EMISSION, [orgB, siteB, '2026-03-31'])).toMatch(/closed/);
    expect(await errorOf(EMISSION, [orgB, siteB, '2025-03-31'])).toBeNull();
    expect(await errorOf(EMISSION, [orgB, siteB, '2026-04-01'])).toBeNull();
  });

  it('refuses moving the start of the reporting year while a year is closed', async () => {
    await h.signIn(adminA);
    expect(await errorOf(`UPDATE organizations SET reporting_year_start = 7 WHERE id = $1`, [orgA])).toMatch(/cannot change while a reporting year is closed/);
    expect(await errorOf(`UPDATE organizations SET name = 'A renamed' WHERE id = $1`, [orgA])).toBeNull();
  });
});

describe('reopening', () => {
  it('needs an admin and a reason', async () => {
    await h.signIn(editorA);
    expect(await errorOf(`SELECT reopen_reporting_year(2025, 'Restating Scope 2 after a utility rebill')`)).toMatch(/Only an admin/);
    await h.signIn(adminA);
    expect(await errorOf(`SELECT reopen_reporting_year(2025, 'fix')`)).toMatch(/Say why/);
    expect(await errorOf(`SELECT reopen_reporting_year(2024, 'Restating Scope 2 after a utility rebill')`)).toMatch(/not closed/);
  });

  it('unlocks the year and keeps both events', async () => {
    await h.signIn(adminA);
    await h.db.query(`SELECT reopen_reporting_year(2025, 'Restating Scope 2 after a utility rebill')`);
    await asServer();
    expect(await errorOf(`UPDATE emission_entries SET quantity = 1200, corrected_at = now(), corrected_by = $2,
      correction_reason = 'Rebilled by the utility' WHERE id = $1`, [em2025, editorA])).toBeNull();
    const ev = await h.db.query<{ action: string; note: string }>(
      `SELECT action, note FROM reporting_period_events WHERE organization_id = $1 AND year = 2025 ORDER BY seq`, [orgA]);
    expect(ev.rows.map((x) => x.action)).toEqual(['close', 'reopen']);
    expect(ev.rows[1].note).toBe('Restating Scope 2 after a utility rebill');
    await h.signIn(adminA);
    expect(await errorOf(`UPDATE organizations SET reporting_year_start = 1 WHERE id = $1`, [orgA])).toBeNull();
  });

  it('a correction must carry its reason', async () => {
    await asServer();
    expect(await errorOf(`UPDATE emission_entries SET corrected_at = now(), correction_reason = '' WHERE id = $1`, [em2026])).toMatch(/correction_has_reason/);
  });
});

describe('the record', () => {
  it('records a close\'s figures once, by an admin of that organization', async () => {
    await h.signIn(adminA);
    const ev = await id(`SELECT close_reporting_year(2025, 'Second close') AS id`);
    await h.signIn(editorA);
    expect(await errorOf(`SELECT record_close_figures($1, '{"scope1Kg": 1}'::jsonb)`, [ev])).toMatch(/Only an admin/);
    await h.signIn(adminB);
    expect(await errorOf(`SELECT record_close_figures($1, '{"scope1Kg": 1}'::jsonb)`, [ev])).toMatch(/not yours/);
    await h.signIn(adminA);
    expect(await errorOf(`SELECT record_close_figures($1, '{"scope1Kg": 1}'::jsonb)`, [ev])).toBeNull();
    expect(await errorOf(`SELECT record_close_figures($1, '{"scope1Kg": 2}'::jsonb)`, [ev])).toMatch(/already has its figures/);
    const snap = await h.db.query<{ entries: { emission: { quantity: number }[] } }>(`SELECT entries FROM reporting_period_events WHERE id = $1`, [ev]);
    expect(Number(snap.rows[0].entries.emission[0].quantity)).toBe(1200);
  });

  it('cannot be written, changed or deleted by hand, even by an admin', async () => {
    await h.signIn(adminA);
    expect(await errorOf(`INSERT INTO reporting_period_events (organization_id, year, action) VALUES ($1, 2024, 'reopen')`, [orgA])).not.toBeNull();
    // Refused outright, or matching no row: either way nothing changes.
    await errorOf(`UPDATE reporting_period_events SET note = 'x' WHERE organization_id = $1`, [orgA]);
    await errorOf(`DELETE FROM reporting_period_events WHERE organization_id = $1`, [orgA]);
    await h.asServiceRole();
    const left = await h.db.query<{ note: string | null }>(`SELECT note FROM reporting_period_events WHERE organization_id = $1 ORDER BY seq`, [orgA]);
    expect(left.rows.map((r) => r.note)).toEqual(['Assured figures', 'Restating Scope 2 after a utility rebill', 'Second close']);
    await h.signIn(adminA);
    // EXECUTE on the internal functions is revoked (the harness re-grants
    // everything, so that part is not testable here); the one that returns
    // entry data also checks the organization itself.
    expect(await errorOf(`SELECT reporting_year_snapshot($1, 2025)`, [orgB])).toMatch(/Not your organization/);
  });

  it('is visible within the organization only', async () => {
    await h.signIn(viewerA);
    expect((await h.db.query(`SELECT 1 FROM reporting_period_events`)).rows.length).toBe(3);
    await h.signIn(adminB);
    expect((await h.db.query(`SELECT organization_id FROM reporting_period_events`)).rows.every(
      (r) => (r as { organization_id: string }).organization_id === orgB)).toBe(true);
  });

  it('does not stand in the way of deleting the organization', async () => {
    await h.asServiceRole();
    expect(await errorOf(`DELETE FROM organizations WHERE id = $1`, [orgB])).toBeNull();
  });

  it('can be applied twice', async () => {
    await h.asServiceRole();
    const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '051_corrections_and_year_close.sql'), 'utf8');
    await h.db.exec(sql);
    await h.db.exec(sql);
    await asServer();
    expect(await errorOf(EMISSION, [orgA, siteA, '2025-11-01'])).toMatch(/closed/);
  });
});
