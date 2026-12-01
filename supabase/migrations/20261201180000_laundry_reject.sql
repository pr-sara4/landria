-- =====================================================
-- المغسلة ترفض الطلب ← يروح تلقائيًا لأقرب مغسلة ثانية ما رفضته
-- لو ما بقى مغسلة: ينلغي (ولاندريا تشوفه في الطلبات مع عدد اللي رفضوه)
-- (يتشغّل مرة وحدة من SQL Editor. آمن لو انعاد تشغيله)
-- =====================================================

-- المغاسل اللي رفضت الطلب (عشان ما يرجع لها)
alter table public.orders add column if not exists rejected_by uuid[] not null default '{}';
-- ليش انلغى (no_laundry = رفضته كل المغاسل القريبة)
alter table public.orders add column if not exists cancel_reason text
  check (cancel_reason in ('hotel', 'laundry', 'no_laundry'));

create or replace function public.laundry_reject(p_id bigint, p_reason text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('admin');
  o  public.orders;
  lb public.branches;
  r  public.orders;
begin
  -- بس قبل ما يستلمه المندوب (بعدها الطلب في الطريق للمغسلة)
  select * into o from public.orders
   where id = p_id and laundry_id = me.id and source = 'hotel'
     and stage is null and cancelled_at is null and collected_at is null
   for update;
  if o.id is null then raise exception 'BAD_STATE'; end if;

  -- أقرب فرع مغسلة ثانية (نشطة وبياناتها كاملة) ما رفضت الطلب قبل
  select lbr.* into lb
    from public.branches lbr
    join public.profiles p on p.id = lbr.owner_id and p.role = 'admin' and p.active
    join public.facilities lf on lf.id = p.id
   where lbr.active and private.facility_complete(lf)
     and p.id <> me.id and not (p.id = any (o.rejected_by))
   order by power(lbr.lat - o.lat, 2) + power((lbr.lng - o.lng) * cos(radians(o.lat)), 2)
   limit 1;

  if lb.id is null then
    update public.orders
       set rejected_by = array_append(rejected_by, me.id), cancelled_at = now(), cancel_reason = 'no_laundry',
           pickup_driver_id = null, agent = null, pickup_driver_phone = null, pickup_accepted_at = null
     where id = o.id
    returning * into r;
  else
    update public.orders
       set rejected_by = array_append(rejected_by, me.id), laundry_id = lb.owner_id, laundry_branch_id = lb.id,
           pickup_driver_id = null, agent = null, pickup_driver_phone = null, pickup_accepted_at = null
     where id = o.id
    returning * into r;
  end if;
  return r;
end $$;
revoke execute on function public.laundry_reject(bigint, text) from public, anon;
grant execute on function public.laundry_reject(bigint, text) to authenticated;

-- إلغاء المنشأة لطلبها: نسجل السبب
create or replace function private.order_cancel_reason() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.cancelled_at is not null and old.cancelled_at is null and new.cancel_reason is null then
    new.cancel_reason := case when private.my_role() = 'hotel' then 'hotel' else 'laundry' end;
  end if;
  return new;
end $$;
drop trigger if exists orders_cancel_reason on public.orders;
create trigger orders_cancel_reason before update of cancelled_at on public.orders
  for each row execute function private.order_cancel_reason();
