-- =====================================================
-- نوع منشأة «أخرى»: المنشأة تكتب بنفسها وش نوعها
--   facilities.facility_type = 'other' + facility_type_other = النص
--   الطلب يحمل النص نفسه في customer_type عشان المغسلة تشوفه
-- =====================================================
alter table public.facilities drop constraint facilities_facility_type_check;
alter table public.facilities add constraint facilities_facility_type_check
  check (facility_type = any (array['hotel', 'furnished_apartments', 'restaurant', 'other', 'laundry']));

alter table public.facilities add column facility_type_other text
  check (facility_type_other is null or length(facility_type_other) <= 40);

create or replace function private.facility_complete(f public.facilities) returns boolean
language sql immutable set search_path = '' as $$
  select f.id is not null
     and coalesce(trim(f.facility_type), '') <> '' and coalesce(trim(f.brand_name), '') <> ''
     and (f.facility_type <> 'other' or coalesce(trim(f.facility_type_other), '') <> '')
     and coalesce(trim(f.cr_name), '') <> ''       and coalesce(trim(f.cr_number), '') <> ''
     and coalesce(trim(f.vat_number), '') <> ''
     and coalesce(trim(f.manager_name), '') <> ''  and coalesce(trim(f.manager_phone), '') <> ''
     and coalesce(trim(f.manager_email), '') <> ''
     and coalesce(trim(f.contact_name), '') <> ''  and coalesce(trim(f.contact_phone), '') <> ''
     and coalesce(trim(f.contact_email), '') <> '' and coalesce(trim(f.contact_title), '') <> ''
$$;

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
  values ('hotel', left(coalesce(nullif(trim(f.brand_name), ''), me.name), 120),
          case when f.facility_type = 'other' then left(trim(f.facility_type_other), 40) else f.facility_type end,
          coalesce(nullif(trim(b.manager_phone), ''), nullif(trim(f.contact_phone), ''), me.phone),
          b.address, pl.o_items, nullif(left(trim(coalesce(p_notes, '')), 500), ''), v_org, now(),
          coalesce(p_urgent, false), b.id, b.name, b.lat, b.lng, pl.o_lines, pl.o_amount, lb.owner_id, lb.id, me.id)
  returning * into r;
  return r;
end $$;
