/** Migration 062 — the daily AI allowance is counted per organization, by the function only. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, userA: string, userB: string;
async function id(sql: string, p: unknown[] = []): Promise<string> {
  return (await h.db.query<{ id: string }>(sql, p)).rows[0].id;
}
async function claim(limit: number): Promise<boolean> {
  return (await h.db.query<{ ok: boolean }>(`SELECT claim_ai_call($1) AS ok`, [limit])).rows[0].ok;
}

beforeAll(async () => {
  h = await bootDatabase();
  orgA = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  orgB = await id(`INSERT INTO organizations (name) VALUES ('B') RETURNING id`);
  userA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'a@a.test','editor') RETURNING id`, [orgA]);
  userB = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'b@b.test','viewer') RETURNING id`, [orgB]);
});
afterAll(async () => { await h.db.close(); });

describe('AI daily allowance', () => {
  it('allows up to the limit, then refuses, per organization', async () => {
    await h.signIn(userA);
    expect([await claim(2), await claim(2), await claim(2)]).toEqual([true, true, false]);
    await h.signIn(userB);
    expect(await claim(2)).toBe(true);
    const { rows } = await h.db.query<{ calls: number }>(`SELECT calls FROM ai_usage`);
    expect(rows.map((r) => r.calls)).toEqual([1]);
  });

  it('cannot be reset or raised from a session', async () => {
    await h.signIn(userA);
    try { await h.db.query(`UPDATE ai_usage SET calls = 0`); } catch { /* refused outright on Supabase */ }
    try { await h.db.query(`DELETE FROM ai_usage`); } catch { /* likewise */ }
    expect(await claim(2)).toBe(false);
  });

  it('refuses a deactivated user and a nonsense limit', async () => {
    await h.signIn(userA);
    expect(await claim(0)).toBe(false);
    await h.asServiceRole();
    await h.db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
    await h.db.query(`UPDATE users SET is_active = false WHERE id = $1`, [userB]);
    await h.signIn(userB);
    expect(await claim(100)).toBe(false);
  });
});
