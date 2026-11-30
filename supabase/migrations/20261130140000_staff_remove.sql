-- حذف موظف عنده بيانات مسجلة. خيارين (يختارهم اللي يحذف من لوحة الإدارة):
--   transfer: بياناته (المنشآت اللي سجّلها، زياراته، مصروفاته) تنتقل لموظف ثاني
--   purge:    بياناته تنحذف نهائيًا
-- في الحالتين: حضوره وإجازاته الشخصية تنحذف (تخصه هو)، والسجلات اللي اعتمدها لغيره ينشال اسمه منها بس.
-- كله في عملية وحدة: يا يتم كله يا ولا شي. يستخدمها السيرفر بس (service_role).
create or replace function public.staff_remove(p_id uuid, p_mode text, p_to uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  files jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_id and role = 'staff') then raise exception 'NOT_FOUND'; end if;
  if p_mode = 'transfer' then
    if p_to is null or p_to = p_id or not exists (select 1 from public.profiles where id = p_to and role = 'staff' and active) then
      raise exception 'BAD_TARGET';
    end if;
    update public.field_leads set created_by = p_to where created_by = p_id;
    update public.lead_events set by_user = p_to where by_user = p_id;
    update public.expenses set created_by = p_to where created_by = p_id;
  elsif p_mode = 'purge' then
    select coalesce(jsonb_agg(f->>'path'), '[]'::jsonb) into files
      from public.field_leads l, jsonb_array_elements(coalesce(l.details->'files', '[]'::jsonb)) f
     where l.created_by = p_id and f ? 'path';
    delete from public.lead_events where by_user = p_id;
    delete from public.field_leads where created_by = p_id;   -- زيارات الآخرين عليها تنحذف معها
    delete from public.expenses where created_by = p_id;
  else
    raise exception 'BAD_MODE';
  end if;
  delete from public.staff_attendance where staff_id = p_id;
  delete from public.staff_leaves where staff_id = p_id;
  update public.staff_attendance set recorded_by = null where recorded_by = p_id;
  update public.staff_leaves set decided_by = null where decided_by = p_id;
  update public.staff_departments set manager_id = null where manager_id = p_id;
  update public.landria_branches set manager_id = null where manager_id = p_id;
  return jsonb_build_object('files', files);
end $$;
revoke all on function public.staff_remove(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.staff_remove(uuid, text, uuid) to service_role;
