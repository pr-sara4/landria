-- =====================================================
-- الفواتير الشهرية للفندق + منع الطلب لين تكتمل بيانات المنشأة
-- الفاتورة = الطلبات اللي انسلمت للفندق خلال الشهر. السداد يتسجل لاحقًا من داشبورد لاندريا
-- =====================================================

create table public.invoice_payments (
  hotel_id uuid not null references public.profiles (id) on delete cascade,
  month    date not null check (extract(day from month) = 1),  -- أول يوم في الشهر
  paid_at  timestamptz not null default now(),
  primary key (hotel_id, month)
);
comment on table public.invoice_payments is 'الشهور المسددة لكل فندق. يعبيها داشبورد لاندريا لاحقًا';

alter table public.invoice_payments enable row level security;
create policy invoice_payments_own on public.invoice_payments for select to authenticated
  using (hotel_id = (select auth.uid()) and (select private.my_role()) = 'hotel');
revoke all on public.invoice_payments from anon;
revoke insert, update, delete, truncate on public.invoice_payments from authenticated;

-- كل بيانات المنشأة المطلوبة معبّاة؟
create function private.facility_complete(f public.facilities) returns boolean
language sql immutable set search_path = '' as $$
  select f.id is not null
     and coalesce(trim(f.facility_type), '') <> '' and coalesce(trim(f.brand_name), '') <> ''
     and coalesce(trim(f.cr_name), '') <> ''       and coalesce(trim(f.cr_number), '') <> ''
     and coalesce(trim(f.vat_number), '') <> ''
     and coalesce(trim(f.manager_name), '') <> ''  and coalesce(trim(f.manager_phone), '') <> ''
     and coalesce(trim(f.manager_email), '') <> ''
     and coalesce(trim(f.contact_name), '') <> ''  and coalesce(trim(f.contact_phone), '') <> ''
     and coalesce(trim(f.contact_email), '') <> '' and coalesce(trim(f.contact_title), '') <> ''
$$;

create or replace function public.hotel_create_order(p_branch_id bigint, p_lines jsonb, p_urgent boolean default false, p_notes text default null)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.require_role('hotel');
  b  public.branches;
  f  public.facilities;
  pl record;
  r  public.orders;
begin
  select * into f from public.facilities where id = me.id;
  if not private.facility_complete(f) then raise exception 'PROFILE_INCOMPLETE'; end if;
  select * into b from public.branches where id = p_branch_id and owner_id = me.id;
  if b.id is null then raise exception 'BAD_BRANCH'; end if;
  select * into pl from private.order_lines(p_lines, coalesce(p_urgent, false));

  insert into public.orders (source, customer, phone, address, items, notes, hotel_id, requested_at,
                             urgent, branch_id, branch_name, lat, lng, lines, amount)
  values ('hotel', left(coalesce(nullif(trim(f.brand_name), ''), me.name), 120),
          coalesce(nullif(trim(f.contact_phone), ''), me.phone),
          b.address, pl.o_items, nullif(left(trim(coalesce(p_notes, '')), 500), ''), me.id, now(),
          coalesce(p_urgent, false), b.id, b.name, b.lat, b.lng, pl.o_lines, pl.o_amount)
  returning * into r;
  return r;
end $$;
