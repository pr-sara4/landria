-- =====================================================
-- الباحث الميداني يسجّل نفس بيانات تسجيل المنشأة:
-- السجل التجاري، الرقم الضريبي، المدير المفوض، الشخص المسؤول، والعنوان الوطني
-- (الأعمدة تقبل null عشان الرصد القديم، والنموذج يلزم تعبئتها)
-- =====================================================
alter table public.field_leads
  add column cr_name       text check (length(cr_name) <= 150),
  add column cr_number     text check (cr_number ~ '^\d{10}$'),
  add column vat_number    text check (vat_number ~ '^3\d{13}3$'),
  add column manager_name  text check (length(manager_name) <= 100),
  add column manager_phone text check (length(manager_phone) <= 20),
  add column manager_email text check (length(manager_email) <= 150),
  add column contact_name  text check (length(contact_name) <= 100),
  add column contact_title text check (length(contact_title) <= 100),
  add column contact_phone text check (length(contact_phone) <= 20),
  add column contact_email text check (length(contact_email) <= 150),
  add column building_no   text check (building_no ~ '^\d{4}$'),
  add column postal_code   text check (postal_code ~ '^\d{5}$'),
  add column additional_no text check (additional_no ~ '^\d{4}$');

-- السجل التجاري ما يتكرر بين المرصودات
create unique index field_leads_cr_unique on public.field_leads (cr_number) where cr_number is not null;

-- فحص التكرار قبل الحفظ: يشوف المرصودات والمنشآت المسجلة فعلًا
--   match: cr / vat (تطابق تام) أو phone / location (تنبيه بس)
--   where: lead = مرصودة، registered = مسجلة في لاندريا
create function public.lead_check(p_cr text, p_vat text, p_phone text, p_lat double precision, p_lng double precision)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  if not private.sp_any(array['field', 'research']) then raise exception 'NOT_ALLOWED'; end if;

  select f.brand_name as name into r from public.facilities f
   where (nullif(p_cr, '') is not null and f.cr_number = p_cr) or (nullif(p_vat, '') is not null and f.vat_number = p_vat) limit 1;
  if r.name is not null then
    return jsonb_build_object('match', case when nullif(p_cr, '') is not null then 'cr' else 'vat' end, 'where', 'registered', 'name', r.name);
  end if;

  select l.name, l.status, p.name as by_name, 'cr' as m into r
    from public.field_leads l join public.profiles p on p.id = l.created_by
   where nullif(p_cr, '') is not null and l.cr_number = p_cr limit 1;
  if r.name is not null then return jsonb_build_object('match', 'cr', 'where', 'lead', 'name', r.name, 'status', r.status, 'by', r.by_name); end if;

  select l.name, l.status, p.name as by_name into r
    from public.field_leads l join public.profiles p on p.id = l.created_by
   where nullif(p_vat, '') is not null and l.vat_number = p_vat limit 1;
  if r.name is not null then return jsonb_build_object('match', 'vat', 'where', 'lead', 'name', r.name, 'status', r.status, 'by', r.by_name); end if;

  select l.name, l.status, p.name as by_name,
         case when nullif(p_phone, '') is not null and (l.contact_phone = p_phone or l.manager_phone = p_phone or l.phone = p_phone) then 'phone' else 'location' end as m into r
    from public.field_leads l join public.profiles p on p.id = l.created_by
   where (nullif(p_phone, '') is not null and (l.contact_phone = p_phone or l.manager_phone = p_phone or l.phone = p_phone))
      or (p_lat is not null and p_lng is not null
          and power(l.lat - p_lat, 2) + power((l.lng - p_lng) * cos(radians(p_lat)), 2) < power(0.0007, 2))
   order by l.created_at limit 1;
  if r.name is not null then return jsonb_build_object('match', r.m, 'where', 'lead', 'name', r.name, 'status', r.status, 'by', r.by_name); end if;
  return null;
end $$;
revoke execute on function public.lead_check(text, text, text, double precision, double precision) from public, anon;
grant execute on function public.lead_check(text, text, text, double precision, double precision) to authenticated;
