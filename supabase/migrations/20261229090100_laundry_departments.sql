-- =====================================================
-- أقسام المغسلة وموظفينها
-- - نموذج التشغيل لكل مغسلة: مبسط (شاشة وحدة بالمراحل الحالية) أو متعدد الأقسام (سبع مراحل)
--   والمراحل المفعلة تختارها المغسلة أو فريق لندريا (الاستلام والغسيل والتسليم دايمًا مفعلة)
-- - حسابات موظفين للمغسلة على فرع معيّن، وكل حساب يشوف ويحرّك بس المراحل اللي عنده صلاحيتها
-- - stage (0..4) يبقى بنفس معناه (تطبيق المندوب وبوابة المنشآت والإحصائيات تعتمد عليه)،
--   والقسم داخل المغسلة في عمود step:
--     stage 0 = استلام، فرز · stage 1 = غسيل · stage 2 = كوي، جودة، تغليف · stage 3 = جاهز للتسليم
--   step فاضي = أول قسم مفعّل في المرحلة
-- (القيمة الجديدة laundry_staff نقارنها نص ::text في الدوال والصلاحيات)
-- =====================================================

-- ============ نموذج التشغيل ============
alter table public.facilities
  add column ops_mode text not null default 'simple' check (ops_mode in ('simple', 'multi')),
  add column ops_steps text[] not null default array['receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver']
    check (ops_steps <@ array['receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver']
       and array['receive', 'wash', 'deliver'] <@ ops_steps
       and ops_steps && array['iron', 'quality', 'pack']);
comment on column public.facilities.ops_mode is 'للمغسلة: simple = شاشة موحدة بالمراحل الحالية، multi = متعدد الأقسام';
comment on column public.facilities.ops_steps is 'للمغسلة: الأقسام المفعلة في التشغيل متعدد الأقسام (بالترتيب)';

-- ============ القسم داخل المغسلة ============
alter table public.orders
  add column step text check (step in ('receive', 'sort', 'wash', 'iron', 'quality', 'pack')),
  add column step_times jsonb not null default '{}'::jsonb;
comment on column public.orders.step is 'القسم الحالي في التشغيل متعدد الأقسام (فاضي = أول قسم مفعّل في المرحلة)';
comment on column public.orders.step_times is 'وقت دخول كل قسم (للإحصائيات)';

-- ============ صلاحيات موظفين المغسلة ============
-- receive..deliver = الأقسام، manage = الإحصائيات والسجل والبلاغات ورفض الطلبات
alter table public.profiles
  add column laundry_perms text[] not null default '{}'
    check (laundry_perms <@ array['receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver', 'manage']),
  add column laundry_title text
    check (laundry_title in ('manager', 'supervisor', 'general', 'receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver', 'custom'));

-- ============ أدوات ============
-- المرحلة اللي يتبعها القسم
create function private.step_stage(p text) returns smallint
language sql immutable set search_path = '' as $$
  select case p when 'receive' then 0 when 'sort' then 0 when 'wash' then 1
                when 'iron' then 2 when 'quality' then 2 when 'pack' then 2 when 'deliver' then 3 end::smallint
$$;

-- القسم الفعلي للطلب (لو القسم المحفوظ انلغى من الإعدادات، أو فاضي: أول قسم مفعّل في مرحلته)
create function private.cur_step(p_stage smallint, p_step text, p_steps text[]) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    case when p_step = any (p_steps) and private.step_stage(p_step) = p_stage then p_step end,
    (select s from unnest(p_steps) with ordinality u (s, n) where private.step_stage(s) = p_stage order by n limit 1))
$$;

-- الحساب الحالي لو كان مغسلة (صاحب الحساب) أو موظف عنده وحدة من الصلاحيات (p_perms فاضي = أي موظف)
create function private.laundry_me(p_perms text[]) returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = (select auth.uid()) and active;
  if me.id is not null and me.role::text = 'admin' and me.org_id is null then return me; end if;
  if me.id is not null and me.role::text = 'laundry_staff' and me.org_id is not null
     and (p_perms is null or me.laundry_perms && p_perms) then
    return me;
  end if;
  raise exception 'NOT_ALLOWED';
end $$;

-- للصلاحيات (RLS): المغسلة نفسها، أو موظف عنده الصلاحية
create function private.lperm(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (role::text = 'admin' and org_id is null) or (role::text = 'laundry_staff' and p = any (laundry_perms))
                     from public.profiles where id = (select auth.uid()) and active), false)
$$;

-- المغسلة اللي يتبعها الحساب: المغسلة نفسها، أو مغسلة المندوب، أو مغسلة الموظف
create or replace function private.my_laundry() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when role::text = 'admin' then id when role::text = 'driver' then laundry_id
              when role::text = 'laundry_staff' then org_id end
    from public.profiles where id = (select auth.uid()) and active
$$;

grant execute on function private.step_stage(text), private.cur_step(smallint, text, text[]),
  private.laundry_me(text[]), private.lperm(text) to authenticated;

-- ============ الصلاحيات (RLS) ============
alter policy orders_select on public.orders using (
  case (select private.my_role())::text
    when 'admin' then laundry_id = (select auth.uid())
    when 'laundry_staff' then laundry_id = (select private.my_laundry())
                  and ((select private.my_branch()) is null or laundry_branch_id = (select private.my_branch()))
    when 'hotel' then hotel_id = (select private.my_org())
                  and ((select private.my_branch()) is null or branch_id = (select private.my_branch()))
                  and ((select private.has_perm('orders')) or (select private.has_perm('invoices')))
    when 'driver' then source = 'hotel' and laundry_id = (select private.my_laundry()) and (
         pickup_driver_id = (select auth.uid())
      or return_driver_id = (select auth.uid())
      or (cancelled_at is null and stage is null and pickup_driver_id is null)
      or (cancelled_at is null and stage = 3 and return_driver_id is null))
    else false
  end
);

-- المغسلة تشوف مناديبها وموظفينها، وموظف التسليم يشوف المناديب (عشان يختار اللي استلم)
alter policy profiles_select on public.profiles
  using (id = (select auth.uid())
      or ((select private.my_role())::text = 'admin' and laundry_id = (select auth.uid()))
      or ((select private.my_role())::text in ('hotel', 'admin') and org_id = (select auth.uid()))
      or ((select private.my_role())::text = 'laundry_staff' and role::text = 'driver'
          and laundry_id = (select private.my_laundry()) and (select private.lperm('deliver'))));

-- الموظف يقرا بيانات مغسلته وفرعه (ما يعدّل)
create policy facilities_lstaff_read on public.facilities for select to authenticated
  using ((select private.my_role())::text = 'laundry_staff' and id = (select private.my_org()));
create policy branches_lstaff_read on public.branches for select to authenticated
  using ((select private.my_role())::text = 'laundry_staff' and owner_id = (select private.my_org())
         and ((select private.my_branch()) is null or id = (select private.my_branch())));

drop policy if exists order_issues_select on public.order_issues;
create policy order_issues_select on public.order_issues for select to authenticated using (
     ((select private.my_role())::text = 'hotel' and hotel_id = (select private.my_org())
        and ((select private.my_branch()) is null or exists (select 1 from public.orders o where o.id = order_id and o.branch_id = (select private.my_branch()))))
  or ((select private.my_role())::text = 'admin' and laundry_id = (select auth.uid()))
  or ((select private.my_role())::text = 'laundry_staff' and laundry_id = (select private.my_laundry()) and (select private.lperm('manage'))
        and ((select private.my_branch()) is null or exists (select 1 from public.orders o where o.id = order_id and o.laundry_branch_id = (select private.my_branch()))))
  or (select private.sp_any(array['orders', 'facilities', 'laundries'])));

drop policy if exists issue_files_select on storage.objects;
create policy issue_files_select on storage.objects for select to authenticated
  using (bucket_id = 'issue-files' and (
       (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.order_issues i where i.photos ? name and (
         i.laundry_id = (select auth.uid()) or i.hotel_id = (select private.my_org())
      or ((select private.my_role())::text = 'laundry_staff' and i.laundry_id = (select private.my_laundry()) and (select private.lperm('manage')))
      or (select private.sp_any(array['orders', 'facilities', 'laundries']))))));

-- ============ إعدادات التشغيل: المغسلة نفسها، أو فريق لندريا (laundries.edit) ============
create function public.laundry_set_ops(p_mode text, p_steps text[], p_laundry uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_steps text[];
begin
  if p_laundry is null then
    select id into v_id from public.profiles
     where id = (select auth.uid()) and active and role::text = 'admin' and org_id is null;
  elsif private.sp('laundries.edit') then
    select id into v_id from public.profiles where id = p_laundry and role::text = 'admin' and org_id is null;
  end if;
  if v_id is null then raise exception 'NOT_ALLOWED'; end if;
  if p_mode is null or p_mode not in ('simple', 'multi') then raise exception 'BAD_INPUT'; end if;

  -- بالترتيب الثابت، والاستلام والغسيل والتسليم دايمًا موجودة
  v_steps := array(select s from unnest(array['receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver']) with ordinality u (s, n)
                    where s = any (coalesce(p_steps, '{}')) or s in ('receive', 'wash', 'deliver') order by n);
  if not (v_steps && array['iron', 'quality', 'pack']) then raise exception 'BAD_STEPS'; end if;

  update public.facilities set ops_mode = p_mode, ops_steps = v_steps where id = v_id;
  if not found then raise exception 'PROFILE_INCOMPLETE'; end if;
  return jsonb_build_object('ops_mode', p_mode, 'ops_steps', v_steps);
end $$;
revoke execute on function public.laundry_set_ops(text, text[], uuid) from public, anon;
grant execute on function public.laundry_set_ops(text, text[], uuid) to authenticated;

-- ============ صلاحيات الموظف: صاحب المغسلة بس ============
create function public.laundry_set_user_perms(p_user uuid, p_perms text[], p_title text default null)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.laundry_me(null);
  r  public.profiles;
begin
  if me.org_id is not null then raise exception 'NOT_ALLOWED'; end if;
  if p_perms is null or cardinality(p_perms) = 0
     or not (p_perms <@ array['receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver', 'manage']) then
    raise exception 'BAD_PERMS';
  end if;
  if p_title is not null and p_title not in ('manager', 'supervisor', 'general', 'receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver', 'custom') then
    raise exception 'BAD_INPUT';
  end if;
  update public.profiles
     set laundry_perms = (select array_agg(distinct x order by x) from unnest(p_perms) x), laundry_title = p_title
   where id = p_user and org_id = me.id and role::text = 'laundry_staff'
  returning * into r;
  if r.id is null then raise exception 'NOT_FOUND'; end if;
  return r;
end $$;
revoke execute on function public.laundry_set_user_perms(uuid, text[], text) from public, anon;
grant execute on function public.laundry_set_user_perms(uuid, text[], text) to authenticated;

-- ============ متعدد الأقسام: القسم اللي بعده / اللي قبله ============
-- p_from = القسم اللي الطلب فيه الحين (يتأكد إن ما أحد حرّكه قبلنا)
create function public.laundry_step(p_id bigint, p_from text)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(null);
  v_laundry uuid := coalesce(me.org_id, me.id);
  o         public.orders;
  steps     text[];
  cur       text;
  nxt       text;
  r         public.orders;
begin
  select * into o from public.orders where id = p_id and laundry_id = v_laundry and cancelled_at is null for update;
  if o.id is null or o.stage is null or o.stage > 2 then raise exception 'STALE'; end if;
  if me.branch_id is not null and o.laundry_branch_id is distinct from me.branch_id then raise exception 'NOT_ALLOWED'; end if;
  select f.ops_steps into steps from public.facilities f where f.id = v_laundry and f.ops_mode = 'multi';
  if steps is null then raise exception 'STALE'; end if;

  cur := private.cur_step(o.stage, o.step, steps);
  if cur is distinct from p_from then raise exception 'STALE'; end if;
  if me.role::text = 'laundry_staff' and not (cur = any (me.laundry_perms)) then raise exception 'NOT_ALLOWED'; end if;

  select s into nxt from unnest(steps) with ordinality u (s, n)
   where n > array_position(steps, cur) and s <> 'deliver' order by n limit 1;

  if nxt is null then
    -- آخر قسم: جاهز وبانتظار المندوب
    update public.orders set stage = 3, step = null, times = times[1:3] || now(),
           step_times = step_times || jsonb_build_object('ready', now())
     where id = p_id returning * into r;
  elsif private.step_stage(nxt) = o.stage then
    update public.orders set step = nxt, step_times = step_times || jsonb_build_object(nxt, now())
     where id = p_id returning * into r;
  else
    update public.orders set stage = o.stage + 1, step = nxt, times = times[1:o.stage + 1] || now(),
           step_times = step_times || jsonb_build_object(nxt, now())
     where id = p_id returning * into r;
  end if;
  return r;
end $$;
revoke execute on function public.laundry_step(bigint, text) from public, anon;
grant execute on function public.laundry_step(bigint, text) to authenticated;

-- p_from = القسم الحالي، أو 'ready' للطلب الجاهز (يرجع لآخر قسم)
create function public.laundry_step_back(p_id bigint, p_from text)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(null);
  v_laundry uuid := coalesce(me.org_id, me.id);
  o         public.orders;
  steps     text[];
  cur       text;
  prv       text;
  r         public.orders;
begin
  select * into o from public.orders where id = p_id and laundry_id = v_laundry and cancelled_at is null for update;
  if o.id is null or o.stage is null or o.stage > 3 then raise exception 'STALE'; end if;
  if me.branch_id is not null and o.laundry_branch_id is distinct from me.branch_id then raise exception 'NOT_ALLOWED'; end if;
  select f.ops_steps into steps from public.facilities f where f.id = v_laundry and f.ops_mode = 'multi';
  if steps is null then raise exception 'STALE'; end if;

  if o.stage = 3 then
    if p_from is distinct from 'ready' then raise exception 'STALE'; end if;
    select s into prv from unnest(steps) with ordinality u (s, n) where private.step_stage(s) = 2 order by n desc limit 1;
    if me.role::text = 'laundry_staff' and not (me.laundry_perms && array[prv, 'deliver']) then raise exception 'NOT_ALLOWED'; end if;
    update public.orders
       set stage = 2, step = prv, times = times[1:3], step_times = step_times || jsonb_build_object(prv, now()),
           return_driver_id = null, return_driver_name = null, return_driver_phone = null, return_accepted_at = null
     where id = p_id returning * into r;
    return r;
  end if;

  cur := private.cur_step(o.stage, o.step, steps);
  if cur is distinct from p_from then raise exception 'STALE'; end if;
  if me.role::text = 'laundry_staff' and not (cur = any (me.laundry_perms)) then raise exception 'NOT_ALLOWED'; end if;
  select s into prv from unnest(steps) with ordinality u (s, n) where n < array_position(steps, cur) order by n desc limit 1;
  if prv is null then raise exception 'STALE'; end if;

  if private.step_stage(prv) = o.stage then
    update public.orders set step = prv, step_times = step_times || jsonb_build_object(prv, now()) where id = p_id returning * into r;
  else
    update public.orders set stage = o.stage - 1, step = prv, times = times[1:o.stage], step_times = step_times || jsonb_build_object(prv, now())
     where id = p_id returning * into r;
  end if;
  return r;
end $$;
revoke execute on function public.laundry_step_back(bigint, text) from public, anon;
grant execute on function public.laundry_step_back(bigint, text) to authenticated;

-- ============ دوال المغسلة الحالية: تقبل الموظف حسب صلاحيته وفرعه ============
create or replace function public.receive_at_laundry(p_id bigint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_role    text := private.my_role()::text;
  me        public.profiles;
  v_laundry uuid;
  r         public.orders;
begin
  if v_role = 'driver' then
    update public.orders set stage = 0, step = null, times = array[now()]
     where id = p_id and pickup_driver_id = (select auth.uid())
       and stage is null and collected_at is not null and cancelled_at is null
    returning * into r;
  elsif v_role in ('admin', 'laundry_staff') then
    me := private.laundry_me(array['receive']);
    v_laundry := coalesce(me.org_id, me.id);
    update public.orders
       set stage = 0, step = null, times = array[now()], collected_at = coalesce(collected_at, now())
     where id = p_id and laundry_id = v_laundry and source = 'hotel' and stage is null and cancelled_at is null
       and (me.branch_id is null or laundry_branch_id = me.branch_id)
    returning * into r;
  else
    raise exception 'NOT_ALLOWED';
  end if;
  if r.id is null then raise exception 'BAD_STATE'; end if;
  return r;
end $$;

-- الشاشة الموحدة (مبسط): المرحلة اللي بعدها. في متعدد الأقسام الحركة من laundry_step
create or replace function public.admin_advance(p_id bigint, p_from smallint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(case p_from when 0 then array['receive', 'sort'] when 1 then array['wash']
                                                    else array['iron', 'quality', 'pack'] end);
  v_laundry uuid := coalesce(me.org_id, me.id);
  r         public.orders;
begin
  if exists (select 1 from public.facilities where id = v_laundry and ops_mode = 'multi') then raise exception 'STALE'; end if;
  update public.orders set stage = p_from + 1, step = null, times = times[1:p_from + 1] || now()
   where id = p_id and laundry_id = v_laundry and stage = p_from and p_from between 0 and 2
     and (me.branch_id is null or laundry_branch_id = me.branch_id)
  returning * into r;
  if r.id is null then raise exception 'STALE'; end if;
  return r;
end $$;

-- رجوع مرحلة. في متعدد الأقسام: داخل المغسلة من laundry_step_back، وهنا بس التراجع عن التسليم (4 ← 3)
create or replace function public.admin_back(p_id bigint, p_from smallint)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(case p_from when 4 then array['deliver'] when 3 then array['deliver', 'iron', 'quality', 'pack']
                                                    when 2 then array['iron', 'quality', 'pack'] else array['wash'] end);
  v_laundry uuid := coalesce(me.org_id, me.id);
  r         public.orders;
begin
  if p_from < 4 and exists (select 1 from public.facilities where id = v_laundry and ops_mode = 'multi') then raise exception 'STALE'; end if;
  update public.orders
     set stage = p_from - 1,
         step = null,
         times = times[1:p_from],
         pickup_agent = case when p_from = 4 then null else pickup_agent end,
         delivered_at = case when p_from = 4 then null else delivered_at end,
         return_driver_id    = case when p_from <= 3 then null else return_driver_id end,
         return_driver_name  = case when p_from <= 3 then null else return_driver_name end,
         return_driver_phone = case when p_from <= 3 then null else return_driver_phone end,
         return_accepted_at  = case when p_from <= 3 then null else return_accepted_at end
   where id = p_id and laundry_id = v_laundry and stage = p_from and p_from between 1 and 4
     and (me.branch_id is null or laundry_branch_id = me.branch_id)
  returning * into r;
  if r.id is null then raise exception 'STALE'; end if;
  return r;
end $$;

-- تعديل القطع: الاستلام أو الإدارة
create or replace function public.admin_set_lines(p_id bigint, p_lines jsonb)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(array['receive', 'manage']);
  v_laundry uuid := coalesce(me.org_id, me.id);
  o         public.orders;
  pl        record;
  r         public.orders;
begin
  select * into o from public.orders where id = p_id and laundry_id = v_laundry and stage between 0 and 3
     and (me.branch_id is null or laundry_branch_id = me.branch_id);
  if o.id is null then raise exception 'BAD_STATE'; end if;
  select * into pl from private.order_lines(p_lines, o.urgent);
  update public.orders set lines = pl.o_lines, items = pl.o_items, amount = pl.o_amount
   where id = p_id
  returning * into r;
  return r;
end $$;

-- التسليم للمندوب: قسم التسليم
create or replace function public.admin_handover(p_id bigint, p_name text default null, p_driver uuid default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(array['deliver']);
  v_laundry uuid := coalesce(me.org_id, me.id);
  d         public.profiles;
  o         public.orders;
  r         public.orders;
begin
  select * into o from public.orders where id = p_id and laundry_id = v_laundry
     and (me.branch_id is null or laundry_branch_id = me.branch_id) for update;
  if o.id is null or o.stage is distinct from 3 then raise exception 'STALE'; end if;

  if o.source = 'hotel' then
    if p_driver is not null then
      select * into d from public.profiles where id = p_driver and role = 'driver' and active and laundry_id = v_laundry;
      if d.id is null then raise exception 'BAD_DRIVER'; end if;
      update public.orders
         set return_driver_id = d.id, return_driver_name = d.name, return_driver_phone = d.phone,
             return_accepted_at = coalesce(case when return_driver_id = d.id then return_accepted_at end, now()),
             stage = 4, times = times[1:4] || now(), pickup_agent = d.name
       where id = p_id
      returning * into r;
    elsif o.return_driver_id is not null then
      update public.orders set stage = 4, times = times[1:4] || now(), pickup_agent = return_driver_name
       where id = p_id
      returning * into r;
    else
      raise exception 'BAD_DRIVER';
    end if;
  else
    if coalesce(trim(p_name), '') = '' then raise exception 'MISSING_FIELDS'; end if;
    update public.orders set stage = 4, times = times[1:4] || now(), pickup_agent = left(trim(p_name), 80)
     where id = p_id
    returning * into r;
  end if;
  return r;
end $$;

-- رفض الطلب: المغسلة أو موظف الإدارة. الطلب يروح لأقرب مغسلة ثانية
create or replace function public.laundry_reject(p_id bigint, p_reason text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me        public.profiles := private.laundry_me(array['manage']);
  v_laundry uuid := coalesce(me.org_id, me.id);
  o         public.orders;
  lb        public.branches;
  r         public.orders;
begin
  select * into o from public.orders
   where id = p_id and laundry_id = v_laundry and source = 'hotel'
     and stage is null and cancelled_at is null and collected_at is null
     and (me.branch_id is null or laundry_branch_id = me.branch_id)
   for update;
  if o.id is null then raise exception 'BAD_STATE'; end if;

  select lbr.* into lb
    from public.branches lbr
    join public.profiles p on p.id = lbr.owner_id and p.role = 'admin' and p.active
    join public.facilities lf on lf.id = p.id
   where lbr.active and private.facility_complete(lf)
     and p.id <> v_laundry and not (p.id = any (o.rejected_by))
   order by power(lbr.lat - o.lat, 2) + power((lbr.lng - o.lng) * cos(radians(o.lat)), 2)
   limit 1;

  if lb.id is null then
    update public.orders
       set rejected_by = array_append(rejected_by, v_laundry), cancelled_at = now(), cancel_reason = 'no_laundry',
           pickup_driver_id = null, agent = null, pickup_driver_phone = null, pickup_accepted_at = null
     where id = o.id
    returning * into r;
  else
    update public.orders
       set rejected_by = array_append(rejected_by, v_laundry), laundry_id = lb.owner_id, laundry_branch_id = lb.id,
           pickup_driver_id = null, agent = null, pickup_driver_phone = null, pickup_accepted_at = null
     where id = o.id
    returning * into r;
  end if;
  return r;
end $$;

-- حل البلاغ: المغسلة، أو موظف الإدارة، أو فريق لندريا
create or replace function public.issue_resolve(p_id bigint, p_resolution text)
returns public.order_issues
language plpgsql security definer set search_path = '' as $$
declare
  i public.order_issues;
  r public.order_issues;
begin
  select * into i from public.order_issues where id = p_id;
  if i.id is null then raise exception 'NOT_FOUND'; end if;
  if not ((private.my_role()::text = 'admin' and i.laundry_id = auth.uid())
       or (private.my_role()::text = 'laundry_staff' and i.laundry_id = private.my_laundry() and private.lperm('manage'))
       or private.sp_any(array['orders', 'facilities'])) then
    raise exception 'NOT_ALLOWED';
  end if;
  update public.order_issues set status = 'resolved', resolution = nullif(left(trim(coalesce(p_resolution, '')), 500), ''),
         resolved_by = auth.uid(), resolved_at = now()
   where id = p_id returning * into r;
  return r;
end $$;
