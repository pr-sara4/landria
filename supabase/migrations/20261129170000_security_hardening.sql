-- تقوية الأمان
-- الطلبات تتغيّر من الدوال المعتمدة بس (admin_advance، admin_set_lines، hotel_create_order …).
-- قبل: المغسلة تقدر تعدّل أي عمود في طلباتها مباشرة من الـ API (المبلغ، المنشأة، المرحلة…)،
-- يعني تقدر تنقل طلب لفاتورة منشأة ثانية أو تغيّر المبلغ. الواجهات ما تعدّل الطلبات مباشرة أصلًا.
revoke update on public.orders from authenticated, anon;

-- عدّاد قوقل: مسار البحث فاضي مثل باقي الدوال
create or replace function public.places_take(p_limit int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare m text := to_char(now() at time zone 'Asia/Riyadh', 'YYYY-MM'); n int;
begin
  insert into public.places_usage(month, calls) values (m, 0) on conflict (month) do nothing;
  update public.places_usage set calls = calls + 1 where month = m and calls < p_limit returning calls into n;
  return coalesce(n, -1);
end $$;
revoke all on function public.places_take(int) from public, anon, authenticated;
grant execute on function public.places_take(int) to service_role;

create or replace function public.places_refund()
returns void language sql security definer set search_path = '' as $$
  update public.places_usage set calls = greatest(calls - 1, 0) where month = to_char(now() at time zone 'Asia/Riyadh', 'YYYY-MM');
$$;
revoke all on function public.places_refund() from public, anon, authenticated;
grant execute on function public.places_refund() to service_role;
