-- =====================================================
-- التقارير المالية (نظرة عامة): الإيرادات والمصروفات والأرباح حسب الفترة
--   الفترة: day اليوم · week آخر 7 أيام · month الشهر الحالي · year السنة الحالية
--   المقارنة: نفس طول الفترة السابقة (مثلاً الشهر الحالي لين اليوم مقابل نفس الأيام من الشهر اللي قبله)
--   الإيراد = الطلبات المسلّمة (نفس منطق الفواتير)، والمصروفات والربح لمن عنده «expenses»
-- =====================================================
create function public.staff_finance_overview(p_period text default 'month')
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Riyadh')::date;
  s     date;
  ps    date;
  pe    date;
  m0    date := date_trunc('month', now() at time zone 'Asia/Riyadh')::date;
  fin   boolean := private.sp('expenses');
  res   jsonb;
begin
  if not private.sp('finance') then raise exception 'NOT_ALLOWED'; end if;
  if p_period = 'day' then s := today; ps := today - 1;
  elsif p_period = 'week' then s := today - 6; ps := today - 13;
  elsif p_period = 'year' then s := date_trunc('year', today)::date; ps := (s - interval '1 year')::date;
  else p_period := 'month'; s := date_trunc('month', today)::date; ps := (s - interval '1 month')::date;
  end if;
  pe := ps + (today - s);

  with inv as (
    select g.hotel_id, g.mth, g.amt, g.n,
           exists (select 1 from public.invoice_payments ip where ip.hotel_id = g.hotel_id and ip.month = g.mth) as paid
      from (select o.hotel_id, date_trunc('month', o.delivered_at at time zone 'Asia/Riyadh')::date as mth,
                   coalesce(sum(o.amount), 0) as amt, count(*) as n
              from public.orders o where o.source = 'hotel' and o.delivered_at is not null group by 1, 2) g
  )
  select jsonb_build_object(
    'period', p_period, 'from', s, 'to', today,
    'revenue', (select coalesce(sum(amount), 0) from public.orders where source = 'hotel' and delivered_at is not null
                 and (delivered_at at time zone 'Asia/Riyadh')::date between s and today),
    'revenue_prev', (select coalesce(sum(amount), 0) from public.orders where source = 'hotel' and delivered_at is not null
                 and (delivered_at at time zone 'Asia/Riyadh')::date between ps and pe),
    'delivered', (select count(*) from public.orders where source = 'hotel' and delivered_at is not null
                 and (delivered_at at time zone 'Asia/Riyadh')::date between s and today),
    'priced', (select count(*) from public.orders where source = 'hotel' and delivered_at is not null and amount is not null
                 and (delivered_at at time zone 'Asia/Riyadh')::date between s and today),
    'awaiting_pricing', (select count(*) from public.orders where source = 'hotel' and cancelled_at is null and amount is null),
    'expenses', case when fin then (select coalesce(sum(amount), 0) from public.expenses where spent_on between s and today) end,
    'expenses_prev', case when fin then (select coalesce(sum(amount), 0) from public.expenses where spent_on between ps and pe) end,
    'unpaid', (select jsonb_build_object('amount', coalesce(sum(amt) filter (where not paid), 0), 'n', count(*) filter (where not paid),
                  'overdue', count(*) filter (where not paid and mth < (m0 - interval '1 month')::date)) from inv),
    'paid_in_period', (select coalesce(sum(i.amt), 0) from inv i join public.invoice_payments ip on ip.hotel_id = i.hotel_id and ip.month = i.mth
                        where (ip.paid_at at time zone 'Asia/Riyadh')::date between s and today),
    'monthly', (select coalesce(jsonb_agg(jsonb_build_object('m', to_char(g.m, 'YYYY-MM-DD'),
                  'revenue', coalesce((select sum(o.amount) from public.orders o where o.source = 'hotel' and o.delivered_at is not null
                                        and date_trunc('month', o.delivered_at at time zone 'Asia/Riyadh')::date = g.m::date), 0),
                  'expenses', case when fin then coalesce((select sum(e.amount) from public.expenses e where date_trunc('month', e.spent_on::timestamp)::date = g.m::date), 0) end)
                  order by g.m), '[]')
                from generate_series(m0 - interval '5 months', m0, interval '1 month') g(m)),
    'by_item', (select coalesce(jsonb_agg(x order by x.amount desc, x.pieces desc), '[]') from (
                  select l ->> 'name' as name, sum((l ->> 'qty')::numeric) as pieces,
                         coalesce(sum((l ->> 'qty')::numeric * (l ->> 'price')::numeric) filter (where l ->> 'price' is not null), 0) as amount
                    from public.orders o, jsonb_array_elements(coalesce(o.lines, '[]'::jsonb)) l
                   where o.source = 'hotel' and o.delivered_at is not null and (o.delivered_at at time zone 'Asia/Riyadh')::date between s and today
                   group by 1 order by amount desc, pieces desc limit 8) x),
    'by_facility', (select coalesce(jsonb_agg(x order by x.amount desc, x.pieces desc), '[]') from (
                  select o.customer as name, coalesce(sum(o.items), 0) as pieces, coalesce(sum(o.amount), 0) as amount
                    from public.orders o
                   where o.source = 'hotel' and o.delivered_at is not null and (o.delivered_at at time zone 'Asia/Riyadh')::date between s and today
                   group by 1 order by amount desc, pieces desc limit 8) x)
  ) into res;
  return res;
end $$;
revoke execute on function public.staff_finance_overview(text) from public, anon;
grant execute on function public.staff_finance_overview(text) to authenticated;
