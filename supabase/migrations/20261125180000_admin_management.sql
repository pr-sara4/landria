-- =====================================================
-- إدارة لاندريا: الأدوار والصلاحيات (عرض/إنشاء/تعديل/حذف/اعتماد)، الأقسام، الفروع،
-- مناطق التغطية، وتقارير الأداء
--
-- الصلاحية = نص: «القسم» للعرض، و«القسم.إجراء» للإجراءات (مثل prices.edit)
-- كل إجراء يطبّقه السيرفر (RLS أو الدوال)، مو بس إخفاء أزرار
-- =====================================================

-- ---------- 1) الأدوار + قائمة الصلاحيات الموسّعة ----------
alter table public.profiles drop constraint profiles_staff_perms_check;
alter table public.profiles add constraint profiles_staff_perms_check check (staff_perms <@ array[
  'overview', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'research', 'field', 'team',
  'zones', 'branches', 'departments', 'roles', 'reports',
  'laundries.edit', 'facilities.edit', 'finance.approve', 'expenses.create', 'expenses.delete', 'prices.edit',
  'team.create', 'team.edit', 'zones.create', 'zones.edit', 'branches.create', 'branches.edit',
  'departments.create', 'departments.edit', 'roles.edit']);

create table public.staff_roles (
  key    text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name   text not null check (length(name) between 2 and 60),
  note   text check (length(note) <= 200),
  perms  text[] not null,
  locked boolean not null default false,
  sort   integer not null default 0,
  check (perms <@ array[
    'overview', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'research', 'field', 'team',
    'zones', 'branches', 'departments', 'roles', 'reports',
    'laundries.edit', 'facilities.edit', 'finance.approve', 'expenses.create', 'expenses.delete', 'prices.edit',
    'team.create', 'team.edit', 'zones.create', 'zones.edit', 'branches.create', 'branches.edit',
    'departments.create', 'departments.edit', 'roles.edit'])
);

insert into public.staff_roles (key, name, note, locked, sort, perms) values
 ('owner', 'مدير النظام', 'كل الصلاحيات مفتوحة دايمًا وما تتعدّل', true, 1, array[
    'overview', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'research', 'field', 'team',
    'zones', 'branches', 'departments', 'roles', 'reports',
    'laundries.edit', 'facilities.edit', 'finance.approve', 'expenses.create', 'expenses.delete', 'prices.edit',
    'team.create', 'team.edit', 'zones.create', 'zones.edit', 'branches.create', 'branches.edit',
    'departments.create', 'departments.edit', 'roles.edit']),
 ('ops', 'مدير عمليات', 'المغاسل والمنشآت والطلبات والمناطق والفروع', false, 2, array[
    'overview', 'laundries', 'laundries.edit', 'facilities', 'facilities.edit', 'orders', 'research', 'zones', 'zones.create', 'zones.edit',
    'branches', 'branches.create', 'branches.edit', 'departments', 'reports']),
 ('finance', 'مالية', 'الفواتير والمصروفات والأسعار', false, 3, array[
    'overview', 'orders', 'finance', 'finance.approve', 'expenses', 'expenses.create', 'expenses.delete', 'prices', 'prices.edit', 'reports']),
 ('supervisor', 'مشرف رصد ميداني', 'يتابع كل الباحثين وأداءهم', false, 4, array['overview', 'research', 'field', 'zones', 'reports']),
 ('researcher', 'باحث ميداني', 'يرصد المغاسل ويتابع رصداته بس', false, 5, array['field', 'zones']);

-- ---------- 2) الأقسام + فروع لاندريا ----------
create table public.staff_departments (
  id         bigint generated always as identity primary key,
  name       text not null unique check (length(name) between 2 and 60),
  manager_id uuid references public.profiles (id),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.landria_branches (
  id         bigint generated always as identity primary key,
  name       text not null unique check (length(name) between 2 and 60),
  city       text not null default 'الرياض' check (length(city) <= 40),
  manager_id uuid references public.profiles (id),
  status     text not null default 'setup' check (status in ('setup', 'active')),
  hq         boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles
  add column staff_role text references public.staff_roles (key),
  add column staff_dept bigint references public.staff_departments (id),
  add column staff_branch bigint references public.landria_branches (id);

insert into public.staff_departments (name) values ('الإدارة'), ('التشغيل'), ('المالية'), ('الرصد الميداني');
insert into public.landria_branches (name, city, status, hq) values ('المركز الرئيسي', 'الرياض', 'active', true);

-- ---------- 3) مناطق التغطية ----------
create table public.coverage_zones (
  id         bigint generated always as identity primary key,
  name       text not null unique check (length(name) between 2 and 60),
  branch_id  bigint references public.landria_branches (id),
  districts  text[] not null default '{}',
  hours      text check (length(hours) <= 60),
  active     boolean not null default false,
  polygon    jsonb check (polygon is null or (jsonb_typeof(polygon) = 'array' and jsonb_array_length(polygon) between 3 and 200)),
  created_at timestamptz not null default now()
);

-- هل الموقع داخل منطقة مفعّلة؟ (لو ما فيه أي منطقة مفعّلة بحدود، التغطية مفتوحة للكل)
create function private.zone_covers(p_lat double precision, p_lng double precision) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  z record; pts jsonb; n integer; i integer; j integer; inside boolean;
  xi double precision; yi double precision; xj double precision; yj double precision;
begin
  if not exists (select 1 from public.coverage_zones where active and polygon is not null) then return true; end if;
  for z in select polygon from public.coverage_zones where active and polygon is not null loop
    pts := z.polygon; n := jsonb_array_length(pts); inside := false; j := n - 1;
    for i in 0 .. n - 1 loop
      yi := (pts -> i ->> 0)::double precision; xi := (pts -> i ->> 1)::double precision;
      yj := (pts -> j ->> 0)::double precision; xj := (pts -> j ->> 1)::double precision;
      if ((yi > p_lat) <> (yj > p_lat)) and (p_lng < (xj - xi) * (p_lat - yi) / (yj - yi) + xi) then inside := not inside; end if;
      j := i;
    end loop;
    if inside then return true; end if;
  end loop;
  return false;
end $$;

-- ---------- 4) RLS ----------
alter table public.staff_roles enable row level security;
alter table public.staff_departments enable row level security;
alter table public.landria_branches enable row level security;
alter table public.coverage_zones enable row level security;

create policy staff_roles_select on public.staff_roles for select using ((select private.sp_any(array['roles', 'team'])));
create policy departments_select on public.staff_departments for select using ((select private.sp_any(array['departments', 'team'])));
create policy departments_insert on public.staff_departments for insert with check ((select private.sp('departments.create')));
create policy departments_update on public.staff_departments for update
  using ((select private.sp('departments.edit'))) with check ((select private.sp('departments.edit')));
create policy lbranches_select on public.landria_branches for select using ((select private.sp_any(array['branches', 'team', 'zones'])));
create policy lbranches_insert on public.landria_branches for insert with check ((select private.sp('branches.create')));
create policy lbranches_update on public.landria_branches for update
  using ((select private.sp('branches.edit'))) with check ((select private.sp('branches.edit')));
create policy zones_select on public.coverage_zones for select using ((select private.sp('zones')));
create policy zones_insert on public.coverage_zones for insert with check ((select private.sp('zones.create')));
create policy zones_update on public.coverage_zones for update
  using ((select private.sp('zones.edit'))) with check ((select private.sp('zones.edit')));

revoke all on public.staff_roles, public.staff_departments, public.landria_branches, public.coverage_zones from anon;
revoke delete, truncate, references, trigger on public.staff_roles, public.staff_departments, public.landria_branches, public.coverage_zones from authenticated;
revoke insert, update on public.staff_roles from authenticated;   -- الأدوار تتعدّل من الدالة بس

-- الفريق يقرا قسم وفرع زملائه
create policy profiles_staff_read_team on public.profiles for select using ((select private.sp_any(array['departments', 'branches', 'roles'])));

-- ---------- 5) الأعضاء الحاليين: دور وقسم وفرع + الصلاحيات الجديدة ----------
update public.profiles set staff_role = 'owner', staff_dept = (select id from public.staff_departments where name = 'الإدارة'),
       staff_branch = (select id from public.landria_branches where hq limit 1),
       staff_perms = (select perms from public.staff_roles where key = 'owner')
 where role = 'staff' and 'team' = any (staff_perms);
update public.profiles set staff_role = 'researcher', staff_perms = (select perms from public.staff_roles where key = 'researcher')
 where role = 'staff' and staff_role is null and staff_perms = array['field'];

-- ---------- 6) الإجراءات تتطلب صلاحية الإجراء ----------
alter policy price_items_admin on public.price_items
  using ((select private.sp('prices.edit'))) with check ((select private.sp('prices.edit')));
alter policy app_settings_staff_write on public.app_settings
  using ((select private.sp('prices.edit'))) with check ((select private.sp('prices.edit')));

alter policy expenses_select on public.expenses using ((select private.sp('expenses')));
alter policy expenses_insert on public.expenses with check (created_by = (select auth.uid()) and (select private.sp('expenses.create')));
alter policy expenses_update on public.expenses using (false) with check (false);
alter policy expenses_delete on public.expenses using ((select private.sp('expenses.delete')));

create or replace function public.staff_set_paid(p_hotel uuid, p_month date, p_paid boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date;
begin
  if not private.sp('finance.approve') then raise exception 'NOT_ALLOWED'; end if;
  if p_paid then
    if not exists (select 1 from public.invoice_payments where hotel_id = p_hotel and month = m) then
      insert into public.invoice_payments (hotel_id, month) values (p_hotel, m);
    end if;
  else
    delete from public.invoice_payments where hotel_id = p_hotel and month = m;
  end if;
end $$;

-- ملخص الشهر: المصروفات والربح لمن عنده «expenses»
create or replace function public.staff_month_summary()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m0  date := date_trunc('month', now() at time zone 'Asia/Riyadh')::date;
  m1  date := (date_trunc('month', now() at time zone 'Asia/Riyadh') - interval '1 month')::date;
  m2  date := (date_trunc('month', now() at time zone 'Asia/Riyadh') + interval '1 month')::date;
  fin boolean := private.sp('expenses');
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

-- تعديل صلاحيات دور: ينطبق فورًا على كل أعضائه
create function public.staff_save_role(p_key text, p_perms text[])
returns public.staff_roles
language plpgsql security definer set search_path = '' as $$
declare r public.staff_roles;
begin
  if not private.sp('roles.edit') then raise exception 'NOT_ALLOWED'; end if;
  if p_perms is null or cardinality(p_perms) = 0 then raise exception 'BAD_PERMS'; end if;
  select * into r from public.staff_roles where key = p_key;
  if r.key is null then raise exception 'NOT_FOUND'; end if;
  if r.locked then raise exception 'NOT_ALLOWED'; end if;
  update public.staff_roles set perms = (select array_agg(distinct x order by x) from unnest(p_perms) x) where key = p_key returning * into r;
  update public.profiles set staff_perms = r.perms where role = 'staff' and staff_role = p_key;
  return r;
end $$;
revoke execute on function public.staff_save_role(text, text[]) from public, anon;
grant execute on function public.staff_save_role(text, text[]) to authenticated;

-- ---------- 7) الطلب من خارج مناطق التغطية ما ينقبل ----------
create or replace function public.hotel_create_order(p_branch_id bigint, p_lines jsonb, p_urgent boolean default false, p_notes text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me    public.profiles := private.require_role('hotel');
  v_org uuid := coalesce(me.org_id, me.id);
  b     public.branches;
  f     public.facilities;
  lb    public.branches;
  pl    record;
  r     public.orders;
begin
  if me.branch_id is not null and not ('new' = any (me.perms)) then raise exception 'NOT_ALLOWED'; end if;
  select * into f from public.facilities where id = v_org;
  if not private.facility_complete(f) then raise exception 'PROFILE_INCOMPLETE'; end if;
  select * into b from public.branches where id = p_branch_id and owner_id = v_org and active;
  if b.id is null then raise exception 'BAD_BRANCH'; end if;
  if me.branch_id is not null and me.branch_id <> b.id then raise exception 'NOT_ALLOWED'; end if;
  if not private.zone_covers(b.lat, b.lng) then raise exception 'OUT_OF_COVERAGE'; end if;
  select * into pl from private.order_lines(p_lines, coalesce(p_urgent, false));

  select lbr.* into lb
    from public.branches lbr
    join public.profiles p on p.id = lbr.owner_id and p.role = 'admin' and p.active
    join public.facilities lf on lf.id = p.id
   where lbr.active and private.facility_complete(lf)
   order by power(lbr.lat - b.lat, 2) + power((lbr.lng - b.lng) * cos(radians(b.lat)), 2)
   limit 1;
  if lb.id is null then raise exception 'NO_LAUNDRY'; end if;

  insert into public.orders (source, customer, customer_type, phone, address, items, notes, hotel_id, requested_at,
                             urgent, branch_id, branch_name, lat, lng, lines, amount, laundry_id, laundry_branch_id, ordered_by)
  values ('hotel', left(coalesce(nullif(trim(f.brand_name), ''), me.name), 120),
          case when f.facility_type = 'other' then left(trim(f.facility_type_other), 40) else f.facility_type end,
          coalesce(nullif(trim(b.manager_phone), ''), nullif(trim(f.contact_phone), ''), me.phone),
          b.address, pl.o_items, nullif(left(trim(coalesce(p_notes, '')), 500), ''), v_org, now(),
          coalesce(p_urgent, false), b.id, b.name, b.lat, b.lng, pl.o_lines, pl.o_amount, lb.owner_id, lb.id, me.id)
  returning * into r;
  return r;
end $$;

-- ---------- 8) تقارير الأداء ----------
-- في الوقت: المستعجل خلال مدة المستعجل، والعادي خلال 72 ساعة من الطلب لين التسليم
create function public.staff_performance(p_months integer default 6)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n    integer := least(greatest(coalesce(p_months, 6), 1), 12);
  m0   date := date_trunc('month', now() at time zone 'Asia/Riyadh')::date;
  ms   date;
  urg  integer;
  res  jsonb;
begin
  if not private.sp('reports') then raise exception 'NOT_ALLOWED'; end if;
  ms := (m0 - make_interval(months => n - 1))::date;
  select urgent_hours into urg from public.app_settings where id = 1;
  urg := coalesce(urg, 6);
  select jsonb_build_object(
    'months', n,
    'kpis', (select jsonb_build_object(
        'avg_hours', round((avg(extract(epoch from delivered_at - requested_at)) / 3600)::numeric, 1),
        'on_time_pct', round(100.0 * count(*) filter (where delivered_at - requested_at <= case when urgent then make_interval(hours => urg) else interval '72 hours' end) / nullif(count(*), 0), 1),
        'delivered', count(*))
      from public.orders where source = 'hotel' and delivered_at is not null and (delivered_at at time zone 'Asia/Riyadh')::date >= ms),
    'cancel_pct', (select round(100.0 * count(*) filter (where cancelled_at is not null) / nullif(count(*), 0), 1)
                     from public.orders where source = 'hotel' and (requested_at at time zone 'Asia/Riyadh')::date >= ms),
    'urgent_pct', (select round(100.0 * count(*) filter (where urgent) / nullif(count(*), 0), 1)
                     from public.orders where source = 'hotel' and cancelled_at is null and (requested_at at time zone 'Asia/Riyadh')::date >= ms),
    'monthly', (select coalesce(jsonb_agg(jsonb_build_object('m', to_char(g.m, 'YYYY-MM-DD'),
                  'ordered', coalesce(a.n, 0), 'delivered', coalesce(d.n, 0)) order by g.m), '[]')
                from generate_series(ms, m0, interval '1 month') g(m)
                left join (select date_trunc('month', requested_at at time zone 'Asia/Riyadh')::date as m, count(*) n from public.orders
                            where source = 'hotel' and cancelled_at is null group by 1) a on a.m = g.m::date
                left join (select date_trunc('month', delivered_at at time zone 'Asia/Riyadh')::date as m, count(*) n from public.orders
                            where source = 'hotel' and delivered_at is not null group by 1) d on d.m = g.m::date),
    'laundries', (select coalesce(jsonb_agg(x order by x.orders desc), '[]') from (
        select coalesce(p.name, 'غير موزع') name, count(*) filter (where o.cancelled_at is null) orders,
               count(*) filter (where o.delivered_at is not null) delivered,
               count(*) filter (where o.cancelled_at is not null) cancelled,
               round((avg(extract(epoch from o.delivered_at - o.requested_at)) / 3600)::numeric, 1) avg_hours,
               round(100.0 * count(*) filter (where o.delivered_at - o.requested_at <= case when o.urgent then make_interval(hours => urg) else interval '72 hours' end)
                     / nullif(count(*) filter (where o.delivered_at is not null), 0), 1) on_time_pct
          from public.orders o left join public.profiles p on p.id = o.laundry_id
         where o.source = 'hotel' and (o.requested_at at time zone 'Asia/Riyadh')::date >= ms group by p.name) x),
    'drivers', (select coalesce(jsonb_agg(x order by x.deliveries + x.pickups desc), '[]') from (
        select p.name, p.id,
               (select count(*) from public.orders o where o.pickup_driver_id = p.id and o.collected_at is not null and (o.collected_at at time zone 'Asia/Riyadh')::date >= ms) pickups,
               (select count(*) from public.orders o where o.return_driver_id = p.id and o.delivered_at is not null and (o.delivered_at at time zone 'Asia/Riyadh')::date >= ms) deliveries,
               (select round((avg(extract(epoch from o.collected_at - o.pickup_accepted_at)) / 60)::numeric, 0) from public.orders o
                 where o.pickup_driver_id = p.id and o.collected_at is not null and o.pickup_accepted_at is not null and (o.collected_at at time zone 'Asia/Riyadh')::date >= ms) avg_pickup_min
          from public.profiles p where p.role = 'driver') x),
    'facilities', (select coalesce(jsonb_agg(x order by x.orders desc), '[]') from (
        select o.customer name, count(*) filter (where o.cancelled_at is null) orders,
               coalesce(sum(o.items) filter (where o.cancelled_at is null), 0) pieces,
               count(*) filter (where o.urgent and o.cancelled_at is null) urgent,
               round(100.0 * count(*) filter (where o.cancelled_at is not null) / nullif(count(*), 0), 1) cancel_pct
          from public.orders o where o.source = 'hotel' and (o.requested_at at time zone 'Asia/Riyadh')::date >= ms group by o.customer) x),
    'researchers', case when private.sp('research') then (select coalesce(jsonb_agg(x order by x.leads desc), '[]') from (
        select p.name, count(l.id) leads, count(l.id) filter (where l.status = 'signed') signed,
               (select count(*) from public.lead_events e where e.by_user = p.id and e.kind = 'visit' and (e.created_at at time zone 'Asia/Riyadh')::date >= ms) visits
          from public.profiles p left join public.field_leads l on l.created_by = p.id
         where p.role = 'staff' and 'field' = any (p.staff_perms) group by p.id, p.name) x) end
  ) into res;
  return res;
end $$;
revoke execute on function public.staff_performance(integer) from public, anon;
grant execute on function public.staff_performance(integer) to authenticated;
