// The Supabase adapter: supabase-js with the publishable (anon) key and the user's session, the calls in
// spec/SUPABASE.md, against the local stack `npx supabase start` runs. URL and keys come from
// `supabase status`, or SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_DB_URL.
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import type { Backend, Result, Session } from './types.ts';

export const supabaseDir = process.env.SUPABASE_APP_DIR ?? 'supabase-app';

function config() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_DB_URL } = process.env;
  if (SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_DB_URL) {
    return { url: SUPABASE_URL, anon: SUPABASE_ANON_KEY, db: SUPABASE_DB_URL };
  }
  const out = execFileSync('npx', ['supabase', 'status', '--output-format', 'json'], {
    cwd: supabaseDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const s = JSON.parse(out.slice(out.indexOf('{')));
  const env = s.env ?? s;
  return { url: env.API_URL, anon: env.ANON_KEY ?? env.PUBLISHABLE_KEY, db: env.DB_URL };
}

const cfg = config();

function client(token: string | null): SupabaseClient {
  return createClient(cfg.url, cfg.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: token ? { headers: { Authorization: `Bearer ${token}` } } : {},
  });
}

// supabase-js answers { data, error, status }: accepted means no error.
function result<T>(r: { data: unknown; error: unknown; status?: number }): Result<T> {
  const status = r.status ?? (r.error as { status?: number } | null)?.status ?? 200;
  return r.error
    ? { ok: false, status, data: null }
    : { ok: true, status, data: (r.data as T) ?? null };
}

async function session(
  kind: 'signUp' | 'signInWithPassword',
  email: string,
  password: string,
): Promise<Result<Session>> {
  const { data, error } = await client(null).auth[kind]({ email, password });
  if (error || !data.session) {
    return { ok: false, status: (error as { status?: number } | null)?.status ?? 400, data: null };
  }
  return {
    ok: true,
    status: 200,
    data: { token: data.session.access_token, userId: data.session.user.id, email },
  };
}

export const supabase: Backend = {
  name: 'supabase',
  signUp: (email, password) => session('signUp', email, password),
  signIn: (email, password) => session('signInWithPassword', email, password),
  async create(token, input) {
    return result(await client(token).from('expenses').insert(input).select().single());
  },
  async createMany(token, inputs) {
    const { error } = await client(token).from('expenses').insert(inputs);
    if (error) throw new Error(`insert failed: ${error.message}`);
  },
  async list(token, opts = {}) {
    let q = client(token).from('expenses').select('*').order('spent_on', { ascending: false });
    if (opts.category) q = q.eq('category', opts.category);
    if (opts.limit) q = q.limit(opts.limit);
    return result(await q);
  },
  async get(token, id) {
    return result(await client(token).from('expenses').select('*').eq('id', id).single());
  },
  async update(token, id, patch) {
    return result(await client(token).from('expenses').update(patch).eq('id', id).select());
  },
  async remove(token, id) {
    return result(await client(token).from('expenses').delete().eq('id', id));
  },
  async summary(token, month) {
    return result(await client(token).rpc('expense_summary', { month }));
  },
  async ownerIndexes() {
    const sql = postgres(cfg.db, { max: 1, onnotice: () => {} });
    try {
      const rows = await sql<{ name: string }[]>`
        select i.relname as name
        from pg_index x
        join pg_class i on i.oid = x.indexrelid
        join pg_class t on t.oid = x.indrelid
        join pg_namespace n on n.oid = t.relnamespace
        join pg_attribute a on a.attrelid = t.oid and a.attnum = x.indkey[0]
        where n.nspname = 'public' and t.relname = 'expenses' and a.attname = 'user_id'`;
      return rows.map((r) => r.name);
    } finally {
      await sql.end();
    }
  },
};
