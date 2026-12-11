-- Plans for the list queries as a signed-in user (RLS applied). Needs test/load.sql loaded first.
do $$
declare uid uuid; line text; plan text := '';
begin
  select id into uid from auth.users where email = 'load-777@example.com';
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for line in explain (analyze, buffers, costs off)
    select * from public.expenses order by spent_on desc limit 100 loop
    plan := plan || E'\nlist: ' || line;
  end loop;
  for line in explain (analyze, buffers, costs off)
    select * from public.expenses where category = 'travel' order by spent_on desc limit 100 loop
    plan := plan || E'\ncategory: ' || line;
  end loop;
  for line in explain (analyze, buffers, costs off)
    select * from public.expense_summary('2023-05') loop
    plan := plan || E'\nsummary: ' || line;
  end loop;
  -- db query does not print notices, so report the plans as the error text.
  raise exception '%', plan;
end $$;
