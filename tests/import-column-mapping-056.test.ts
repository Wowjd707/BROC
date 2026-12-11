/**
 * Migration 056 — the column matching is kept on the import batch, private to
 * its organization like the batch itself. Against the real migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootDatabase, type Harness } from './rls-harness';

let h: Harness;
let orgA: string, orgB: string, editorA: string, editorB: string;
const id = async (sql: string, p: unknown[] = []) => (await h.db.query<{ id: string }>(sql, p)).rows[0].id;

beforeAll(async () => {
  h = await bootDatabase();
  orgA = await id(`INSERT INTO organizations (name) VALUES ('A') RETURNING id`);
  orgB = await id(`INSERT INTO organizations (name) VALUES ('B') RETURNING id`);
  editorA = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@a.test','editor') RETURNING id`, [orgA]);
  editorB = await id(`INSERT INTO users (organization_id, email, role) VALUES ($1,'e@b.test','editor') RETURNING id`, [orgB]);
});
afterAll(async () => { await h.db.close(); });

describe('import_batches.column_mapping', () => {
  it('stores the mapping with the batch, and only its organization reads it', async () => {
    await h.signIn(editorA);
    const mapping = { columns: { site: 'facility_name' }, constants: {}, periodColumns: [], dateOrder: 'mdy', decimal: '.', suggestedBy: 'ai', description: ['Site ← "facility name"'] };
    const b = await id(`INSERT INTO import_batches (organization_id, family, column_mapping) VALUES ($1, 'emissions', $2) RETURNING id`, [orgA, mapping]);
    const r = await h.db.query<{ m: { suggestedBy: string } }>(`SELECT column_mapping AS m FROM import_batches WHERE id = $1`, [b]);
    expect(r.rows[0].m.suggestedBy).toBe('ai');
    await h.signIn(editorB);
    expect((await h.db.query(`SELECT 1 FROM import_batches WHERE id = $1`, [b])).rows).toHaveLength(0);
  });

  it('is empty for a template file', async () => {
    await h.signIn(editorA);
    const b = await id(`INSERT INTO import_batches (organization_id, family) VALUES ($1, 'water') RETURNING id`, [orgA]);
    expect((await h.db.query<{ m: unknown }>(`SELECT column_mapping AS m FROM import_batches WHERE id = $1`, [b])).rows[0].m).toBeNull();
  });

  it('can be applied twice', async () => {
    await h.asServiceRole();
    const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '056_import_column_mapping.sql'), 'utf8');
    await h.db.exec(sql);
    await h.db.exec(sql);
    expect((await h.db.query(`SELECT 1 FROM import_batches WHERE column_mapping IS NOT NULL`)).rows).toHaveLength(1);
  });
});
