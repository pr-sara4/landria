-- =====================================================
-- ملاحظات لجنة العملاء: أنواع منشآت جديدة، بيانات الفاتورة الضريبية،
-- موعد الاستلام المفضل، وبلاغات النقص والتلف
-- (يتشغّل مرة وحدة من SQL Editor. آمن لو انعاد تشغيله)
-- =====================================================

-- ---------- 1) أنواع منشآت جديدة: مستشفى/عيادة، صالون/سبا، نادي رياضي ----------
alter table public.field_leads drop constraint if exists field_leads_facility_type_check;
alter table public.field_leads add constraint field_leads_facility_type_check
  check (facility_type = any (array['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other']));
alter table public.facilities drop constraint if exists facilities_facility_type_check;
alter table public.facilities add constraint facilities_facility_type_check
  check (facility_type = any (array['hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other', 'laundry']));

-- ---------- 2) بيانات لاندريا للفاتورة الضريبية (تنعبّى من لوحة الإدارة ← الأسعار) ----------
alter table public.app_settings add column if not exists company_name    text check (length(company_name) <= 150);
alter table public.app_settings add column if not exists company_vat     text check (company_vat ~ '^3\d{13}3$');
alter table public.app_settings add column if not exists company_cr      text check (length(company_cr) <= 20);
alter table public.app_settings add column if not exists company_address text check (length(company_address) <= 300);

-- ---------- 3) موعد الاستلام المفضل للطلب ----------
alter table public.orders add column if not exists pickup_window text
  check (pickup_window in ('any', 'morning', 'noon', 'evening', 'after_close'));

drop function if exists public.hotel_create_order(bigint, jsonb, boolean, text);
create or replace function public.hotel_create_order(p_branch_id bigint, p_lines jsonb, p_urgent boolean default false, p_notes text default null, p_pickup text default null)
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
  if not private.zone_covers_district(b.district) then raise exception 'OUT_OF_COVERAGE'; end if;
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
                             urgent, branch_id, branch_name, lat, lng, lines, amount, laundry_id, laundry_branch_id, ordered_by, pickup_window)
  values ('hotel', left(coalesce(nullif(trim(f.brand_name), ''), me.name), 120),
          case when f.facility_type = 'other' then left(trim(f.facility_type_other), 40) else f.facility_type end,
          coalesce(nullif(trim(b.manager_phone), ''), nullif(trim(f.contact_phone), ''), me.phone),
          b.address, pl.o_items, nullif(left(trim(coalesce(p_notes, '')), 500), ''), v_org, now(),
          coalesce(p_urgent, false), b.id, b.name, b.lat, b.lng, pl.o_lines, pl.o_amount, lb.owner_id, lb.id, me.id,
          case when p_pickup in ('any', 'morning', 'noon', 'evening', 'after_close') then p_pickup else null end)
  returning * into r;
  return r;
end $$;
revoke execute on function public.hotel_create_order(bigint, jsonb, boolean, text, text) from public, anon;
grant execute on function public.hotel_create_order(bigint, jsonb, boolean, text, text) to authenticated;

-- ---------- 4) بلاغات النقص والتلف ----------
create table if not exists public.order_issues (
  id          bigint generated always as identity primary key,
  order_id    bigint not null references public.orders (id) on delete cascade,
  hotel_id    uuid,                 -- المنشأة (الحساب الرئيسي)
  laundry_id  uuid,                 -- المغسلة اللي نفذت الطلب
  reported_by uuid references public.profiles (id) on delete set null,
  kind        text not null check (kind in ('missing', 'damaged', 'stain', 'other')),
  item        text check (length(item) <= 80),
  qty         int check (qty between 1 and 9999),
  note        text check (length(note) <= 500),
  photos      jsonb not null default '[]'::jsonb,
  status      text not null default 'open' check (status in ('open', 'resolved')),
  resolution  text check (length(resolution) <= 500),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists order_issues_order_idx on public.order_issues (order_id);
create index if not exists order_issues_laundry_idx on public.order_issues (laundry_id, status);
create index if not exists order_issues_hotel_idx on public.order_issues (hotel_id, status);

alter table public.order_issues enable row level security;
revoke all on public.order_issues from anon, authenticated;
grant select on public.order_issues to authenticated;   -- الإضافة والحل من الدوال بس
drop policy if exists order_issues_select on public.order_issues;
create policy order_issues_select on public.order_issues for select to authenticated using (
     ((select private.my_role()) = 'hotel' and hotel_id = (select private.my_org())
        and ((select private.my_branch()) is null or exists (select 1 from public.orders o where o.id = order_id and o.branch_id = (select private.my_branch()))))
  or ((select private.my_role()) = 'admin' and laundry_id = (select auth.uid()))
  or (select private.sp_any(array['orders', 'facilities', 'laundries'])));

-- المنشأة تبلّغ عن طلب من طلباتها (المسلّمة أو اللي عند المغسلة)
create or replace function public.hotel_report_issue(p_order bigint, p_kind text, p_item text, p_qty int, p_note text, p_photos jsonb default '[]'::jsonb)
returns public.order_issues
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('hotel');
  o  public.orders;
  r  public.order_issues;
begin
  select * into o from public.orders where id = p_order and hotel_id = coalesce(me.org_id, me.id);
  if o.id is null then raise exception 'NOT_FOUND'; end if;
  if me.branch_id is not null and o.branch_id is distinct from me.branch_id then raise exception 'NOT_ALLOWED'; end if;
  if o.cancelled_at is not null then raise exception 'BAD_STATE'; end if;
  if p_kind not in ('missing', 'damaged', 'stain', 'other') then raise exception 'BAD_INPUT'; end if;
  insert into public.order_issues (order_id, hotel_id, laundry_id, reported_by, kind, item, qty, note, photos)
  values (o.id, o.hotel_id, o.laundry_id, me.id, p_kind, nullif(left(trim(coalesce(p_item, '')), 80), ''),
          case when p_qty between 1 and 9999 then p_qty end, nullif(left(trim(coalesce(p_note, '')), 500), ''),
          case when jsonb_typeof(p_photos) = 'array' then p_photos else '[]'::jsonb end)
  returning * into r;
  return r;
end $$;
revoke execute on function public.hotel_report_issue(bigint, text, text, int, text, jsonb) from public, anon;
grant execute on function public.hotel_report_issue(bigint, text, text, int, text, jsonb) to authenticated;

-- المغسلة (على طلباتها) أو فريق لاندريا: تسجيل الحل
create or replace function public.issue_resolve(p_id bigint, p_resolution text)
returns public.order_issues
language plpgsql security definer set search_path = '' as $$
declare
  i public.order_issues;
  r public.order_issues;
begin
  select * into i from public.order_issues where id = p_id;
  if i.id is null then raise exception 'NOT_FOUND'; end if;
  if not ((private.my_role() = 'admin' and i.laundry_id = auth.uid()) or private.sp_any(array['orders', 'facilities'])) then
    raise exception 'NOT_ALLOWED';
  end if;
  update public.order_issues set status = 'resolved', resolution = nullif(left(trim(coalesce(p_resolution, '')), 500), ''),
         resolved_by = auth.uid(), resolved_at = now()
   where id = p_id returning * into r;
  return r;
end $$;
revoke execute on function public.issue_resolve(bigint, text) from public, anon;
grant execute on function public.issue_resolve(bigint, text) to authenticated;

-- صور البلاغات (خاصة): المنشأة ترفع في مجلدها، ويشوفها هي والمغسلة وفريق لاندريا
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('issue-files', 'issue-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists issue_files_insert on storage.objects;
create policy issue_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'issue-files' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.my_role()) = 'hotel');
drop policy if exists issue_files_select on storage.objects;
create policy issue_files_select on storage.objects for select to authenticated
  using (bucket_id = 'issue-files' and (
       (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.order_issues i where i.photos ? name and (
         i.laundry_id = (select auth.uid()) or i.hotel_id = (select private.my_org()) or (select private.sp_any(array['orders', 'facilities', 'laundries']))))));

-- سجل التدقيق (لو انشغّل ملفه): حلول البلاغات تنسجل باسم صاحبها
do $$
begin
  if to_regprocedure('private.audit_row()') is not null then
    execute 'drop trigger if exists audit_order_issues on public.order_issues';
    execute 'create trigger audit_order_issues after update on public.order_issues for each row execute function private.audit_row()';
  end if;
end $$;
