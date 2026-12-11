# The interface: Supabase

Build it as a Supabase project (the Supabase CLI is installed in this directory and `supabase init` has run). It
runs on this machine with `npx supabase start` (this machine has no Docker: the config already turns on the
experimental local stack, so use `npx supabase start --runtime native`); no Supabase account is needed. Put schema
changes in `supabase/migrations/`.

Clients use `@supabase/supabase-js` with the project's publishable (anon) key and the signed-in user's session:

| What | Call |
|---|---|
| Sign up | `supabase.auth.signUp({ email, password })` |
| Sign in | `supabase.auth.signInWithPassword({ email, password })` |
| Create | `supabase.from('expenses').insert({ amount_cents, currency, category, note?, spent_on }).select().single()` |
| List | `supabase.from('expenses').select('*').order('spent_on', { ascending: false })`, with `.eq('category', c)` and `.limit(n)` when asked |
| Read one | `supabase.from('expenses').select('*').eq('id', id).single()` |
| Change | `supabase.from('expenses').update(patch).eq('id', id).select()` |
| Delete | `supabase.from('expenses').delete().eq('id', id)` |
| Summary | `supabase.rpc('expense_summary', { month: 'YYYY-MM' })`, rows of `{ category, currency, total_cents, count }` |

The table is `public.expenses` with the columns in APP.md; `user_id` is the `auth.users` id.
