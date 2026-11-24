-- =====================================================
-- داشبورد إدارة لاندريا
--   1) صلاحيات الفريق (profiles.staff_perms)
--   2) قراءة بيانات المنصة للفريق حسب الصلاحية
--   3) الأسعار والإعدادات: من الفريق بس (بدل المغاسل)
--   4) الباحث الميداني: المغاسل المرصودة + سجل الزيارات
--   5) تقارير مجمّعة من السيرفر (نظرة عامة، المغاسل والمنشآت، المالية)
--
--   الصلاحيات:
--     overview   النظرة العامة والتقارير
--     laundries  المغاسل المسجلة
--     facilities المنشآت المسجلة
--     orders     كل الطلبات
--     finance    الفواتير والمستحقات
--     prices     الأسعار وإعدادات المستعجل
--     research   كل الرصد الميداني + أداء الباحثين
--     field      يرصد المغاسل بنفسه (الباحث الميداني)
--     team       إدارة الفريق وصلاحياتهم
-- =====================================================

-- ---------- 1) صلاحيات الفريق ----------
alter table public.profiles
  add column staff_perms text[] not null default '{}'
    check (staff_perms <@ array['overview', 'laundries', 'facilities', 'orders', 'finance', 'prices', 'research', 'field', 'team']),
  add column staff_title text check (staff_title is null or length(staff_title) <= 60);

create function private.sp(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p = any (staff_perms) from public.profiles
                    where id = (select auth.uid()) and active and role = 'staff'), false)
$$;
create function private.sp_any(p text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select staff_perms && p from public.profiles
                    where id = (select auth.uid()) and active and role = 'staff'), false)
$$;
grant execute on function private.sp(text), private.sp_any(text[]) to authenticated;

-- ---------- 2) القراءة ----------
create policy profiles_staff_read on public.profiles for select
  using ((select private.sp_any(array['laundries', 'facilities', 'team', 'research', 'orders', 'finance'])));
create policy facilities_staff_read on public.facilities for select
  using ((select private.sp_any(array['laundries', 'facilities', 'orders', 'finance'])));
create policy branches_staff_read on public.branches for select
  using ((select private.sp_any(array['laundries', 'facilities', 'orders', 'finance', 'research'])));
create policy orders_staff_read on public.orders for select
  using ((select private.sp_any(array['orders', 'finance'])));
create policy invoice_payments_staff_read on public.invoice_payments for select
  using ((select private.sp('finance')));

-- ---------- 3) الأسعار والإعدادات ----------
-- المغاسل ما تعدّل الأسعار: بس فريق لاندريا اللي عنده «prices»
alter policy price_items_admin on public.price_items
  using ((select private.sp('prices'))) with check ((select private.sp('prices')));
alter table public.price_items add constraint price_items_price_range check (price is null or (price >= 0 and price <= 100000));
create policy app_settings_staff_write on public.app_settings for update
  using ((select private.sp('prices'))) with check ((select private.sp('prices')));
alter table public.app_settings
  add constraint app_settings_multiplier_range check (urgent_multiplier >= 1 and urgent_multiplier <= 5),
  add constraint app_settings_hours_range check (urgent_hours >= 1 and urgent_hours <= 72);

-- ---------- 4) الرصد الميداني ----------
create table public.field_leads (
  id            bigint generated always as identity primary key,
  created_by    uuid not null references public.profiles (id),
  name          text not null check (length(trim(name)) between 2 and 120),
  owner_name    text check (length(owner_name) <= 100),
  phone         text check (length(phone) <= 20),
  kind          text not null default 'traditional' check (kind in ('traditional', 'industrial', 'dry_clean', 'self_service', 'other')),
  services      text[] not null default '{}' check (services <@ array['wash', 'iron', 'dry_clean', 'carpets', 'curtains', 'uniforms', 'bedding']),
  machines      integer check (machines between 0 and 1000),
  capacity_kg   integer check (capacity_kg between 0 and 1000000),
  employees     integer check (employees between 0 and 5000),
  serves_hotels boolean not null default false,
  has_delivery  boolean not null default false,
  has_license   boolean not null default false,
  hours         text check (length(hours) <= 100),
  price_level   text check (price_level in ('low', 'mid', 'high')),
  rating        smallint check (rating between 1 and 5),
  status        text not null default 'new' check (status in ('new', 'contacted', 'visited', 'interested', 'negotiating', 'signed', 'rejected')),
  next_followup date,
  district      text check (length(district) <= 80),
  street        text check (length(street) <= 120),
  address       text check (length(address) <= 300),
  lat           double precision not null,
  lng           double precision not null,
  notes         text check (length(notes) <= 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (lat between 24.30 and 25.20 and lng between 46.20 and 47.30)
);
create index field_leads_by on public.field_leads (created_by);
create index field_leads_status on public.field_leads (status);
create trigger field_leads_touch before update on public.field_leads
  for each row execute function private.touch_updated_at();

create table public.lead_events (
  id           bigint generated always as identity primary key,
  lead_id      bigint not null references public.field_leads (id) on delete cascade,
  by_user      uuid not null references public.profiles (id),
  kind         text not null check (kind in ('visit', 'call', 'note', 'status')),
  note         text check (length(note) <= 500),
  status_after text check (status_after in ('new', 'contacted', 'visited', 'interested', 'negotiating', 'signed', 'rejected')),
  created_at   timestamptz not null default now()
);
create index lead_events_lead on public.lead_events (lead_id);
create index lead_events_at on public.lead_events (created_at);

alter table public.field_leads enable row level security;
alter table public.lead_events enable row level security;

-- الباحث يشوف رصداته بس، ومن عنده «research» يشوف الكل
create policy field_leads_select on public.field_leads for select using (
  (created_by = (select auth.uid()) and (select private.sp('field'))) or (select private.sp('research')));
create policy field_leads_insert on public.field_leads for insert with check (
  created_by = (select auth.uid()) and (select private.sp_any(array['field', 'research'])));
create policy field_leads_update on public.field_leads for update
  using ((created_by = (select auth.uid()) and (select private.sp('field'))) or (select private.sp('research')))
  with check ((created_by = (select auth.uid()) and (select private.sp('field'))) or (select private.sp('research')));

create policy lead_events_select on public.lead_events for select using (
  exists (select 1 from public.field_leads l where l.id = lead_id));
create policy lead_events_insert on public.lead_events for insert with check (
  by_user = (select auth.uid()) and exists (select 1 from public.field_leads l where l.id = lead_id));

-- تسجيل زيارة / اتصال / ملاحظة، وتغيير الحالة (يمشي بصلاحيات المستخدم، يعني نفس قواعد الرؤية)
create function public.lead_log(p_lead bigint, p_kind text, p_note text default null, p_status text default null, p_followup date default null)
returns public.lead_events
language plpgsql set search_path = '' as $$
declare
  l public.field_leads;
  e public.lead_events;
begin
  select * into l from public.field_leads where id = p_lead;
  if l.id is null then raise exception 'NOT_FOUND'; end if;
  if p_status is not null and p_status <> l.status then
    update public.field_leads set status = p_status where id = p_lead;
  end if;
  if p_followup is not null then
    update public.field_leads set next_followup = p_followup where id = p_lead;
  end if;
  insert into public.lead_events (lead_id, by_user, kind, note, status_after)
  values (p_lead, (select auth.uid()), p_kind, nullif(left(trim(coalesce(p_note, '')), 500), ''),
          case when p_status is not null and p_status <> l.status then p_status end)
  returning * into e;
  return e;
end $$;
revoke execute on function public.lead_log(bigint, text, text, text, date) from public, anon;
grant execute on function public.lead_log(bigint, text, text, text, date) to authenticated;

-- ---------- 5) التقارير ----------
-- حالة الطلب (نفس منطق tripStatus في الصفحات)
create function private.trip_status(o public.orders) returns text
language sql immutable set search_path = '' as $$
  select case
    when o.cancelled_at is not null then 'cancelled'
    when o.stage is null then case when o.pickup_driver_id is null then 'requested'
                                   when o.collected_at is null then 'to_hotel' else 'to_laundry' end
    when o.stage < 3 then 'washing'
    when o.stage = 3 then case when o.return_driver_id is not null then 'return_assigned' else 'ready' end
    else case when o.delivered_at is not null then 'delivered' else 'out' end
  end
$$;

create function public.staff_overview(p_days integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d      integer := least(greatest(coalesce(p_days, 30), 7), 365);
  today  date := (now() at time zone 'Asia/Riyadh')::date;
  t0     date;
  t1     date;
  res    jsonb;
  leads  jsonb := null;
begin
  if not private.sp('overview') then raise exception 'NOT_ALLOWED'; end if;
  t0 := today - (d - 1);
  t1 := t0 - d;

  if private.sp('research') then
    leads := jsonb_build_object(
      'total', (select count(*) from public.field_leads),
      'new_in_period', (select count(*) from public.field_leads where (created_at at time zone 'Asia/Riyadh')::date >= t0),
      'visits_in_period', (select count(*) from public.lead_events where kind = 'visit' and (created_at at time zone 'Asia/Riyadh')::date >= t0),
      'by_status', (select coalesce(jsonb_object_agg(status, c), '{}') from (select status, count(*) c from public.field_leads group by status) s),
      'followups_due', (select count(*) from public.field_leads where next_followup <= today and status not in ('signed', 'rejected')),
      'by_researcher', (select coalesce(jsonb_agg(r order by r.leads desc), '[]') from (
          select p.name, count(l.id) as leads,
                 count(l.id) filter (where l.status = 'signed') as signed,
                 (select count(*) from public.lead_events e where e.by_user = p.id and e.kind = 'visit'
                     and (e.created_at at time zone 'Asia/Riyadh')::date >= t0) as visits
            from public.profiles p left join public.field_leads l on l.created_by = p.id
           where p.role = 'staff' and ('field' = any (p.staff_perms) or 'research' = any (p.staff_perms))
           group by p.id, p.name) r),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', g.dy, 'leads', coalesce(c.n, 0)) order by g.dy), '[]')
                  from generate_series(t0, today, '1 day') g(dy)
                  left join (select (created_at at time zone 'Asia/Riyadh')::date as dy, count(*) n from public.field_leads group by 1) c on c.dy = g.dy::date)
    );
  end if;

  select jsonb_build_object(
    'days', d,
    'generated_at', now(),
    'laundries', jsonb_build_object(
      'total', (select count(*) from public.profiles where role = 'admin'),
      'active', (select count(*) from public.profiles where role = 'admin' and active),
      'ready', (select count(*) from public.profiles p join public.facilities f on f.id = p.id
                 where p.role = 'admin' and p.active and private.facility_complete(f)),
      'branches', (select count(*) from public.branches b join public.profiles p on p.id = b.owner_id where p.role = 'admin' and b.active),
      'drivers', (select count(*) from public.profiles where role = 'driver' and active)),
    'facilities', jsonb_build_object(
      'total', (select count(*) from public.profiles where role = 'hotel' and org_id is null),
      'active', (select count(*) from public.profiles where role = 'hotel' and org_id is null and active),
      'branches', (select count(*) from public.branches b join public.profiles p on p.id = b.owner_id where p.role = 'hotel' and b.active),
      'by_type', (select coalesce(jsonb_agg(jsonb_build_object('type', coalesce(t, 'غير محدد'), 'n', n) order by n desc), '[]')
                    from (select case when f.facility_type = 'other' then coalesce(nullif(trim(f.facility_type_other), ''), 'other') else f.facility_type end t, count(*) n
                            from public.facilities f join public.profiles p on p.id = f.id where p.role = 'hotel' group by 1) x)),
    'orders', (
      select jsonb_build_object(
        'total', count(*) filter (where cancelled_at is null),
        'cancelled', count(*) filter (where cancelled_at is not null),
        'active', count(*) filter (where cancelled_at is null and delivered_at is null),
        'delivered', count(*) filter (where delivered_at is not null),
        'period', count(*) filter (where cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date >= t0),
        'prev', count(*) filter (where cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date between t1 and t0 - 1),
        'pieces_period', coalesce(sum(items) filter (where cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date >= t0), 0),
        'pieces_prev', coalesce(sum(items) filter (where cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date between t1 and t0 - 1), 0),
        'urgent_period', count(*) filter (where urgent and cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date >= t0),
        'cancelled_period', count(*) filter (where cancelled_at is not null and (requested_at at time zone 'Asia/Riyadh')::date >= t0),
        'amount_period', coalesce(sum(amount) filter (where cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date >= t0), 0),
        'priced_period', count(*) filter (where amount is not null and cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date >= t0),
        'avg_hours', (select round((avg(extract(epoch from delivered_at - requested_at)) / 3600)::numeric, 1)
                        from public.orders where source = 'hotel' and delivered_at is not null and (delivered_at at time zone 'Asia/Riyadh')::date >= t0))
      from public.orders where source = 'hotel'),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', g.dy, 'orders', coalesce(c.n, 0), 'pieces', coalesce(c.p, 0), 'urgent', coalesce(c.u, 0)) order by g.dy), '[]')
                from generate_series(t0, today, '1 day') g(dy)
                left join (select (requested_at at time zone 'Asia/Riyadh')::date as dy, count(*) n, sum(items) p, count(*) filter (where urgent) u
                             from public.orders where source = 'hotel' and cancelled_at is null group by 1) c on c.dy = g.dy::date),
    'status', (select coalesce(jsonb_object_agg(s, c), '{}')
                 from (select private.trip_status(o) s, count(*) c from public.orders o where source = 'hotel' group by 1) x),
    'by_laundry', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                     select coalesce(p.name, 'غير موزع') name, count(*) n, coalesce(sum(o.items), 0) pieces
                       from public.orders o left join public.profiles p on p.id = o.laundry_id
                      where o.source = 'hotel' and o.cancelled_at is null and (o.requested_at at time zone 'Asia/Riyadh')::date >= t0
                      group by p.name order by n desc limit 8) x),
    'by_facility', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                      select o.customer name, count(*) n, coalesce(sum(o.items), 0) pieces
                        from public.orders o
                       where o.source = 'hotel' and o.cancelled_at is null and (o.requested_at at time zone 'Asia/Riyadh')::date >= t0
                       group by o.customer order by n desc limit 8) x),
    'by_district', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
                      select coalesce(nullif(trim(b.district), ''), 'غير محدد') name, count(*) n
                        from public.orders o left join public.branches b on b.id = o.branch_id
                       where o.source = 'hotel' and o.cancelled_at is null and (o.requested_at at time zone 'Asia/Riyadh')::date >= t0
                       group by 1 order by n desc limit 8) x),
    'peak', (select coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'hour', hr, 'n', n)), '[]')
               from (select extract(dow from requested_at at time zone 'Asia/Riyadh')::int dow,
                            extract(hour from requested_at at time zone 'Asia/Riyadh')::int hr, count(*) n
                       from public.orders where source = 'hotel' and cancelled_at is null
                        and (requested_at at time zone 'Asia/Riyadh')::date >= t0 group by 1, 2) x),
    'leads', leads
  ) into res;
  return res;
end $$;
revoke execute on function public.staff_overview(integer) from public, anon;
grant execute on function public.staff_overview(integer) to authenticated;

-- أرقام كل مغسلة وكل منشأة (الطلبات، القطع، آخر طلب، متوسط الوقت)
create function public.staff_entity_stats()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sp_any(array['laundries', 'facilities']) then raise exception 'NOT_ALLOWED'; end if;
  return jsonb_build_object(
    'laundries', (select coalesce(jsonb_agg(x), '[]') from (
        select o.laundry_id id, count(*) filter (where o.cancelled_at is null) orders,
               count(*) filter (where o.cancelled_at is null and o.delivered_at is null) active,
               coalesce(sum(o.items) filter (where o.cancelled_at is null), 0) pieces,
               max(o.requested_at) last_order,
               round((avg(extract(epoch from o.delivered_at - o.requested_at)) / 3600)::numeric, 1) avg_hours
          from public.orders o where o.source = 'hotel' and o.laundry_id is not null group by o.laundry_id) x),
    'facilities', (select coalesce(jsonb_agg(x), '[]') from (
        select o.hotel_id id, count(*) filter (where o.cancelled_at is null) orders,
               count(*) filter (where o.cancelled_at is null and o.delivered_at is null) active,
               coalesce(sum(o.items) filter (where o.cancelled_at is null), 0) pieces,
               count(*) filter (where o.urgent and o.cancelled_at is null) urgent,
               max(o.requested_at) last_order
          from public.orders o where o.source = 'hotel' and o.hotel_id is not null group by o.hotel_id) x));
end $$;
revoke execute on function public.staff_entity_stats() from public, anon;
grant execute on function public.staff_entity_stats() to authenticated;

-- الفواتير الشهرية لكل منشأة (الطلبات المسلّمة)، وتسجيل السداد
create function public.staff_finance()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sp('finance') then raise exception 'NOT_ALLOWED'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'hotel_id', g.hotel_id, 'name', g.name, 'facility_type', g.facility_type,
            'month', to_char(g.mth, 'YYYY-MM-DD'), 'orders', g.orders, 'pieces', g.pieces,
            'amount', g.amount, 'pending', g.pending,
            'paid', exists (select 1 from public.invoice_payments ip where ip.hotel_id = g.hotel_id and ip.month = g.mth))
          order by g.mth desc, g.name), '[]')
    from (
      select o.hotel_id, coalesce(f.brand_name, p.name) as name, f.facility_type,
             date_trunc('month', o.delivered_at at time zone 'Asia/Riyadh')::date as mth,
             count(*) orders, coalesce(sum(o.items), 0) pieces,
             coalesce(sum(o.amount), 0) amount, count(*) filter (where o.amount is null) pending
        from public.orders o
        join public.profiles p on p.id = o.hotel_id
        left join public.facilities f on f.id = o.hotel_id
       where o.source = 'hotel' and o.delivered_at is not null
       group by o.hotel_id, f.brand_name, p.name, f.facility_type, date_trunc('month', o.delivered_at at time zone 'Asia/Riyadh')::date
    ) g);
end $$;
revoke execute on function public.staff_finance() from public, anon;
grant execute on function public.staff_finance() to authenticated;

create function public.staff_set_paid(p_hotel uuid, p_month date, p_paid boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date;
begin
  if not private.sp('finance') then raise exception 'NOT_ALLOWED'; end if;
  if p_paid then
    if not exists (select 1 from public.invoice_payments where hotel_id = p_hotel and month = m) then
      insert into public.invoice_payments (hotel_id, month) values (p_hotel, m);
    end if;
  else
    delete from public.invoice_payments where hotel_id = p_hotel and month = m;
  end if;
end $$;
revoke execute on function public.staff_set_paid(uuid, date, boolean) from public, anon;
grant execute on function public.staff_set_paid(uuid, date, boolean) to authenticated;
