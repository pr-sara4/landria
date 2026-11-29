// =====================================================
// places-search: كل الأماكن الموجودة في خرائط قوقل (مغاسل، فنادق، شقق، مطاعم)
// في حي معيّن أو في جزء الخريطة الظاهر، سواء زرناها أو لا.
// يحتاج مفتاح GOOGLE_PLACES_KEY في أسرار الدوال (Places API (New)).
// بدون المفتاح ترجع NO_GOOGLE، والمتصفح يجيب من OpenStreetMap مباشرة بدالها.
// يستخدمها فريق لاندريا بس (صلاحية zones أو field أو research).
// =====================================================
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const GOOGLE_KEY = Deno.env.get('GOOGLE_PLACES_KEY') || '';
const RIYADH = { s: 24.30, w: 46.20, n: 25.20, e: 47.30 };

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const G_QUERY: Record<string, string> = { laundry: 'مغسلة ملابس', hotel: 'فندق', furnished_apartments: 'شقق مفروشة', restaurant: 'مطعم' };

type Box = { s: number; w: number; n: number; e: number };
type Place = { id: string; name: string; lat: number; lng: number; address: string | null; rating: number | null; reviews: number | null; phone: string | null; url: string | null };

async function fromGoogle(type: string, district: string | null, box: Box | null): Promise<Place[]> {
  const textQuery = `${G_QUERY[type]}${district ? ` في حي ${district}` : ''} الرياض`;
  const rect = (b: Box) => ({ rectangle: { low: { latitude: b.s, longitude: b.w }, high: { latitude: b.n, longitude: b.e } } });
  const base: Record<string, unknown> = { textQuery, languageCode: 'ar', regionCode: 'SA', pageSize: 20 };
  if (box) base.locationRestriction = rect(box); else base.locationBias = rect(RIYADH);
  const out: Place[] = [];
  let pageToken = '';
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_KEY,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.googleMapsUri,nextPageToken',
      },
      body: JSON.stringify(pageToken ? { ...base, pageToken } : base),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error('GOOGLE_' + r.status);
    const j = await r.json();
    for (const p of j.places || []) {
      out.push({
        id: 'g-' + p.id, name: p.displayName?.text || '', lat: p.location?.latitude, lng: p.location?.longitude,
        address: p.formattedAddress || null, rating: p.rating ?? null, reviews: p.userRatingCount ?? null,
        phone: p.nationalPhoneNumber || null, url: p.googleMapsUri || null,
      });
    }
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
    await new Promise((res) => setTimeout(res, 1500));
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = jwt ? await sb.auth.getUser(jwt) : { data: { user: null } };
    if (!u?.user) return reply({ error: 'NOT_ALLOWED' }, 403);
    const { data: me } = await sb.from('profiles').select('role,active,staff_perms').eq('id', u.user.id).maybeSingle();
    const perms: string[] = me?.staff_perms || [];
    if (!me || !me.active || me.role !== 'staff' || !['zones', 'field', 'research'].some((p) => perms.includes(p))) return reply({ error: 'NOT_ALLOWED' }, 403);
    if (!GOOGLE_KEY) return reply({ error: 'NO_GOOGLE' }, 404);

    const input = await req.json().catch(() => ({}));
    const type = String(input.type || '');
    if (!G_QUERY[type]) return reply({ error: 'BAD_TYPE' }, 400);
    const district = typeof input.district === 'string' && input.district.trim() ? input.district.trim().slice(0, 60) : null;

    let box: Box | null = null;
    if (!district) {
      const b = Array.isArray(input.bbox) ? input.bbox.map(Number) : null;
      if (!b || b.length !== 4 || b.some((x: number) => !Number.isFinite(x))) return reply({ error: 'BAD_AREA' }, 400);
      box = { s: Math.max(b[0], RIYADH.s), w: Math.max(b[1], RIYADH.w), n: Math.min(b[2], RIYADH.n), e: Math.min(b[3], RIYADH.e) };
      if ((box.n - box.s) * (box.e - box.w) > 0.06) return reply({ error: 'ZOOM_IN' }, 400);
    }
    const places = await fromGoogle(type, district, box);
    return reply({ source: 'google', places: places.filter((p) => p.lat != null && p.lng != null) });
  } catch (e) {
    return reply({ error: String((e as Error)?.message || e) }, 500);
  }
});
