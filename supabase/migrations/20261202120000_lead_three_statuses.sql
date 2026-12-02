-- =====================================================
-- الزيارات الميدانية: ثلاث حالات بس — مهتم (interested) · متابعة (follow_up) · غير مهتم (rejected)
--   القديم يتحول: جديد/تم التواصل/تمت الزيارة ← متابعة، قيد التفاوض/تم التسجيل ← مهتم
--   «صارت عميل» ما عادت حالة: تنعرف من details.account_id (زر «حوّل لعميل»)
-- =====================================================

-- 1) نشيل القيود القديمة ونحوّل البيانات
alter table public.field_leads drop constraint if exists field_leads_status_check;
alter table public.lead_events drop constraint if exists lead_events_status_after_check;

create or replace function private.lead_status_norm(s text) returns text
language sql immutable set search_path = '' as $$
  select case
    when s is null then null
    when s in ('interested', 'negotiating', 'signed') then 'interested'
    when s = 'rejected' then 'rejected'
    else 'follow_up' end
$$;

update public.field_leads set status = private.lead_status_norm(status) where status not in ('interested', 'follow_up', 'rejected');
update public.lead_events set status_after = private.lead_status_norm(status_after) where status_after is not null and status_after not in ('interested', 'follow_up', 'rejected');

alter table public.field_leads alter column status set default 'follow_up';
alter table public.field_leads add constraint field_leads_status_check check (status in ('interested', 'follow_up', 'rejected'));
alter table public.lead_events add constraint lead_events_status_after_check check (status_after in ('interested', 'follow_up', 'rejected'));

-- 2) أي حالة قديمة توصل (من نسخة قديمة من الصفحة أو من تحويل المنشأة لعميل) تتحول تلقائيًا
create or replace function private.lead_status_fix() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'field_leads' then new.status := coalesce(private.lead_status_norm(new.status), 'follow_up');
  else new.status_after := private.lead_status_norm(new.status_after);
  end if;
  return new;
end $$;
revoke all on function private.lead_status_fix() from public, anon, authenticated;

drop trigger if exists field_leads_status_fix on public.field_leads;
create trigger field_leads_status_fix before insert or update of status on public.field_leads
  for each row execute function private.lead_status_fix();
drop trigger if exists lead_events_status_fix on public.lead_events;
create trigger lead_events_status_fix before insert or update of status_after on public.lead_events
  for each row execute function private.lead_status_fix();

-- 3) الدوال اللي كانت تعتمد على «تم التسجيل»: صارت تعتمد على تحويلها لعميل
do $$
declare
  fn  record;
  def text;
  new_def text;
begin
  for fn in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname in ('staff_overview', 'staff_performance', 'invite_get', 'invite_submit') loop
    def := pg_get_functiondef(fn.oid);
    new_def := def;
    new_def := replace(new_def, $r$l.status = 'signed'$r$, $r$l.details ? 'account_id'$r$);
    new_def := replace(new_def, $r$status not in ('signed', 'rejected')$r$, $r$status <> 'rejected' and not (details ? 'account_id')$r$);
    -- الرئيسية: عدد المنشآت اللي صارت عملاء
    new_def := replace(new_def, $r$'followups_due',$r$, $r$'converted', (select count(*) from public.field_leads where details ? 'account_id'),
      'followups_due',$r$);
    if new_def <> def then execute new_def; end if;
  end loop;
end $$;
