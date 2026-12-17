/**
 * Just enough of the supabase-js query builder, over the PGlite test
 * database, to run BROC's own server code against a real schema: the
 * worked example prices entries through lib/entries.ts exactly as the app
 * does, rather than through a copy of its arithmetic.
 *
 * Supported: from(t).select / insert / update, with eq, neq, in, is, gte,
 * lte, gt, lt, order, limit, range, single and maybeSingle. Embedded
 * resources in a select ("*, sites(name)") are dropped: the fake returns
 * the table's own columns only. Anything else throws, so a test never
 * passes by silently ignoring a filter.
 *
 * Each query runs as the role the client was made for: a signed-in user
 * (RLS applies) or the service role (RLS bypassed), as Supabase would.
 * Values come back as PostgREST sends them: NUMERIC as numbers, dates and
 * timestamps as strings.
 */
import type { Harness } from './rls-harness';

type Role = { kind: 'user'; userId: string } | { kind: 'service' };
type Result = { data: unknown; error: { message: string; code?: string } | null };

// numeric, date, timestamp, timestamptz
const PARSERS = {
  1700: (v: string) => Number(v),
  1082: (v: string) => v,
  1114: (v: string) => v,
  1184: (v: string) => v,
};

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw new Error(`postgrest-fake: unsupported identifier "${name}"`);
  return `"${name}"`;
};

/** Top-level comma split, dropping embedded resources such as sites(name). */
function columns(select: string | undefined): string {
  if (!select) return '*';
  const parts: string[] = [];
  let depth = 0; let cur = '';
  for (const ch of select) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  const own = parts.filter((p) => !p.includes('('));
  if (own.length === 0 || own.includes('*')) return '*';
  return own.map(ident).join(', ');
}

class Query implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' = 'select';
  private cols = '*';
  private returning: string | null = null;
  private payload: Record<string, unknown>[] = [];
  private where: string[] = [];
  private params: unknown[] = [];
  private orders: string[] = [];
  private limitN: number | null = null;
  private offsetN: number | null = null;
  private mode: 'many' | 'single' | 'maybe' = 'many';

  constructor(private h: Harness, private role: Role, private table: string) { ident(table); }

  select(cols?: string) {
    if (this.op === 'select') this.cols = columns(cols);
    else this.returning = columns(cols);
    return this;
  }
  insert(rows: Record<string, unknown> | Record<string, unknown>[]) {
    this.op = 'insert'; this.payload = Array.isArray(rows) ? rows : [rows]; return this;
  }
  update(row: Record<string, unknown>) { this.op = 'update'; this.payload = [row]; return this; }

  private add(col: string, sqlOp: string, value: unknown) {
    this.params.push(value);
    this.where.push(`${ident(col)} ${sqlOp} $${this.params.length}`);
    return this;
  }
  eq(c: string, v: unknown) { return this.add(c, '=', v); }
  neq(c: string, v: unknown) { return this.add(c, '<>', v); }
  gte(c: string, v: unknown) { return this.add(c, '>=', v); }
  lte(c: string, v: unknown) { return this.add(c, '<=', v); }
  gt(c: string, v: unknown) { return this.add(c, '>', v); }
  lt(c: string, v: unknown) { return this.add(c, '<', v); }
  in(c: string, v: unknown[]) {
    this.params.push(v);
    this.params[this.params.length - 1] = v.map(String);
    this.where.push(`${ident(c)}::text = ANY($${this.params.length}::text[])`);
    return this;
  }
  is(c: string, v: null | boolean) {
    this.where.push(`${ident(c)} IS ${v === null ? 'NULL' : v ? 'TRUE' : 'FALSE'}`);
    return this;
  }
  order(c: string, o: { ascending?: boolean } = {}) {
    this.orders.push(`${ident(c)} ${o.ascending === false ? 'DESC' : 'ASC'}`);
    return this;
  }
  limit(n: number) { this.limitN = n; return this; }
  range(from: number, to: number) { this.offsetN = from; this.limitN = to - from + 1; return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }

  private sql(): { text: string; params: unknown[] } {
    const where = this.where.length ? ` WHERE ${this.where.join(' AND ')}` : '';
    if (this.op === 'select') {
      let text = `SELECT ${this.cols} FROM ${ident(this.table)}${where}`;
      if (this.orders.length) text += ` ORDER BY ${this.orders.join(', ')}`;
      if (this.limitN != null) text += ` LIMIT ${this.limitN}`;
      if (this.offsetN != null) text += ` OFFSET ${this.offsetN}`;
      return { text, params: this.params };
    }
    const ret = this.returning ? ` RETURNING ${this.returning}` : '';
    const encode = (v: unknown) => (v !== null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v);
    if (this.op === 'insert') {
      const keys = [...new Set(this.payload.flatMap((r) => Object.keys(r)))];
      const params: unknown[] = [];
      const rows = this.payload.map((r) => `(${keys.map((k) => { params.push(encode(r[k] ?? null)); return `$${params.length}`; }).join(', ')})`);
      return { text: `INSERT INTO ${ident(this.table)} (${keys.map(ident).join(', ')}) VALUES ${rows.join(', ')}${ret}`, params };
    }
    // update: SET params first, then renumber the WHERE params after them.
    const row = this.payload[0];
    const keys = Object.keys(row);
    const params: unknown[] = keys.map((k) => encode(row[k]));
    const shifted = this.where.map((w) => w.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + keys.length}`));
    const set = keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ');
    return {
      text: `UPDATE ${ident(this.table)} SET ${set}${shifted.length ? ` WHERE ${shifted.join(' AND ')}` : ''}${ret}`,
      params: [...params, ...this.params],
    };
  }

  private async run(): Promise<Result> {
    const { text, params } = this.sql();
    try {
      if (this.role.kind === 'user') await this.h.signIn(this.role.userId);
      else await this.h.asServiceRole();
      const res = await this.h.db.query<Record<string, unknown>>(text, params, { parsers: PARSERS });
      const rows = res.rows;
      if (this.mode === 'many') return { data: this.op === 'select' || this.returning ? rows : null, error: null };
      if (rows.length === 1) return { data: rows[0], error: null };
      if (rows.length === 0 && this.mode === 'maybe') return { data: null, error: null };
      return { data: null, error: { message: `JSON object requested, ${rows.length} rows returned`, code: 'PGRST116' } };
    } catch (e) {
      const err = e as { message: string; code?: string };
      return { data: null, error: { message: err.message, code: err.code } };
    } finally {
      await this.h.asServiceRole();
    }
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, bad);
  }
}

export function fakeSupabase(h: Harness, role: Role) {
  return {
    from: (table: string) => new Query(h, role, table),
    auth: {
      async getUser() {
        return { data: { user: role.kind === 'user' ? { id: role.userId } : null }, error: null };
      },
    },
  };
}
