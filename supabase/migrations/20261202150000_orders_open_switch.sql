-- =====================================================
-- استقبال الطلبات: مفتاح في الإعدادات (لوحة الإدارة ← الأسعار)
--   الحين مقفل: المنشآت تسجّل حساباتها وتكمّل بياناتها، بس ما تقدر ترسل طلبات
--   السيرفر يرفض الطلب الجديد وهو مقفل (حتى لو أحد حاول من برا الصفحة)
-- =====================================================

alter table public.app_settings add column if not exists orders_open boolean not null default false;
update public.app_settings set orders_open = false where id = 1;

-- إنشاء الطلب: أول سطر يتأكد إن الاستقبال مفتوح
do $$
declare
  fn  record;
  def text;
begin
  for fn in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'hotel_create_order' loop
    def := pg_get_functiondef(fn.oid);
    if position('ORDERS_CLOSED' in def) > 0 then continue; end if;
    execute regexp_replace(def, E'\\nbegin', E'\nbegin\n  if not coalesce((select s.orders_open from public.app_settings s where s.id = 1), false) then\n    raise exception ''ORDERS_CLOSED'';\n  end if;');
  end loop;
end $$;
