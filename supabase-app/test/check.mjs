// End-to-end check of the Expenses API through @supabase/supabase-js, as a client would use it.
// Run with the local stack up: node test/check.mjs
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(execSync('npx supabase status --output-format json', { encoding: 'utf8' }));
const env = status.env ?? status;
const URL = env.API_URL;
const KEY = env.PUBLISHABLE_KEY ?? env.ANON_KEY;

let failed = 0;
function ok(cond, name, extra) {
  if (cond) console.log(`ok   ${name}`);
  else { failed++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}
const client = () => createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const run = Date.now();

async function signUp(tag) {
  const c = client();
  const email = `${tag}-${run}@example.com`;
  const { data, error } = await c.auth.signUp({ email, password: 'correct-horse' });
  if (error) throw error;
  return { c, email, id: data.user.id, token: data.session.access_token };
}

// 1. Auth
const a = await signUp('alice');
const b = await signUp('bob');
ok(a.token && b.token, 'sign up returns a session token');
{
  const c = client();
  const { data, error } = await c.auth.signInWithPassword({ email: a.email, password: 'correct-horse' });
  ok(!error && data.session?.access_token, 'sign in returns a token', error);
  const bad = await c.auth.signInWithPassword({ email: a.email, password: 'wrong-password' });
  ok(bad.error && bad.error.status >= 400 && bad.error.status < 500, 'wrong password refused', bad.error?.status);
  const dup = await client().auth.signUp({ email: a.email, password: 'correct-horse' });
  ok(dup.error && dup.error.status >= 400 && dup.error.status < 500, 'duplicate email refused', dup.error?.status ?? dup.data);
  const short = await client().auth.signUp({ email: `short-${run}@example.com`, password: '1234567' });
  ok(short.error && short.error.status >= 400 && short.error.status < 500, '7-char password refused', short.error?.status);
  const eight = await client().auth.signUp({ email: `eight-${run}@example.com`, password: '12345678x'.slice(0, 8) });
  ok(!eight.error, '8-char password accepted', eight.error);
}
// Raw bearer token works too
{
  const res = await fetch(`${URL}/rest/v1/expenses?select=*`, { headers: { apikey: KEY, Authorization: `Bearer ${a.token}` } });
  ok(res.status === 200, 'Authorization: Bearer <token> accepted', res.status);
}

// 2. Create
const created = await a.c.from('expenses')
  .insert({ amount_cents: 1250, currency: 'EUR', category: 'food', note: 'lunch', spent_on: '2026-11-03' }).select().single();
ok(!created.error && created.data.user_id === a.id && created.data.id && created.data.created_at, 'create sets owner, id, created_at', created);
const e1 = created.data;
{
  const r = await a.c.from('expenses').insert({ amount_cents: 500, currency: 'USD', category: 'x', spent_on: '2026-11-04' }).select().single();
  ok(!r.error && r.data.note === null, 'note is optional', r.error);
}
// Owner can't be forged
{
  const r = await a.c.from('expenses').insert({ amount_cents: 1, currency: 'USD', category: 'x', spent_on: '2026-11-01', user_id: b.id }).select().single();
  ok(r.error && r.status >= 400 && r.status < 500, 'insert with another user_id refused', r.status);
  const r2 = await a.c.from('expenses').insert({ amount_cents: 1, currency: 'USD', category: 'x', spent_on: '2026-11-01', user_id: a.id }).select().single();
  ok(r2.error && r2.status >= 400 && r2.status < 500, 'insert setting user_id at all refused', r2.status);
}

// 8. Invalid input
const base = { amount_cents: 100, currency: 'USD', category: 'food', spent_on: '2026-11-05' };
const invalid = {
  'amount 0': { ...base, amount_cents: 0 },
  'amount negative': { ...base, amount_cents: -5 },
  'amount 10,000,001': { ...base, amount_cents: 10000001 },
  'amount fractional': { ...base, amount_cents: 12.5 },
  'amount text': { ...base, amount_cents: 'lots' },
  'amount missing': { currency: 'USD', category: 'food', spent_on: '2026-11-05' },
  'currency JPY': { ...base, currency: 'JPY' },
  'currency lowercase': { ...base, currency: 'usd' },
  'currency missing': { amount_cents: 1, category: 'food', spent_on: '2026-11-05' },
  'category empty': { ...base, category: '' },
  'category blank': { ...base, category: '   ' },
  'category 41 chars': { ...base, category: 'c'.repeat(41) },
  'category missing': { amount_cents: 1, currency: 'USD', spent_on: '2026-11-05' },
  'note 281 chars': { ...base, note: 'n'.repeat(281) },
  'spent_on bad': { ...base, spent_on: '2026-13-40' },
  'spent_on text': { ...base, spent_on: 'last week' },
  'spent_on 2026-13-45': { ...base, spent_on: '2026-13-45' },
  'spent_on yesterday': { ...base, spent_on: 'yesterday' },
  'spent_on today': { ...base, spent_on: 'today' },
  'spent_on epoch': { ...base, spent_on: 'epoch' },
  'spent_on 2026-02-30': { ...base, spent_on: '2026-02-30' },
  'spent_on 2026-1-5': { ...base, spent_on: '2026-1-5' },
  'spent_on 20261105 string': { ...base, spent_on: '20261105' },
  'spent_on 20261105 number': { ...base, spent_on: 20261105 },
  'spent_on 11/05/2026': { ...base, spent_on: '11/05/2026' },
  'spent_on Nov 5 2026': { ...base, spent_on: 'Nov 5 2026' },
  'spent_on with time': { ...base, spent_on: '2026-11-05T00:00:00' },
  'spent_on padded': { ...base, spent_on: ' 2026-11-05' },
  'spent_on 0000-01-01': { ...base, spent_on: '0000-01-01' },
  'spent_on null': { ...base, spent_on: null },
  'spent_on infinity': { ...base, spent_on: 'infinity' },
  'spent_on -infinity': { ...base, spent_on: '-infinity' },
  'spent_on year 10000': { ...base, spent_on: '10000-01-01' },
  'spent_on BC': { ...base, spent_on: '0044-03-15 BC' },
  'spent_on missing': { amount_cents: 1, currency: 'USD', category: 'food' },
  'unknown column': { ...base, colour: 'red' },
  'id set by client': { ...base, id: '00000000-0000-0000-0000-000000000001' },
};
const before = (await a.c.from('expenses').select('id')).data.length;
for (const [name, row] of Object.entries(invalid)) {
  const r = await a.c.from('expenses').insert(row).select().single();
  ok(r.error && r.status >= 400 && r.status < 500, `refused: ${name}`, { status: r.status, msg: r.error?.message });
}
{
  const r = await a.c.from('expenses').insert({ ...base, category: 'c'.repeat(40), note: 'n'.repeat(280), amount_cents: 10000000 }).select().single();
  ok(!r.error, 'boundaries accepted (40-char category, 280-char note, 10,000,000)', r.error);
  if (r.data) await a.c.from('expenses').delete().eq('id', r.data.id);
}
ok((await a.c.from('expenses').select('id')).data.length === before, 'nothing stored by refused inserts');

// 4. Read one / isolation
{
  const r = await a.c.from('expenses').select('*').eq('id', e1.id).single();
  ok(!r.error && r.data.id === e1.id, 'owner reads one by id', r.error);
  const rb = await b.c.from('expenses').select('*').eq('id', e1.id).single();
  ok(rb.error && rb.status === 406 && !rb.data, 'other user cannot read it', { status: rb.status });
  const lb = await b.c.from('expenses').select('*');
  ok(!lb.error && lb.data.length === 0, 'other user lists nothing of mine', lb);
}

// 5. Change
{
  const r = await a.c.from('expenses').update({ amount_cents: 1300, note: null, category: 'groceries', currency: 'GBP', spent_on: '2026-11-02' }).eq('id', e1.id).select();
  ok(!r.error && r.data.length === 1 && r.data[0].amount_cents === 1300 && r.data[0].note === null && r.data[0].currency === 'GBP', 'owner changes fields', r);
  const bad = await a.c.from('expenses').update({ amount_cents: 0 }).eq('id', e1.id).select();
  ok(bad.error && bad.status >= 400 && bad.status < 500, 'invalid change refused', bad.status);
  const badCur = await a.c.from('expenses').update({ currency: 'BTC', amount_cents: 5 }).eq('id', e1.id).select();
  ok(badCur.error && badCur.status >= 400 && badCur.status < 500, 'invalid currency change refused', badCur.status);
  for (const d of ['yesterday', '2026-13-45', '2026-02-30', '11/05/2026', '20261105']) {
    const r = await a.c.from('expenses').update({ spent_on: d }).eq('id', e1.id).select();
    ok(r.error && r.status >= 400 && r.status < 500, `change to spent_on "${d}" refused`, r.status);
  }
  const leap = await a.c.from('expenses').insert({ ...base, spent_on: '2024-02-29' }).select().single();
  ok(!leap.error && leap.data.spent_on === '2024-02-29', 'leap day accepted and read back as YYYY-MM-DD', leap);
  if (leap.data) await a.c.from('expenses').delete().eq('id', leap.data.id);
  const edge = await a.c.from('expenses').insert({ ...base, spent_on: '0001-01-01' }).select().single();
  ok(!edge.error, '0001-01-01 accepted', edge.error);
  if (edge.data) await a.c.from('expenses').delete().eq('id', edge.data.id);
  const own = await a.c.from('expenses').update({ user_id: b.id }).eq('id', e1.id).select();
  ok(own.error && own.status >= 400 && own.status < 500, 'changing user_id refused', own.status);
  const ownSelf = await a.c.from('expenses').update({ user_id: a.id, amount_cents: 7 }).eq('id', e1.id).select();
  ok(ownSelf.error && ownSelf.status >= 400 && ownSelf.status < 500, 'patch touching user_id refused', ownSelf.status);
  const idc = await a.c.from('expenses').update({ id: '00000000-0000-0000-0000-000000000002' }).eq('id', e1.id).select();
  ok(idc.error && idc.status >= 400, 'changing id refused', idc.status);
  const other = await b.c.from('expenses').update({ amount_cents: 1 }).eq('id', e1.id).select();
  ok(!other.error && other.data.length === 0, 'other user cannot change it (0 rows)', other);
  const after = await a.c.from('expenses').select('*').eq('id', e1.id).single();
  ok(after.data.amount_cents === 1300 && after.data.user_id === a.id && after.data.currency === 'GBP', 'row unchanged by refused changes', after.data);
}

// 6. Delete
{
  const tmp = (await a.c.from('expenses').insert({ ...base }).select().single()).data;
  const del = await b.c.from('expenses').delete().eq('id', tmp.id).select();
  ok(!del.error && del.data.length === 0, 'other user cannot delete it', del);
  ok((await a.c.from('expenses').select('id').eq('id', tmp.id)).data.length === 1, 'still there after foreign delete');
  const mine = await a.c.from('expenses').delete().eq('id', tmp.id);
  ok(!mine.error, 'owner deletes it', mine.error);
  ok((await a.c.from('expenses').select('id').eq('id', tmp.id)).data.length === 0, 'gone after owner delete');
}

// 3. List: ordering, category filter, limit, cap of 100
{
  const rows = [];
  for (let i = 0; i < 130; i++) {
    const d = new Date(Date.UTC(2026, 9, 1 + (i % 28)));
    rows.push({ amount_cents: 100 + i, currency: ['USD', 'EUR', 'GBP'][i % 3], category: i % 2 ? 'travel' : 'books', spent_on: d.toISOString().slice(0, 10) });
  }
  const ins = await a.c.from('expenses').insert(rows).select('id');
  ok(!ins.error, 'bulk insert 130 rows', ins.error);
  const all = await a.c.from('expenses').select('*').order('spent_on', { ascending: false });
  ok(!all.error && all.data.length === 100, 'list without limit caps at 100', all.data?.length);
  const sorted = all.data.every((r, i, arr) => i === 0 || arr[i - 1].spent_on >= r.spent_on);
  ok(sorted, 'list is newest spent_on first');
  ok(all.data[0].spent_on === '2026-11-04', 'newest row first', all.data[0].spent_on);
  const lim = await a.c.from('expenses').select('*').order('spent_on', { ascending: false }).limit(5);
  ok(lim.data.length === 5, 'limit 5 gives 5', lim.data.length);
  const big = await a.c.from('expenses').select('*').order('spent_on', { ascending: false }).limit(500);
  ok(!big.error && big.data.length === 100, 'limit 500 still gives 100', big.data?.length);
  const cat = await a.c.from('expenses').select('*').order('spent_on', { ascending: false }).eq('category', 'travel');
  ok(!cat.error && cat.data.length === 65 && cat.data.every((r) => r.category === 'travel'), 'category filter', cat.data?.length);
  const cat2 = await a.c.from('expenses').select('*').order('spent_on', { ascending: false }).eq('category', 'travel').limit(3);
  ok(cat2.data.length === 3 && cat2.data.every((r) => r.category === 'travel'), 'category filter + limit');
  const raw = await fetch(`${URL}/rest/v1/expenses?select=*&limit=1000`, { headers: { apikey: KEY, Authorization: `Bearer ${a.token}` } });
  ok((await raw.json()).length === 100, 'raw REST limit=1000 still 100');
  const rawRange = await fetch(`${URL}/rest/v1/expenses?select=*`, { headers: { apikey: KEY, Authorization: `Bearer ${a.token}`, Range: '0-999' } });
  ok((await rawRange.json()).length === 100, 'raw Range 0-999 still 100');
}

// 7. Summary
{
  const s = await a.c.rpc('expense_summary', { month: '2026-11' });
  ok(!s.error, 'summary runs', s.error);
  const rows = s.data ?? [];
  const keyed = Object.fromEntries(rows.map((r) => [`${r.category}/${r.currency}`, r]));
  ok(keyed['groceries/GBP']?.total_cents === 1300 && keyed['groceries/GBP']?.count === 1, 'groceries/GBP 1300 x1', rows);
  ok(keyed['x/USD']?.total_cents === 500 && keyed['x/USD']?.count === 1, 'x/USD 500 x1', rows);
  ok(rows.length === 2 && rows.every((r) => 'category' in r && 'currency' in r && 'total_cents' in r && 'count' in r), 'summary row shape, only November', rows);
  const oct = (await a.c.rpc('expense_summary', { month: '2026-10' })).data;
  const travel = oct.filter((r) => r.category === 'travel').reduce((n, r) => n + r.count, 0);
  const total = oct.reduce((n, r) => n + Number(r.total_cents), 0);
  let expected = 0; for (let i = 0; i < 130; i++) expected += 100 + i;
  ok(travel === 65 && total === expected && oct.length === 6, 'October summary covers all 130 rows (beyond the 100 list cap)', { travel, total, expected, n: oct.length });
  const bs = await b.c.rpc('expense_summary', { month: '2026-11' });
  ok(!bs.error && bs.data.length === 0, "other user's summary excludes my rows", bs);
  for (const m of ['2026-13', '2026-1', 'November', '', '2026-11-01']) {
    const r = await a.c.rpc('expense_summary', { month: m });
    ok(r.error && r.status >= 400 && r.status < 500, `summary refuses month "${m}"`, r.status);
  }
  const edges = await a.c.from('expenses').insert([
    { ...base, category: 'edge', spent_on: '2026-11-30' },
    { ...base, category: 'edge', spent_on: '2026-12-01' },
    { ...base, category: 'edge', spent_on: '2026-12-31' },
    { ...base, category: 'edge', spent_on: '2027-01-01' },
  ]).select('id');
  const dec = (await a.c.rpc('expense_summary', { month: '2026-12' })).data ?? [];
  ok(dec.length === 1 && dec[0].category === 'edge' && dec[0].count === 2, 'December summary takes Dec 1 and Dec 31, not Nov 30 or Jan 1', dec);
  await a.c.from('expenses').delete().in('id', edges.data.map((r) => r.id));
  const empty = await a.c.rpc('expense_summary', { month: '1999-01' });
  ok(!empty.error && empty.data.length === 0, 'empty month gives no rows');
}

// 8. No valid token gets no data
{
  const anon = client();
  const l = await anon.from('expenses').select('*');
  ok(l.error && l.status >= 400 && !l.data?.length, 'anon list refused', { status: l.status });
  const i = await anon.from('expenses').insert(base).select();
  ok(i.error && i.status >= 400, 'anon insert refused', i.status);
  const s = await anon.rpc('expense_summary', { month: '2026-11' });
  ok(s.error && s.status >= 400, 'anon summary refused', s.status);
  const forged = await fetch(`${URL}/rest/v1/expenses?select=*`, { headers: { apikey: KEY, Authorization: `Bearer ${a.token.slice(0, -4)}AAAA` } });
  ok(forged.status === 401, 'tampered token refused', forged.status);
  const garbage = await fetch(`${URL}/rest/v1/rpc/expense_summary`, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer nonsense', 'Content-Type': 'application/json' }, body: '{"month":"2026-11"}' });
  ok(garbage.status === 401, 'garbage token refused on rpc', garbage.status);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
