-- عدّاد طلبات قوقل الشهرية: نوقف قبل ما نتعدى المجاني (5,000 لبحث Pro)
create table if not exists public.places_usage (
  month text primary key,
  calls int not null default 0
);
alter table public.places_usage enable row level security;
revoke all on public.places_usage from anon, authenticated;

create or replace function public.places_take(p_limit int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare m text := to_char(now() at time zone 'Asia/Riyadh', 'YYYY-MM'); n int;
begin
  insert into places_usage(month, calls) values (m, 0) on conflict (month) do nothing;
  update places_usage set calls = calls + 1 where month = m and calls < p_limit returning calls into n;
  return coalesce(n, -1); -- -1 = خلص المجاني
end $$;
revoke all on function public.places_take(int) from public, anon, authenticated;
grant execute on function public.places_take(int) to service_role;

-- الطلب اللي ترفضه قوقل ما ينحسب
create or replace function public.places_refund()
returns void language sql security definer set search_path = public as $$
  update places_usage set calls = greatest(calls - 1, 0) where month = to_char(now() at time zone 'Asia/Riyadh', 'YYYY-MM');
$$;
revoke all on function public.places_refund() from public, anon, authenticated;
grant execute on function public.places_refund() to service_role;
