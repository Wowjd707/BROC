/**
 * supabase/install.sql — the one-paste install — builds the same database as
 * applying the migrations one by one, is up to date with them, passes
 * verify_install.sql, refuses to run twice, and leaves the ledger
 * deploy/migrate.sh reads.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { bootDatabase, type Harness } from './rls-harness';
import { buildInstallSql } from '../scripts/build-install-sql.mjs';

const root = path.resolve(__dirname, '..');
let fromFiles: Harness;
let fromInstall: Harness;

/** Everything that defines the schema, as sorted text, so two databases can be compared. */
async function catalog(h: Harness): Promise<Record<string, string[]>> {
  const q = async (sql: string) => (await h.db.query<{ x: string }>(sql)).rows.map((r) => r.x).sort();
  return {
    columns: await q(`SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') AS x
                      FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> 'schema_migrations'`),
    constraints: await q(`SELECT conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) AS x
                          FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid::regclass::text <> 'schema_migrations'`),
    indexes: await q(`SELECT indexdef AS x FROM pg_indexes WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`),
    policies: await q(`SELECT tablename || ' ' || policyname || ' ' || cmd || ' ' || permissive || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') AS x
                       FROM pg_policies WHERE schemaname IN ('public', 'storage')`),
    rls: await q(`SELECT relname || ' ' || relrowsecurity AS x FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> 'schema_migrations'`),
    functions: await q(`SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(array_to_string(p.proacl, ','), '') AS x
                        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'`),
    triggers: await q(`SELECT tgrelid::regclass::text || ' ' || tgname || ' ' || md5(pg_get_triggerdef(oid)) AS x FROM pg_trigger WHERE NOT tgisinternal`),
    views: await q(`SELECT viewname || ' ' || md5(definition) AS x FROM pg_views WHERE schemaname = 'public'`),
    buckets: await q(`SELECT id || ' ' || coalesce(file_size_limit::text, '') AS x FROM storage.buckets`),
  };
}

beforeAll(async () => {
  [fromFiles, fromInstall] = await Promise.all([bootDatabase(), bootDatabase({ fromInstallFile: true })]);
}, 120_000);
afterAll(async () => { await fromFiles.db.close(); await fromInstall.db.close(); });

describe('install.sql', () => {
  it('is up to date with the migrations (run `npm run build:install-sql` if this fails)', () => {
    const committed = fs.readFileSync(path.join(root, 'supabase', 'install.sql'), 'utf8').replace(/\r\n/g, '\n');
    expect(committed === buildInstallSql()).toBe(true);
  });

  it('builds the same schema as the migrations applied one by one', async () => {
    const [a, b] = await Promise.all([catalog(fromFiles), catalog(fromInstall)]);
    for (const k of Object.keys(a)) expect({ [k]: b[k] }).toEqual({ [k]: a[k] });
    expect(a.columns.length).toBeGreaterThan(500);
  });

  it('seeds the same reference data', async () => {
    const tables = ['scope1_emission_factors', 'scope2_emission_factors', 'scope3_categories', 'scope3_factors', 'regulatory_items', 'regulatory_updates',
      'regulatory_capabilities', 'regulatory_frameworks', 'regulatory_relationships', 'disclosure_frameworks', 'disclosure_requirements', 'sustainability_metrics'];
    for (const t of tables) {
      const count = async (h: Harness) => Number((await h.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n);
      const [x, y] = [await count(fromFiles), await count(fromInstall)];
      expect({ t, n: y }).toEqual({ t, n: x });
    }
  });

  it('passes every check in verify_install.sql', async () => {
    const sql = fs.readFileSync(path.join(root, 'supabase', 'verify_install.sql'), 'utf8');
    const res = await fromInstall.db.exec(sql);
    const rows = res[res.length - 1].rows as Array<Record<string, unknown>>;
    const failed = rows.filter((r) => Object.values(r).includes('FAIL'));
    expect(failed).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual(49);
  });

  it('records every migration with the checksum deploy/migrate.sh uses, so migrate.sh skips them all', async () => {
    const files = fs.readdirSync(path.join(root, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
    const rows = (await fromInstall.db.query<{ version: string; checksum: string }>(`SELECT version, checksum FROM schema_migrations ORDER BY version`)).rows;
    expect(rows.map((r) => r.version)).toEqual(files.map((f) => f.replace(/\.sql$/, '')));
    for (const f of files) {
      const sum = createHash('sha256').update(fs.readFileSync(path.join(root, 'supabase', 'migrations', f))).digest('hex').slice(0, 16);
      expect(rows.find((r) => r.version === f.replace(/\.sql$/, ''))?.checksum).toBe(sum);
    }
  });

  it('refuses to run on a database that already has BROC, and changes nothing', async () => {
    const sql = fs.readFileSync(path.join(root, 'supabase', 'install.sql'), 'utf8');
    const before = Number((await fromInstall.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM regulatory_items`)).rows[0].n);
    await expect(fromInstall.db.exec(sql)).rejects.toThrow(/already installed/);
    await fromInstall.db.exec('ROLLBACK').catch(() => {});
    const after = Number((await fromInstall.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM regulatory_items`)).rows[0].n);
    expect(after).toBe(before);
  });
});
