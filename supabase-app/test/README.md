# Checks

With the stack running (`npx supabase start --runtime native`):

- `node test/check.mjs` (`npm test`): every requirement in spec/APP.md through `@supabase/supabase-js`, as a client calls it.
- `npx supabase db query --file test/load.sql`: loads 2,000,000 expenses for 2,000 users.
  Then `npx supabase db query --file test/explain.sql` prints the list and summary query plans as a signed-in user.
  `npx supabase db reset` clears the load.
