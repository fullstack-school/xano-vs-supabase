-- Load 2,000,000 expenses spread over 2,000 synthetic users, to check the list query plan at scale.
-- Run: npx supabase db query --file test/load.sql   (then: npx supabase db reset to clear it)
do $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'load-' || g || '@example.com', '', now(), now()
  from generate_series(1, 2000) g;

  insert into public.expenses (user_id, amount_cents, currency, category, spent_on)
  select u.id, 1 + (random() * 9999)::int, (array['USD','EUR','GBP'])[1 + (g % 3)],
         (array['food','rent','travel','books','fun','health'])[1 + (g % 6)],
         date '2020-01-01' + (random() * 2500)::int
  from (select id from auth.users where email like 'load-%') u, generate_series(1, 1000) g;
end $$;
