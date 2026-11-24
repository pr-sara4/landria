-- =====================================================
-- الفروع: مدير الفرع + تفعيل/إيقاف بدل الحذف
-- حسابات الفروع: الحساب الرئيسي للمنشأة يضيف حسابات تدخل على فرع معيّن وتشوف طلباته بس
-- نسيت كلمة المرور: رمز مؤقت يوصل للإيميل
-- =====================================================

alter table public.branches
  add column manager_name  text check (length(manager_name) <= 100),
  add column manager_phone text check (length(manager_phone) <= 20),
  add column active        boolean not null default true;

-- حسابات الفروع: org_id = الحساب الرئيسي، branch_id = الفرع اللي يدخل عليه
alter table public.profiles
  add column org_id    uuid references public.profiles (id) on delete cascade,
  add column branch_id bigint references public.branches (id) on delete set null,
  add column email     text check (length(email) <= 150);
update public.profiles p set email = f.contact_email
  from public.facilities f where f.id = p.id and p.email is null;

alter table public.orders add column ordered_by uuid references public.profiles (id) on delete set null;

-- المنشأة اللي يتبعها الحساب (الرئيسي نفسه أو صاحب حساب الفرع)، والفرع لو كان حساب فرع
create function private.my_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(org_id, id) from public.profiles where id = (select auth.uid()) and active
$$;
create function private.my_branch() returns bigint
language sql stable security definer set search_path = '' as $$
  select branch_id from public.profiles where id = (select auth.uid()) and active
$$;
grant execute on function private.my_org() to authenticated;
grant execute on function private.my_branch() to authenticated;

-- ============ الصلاحيات ============
alter policy orders_select on public.orders using (
  case (select private.my_role())
    when 'admin' then laundry_id = (select auth.uid())
    when 'hotel' then hotel_id = (select private.my_org())
                  and ((select private.my_branch()) is null or branch_id = (select private.my_branch()))
    when 'driver' then source = 'hotel' and laundry_id = (select private.my_laundry()) and (
         pickup_driver_id = (select auth.uid())
      or return_driver_id = (select auth.uid())
      or (cancelled_at is null and stage is null and pickup_driver_id is null)
      or (cancelled_at is null and stage = 3 and return_driver_id is null))
    else false
  end
);

-- البيانات والفروع يعدّلها الحساب الرئيسي بس، وحساب الفرع يقرا بيانات منشأته وفرعه
alter policy facilities_own on public.facilities
  using (id = (select auth.uid()) and (select private.my_role()) in ('hotel', 'admin') and (select private.my_branch()) is null)
  with check (id = (select auth.uid()) and (select private.my_role()) in ('hotel', 'admin') and (select private.my_branch()) is null);
create policy facilities_branch_read on public.facilities for select to authenticated
  using ((select private.my_role()) = 'hotel' and id = (select private.my_org()));

alter policy branches_own on public.branches
  using (owner_id = (select auth.uid()) and (select private.my_role()) in ('hotel', 'admin') and (select private.my_branch()) is null)
  with check (owner_id = (select auth.uid()) and (select private.my_role()) in ('hotel', 'admin') and (select private.my_branch()) is null);
create policy branches_branch_read on public.branches for select to authenticated
  using ((select private.my_role()) = 'hotel' and id = (select private.my_branch()));

alter policy invoice_payments_own on public.invoice_payments
  using (hotel_id = (select private.my_org()) and (select private.my_role()) = 'hotel');

-- الحساب الرئيسي يشوف حسابات فروعه
alter policy profiles_select on public.profiles
  using (id = (select auth.uid())
      or ((select private.my_role()) = 'admin' and laundry_id = (select auth.uid()))
      or ((select private.my_role()) = 'hotel' and org_id = (select auth.uid())));

-- ============ الطلب: للمنشأة، ومن فرع نشط، وحساب الفرع يطلب لفرعه بس ============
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
  update public.orders set cancelled_at = now()
   where id = p_id and hotel_id = coalesce(me.org_id, me.id)
     and (me.branch_id is null or branch_id = me.branch_id)
     and cancelled_at is null and stage is null and collected_at is null
  returning * into r;
  if r.id is null then raise exception 'CANNOT_CANCEL'; end if;
  return r;
end $$;

-- ============ رموز استعادة كلمة المرور (للسيرفر بس) ============
create table public.password_resets (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.password_resets enable row level security;
revoke all on public.password_resets from anon, authenticated;
