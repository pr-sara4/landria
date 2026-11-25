-- تسعير الطلبات اللي انطلبت قبل تحديد الأسعار (بالأسعار الحالية، والمستعجل × المعامل)
-- ما تلمس الطلبات الملغية
create function public.staff_reprice_orders()
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  pl record;
  n integer := 0;
begin
  if not private.sp('prices.edit') then raise exception 'NOT_ALLOWED'; end if;
  for o in
    select * from public.orders x
     where x.source = 'hotel' and x.amount is null and x.cancelled_at is null and x.lines is not null
       and not (x.delivered_at is not null and exists (
             select 1 from public.invoice_payments ip
              where ip.hotel_id = x.hotel_id and ip.month = date_trunc('month', x.delivered_at at time zone 'Asia/Riyadh')::date))
  loop
    begin
      select * into pl from private.order_lines(
        (select jsonb_agg(jsonb_build_object('item_id', l ->> 'item_id', 'qty', l ->> 'qty')) from jsonb_array_elements(o.lines) l), o.urgent);
      if pl.o_amount is not null then
        update public.orders set lines = pl.o_lines, amount = pl.o_amount where id = o.id;
        n := n + 1;
      end if;
    exception when others then
      null;   -- طلب ببنود قديمة ما تنطبق: نتجاوزه
    end;
  end loop;
  return n;
end $$;
revoke execute on function public.staff_reprice_orders() from public, anon;
grant execute on function public.staff_reprice_orders() to authenticated;
