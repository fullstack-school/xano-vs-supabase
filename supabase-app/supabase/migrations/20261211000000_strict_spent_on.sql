-- spent_on must be sent as a calendar date written exactly YYYY-MM-DD.
-- Postgres's date parser also takes 'yesterday', 'today', '20261105', '11/05/2026' and more, and it runs
-- before any constraint sees the value, so a date column can't refuse those. The column becomes text in a
-- domain that only holds canonical ISO dates. ISO dates in "C" collation sort in date order, so ordering
-- and the indexes behave as they did with a date column, and clients read the same "YYYY-MM-DD" strings.

-- #region isoDate
create domain public.iso_date as text collate "C"
  check (
    case
      when value ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(value, 'date')
        then to_char(value::date, 'YYYY-MM-DD') = value
      else false
    end
  );
-- #endregion

comment on domain public.iso_date is 'A real calendar date written exactly as YYYY-MM-DD (years 0001 to 9999).';

alter table public.expenses drop constraint expenses_spent_on_check;
alter table public.expenses
  alter column spent_on type public.iso_date using to_char(spent_on, 'YYYY-MM-DD');

create or replace function public.expense_summary(month text)
returns table (category text, currency text, total_cents bigint, count bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  first_day text;
  next_first_day text;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if month is null or month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'month must be YYYY-MM' using errcode = '22023';
  end if;
  first_day := month || '-01';
  next_first_day := to_char(to_date(first_day, 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM-DD');

  return query
    select e.category, e.currency, sum(e.amount_cents)::bigint, count(*)::bigint
    from public.expenses e
    where e.user_id = auth.uid()
      and e.spent_on >= first_day::public.iso_date
      and e.spent_on < next_first_day::public.iso_date
    group by e.category, e.currency
    order by e.category, e.currency;
end;
$$;
