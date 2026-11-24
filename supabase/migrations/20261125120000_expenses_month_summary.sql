-- =====================================================
-- المصروفات (عشان يتحسب صافي الأرباح) + ملخص الشهر للوحة الإدارة
-- =====================================================
create table public.expenses (
  id         bigint generated always as identity primary key,
  spent_on   date not null default ((now() at time zone 'Asia/Riyadh')::date),
  category   text not null check (category in ('salaries', 'marketing', 'rent', 'transport', 'tech', 'other')),
  amount     numeric(12, 2) not null check (amount > 0 and amount <= 100000000),
  note       text check (length(note) <= 200),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index expenses_spent_on on public.expenses (spent_on);
alter table public.expenses enable row level security;

create policy expenses_select on public.expenses for select using ((select private.sp('finance')));
create policy expenses_insert on public.expenses for insert
  with check (created_by = (select auth.uid()) and (select private.sp('finance')));
create policy expenses_update on public.expenses for update
  using ((select private.sp('finance'))) with check ((select private.sp('finance')));
create policy expenses_delete on public.expenses for delete using ((select private.sp('finance')));

revoke all on public.expenses from anon;
revoke truncate, references, trigger on public.expenses from authenticated;

-- ملخص الشهر الحالي مقارنة بالشهر اللي قبله (بتوقيت الرياض)
--   الإيراد: الطلبات المسلّمة في الشهر (نفس منطق الفواتير)
--   المتأخر: مستعجل فات وقته (مدة التسليم من الإعدادات)، أو عادي مفتوح أكثر من 72 ساعة
--   المصروفات وصافي الربح: لمن عنده صلاحية المالية بس
create function public.staff_month_summary()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m0  date := date_trunc('month', now() at time zone 'Asia/Riyadh')::date;
  m1  date := (date_trunc('month', now() at time zone 'Asia/Riyadh') - interval '1 month')::date;
  m2  date := (date_trunc('month', now() at time zone 'Asia/Riyadh') + interval '1 month')::date;
  fin boolean := private.sp('finance');
  urg integer;
begin
  if not private.sp('overview') then raise exception 'NOT_ALLOWED'; end if;
  select urgent_hours into urg from public.app_settings where id = 1;
  urg := coalesce(urg, 6);
  return jsonb_build_object(
    'month', m0, 'prev', m1,
    'orders', (select count(*) from public.orders where source = 'hotel' and cancelled_at is null
                and (requested_at at time zone 'Asia/Riyadh')::date >= m0 and (requested_at at time zone 'Asia/Riyadh')::date < m2),
    'orders_prev', (select count(*) from public.orders where source = 'hotel' and cancelled_at is null
                and (requested_at at time zone 'Asia/Riyadh')::date >= m1 and (requested_at at time zone 'Asia/Riyadh')::date < m0),
    'revenue', (select coalesce(sum(amount), 0) from public.orders where source = 'hotel' and delivered_at is not null
                and (delivered_at at time zone 'Asia/Riyadh')::date >= m0 and (delivered_at at time zone 'Asia/Riyadh')::date < m2),
    'revenue_prev', (select coalesce(sum(amount), 0) from public.orders where source = 'hotel' and delivered_at is not null
                and (delivered_at at time zone 'Asia/Riyadh')::date >= m1 and (delivered_at at time zone 'Asia/Riyadh')::date < m0),
    'unpriced', (select count(*) from public.orders where source = 'hotel' and delivered_at is not null and amount is null
                and (delivered_at at time zone 'Asia/Riyadh')::date >= m0 and (delivered_at at time zone 'Asia/Riyadh')::date < m2),
    'customers', (select count(*) from public.profiles where role = 'hotel' and org_id is null),
    'customers_new', (select count(*) from public.profiles where role = 'hotel' and org_id is null
                and (created_at at time zone 'Asia/Riyadh')::date >= m0),
    'laundries', (select count(*) from public.profiles where role = 'admin' and active),
    'in_progress', (select count(*) from public.orders where source = 'hotel' and cancelled_at is null and delivered_at is null),
    'late', (select count(*) from public.orders where source = 'hotel' and cancelled_at is null and delivered_at is null
                and ((urgent and now() > coalesce(collected_at, requested_at) + make_interval(hours => urg))
                  or (not urgent and now() > requested_at + interval '72 hours'))),
    'expenses', case when fin then (select coalesce(sum(amount), 0) from public.expenses where spent_on >= m0 and spent_on < m2) end,
    'expenses_prev', case when fin then (select coalesce(sum(amount), 0) from public.expenses where spent_on >= m1 and spent_on < m0) end
  );
end $$;
revoke execute on function public.staff_month_summary() from public, anon;
grant execute on function public.staff_month_summary() to authenticated;
