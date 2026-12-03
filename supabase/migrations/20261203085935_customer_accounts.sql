-- Customer accounts are separate from facility/staff profiles.
-- Only phone-OTP signups explicitly marked as customers create these records.
create table if not exists public.customer_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  phone text not null unique check (length(phone) between 8 and 20),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.customer_accounts enable row level security;
create policy customer_accounts_select_own on public.customer_accounts
  for select to authenticated using (id = (select auth.uid()));
revoke all on public.customer_accounts from anon, authenticated;
grant select on public.customer_accounts to authenticated;

create or replace function private.create_customer_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := new.phone;
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), 'عميل لاندريا');
begin
  if new.raw_user_meta_data ->> 'account_type' = 'customer'
     and v_phone is not null then
    insert into public.customer_accounts(id, name, phone)
    values (new.id, left(v_name, 80), left(v_phone, 20))
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_customer on auth.users;
create trigger on_auth_user_created_customer
  after insert on auth.users
  for each row execute function private.create_customer_account();

comment on table public.customer_accounts is 'حسابات الأفراد في تطبيق لاندريا، منفصلة عن حسابات المنشآت والموظفين.';
