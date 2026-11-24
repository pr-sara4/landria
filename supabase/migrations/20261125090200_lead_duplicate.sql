-- منع تكرار الرصد: نفس الجوال أو نفس الموقع (تقريبًا 75 متر) حتى لو الباحث الأول شخص ثاني
create function public.lead_duplicate(p_phone text, p_lat double precision, p_lng double precision)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  if not private.sp_any(array['field', 'research']) then raise exception 'NOT_ALLOWED'; end if;
  select l.id, l.name, l.status, p.name as by_name into r
    from public.field_leads l join public.profiles p on p.id = l.created_by
   where (nullif(p_phone, '') is not null and l.phone = p_phone)
      or (p_lat is not null and p_lng is not null
          and power(l.lat - p_lat, 2) + power((l.lng - p_lng) * cos(radians(p_lat)), 2) < power(0.0007, 2))
   order by l.created_at limit 1;
  if r.id is null then return null; end if;
  return jsonb_build_object('id', r.id, 'name', r.name, 'status', r.status, 'by', r.by_name);
end $$;
revoke execute on function public.lead_duplicate(text, double precision, double precision) from public, anon;
grant execute on function public.lead_duplicate(text, double precision, double precision) to authenticated;
