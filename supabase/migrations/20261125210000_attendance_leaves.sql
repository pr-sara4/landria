-- =====================================================
-- الحضور والإجازات لفريق لاندريا
--   كل موظف: يسجّل حضوره وانصرافه، ويطلب إجازة، ويشوف رصيده
--   hr          = يشوف حضور وإجازات الكل
--   hr.edit     = يسجّل حضور يدوي / غياب بعذر / غياب
--   hr.approve  = يعتمد أو يرفض طلبات الإجازة
--   الدوام يبدأ 9 ص (بتوقيت الرياض)، وبعد 9:15 يُحسب تأخير
-- =====================================================
alter table public.profiles drop constraint profiles_staff_perms_check;
alter table public.profiles add constraint profiles_staff_perms_check check (staff_perms <@ array[
  'overview', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'research', 'field', 'team',
  'zones', 'branches', 'departments', 'roles', 'reports', 'hr',
  'laundries.edit', 'facilities.edit', 'finance.approve', 'expenses.create', 'expenses.delete', 'prices.edit',
  'team.create', 'team.edit', 'zones.create', 'zones.edit', 'branches.create', 'branches.edit',
  'departments.create', 'departments.edit', 'roles.edit', 'hr.edit', 'hr.approve']);
alter table public.staff_roles drop constraint staff_roles_perms_check;
alter table public.staff_roles add constraint staff_roles_perms_check check (perms <@ array[
  'overview', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'research', 'field', 'team',
  'zones', 'branches', 'departments', 'roles', 'reports', 'hr',
  'laundries.edit', 'facilities.edit', 'finance.approve', 'expenses.create', 'expenses.delete', 'prices.edit',
  'team.create', 'team.edit', 'zones.create', 'zones.edit', 'branches.create', 'branches.edit',
  'departments.create', 'departments.edit', 'roles.edit', 'hr.edit', 'hr.approve']);

update public.staff_roles set perms = perms || array['hr', 'hr.edit', 'hr.approve'] where key = 'owner';
update public.staff_roles set perms = perms || array['hr', 'hr.edit'] where key = 'ops';
update public.profiles p set staff_perms = r.perms from public.staff_roles r where p.role = 'staff' and p.staff_role = r.key and r.key in ('owner', 'ops');

alter table public.profiles add column leave_days integer not null default 21 check (leave_days between 0 and 60);

create table public.staff_attendance (
  id          bigint generated always as identity primary key,
  staff_id    uuid not null references public.profiles (id),
  day         date not null,
  check_in    timestamptz,
  check_out   timestamptz,
  status      text not null check (status in ('present', 'late', 'absent', 'excused', 'leave')),
  late_min    integer not null default 0 check (late_min >= 0),
  note        text check (length(note) <= 200),
  recorded_by uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  unique (staff_id, day)
);
create table public.staff_leaves (
  id         bigint generated always as identity primary key,
  staff_id   uuid not null references public.profiles (id),
  type       text not null check (type in ('annual', 'sick', 'emergency')),
  from_date  date not null,
  to_date    date not null,
  days       integer not null check (days between 1 and 60),
  note       text check (length(note) <= 200),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index staff_leaves_staff on public.staff_leaves (staff_id);

alter table public.staff_attendance enable row level security;
alter table public.staff_leaves enable row level security;
create policy attendance_select on public.staff_attendance for select
  using (staff_id = (select auth.uid()) or (select private.sp('hr')));
create policy leaves_select on public.staff_leaves for select
  using (staff_id = (select auth.uid()) or (select private.sp('hr')));
-- الكتابة من الدوال بس
revoke all on public.staff_attendance, public.staff_leaves from anon;
revoke insert, update, delete, truncate, references, trigger on public.staff_attendance, public.staff_leaves from authenticated;

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select true from public.profiles where id = (select auth.uid()) and active and role = 'staff'), false)
$$;
grant execute on function private.is_staff() to authenticated;

-- تسجيل الحضور (الوقت من السيرفر)
create function public.staff_check_in() returns public.staff_attendance
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := (select auth.uid());
  d     date := (now() at time zone 'Asia/Riyadh')::date;
  start_at timestamptz := ((d::text || ' 09:00')::timestamp at time zone 'Asia/Riyadh');
  late  integer := greatest(0, floor(extract(epoch from now() - ((d::text || ' 09:00')::timestamp at time zone 'Asia/Riyadh')) / 60))::integer;
  r     public.staff_attendance;
begin
  if not private.is_staff() then raise exception 'NOT_ALLOWED'; end if;
  if exists (select 1 from public.staff_leaves where staff_id = uid and status = 'approved' and d between from_date and to_date) then raise exception 'ON_LEAVE'; end if;
  if exists (select 1 from public.staff_attendance where staff_id = uid and day = d and check_in is not null) then raise exception 'ALREADY_CHECKED_IN'; end if;
  insert into public.staff_attendance (staff_id, day, check_in, status, late_min, recorded_by)
  values (uid, d, now(), case when late > 15 then 'late' else 'present' end, case when late > 15 then late else 0 end, uid)
  on conflict (staff_id, day) do update set check_in = now(), status = excluded.status, late_min = excluded.late_min, recorded_by = uid
  returning * into r;
  return r;
end $$;

create function public.staff_check_out() returns public.staff_attendance
language plpgsql security definer set search_path = '' as $$
declare r public.staff_attendance;
begin
  if not private.is_staff() then raise exception 'NOT_ALLOWED'; end if;
  update public.staff_attendance set check_out = now()
   where staff_id = (select auth.uid()) and day = (now() at time zone 'Asia/Riyadh')::date and check_in is not null and check_out is null
  returning * into r;
  if r.id is null then raise exception 'NOT_CHECKED_IN'; end if;
  return r;
end $$;

-- تسجيل يدوي (حضور / غياب بعذر / غياب) لموظف
create function public.hr_set_attendance(p_staff uuid, p_day date, p_status text, p_note text default null)
returns public.staff_attendance
language plpgsql security definer set search_path = '' as $$
declare r public.staff_attendance;
begin
  if not private.sp('hr.edit') then raise exception 'NOT_ALLOWED'; end if;
  if p_status not in ('present', 'late', 'absent', 'excused') then raise exception 'BAD_STATUS'; end if;
  if p_day > (now() at time zone 'Asia/Riyadh')::date then raise exception 'BAD_DATE'; end if;
  if not exists (select 1 from public.profiles where id = p_staff and role = 'staff') then raise exception 'NOT_FOUND'; end if;
  insert into public.staff_attendance (staff_id, day, status, note, recorded_by)
  values (p_staff, p_day, p_status, nullif(left(trim(coalesce(p_note, '')), 200), ''), (select auth.uid()))
  on conflict (staff_id, day) do update set status = excluded.status, note = excluded.note, recorded_by = excluded.recorded_by
  returning * into r;
  return r;
end $$;

-- طلب إجازة (للموظف نفسه). الأيام تتحسب من التاريخين، والسنوية ما تتعدى الرصيد
create function public.staff_request_leave(p_type text, p_from date, p_to date, p_note text default null)
returns public.staff_leaves
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := (select auth.uid());
  n    integer;
  bal  integer;
  used integer;
  r    public.staff_leaves;
begin
  if not private.is_staff() then raise exception 'NOT_ALLOWED'; end if;
  if p_type not in ('annual', 'sick', 'emergency') then raise exception 'BAD_TYPE'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from >= 60 then raise exception 'BAD_DATE'; end if;
  n := (p_to - p_from) + 1;
  if exists (select 1 from public.staff_leaves where staff_id = uid and status <> 'rejected' and daterange(from_date, to_date, '[]') && daterange(p_from, p_to, '[]')) then
    raise exception 'LEAVE_OVERLAP';
  end if;
  if p_type = 'annual' then
    select leave_days into bal from public.profiles where id = uid;
    select coalesce(sum(days), 0) into used from public.staff_leaves
     where staff_id = uid and type = 'annual' and status in ('approved', 'pending') and extract(year from from_date) = extract(year from p_from);
    if used + n > bal then raise exception 'LEAVE_BALANCE'; end if;
  end if;
  insert into public.staff_leaves (staff_id, type, from_date, to_date, days, note)
  values (uid, p_type, p_from, p_to, n, nullif(left(trim(coalesce(p_note, '')), 200), ''))
  returning * into r;
  return r;
end $$;

-- اعتماد أو رفض (ما أحد يعتمد إجازته بنفسه)
create function public.hr_decide_leave(p_id bigint, p_ok boolean)
returns public.staff_leaves
language plpgsql security definer set search_path = '' as $$
declare r public.staff_leaves;
begin
  if not private.sp('hr.approve') then raise exception 'NOT_ALLOWED'; end if;
  select * into r from public.staff_leaves where id = p_id;
  if r.id is null then raise exception 'NOT_FOUND'; end if;
  if r.status <> 'pending' then raise exception 'BAD_STATE'; end if;
  if r.staff_id = (select auth.uid()) then raise exception 'NOT_ALLOWED'; end if;
  update public.staff_leaves set status = case when p_ok then 'approved' else 'rejected' end,
         decided_by = (select auth.uid()), decided_at = now() where id = p_id returning * into r;
  return r;
end $$;

revoke execute on function public.staff_check_in(), public.staff_check_out(), public.hr_set_attendance(uuid, date, text, text),
  public.staff_request_leave(text, date, date, text), public.hr_decide_leave(bigint, boolean) from public, anon;
grant execute on function public.staff_check_in(), public.staff_check_out(), public.hr_set_attendance(uuid, date, text, text),
  public.staff_request_leave(text, date, date, text), public.hr_decide_leave(bigint, boolean) to authenticated;
