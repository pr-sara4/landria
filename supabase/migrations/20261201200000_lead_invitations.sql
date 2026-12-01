-- =====================================================
-- رابط تعبئة لمنشأة: الموظف ينشئ رابط، والمنشأة تفتحه وتعبّي بياناتها بنفسها (بدون حساب)
-- الرابط فيه رمز عشوائي (256 بت)، والقاعدة تحفظ بصمته بس (sha256). ينفع مرة وحدة خلال 7 أيام.
--
-- الجداول والدوال انضافت قبل يدويًا، والملف هذا يوثّقها (آمن لو انعاد تشغيله)
-- + إصلاحات: (1) حذف منشأة جت من رابط كان يفشل، (2) قفل المسح الكامل لجدول lead_invites،
--   (3) المنشأة تقدر تغيّر نوعها في النموذج
-- (يتشغّل مرة وحدة من SQL Editor)
-- =====================================================

-- ---------- الجدول ----------
create table if not exists public.lead_invitations (
  id            uuid primary key default gen_random_uuid(),
  token_hash    text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  created_by    uuid not null references public.profiles (id),
  facility_type text not null check (facility_type = any (array['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'])),
  prefill_name  text check (length(prefill_name) <= 120),
  expires_at    timestamptz not null default now() + interval '7 days',
  used_at       timestamptz,
  lead_id       bigint references public.field_leads (id) on delete set null,
  created_at    timestamptz not null default now()
);
alter table public.lead_invitations enable row level security;
-- ما أحد يقرأ أو يكتب مباشرة: كله من الدوال تحت
revoke all on public.lead_invitations from anon, authenticated;

-- إصلاح: لو انحذفت المنشأة اللي جت من رابط، الرابط يبقى بدونها (بدل ما يمنع الحذف)
alter table public.lead_invitations drop constraint if exists lead_invitations_lead_id_fkey;
alter table public.lead_invitations add constraint lead_invitations_lead_id_fkey
  foreign key (lead_id) references public.field_leads (id) on delete set null;
-- وحذف الموظف: روابطه تنحذف معه (ما تمنع حذف حسابه)
alter table public.lead_invitations drop constraint if exists lead_invitations_created_by_fkey;
alter table public.lead_invitations add constraint lead_invitations_created_by_fkey
  foreign key (created_by) references public.profiles (id) on delete cascade;

alter table public.field_leads add column if not exists filled_by_facility boolean not null default false;
alter table public.field_leads add column if not exists facility_filled_at timestamptz;

-- ---------- إنشاء رابط (الباحث أو من عنده «كل الباحثين») ----------
create or replace function public.create_lead_invitation(p_token_hash text, p_facility_type text, p_prefill_name text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_expires timestamptz;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if not private.sp_any(array['field', 'research']) then raise exception 'NOT_ALLOWED'; end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_TOKEN_HASH'; end if;
  if p_facility_type not in ('laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other') then
    raise exception 'INVALID_FACILITY_TYPE';
  end if;
  insert into public.lead_invitations (token_hash, created_by, facility_type, prefill_name, expires_at)
  values (p_token_hash, auth.uid(), p_facility_type, nullif(left(trim(coalesce(p_prefill_name, '')), 120), ''), now() + interval '7 days')
  returning id, expires_at into v_id, v_expires;
  return jsonb_build_object('id', v_id, 'expires_at', v_expires);
end $$;
revoke execute on function public.create_lead_invitation(text, text, text) from public, anon;
grant execute on function public.create_lead_invitation(text, text, text) to authenticated;

-- ---------- فتح الرابط (المنشأة، بدون حساب) ----------
create or replace function public.get_lead_invitation(p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inv record;
begin
  select id, facility_type, prefill_name, expires_at, used_at into v_inv
    from public.lead_invitations where token_hash = p_token_hash limit 1;
  if not found or v_inv.used_at is not null or v_inv.expires_at <= now() then
    return jsonb_build_object('valid', false);
  end if;
  return jsonb_build_object('valid', true, 'facility_type', v_inv.facility_type, 'name', v_inv.prefill_name, 'expires_at', v_inv.expires_at);
end $$;
revoke execute on function public.get_lead_invitation(text) from public;
grant execute on function public.get_lead_invitation(text) to anon, authenticated;

-- ---------- إرسال البيانات من الرابط (مرة وحدة) ----------
create or replace function public.submit_lead_invitation(p_token_hash text, p_lead jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.lead_invitations%rowtype;
  v_lead_id bigint;
  v_type text;
  v_interest text;
  v_details jsonb;
  v_services text[] := '{}'::text[];
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_lead is null or jsonb_typeof(p_lead) <> 'object' then raise exception 'INVALID_REQUEST'; end if;
  if pg_column_size(p_lead) > 30000 then raise exception 'PAYLOAD_TOO_LARGE'; end if;
  select * into v_inv from public.lead_invitations where token_hash = p_token_hash for update;
  if not found or v_inv.used_at is not null or v_inv.expires_at <= pg_catalog.now() then raise exception 'INVITATION_INVALID_OR_USED'; end if;
  -- النوع: اللي اختارته المنشأة في النموذج (لو صحيح)، وإلا اللي حدده الموظف في الرابط
  v_type := case when p_lead->>'facility_type' in ('laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other')
                 then p_lead->>'facility_type' else v_inv.facility_type end;
  v_interest := coalesce(p_lead->>'interest', 'yes');
  if v_interest not in ('yes', 'no') then raise exception 'INVALID_INTEREST'; end if;
  if nullif(pg_catalog.btrim(p_lead->>'name'), '') is null
     or nullif(pg_catalog.btrim(p_lead->>'cr_name'), '') is null
     or (v_interest = 'yes' and (nullif(pg_catalog.btrim(p_lead->>'cr_number'), '') is null or nullif(pg_catalog.btrim(p_lead->>'vat_number'), '') is null)) then
    raise exception 'REQUIRED_FIELDS_MISSING';
  end if;
  if pg_catalog.length(coalesce(p_lead->>'name', '')) > 160
     or pg_catalog.length(coalesce(p_lead->>'cr_name', '')) > 160
     or pg_catalog.length(coalesce(p_lead->>'cr_number', '')) > 40
     or pg_catalog.length(coalesce(p_lead->>'vat_number', '')) > 40
     or pg_catalog.length(coalesce(p_lead->>'manager_name', '')) > 120
     or pg_catalog.length(coalesce(p_lead->>'contact_name', '')) > 120
     or pg_catalog.length(coalesce(p_lead->>'address', '')) > 500
     or pg_catalog.length(coalesce(p_lead->>'facility_type_other', '')) > 40 then raise exception 'FIELD_TOO_LONG'; end if;
  if v_type = 'other' and nullif(pg_catalog.btrim(p_lead->>'facility_type_other'), '') is null then raise exception 'FACILITY_TYPE_REQUIRED'; end if;
  if jsonb_typeof(p_lead->'details') = 'object' then v_details := p_lead->'details' - 'files'; else v_details := '{}'::jsonb; end if;
  if v_type = 'laundry' and jsonb_typeof(p_lead->'services') = 'array' then
    select coalesce(pg_catalog.array_agg(x), '{}'::text[]) into v_services
      from jsonb_array_elements_text(p_lead->'services') as e(x) where pg_catalog.length(x) <= 40;
  end if;
  insert into public.field_leads (
    created_by, name, cr_name, cr_number, vat_number, manager_name, manager_phone, manager_email,
    contact_name, contact_title, contact_phone, contact_email, owner_name, phone, kind, services,
    machines, capacity_kg, employees, serves_hotels, has_delivery, has_license, hours, price_level, rating, status,
    district, street, building_no, postal_code, additional_no, address, lat, lng, facility_type, facility_type_other,
    details, is_draft, filled_by_facility, facility_filled_at
  ) values (
    v_inv.created_by, pg_catalog.btrim(p_lead->>'name'), nullif(pg_catalog.btrim(p_lead->>'cr_name'), ''),
    nullif(p_lead->>'cr_number', ''), nullif(p_lead->>'vat_number', ''),
    nullif(pg_catalog.btrim(p_lead->>'manager_name'), ''), nullif(p_lead->>'manager_phone', ''), nullif(p_lead->>'manager_email', ''),
    nullif(pg_catalog.btrim(p_lead->>'contact_name'), ''), nullif(pg_catalog.btrim(p_lead->>'contact_title'), ''),
    nullif(p_lead->>'contact_phone', ''), nullif(p_lead->>'contact_email', ''),
    coalesce(nullif(pg_catalog.btrim(p_lead->>'manager_name'), ''), nullif(pg_catalog.btrim(p_lead->>'contact_name'), '')),
    coalesce(nullif(p_lead->>'contact_phone', ''), nullif(p_lead->>'manager_phone', '')),
    case when v_type = 'laundry' then coalesce(nullif(p_lead->>'kind', ''), 'other') else 'other' end,
    v_services,
    case when v_type = 'laundry' and coalesce(p_lead->>'machines', '') ~ '^\d{1,6}$' then (p_lead->>'machines')::integer end,
    case when v_type = 'laundry' and coalesce(p_lead->>'capacity_kg', '') ~ '^\d{1,7}$' then (p_lead->>'capacity_kg')::integer end,
    case when v_type = 'laundry' and coalesce(p_lead->>'employees', '') ~ '^\d{1,6}$' then (p_lead->>'employees')::integer end,
    coalesce((p_lead->>'serves_hotels')::boolean, false), coalesce((p_lead->>'has_delivery')::boolean, false),
    coalesce((p_lead->>'has_license')::boolean, false), nullif(p_lead->>'hours', ''), nullif(p_lead->>'price_level', ''),
    case when coalesce(p_lead->>'rating', '') ~ '^[1-5]$' then (p_lead->>'rating')::smallint end,
    case when v_interest = 'no' then 'rejected' else 'interested' end,
    nullif(pg_catalog.btrim(p_lead->>'district'), ''), nullif(pg_catalog.btrim(p_lead->>'street'), ''),
    nullif(p_lead->>'building_no', ''), nullif(p_lead->>'postal_code', ''), nullif(p_lead->>'additional_no', ''),
    nullif(pg_catalog.btrim(p_lead->>'address'), ''),
    case when coalesce(p_lead->>'lat', '') ~ '^-?\d+(\.\d+)?$' then (p_lead->>'lat')::double precision end,
    case when coalesce(p_lead->>'lng', '') ~ '^-?\d+(\.\d+)?$' then (p_lead->>'lng')::double precision end,
    v_type, case when v_type = 'other' then nullif(pg_catalog.btrim(p_lead->>'facility_type_other'), '') end,
    v_details, false, true, pg_catalog.now()
  ) returning id into v_lead_id;
  update public.lead_invitations set used_at = pg_catalog.now(), lead_id = v_lead_id where id = v_inv.id;
  -- في سجل المنشأة: مين عبّاها
  insert into public.lead_events (lead_id, by_user, kind, note, status_after)
  values (v_lead_id, v_inv.created_by, 'visit', 'عبّتها المنشأة من رابط التعبئة', case when v_interest = 'no' then 'rejected' else 'interested' end);
  return pg_catalog.jsonb_build_object('success', true, 'lead_id', v_lead_id);
end $$;
revoke execute on function public.submit_lead_invitation(text, jsonb) from public;
grant execute on function public.submit_lead_invitation(text, jsonb) to anon, authenticated;

-- ---------- جدول lead_invites (رابط /invite/?t= لمنشأة مسجلة: invite_get / invite_submit) ----------
-- يبقى (الرابط شغال عليه). بس نقفل المسح الكامل (TRUNCATE يتخطى صلاحيات الصفوف) والصلاحيات اللي ما يحتاجها أحد
revoke truncate, references, trigger on public.lead_invites from anon, authenticated;
