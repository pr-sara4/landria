-- الاستيراد: لو رقم الطلب القديم مستخدم في النظام الجديد ياخذ رقم جديد بدل ما ينحذف،
-- ولو نفس الطلب مستورد من قبل (نفس الرقم ونفس وقت الاستلام) يتجاهله.
create or replace function public.admin_import_orders(p_rows jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  me  public.profiles := private.require_role('admin');
  n   int;
  seq text := pg_get_serial_sequence('public.orders', 'id');
  top bigint;
begin
  -- نرفع العداد فوق كل الأرقام (القديمة والجديدة) عشان الأرقام الجديدة ما تتعارض مع المستورد
  select greatest(
           coalesce((select max(id) from public.orders), 0),
           coalesce((select max((x->>'id')::bigint) from jsonb_array_elements(p_rows) x), 0),
           (select last_value from public.orders_id_seq))
    into top;
  perform setval(seq, top);

  with src as (
    select (x->>'id')::bigint as old_id,
           to_timestamp((x->'times'->>0)::double precision / 1000) as t0,
           x
      from jsonb_array_elements(p_rows) as x
     where (x->>'stage')::int between 0 and 4
       and jsonb_array_length(x->'times') = (x->>'stage')::int + 1
  )
  insert into public.orders (id, source, customer, phone, agent, pickup_agent, items, notes, stage, times, created_at)
  select case when exists (select 1 from public.orders o where o.id = s.old_id) then nextval(seq) else s.old_id end,
         'walkin',
         left(coalesce(nullif(trim(s.x->>'customer'), ''), '—'), 120),
         nullif(left(trim(coalesce(s.x->>'phone', '')), 20), ''),
         nullif(left(trim(coalesce(s.x->>'agent', '')), 80), ''),
         nullif(left(trim(coalesce(s.x->>'pickupAgent', '')), 80), ''),
         least(greatest(coalesce((s.x->>'items')::int, 1), 1), 9999),
         nullif(left(trim(coalesce(s.x->>'notes', '')), 500), ''),
         (s.x->>'stage')::smallint,
         array(select to_timestamp((t #>> '{}')::double precision / 1000)
                 from jsonb_array_elements(s.x->'times') with ordinality as e(t, i) order by i),
         s.t0
    from src s
   where not exists (select 1 from public.orders o
                      where o.id = s.old_id and o.source = 'walkin' and o.created_at = s.t0);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.admin_import_orders(jsonb) from public, anon;
grant execute on function public.admin_import_orders(jsonb) to authenticated;
