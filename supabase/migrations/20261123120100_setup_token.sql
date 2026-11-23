-- رمز إعداد لمرة وحدة: تستخدمه دالة manage-users لإنشاء أول حساب للمغسلة ثم يُحذف.
-- ما أحد يقدر يقراه غير service_role (RLS مفعّل بدون سياسات).
create table public.app_setup (
  token      text primary key,
  created_at timestamptz not null default now()
);
alter table public.app_setup enable row level security;
revoke all on public.app_setup from anon, authenticated;

-- الاستيراد: لا ترجّع عداد الأرقام لورا لو فيه طلبات محذوفة
create or replace function public.admin_import_orders(p_rows jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  me  public.profiles := private.require_role('admin');
  n   int;
  seq text := pg_get_serial_sequence('public.orders', 'id');
  top bigint;
begin
  insert into public.orders (id, source, customer, phone, agent, pickup_agent, items, notes, stage, times, created_at)
  select (x->>'id')::bigint, 'walkin',
         left(coalesce(nullif(trim(x->>'customer'), ''), '—'), 120),
         nullif(left(trim(coalesce(x->>'phone', '')), 20), ''),
         nullif(left(trim(coalesce(x->>'agent', '')), 80), ''),
         nullif(left(trim(coalesce(x->>'pickupAgent', '')), 80), ''),
         least(greatest(coalesce((x->>'items')::int, 1), 1), 9999),
         nullif(left(trim(coalesce(x->>'notes', '')), 500), ''),
         (x->>'stage')::smallint,
         array(select to_timestamp((t #>> '{}')::double precision / 1000)
                 from jsonb_array_elements(x->'times') with ordinality as e(t, i) order by i),
         to_timestamp((x->'times'->>0)::double precision / 1000)
    from jsonb_array_elements(p_rows) as x
   where (x->>'stage')::int between 0 and 4
     and jsonb_array_length(x->'times') = (x->>'stage')::int + 1
  on conflict (id) do nothing;
  get diagnostics n = row_count;

  select max(id) into top from public.orders;
  if top is not null and top >= (select last_value from public.orders_id_seq) then
    perform setval(seq, top);
  end if;
  return n;
end $$;
revoke execute on function public.admin_import_orders(jsonb) from public, anon;
grant execute on function public.admin_import_orders(jsonb) to authenticated;
