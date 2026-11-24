-- =====================================================
-- صلاحيات حسابات الفروع: الحساب الرئيسي يحدد وش يشوف كل حساب
--   orders   = يشوف الطلبات ويتابعها
--   new      = يرسل طلب جديد ويلغي طلباته
--   invoices = يشوف الفواتير والمستحق
-- الحساب الرئيسي (بدون فرع) عنده كل شي
-- =====================================================
alter table public.profiles
  add column perms text[] not null default array['orders', 'new', 'invoices']
  check (perms <@ array['orders', 'new', 'invoices']);

-- هل الحساب الحالي عنده الصلاحية؟
create function private.has_perm(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select branch_id is null or p = any (perms)
                     from public.profiles where id = (select auth.uid()) and active), false)
$$;
grant execute on function private.has_perm(text) to authenticated;

-- الطلبات: حساب الفرع يشوفها إذا عنده «الطلبات» أو «الفواتير» (الفواتير مبنية على الطلبات المسلّمة)
alter policy orders_select on public.orders using (
  case (select private.my_role())
    when 'admin' then laundry_id = (select auth.uid())
    when 'hotel' then hotel_id = (select private.my_org())
                  and ((select private.my_branch()) is null or branch_id = (select private.my_branch()))
                  and ((select private.has_perm('orders')) or (select private.has_perm('invoices')))
    when 'driver' then source = 'hotel' and laundry_id = (select private.my_laundry()) and (
         pickup_driver_id = (select auth.uid())
      or return_driver_id = (select auth.uid())
      or (cancelled_at is null and stage is null and pickup_driver_id is null)
      or (cancelled_at is null and stage = 3 and return_driver_id is null))
    else false
  end
);

alter policy invoice_payments_own on public.invoice_payments
  using (hotel_id = (select private.my_org()) and (select private.my_role()) = 'hotel' and (select private.has_perm('invoices')));

-- الحساب الرئيسي يحدد صلاحيات حسابات فروعه
create function public.hotel_set_user_perms(p_user uuid, p_perms text[])
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('hotel');
  r  public.profiles;
begin
  if me.org_id is not null then raise exception 'NOT_ALLOWED'; end if;
  if p_perms is null or cardinality(p_perms) = 0 or not (p_perms <@ array['orders', 'new', 'invoices']) then
    raise exception 'BAD_PERMS';
  end if;
  update public.profiles set perms = (select array_agg(distinct x order by x) from unnest(p_perms) x)
   where id = p_user and org_id = me.id
  returning * into r;
  if r.id is null then raise exception 'NOT_FOUND'; end if;
  return r;
end $$;
revoke execute on function public.hotel_set_user_perms(uuid, text[]) from public, anon;
grant execute on function public.hotel_set_user_perms(uuid, text[]) to authenticated;

-- الطلب الجديد والإلغاء يحتاجون «طلب جديد»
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
  values ('hotel', left(coalesce(nullif(trim(f.brand_name), ''), me.name), 120), f.facility_type,
          coalesce(nullif(trim(b.manager_phone), ''), nullif(trim(f.contact_phone), ''), me.phone),
          b.address, pl.o_items, nullif(left(trim(coalesce(p_notes, '')), 500), ''), v_org, now(),
          coalesce(p_urgent, false), b.id, b.name, b.lat, b.lng, pl.o_lines, pl.o_amount, lb.owner_id, lb.id, me.id)
  returning * into r;
  return r;
end $$;

create or replace function public.hotel_cancel(p_id bigint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('hotel');
  r  public.orders;
begin
  if me.branch_id is not null and not ('new' = any (me.perms)) then raise exception 'NOT_ALLOWED'; end if;
  update public.orders set cancelled_at = now()
   where id = p_id and hotel_id = coalesce(me.org_id, me.id)
     and (me.branch_id is null or branch_id = me.branch_id)
     and cancelled_at is null and stage is null and collected_at is null
  returning * into r;
  if r.id is null then raise exception 'CANNOT_CANCEL'; end if;
  return r;
end $$;
