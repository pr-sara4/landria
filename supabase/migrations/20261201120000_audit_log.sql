-- =====================================================
-- سجل التدقيق: كل حركة في لوحة الإدارة باسم اللي سوّاها
--  - التعديلات المباشرة (الأسعار، الإعدادات، الأدوار، الأقسام، المناطق، المنشآت المرصودة، المصروفات، الفواتير)
--    تنسجل تلقائيًا بـ trigger
--  - حركات السيرفر (إضافة/تعديل/إيقاف/حذف موظف، إيقاف مغسلة أو منشأة، كلمات المرور) يسجلها السيرفر نفسه
--  ما أحد يقدر يعدّل أو يحذف من السجل. يقراه اللي عنده «الفريق» أو «تقارير الأداء»، وكل موظف يشوف حركاته.
-- =====================================================
create table if not exists public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,                 -- بدون ربط بجدول الحسابات عشان السجل يبقى حتى لو انحذف الموظف
  actor_name text,
  action     text not null,        -- insert / update / delete أو اسم حركة السيرفر (staff_create …)
  entity     text,                 -- الجدول أو نوع الشي
  entity_id  text,
  summary    text,                 -- وصف جاهز (حركات السيرفر)
  details    jsonb                 -- التغيير: {الخانة: {from, to}} أو الصف كامل
);
create index if not exists audit_log_actor_idx on public.audit_log (actor, at desc);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated
  using ((select private.sp_any(array['team', 'reports'])) or actor = (select auth.uid()));

-- التسجيل التلقائي (اللي يسوّيها موظف من الصفحة. حركات السيرفر ما فيها auth.uid ويسجلها السيرفر بنفسه)
create or replace function private.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := auth.uid();
  nm    text;
  old_j jsonb;
  new_j jsonb;
  diff  jsonb;
begin
  if uid is null then return coalesce(new, old); end if;
  select name into nm from public.profiles where id = uid;
  if tg_op = 'UPDATE' then
    old_j := to_jsonb(old); new_j := to_jsonb(new);
    select jsonb_object_agg(k, jsonb_build_object('from', old_j -> k, 'to', new_j -> k)) into diff
      from jsonb_object_keys(new_j) as k
     where k not in ('updated_at') and (old_j -> k) is distinct from (new_j -> k);
    if diff is null then return new; end if;   -- ما تغيّر شي
    insert into public.audit_log (actor, actor_name, action, entity, entity_id, details)
    values (uid, nm, 'update', tg_table_name, new_j ->> 'id', diff || jsonb_build_object('_name', jsonb_build_object('to', new_j -> 'name')));
  elsif tg_op = 'INSERT' then
    insert into public.audit_log (actor, actor_name, action, entity, entity_id, details)
    values (uid, nm, 'insert', tg_table_name, to_jsonb(new) ->> 'id', to_jsonb(new));
  else
    insert into public.audit_log (actor, actor_name, action, entity, entity_id, details)
    values (uid, nm, 'delete', tg_table_name, to_jsonb(old) ->> 'id', to_jsonb(old));
  end if;
  return coalesce(new, old);
end $$;
revoke all on function private.audit_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['price_items', 'app_settings', 'staff_roles', 'staff_departments', 'coverage_zones', 'field_leads', 'expenses', 'invoice_payments']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function private.audit_row()', t);
  end loop;
end $$;
