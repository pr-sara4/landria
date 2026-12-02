-- =====================================================
-- أداء المناديب: كم ياخذ المندوب وقت في كل خطوة، وكم مرة تأخر
--   رحلة الاستلام:  الطلب ← قبول المندوب ← استلامه من المنشأة ← تسليمه للمغسلة
--   رحلة التوصيل:   جاهز في المغسلة ← قبول المندوب ← أخذه من المغسلة ← تسليمه للمنشأة
-- «متأخر» = القبول أطول من p_accept_min دقيقة، أو المشوار أطول من p_trip_min دقيقة
-- times[1] = وصل المغسلة، times[4] = جاهز، times[5] = طلع مع المندوب
-- يقراه بس اللي عنده صلاحية «تقارير الأداء»
-- =====================================================

-- كل مشوار (استلام أو توصيل) مع أوقاته بالدقايق
create or replace function private.driver_legs(p_from date)
returns table (
  driver_id uuid, kind text, order_id bigint, customer text, branch text, urgent boolean,
  start_at timestamptz, accepted_at timestamptz, picked_at timestamptz, done_at timestamptz, cancelled boolean,
  accept_min numeric, pick_min numeric, done_min numeric)
language sql stable security definer set search_path = '' as $$
  select o.pickup_driver_id, 'pickup', o.id, o.customer, o.branch_name, coalesce(o.urgent, false),
         o.requested_at, o.pickup_accepted_at, o.collected_at, o.times[1], o.cancelled_at is not null,
         round((extract(epoch from o.pickup_accepted_at - o.requested_at) / 60)::numeric, 1),
         round((extract(epoch from o.collected_at - o.pickup_accepted_at) / 60)::numeric, 1),
         case when cardinality(o.times) >= 1 then round((extract(epoch from o.times[1] - o.collected_at) / 60)::numeric, 1) end
    from public.orders o
   where o.source = 'hotel' and o.pickup_driver_id is not null and o.pickup_accepted_at is not null
     and o.requested_at is not null and (o.pickup_accepted_at at time zone 'Asia/Riyadh')::date >= p_from
  union all
  select o.return_driver_id, 'return', o.id, o.customer, o.branch_name, coalesce(o.urgent, false),
         o.times[4], o.return_accepted_at, o.times[5], o.delivered_at, o.cancelled_at is not null,
         -- لو المغسلة عيّنته قبل ما يجهز الطلب، ما نحسب عليه وقت قبول
         case when cardinality(o.times) >= 4 and o.return_accepted_at >= o.times[4]
              then round((extract(epoch from o.return_accepted_at - o.times[4]) / 60)::numeric, 1) end,
         case when cardinality(o.times) >= 5 then round((extract(epoch from o.times[5] - greatest(o.return_accepted_at, o.times[4])) / 60)::numeric, 1) end,
         case when cardinality(o.times) >= 5 and o.delivered_at is not null then round((extract(epoch from o.delivered_at - o.times[5]) / 60)::numeric, 1) end
    from public.orders o
   where o.source = 'hotel' and o.return_driver_id is not null and o.return_accepted_at is not null
     and (o.return_accepted_at at time zone 'Asia/Riyadh')::date >= p_from
$$;
revoke all on function private.driver_legs(date) from public, anon, authenticated;

-- ملخص لكل مندوب
create or replace function public.staff_driver_performance(p_months integer default 6, p_accept_min integer default 15, p_trip_min integer default 60)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n   integer := least(greatest(coalesce(p_months, 6), 1), 12);
  am  integer := least(greatest(coalesce(p_accept_min, 15), 1), 1440);
  tm  integer := least(greatest(coalesce(p_trip_min, 60), 1), 1440);
  ms  date := (date_trunc('month', now() at time zone 'Asia/Riyadh') - make_interval(months => n - 1))::date;
  res jsonb;
begin
  if not private.sp('reports') then raise exception 'NOT_ALLOWED'; end if;
  with l as (select * from private.driver_legs(ms)),
  -- كل خطوة تنحسب مرة: متأخرة أو لا
  checks as (
    select driver_id, accept_min v, am lim from l where accept_min is not null
    union all select driver_id, pick_min, tm from l where kind = 'pickup' and pick_min is not null
    union all select driver_id, done_min, tm from l where kind = 'return' and done_min is not null
  ),
  per as (
    select p.id, p.name, p.username, p.active, p.available, lp.name laundry,
      (select count(*) from l where l.driver_id = p.id and l.kind = 'pickup' and l.picked_at is not null) pickups,
      (select count(*) from l where l.driver_id = p.id and l.kind = 'return' and l.done_at is not null) deliveries,
      (select round(avg(accept_min)) from l where l.driver_id = p.id and l.kind = 'pickup') accept_pickup,
      (select round(avg(pick_min)) from l where l.driver_id = p.id and l.kind = 'pickup') to_facility,
      (select round(avg(done_min)) from l where l.driver_id = p.id and l.kind = 'pickup') to_laundry,
      (select round(avg(accept_min)) from l where l.driver_id = p.id and l.kind = 'return') accept_return,
      (select round(avg(done_min)) from l where l.driver_id = p.id and l.kind = 'return') to_deliver,
      (select max(accept_min) from l where l.driver_id = p.id) worst_accept,
      (select count(*) from checks c where c.driver_id = p.id) steps,
      (select count(*) from checks c where c.driver_id = p.id and c.v > c.lim) late,
      (select count(*) from public.orders o where o.cancelled_at is null and o.delivered_at is null
          and ((o.pickup_driver_id = p.id and o.stage is null) or (o.return_driver_id = p.id and o.stage in (3, 4)))) open_now,
      (select max(greatest(accepted_at, picked_at, done_at)) from l where l.driver_id = p.id) last_at
    from public.profiles p left join public.profiles lp on lp.id = p.laundry_id
    where p.role = 'driver'
  )
  select jsonb_build_object(
    'months', n, 'accept_min', am, 'trip_min', tm,
    'kpis', jsonb_build_object(
      'accept_avg', (select round(avg(accept_min)) from l),
      'to_facility_avg', (select round(avg(pick_min)) from l where kind = 'pickup'),
      'to_deliver_avg', (select round(avg(done_min)) from l where kind = 'return'),
      'trips', (select count(*) from l where (kind = 'pickup' and picked_at is not null) or (kind = 'return' and done_at is not null)),
      'steps', (select count(*) from checks),
      'late', (select count(*) from checks where v > lim)),
    'drivers', (select coalesce(jsonb_agg(to_jsonb(per) - 'username' || jsonb_build_object('username', per.username,
                  'late_pct', case when per.steps > 0 then round(100.0 * per.late / per.steps) end)
                order by per.pickups + per.deliveries desc, per.name), '[]') from per),
    -- مدة الغسيل في كل مغسلة (من وصول الطلب لين يجهز)
    'laundries', (select coalesce(jsonb_agg(x order by x.orders desc), '[]') from (
        select coalesce(p.name, 'غير موزع') name, count(*) orders,
               round((avg(extract(epoch from o.times[4] - o.times[1])) / 3600)::numeric, 1) wash_hours,
               round((avg(extract(epoch from o.times[1] - o.collected_at)) / 60)::numeric) wait_receive_min
          from public.orders o left join public.profiles p on p.id = o.laundry_id
         where o.source = 'hotel' and cardinality(o.times) >= 4 and (o.times[4] at time zone 'Asia/Riyadh')::date >= ms
         group by p.name) x)
  ) into res;
  return res;
end $$;
revoke execute on function public.staff_driver_performance(integer, integer, integer) from public, anon;
grant execute on function public.staff_driver_performance(integer, integer, integer) to authenticated;

-- مشاوير مندوب واحد (آخر 200) لتفاصيله
create or replace function public.staff_driver_trips(p_driver uuid, p_months integer default 6)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n  integer := least(greatest(coalesce(p_months, 6), 1), 12);
  ms date := (date_trunc('month', now() at time zone 'Asia/Riyadh') - make_interval(months => n - 1))::date;
begin
  if not private.sp('reports') then raise exception 'NOT_ALLOWED'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) - 'driver_id' order by x.accepted_at desc), '[]')
            from (select * from private.driver_legs(ms) where driver_id = p_driver order by accepted_at desc limit 200) x);
end $$;
revoke execute on function public.staff_driver_trips(uuid, integer) from public, anon;
grant execute on function public.staff_driver_trips(uuid, integer) to authenticated;
