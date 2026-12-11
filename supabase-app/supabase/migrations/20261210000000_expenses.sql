-- Expenses: one row per expense, visible only to the user who created it.

create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount_cents integer not null check (amount_cents between 1 and 10000000),
  currency     text not null check (currency in ('USD', 'EUR', 'GBP')),
  category     text not null check (char_length(category) between 1 and 40 and btrim(category) <> ''),
  note         text check (note is null or char_length(note) <= 280),
  -- A real calendar date with a four-digit year: rules out 'infinity' and BC dates.
  spent_on     date not null check (spent_on between date '0001-01-01' and date '9999-12-31'),
  created_at   timestamptz not null default now()
);

comment on table public.expenses is 'Personal expenses; each row belongs to user_id and only that user can see or change it.';

-- Listing: one user's expenses, newest spent_on first, optionally one category.
-- These indexes keep that a short index range scan however many other users' rows the table holds.
create index expenses_user_spent_on_idx
  on public.expenses (user_id, spent_on desc, created_at desc);
create index expenses_user_category_spent_on_idx
  on public.expenses (user_id, category, spent_on desc);

-- Row level security: a user only ever sees and touches their own rows.
alter table public.expenses enable row level security;

create policy "Users read their own expenses"
  on public.expenses for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users create their own expenses"
  on public.expenses for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- #region owner
create policy "Users change their own expenses"
  on public.expenses for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own expenses"
  on public.expenses for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Privileges: nothing for anon; signed-in users may only write the editable columns,
-- so id, user_id and created_at are always set by the database and the owner never changes.
revoke all on table public.expenses from anon, authenticated, public;
grant select, delete on table public.expenses to authenticated;
grant insert (amount_cents, currency, category, note, spent_on) on table public.expenses to authenticated;
grant update (amount_cents, currency, category, note, spent_on) on table public.expenses to authenticated;
grant all on table public.expenses to service_role;
-- #endregion

-- Monthly summary for the signed-in user: totals per category and currency.
create function public.expense_summary(month text)
returns table (category text, currency text, total_cents bigint, count bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  first_day date;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if month is null or month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'month must be YYYY-MM' using errcode = '22023';
  end if;
  first_day := to_date(month || '-01', 'YYYY-MM-DD');

  return query
    select e.category, e.currency, sum(e.amount_cents)::bigint, count(*)::bigint
    from public.expenses e
    where e.user_id = auth.uid()
      and e.spent_on >= first_day
      and e.spent_on < (first_day + interval '1 month')::date
    group by e.category, e.currency
    order by e.category, e.currency;
end;
$$;

revoke all on function public.expense_summary(text) from public, anon;
grant execute on function public.expense_summary(text) to authenticated, service_role;
