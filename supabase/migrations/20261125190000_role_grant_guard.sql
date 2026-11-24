-- تعديل الدور: ما تقدر تضيف له صلاحية ما تملكها أنت (يمنع رفع الصلاحيات)
create or replace function public.staff_save_role(p_key text, p_perms text[])
returns public.staff_roles
language plpgsql security definer set search_path = '' as $$
declare
  r      public.staff_roles;
  mine   text[];
  added  text[];
begin
  if not private.sp('roles.edit') then raise exception 'NOT_ALLOWED'; end if;
  if p_perms is null or cardinality(p_perms) = 0 then raise exception 'BAD_PERMS'; end if;
  select * into r from public.staff_roles where key = p_key;
  if r.key is null then raise exception 'NOT_FOUND'; end if;
  if r.locked then raise exception 'NOT_ALLOWED'; end if;
  select staff_perms into mine from public.profiles where id = (select auth.uid());
  added := array(select unnest(p_perms) except select unnest(r.perms));
  if not (added <@ mine) then raise exception 'NOT_ALLOWED'; end if;
  update public.staff_roles set perms = (select array_agg(distinct x order by x) from unnest(p_perms) x) where key = p_key returning * into r;
  update public.profiles set staff_perms = r.perms where role = 'staff' and staff_role = p_key;
  return r;
end $$;
