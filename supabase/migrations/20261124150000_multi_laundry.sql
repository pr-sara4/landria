-- =====================================================
-- أكثر من مغسلة في لاندريا
-- - كل مغسلة = حساب دوره admin، تسجّل بنفسها (بيانات + فروع)
-- - طلب المنشأة يروح تلقائيًا لأقرب فرع مغسلة لموقع فرع المنشأة
-- - كل مغسلة تشوف طلباتها ومناديبها بس، والمندوب يتبع مغسلته
-- - نحفظ نوع المنشأة في الطلب (فندق / شقق مفروشة / مطعم) عشان يظهر للمغسلة
-- =====================================================

alter table public.profiles add column laundry_id uuid references public.profiles (id) on delete set null;
comment on column public.profiles.laundry_id is 'للمندوب: المغسلة اللي يتبعها';

alter table public.orders
  add column laundry_id        uuid references public.profiles (id) on delete set null,
  add column laundry_branch_id bigint references public.branches (id) on delete set null,
  add column customer_type     text;
create index orders_laundry_idx on public.orders (laundry_id, id);

-- كل الموجود يتبع المغسلة الأولى
update public.orders set laundry_id = (select id from public.profiles where role = 'admin' order by created_at limit 1)
 where laundry_id is null;
update public.profiles set laundry_id = (select id from public.profiles where role = 'admin' order by created_at limit 1)
 where role = 'driver' and laundry_id is null;
update public.orders o set customer_type = f.facility_type
  from public.facilities f where f.id = o.hotel_id and o.customer_type is null;

-- المغسلة اللي يتبعها الحساب الحالي (المغسلة نفسها، أو مغسلة المندوب)
create function private.my_laundry() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when role = 'admin' then id when role = 'driver' then laundry_id end
    from public.profiles where id = (select auth.uid()) and active
$$;
grant execute on function private.my_laundry() to authenticated;

-- ============ الصلاحيات ============
alter policy orders_select on public.orders using (
  case (select private.my_role())
    when 'admin' then laundry_id = (select auth.uid())
    when 'hotel' then hotel_id = (select auth.uid())
    when 'driver' then source = 'hotel' and laundry_id = (select private.my_laundry()) and (
         pickup_driver_id = (select auth.uid())
      or return_driver_id = (select auth.uid())
      or (cancelled_at is null and stage is null and pickup_driver_id is null)
      or (cancelled_at is null and stage = 3 and return_driver_id is null))
    else false
  end
);
-- المغسلة ما تضيف طلبات بنفسها
alter policy orders_admin_insert on public.orders with check (false);
alter policy orders_admin_update on public.orders
  using ((select private.my_role()) = 'admin' and laundry_id = (select auth.uid()))
  with check ((select private.my_role()) = 'admin' and laundry_id = (select auth.uid()));
revoke insert on public.orders from authenticated;

alter policy profiles_select on public.profiles
  using (id = (select auth.uid())
      or ((select private.my_role()) = 'admin' and laundry_id = (select auth.uid())));

-- ============ طلب المنشأة: يروح لأقرب مغسلة ============
create or replace function public.hotel_create_order(p_branch_id bigint, p_lines jsonb, p_urgent boolean default false, p_notes text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('hotel');
  b  public.branches;
  f  public.facilities;
  lb public.branches;
  pl record;
  r  public.orders;
begin
  select * into f from public.facilities where id = me.id;
  if not private.facility_complete(f) then raise exception 'PROFILE_INCOMPLETE'; end if;
  select * into b from public.branches where id = p_branch_id and owner_id = me.id;
  if b.id is null then raise exception 'BAD_BRANCH'; end if;
  select * into pl from private.order_lines(p_lines, coalesce(p_urgent, false));

  -- أقرب فرع مغسلة (مغسلة نشطة وبياناتها مكتملة)
  select lbr.* into lb
    from public.branches lbr
    join public.profiles p on p.id = lbr.owner_id and p.role = 'admin' and p.active
    join public.facilities lf on lf.id = p.id
   where private.facility_complete(lf)
   order by power(lbr.lat - b.lat, 2) + power((lbr.lng - b.lng) * cos(radians(b.lat)), 2)
   limit 1;
  if lb.id is null then raise exception 'NO_LAUNDRY'; end if;

  insert into public.orders (source, customer, customer_type, phone, address, items, notes, hotel_id, requested_at,
                             urgent, branch_id, branch_name, lat, lng, lines, amount, laundry_id, laundry_branch_id)
  values ('hotel', left(coalesce(nullif(trim(f.brand_name), ''), me.name), 120), f.facility_type,
          coalesce(nullif(trim(f.contact_phone), ''), me.phone),
          b.address, pl.o_items, nullif(left(trim(coalesce(p_notes, '')), 500), ''), me.id, now(),
          coalesce(p_urgent, false), b.id, b.name, b.lat, b.lng, pl.o_lines, pl.o_amount, lb.owner_id, lb.id)
  returning * into r;
  return r;
end $$;

-- ============ المندوب: طلبات مغسلته بس ============
create or replace function public.driver_accept(p_id bigint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('driver');
  r  public.orders;
begin
  update public.orders
     set pickup_driver_id = me.id, agent = me.name, pickup_driver_phone = me.phone, pickup_accepted_at = now()
   where id = p_id and source = 'hotel' and laundry_id = me.laundry_id and cancelled_at is null
     and stage is null and pickup_driver_id is null
  returning * into r;
  if r.id is not null then return r; end if;

  update public.orders
     set return_driver_id = me.id, return_driver_name = me.name, return_driver_phone = me.phone, return_accepted_at = now()
   where id = p_id and source = 'hotel' and laundry_id = me.laundry_id and cancelled_at is null
     and stage = 3 and return_driver_id is null
  returning * into r;
  if r.id is not null then return r; end if;

  raise exception 'ORDER_TAKEN';
end $$;

-- ============ دوال المغسلة: على طلباتها بس ============
create or replace function public.receive_at_laundry(p_id bigint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role := private.my_role();
  r      public.orders;
begin
  if v_role = 'driver' then
    update public.orders set stage = 0, times = array[now()]
     where id = p_id and pickup_driver_id = (select auth.uid())
       and stage is null and collected_at is not null and cancelled_at is null
    returning * into r;
  elsif v_role = 'admin' then
    update public.orders
       set stage = 0, times = array[now()], collected_at = coalesce(collected_at, now())
     where id = p_id and laundry_id = (select auth.uid()) and source = 'hotel' and stage is null and cancelled_at is null
    returning * into r;
  else
    raise exception 'NOT_ALLOWED';
  end if;
  if r.id is null then raise exception 'BAD_STATE'; end if;
  return r;
end $$;

create or replace function public.admin_advance(p_id bigint, p_from smallint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('admin');
  r  public.orders;
begin
  update public.orders set stage = p_from + 1, times = times[1:p_from + 1] || now()
   where id = p_id and laundry_id = me.id and stage = p_from and p_from between 0 and 2
  returning * into r;
  if r.id is null then raise exception 'STALE'; end if;
  return r;
end $$;

create or replace function public.admin_back(p_id bigint, p_from smallint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('admin');
  r  public.orders;
begin
  update public.orders
     set stage = p_from - 1,
         times = times[1:p_from],
         pickup_agent = case when p_from = 4 then null else pickup_agent end,
         delivered_at = case when p_from = 4 then null else delivered_at end,
         return_driver_id    = case when p_from <= 3 then null else return_driver_id end,
         return_driver_name  = case when p_from <= 3 then null else return_driver_name end,
         return_driver_phone = case when p_from <= 3 then null else return_driver_phone end,
         return_accepted_at  = case when p_from <= 3 then null else return_accepted_at end
   where id = p_id and laundry_id = me.id and stage = p_from and p_from between 1 and 4
  returning * into r;
  if r.id is null then raise exception 'STALE'; end if;
  return r;
end $$;

create or replace function public.admin_cancel(p_id bigint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('admin');
  r  public.orders;
begin
  update public.orders set cancelled_at = now()
   where id = p_id and laundry_id = me.id and source = 'hotel' and stage is null and cancelled_at is null
  returning * into r;
  if r.id is null then raise exception 'BAD_STATE'; end if;
  return r;
end $$;

create or replace function public.admin_set_lines(p_id bigint, p_lines jsonb)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('admin');
  o  public.orders;
  pl record;
  r  public.orders;
begin
  select * into o from public.orders where id = p_id and laundry_id = me.id and stage between 0 and 3;
  if o.id is null then raise exception 'BAD_STATE'; end if;
  select * into pl from private.order_lines(p_lines, o.urgent);
  update public.orders set lines = pl.o_lines, items = pl.o_items, amount = pl.o_amount
   where id = p_id
  returning * into r;
  return r;
end $$;

create or replace function public.admin_handover(p_id bigint, p_name text default null, p_driver uuid default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('admin');
  d  public.profiles;
  o  public.orders;
  r  public.orders;
begin
  select * into o from public.orders where id = p_id and laundry_id = me.id for update;
  if o.id is null or o.stage is distinct from 3 then raise exception 'STALE'; end if;

  if o.source = 'hotel' then
    if p_driver is not null then
      select * into d from public.profiles where id = p_driver and role = 'driver' and active and laundry_id = me.id;
      if d.id is null then raise exception 'BAD_DRIVER'; end if;
      update public.orders
         set return_driver_id = d.id, return_driver_name = d.name, return_driver_phone = d.phone,
             return_accepted_at = coalesce(case when return_driver_id = d.id then return_accepted_at end, now()),
             stage = 4, times = times[1:4] || now(), pickup_agent = d.name
       where id = p_id
      returning * into r;
    elsif o.return_driver_id is not null then
      update public.orders set stage = 4, times = times[1:4] || now(), pickup_agent = return_driver_name
       where id = p_id
      returning * into r;
    else
      raise exception 'BAD_DRIVER';
    end if;
  else
    if coalesce(trim(p_name), '') = '' then raise exception 'MISSING_FIELDS'; end if;
    update public.orders set stage = 4, times = times[1:4] || now(), pickup_agent = left(trim(p_name), 80)
     where id = p_id
    returning * into r;
  end if;
  return r;
end $$;

-- الاستيراد من المتصفح: الطلبات تتبع المغسلة اللي استوردتها
create or replace function public.admin_import_orders(p_rows jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  me  public.profiles := private.require_role('admin');
  n   int;
  seq text := pg_get_serial_sequence('public.orders', 'id');
  top bigint;
begin
  select greatest(
           coalesce((select max(id) from public.orders), 0),
           coalesce((select max((x->>'id')::bigint) from jsonb_array_elements(p_rows) x), 0),
           (select last_value from public.orders_id_seq))
    into top;
  perform setval(seq, top);

  with src as (
    select (x->>'id')::bigint as old_id,
           to_timestamp((x->'times'->>0)::double precision / 1000) as t0,
           x
      from jsonb_array_elements(p_rows) as x
     where (x->>'stage')::int between 0 and 4
       and jsonb_array_length(x->'times') = (x->>'stage')::int + 1
  )
  insert into public.orders (id, source, customer, phone, agent, pickup_agent, items, notes, stage, times, created_at, laundry_id)
  select case when exists (select 1 from public.orders o where o.id = s.old_id) then nextval(seq) else s.old_id end,
         'walkin',
         left(coalesce(nullif(trim(s.x->>'customer'), ''), '—'), 120),
         nullif(left(trim(coalesce(s.x->>'phone', '')), 20), ''),
         nullif(left(trim(coalesce(s.x->>'agent', '')), 80), ''),
         nullif(left(trim(coalesce(s.x->>'pickupAgent', '')), 80), ''),
         least(greatest(coalesce((s.x->>'items')::int, 1), 1), 9999),
         nullif(left(trim(coalesce(s.x->>'notes', '')), 500), ''),
         (s.x->>'stage')::smallint,
         array(select to_timestamp((t #>> '{}')::double precision / 1000)
                 from jsonb_array_elements(s.x->'times') with ordinality as e(t, i) order by i),
         s.t0, me.id
    from src s
   where not exists (select 1 from public.orders o
                      where o.id = s.old_id and o.source = 'walkin' and o.created_at = s.t0);
  get diagnostics n = row_count;
  return n;
end $$;

-- الطلب الحضوري القديم ما عاد يستخدم
create or replace function public.admin_create_order(
  p_customer text, p_phone text, p_agent text, p_items int, p_notes text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'OUTDATED';
end $$;
