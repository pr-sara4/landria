// =====================================================
// places-search: الأماكن من خرائط قوقل (مغاسل، فنادق، شقق، مطاعم) لحي معيّن،
// أو بحث باسم مكان. يحتاج مفتاح GOOGLE_PLACES_KEY في أسرار الدوال (Places API (New)).
// بدون دفع أبدًا:
//  - نطلب حقول «Pro» بس (الاسم، العنوان، الموقع، الرابط، النوع) → 5,000 طلب مجاني كل شهر.
//    ما نطلب التقييم ولا الجوال لأنها «Enterprise» (مجانيها 1,000 بس).
//  - عدّاد شهري في القاعدة (places_take) يوقف عند FREE_LIMIT قبل ما نوصل حد المجاني.
// ما نخزن بيانات قوقل في القاعدة (شروط قوقل ما تسمح بتخزين الأسماء والعناوين).
// بدون المفتاح ترجع NO_GOOGLE، والمتصفح يكتفي بالخريطة المجانية (OpenStreetMap).
// يستخدمها فريق لاندريا بس (صلاحية zones أو field أو research).
// =====================================================
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const GOOGLE_KEY = Deno.env.get('GOOGLE_PLACES_KEY') || '';
const FREE_LIMIT = 4800; // أقل من 5,000 المجانية بهامش أمان
const RIYADH = { s: 24.30, w: 46.20, n: 25.20, e: 47.30 };
const FIELDS = 'places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.types,nextPageToken';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const G_QUERY: Record<string, string> = { laundry: 'مغسلة ملابس', hotel: 'فندق', furnished_apartments: 'شقق مفروشة', restaurant: 'مطعم' };

type Place = { id: string; name: string; lat: number; lng: number; address: string | null; url: string | null; type: string };

// نوع المكان من تصنيف قوقل
function kindOf(types: string[] = [], name = ''): string {
  if (types.includes('laundry') || /مغسل|مغاسل|laundry|dry clean/i.test(name)) return 'laundry';
  if (/شقق|أجنحة|اجنحة|وحدات|apartment|suites/i.test(name)) return 'furnished_apartments';
  if (types.includes('hotel') || types.includes('lodging') || /فندق|hotel/i.test(name)) return 'hotel';
  if (types.some((t) => /restaurant|food|cafe|bakery|meal/.test(t))) return 'restaurant';
  return 'other';
}

let used = 0;
async function searchText(textQuery: string, pages: number, fallbackType: string | null): Promise<Place[]> {
  const base = { textQuery, languageCode: 'ar', regionCode: 'SA', pageSize: 20, locationRestriction: { rectangle: { low: { latitude: RIYADH.s, longitude: RIYADH.w }, high: { latitude: RIYADH.n, longitude: RIYADH.e } } } };
  const out: Place[] = [];
  let pageToken = '';
  for (let i = 0; i < pages; i++) {
    const { data: n } = await sb.rpc('places_take', { p_limit: FREE_LIMIT });
    if (n === -1 || n == null) { if (!out.length) throw new Error('FREE_LIMIT'); break; }
    used = n;
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_KEY, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify(pageToken ? { ...base, pageToken } : base),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) {
      await sb.rpc('places_refund');
      let why = '';
      try { const e = await r.json(); why = e?.error?.status || ''; if (e?.error?.message) why += ': ' + e.error.message; } catch { /* */ }
      throw new Error('GOOGLE_' + r.status + (why ? ' ' + why.slice(0, 300) : ''));
    }
    const j = await r.json();
    for (const p of j.places || []) {
      const name = p.displayName?.text || '';
      out.push({
        id: 'g-' + p.id, name, lat: p.location?.latitude, lng: p.location?.longitude,
        address: p.formattedAddress || null, url: p.googleMapsUri || null,
        type: fallbackType || kindOf(p.types, name),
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
    const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[<>{}]/g, '').trim().slice(0, 80) : '');
    const query = clean(input.query);
    let places: Place[];
    if (query) {
      // بحث باسم مكان (صفحة وحدة = طلب واحد)
      places = await searchText(`${query} الرياض`, 1, null);
    } else {
      const type = String(input.type || '');
      const district = clean(input.district);
      if (!G_QUERY[type]) return reply({ error: 'BAD_TYPE' }, 400);
      if (!district) return reply({ error: 'BAD_AREA' }, 400);
      places = await searchText(`${G_QUERY[type]} في حي ${district} الرياض`, 3, type);
    }
    return reply({ source: 'google', used, limit: FREE_LIMIT, places: places.filter((p) => p.lat != null && p.lng != null) });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    const code = msg.startsWith('GOOGLE_') ? 'GOOGLE_ERROR' : msg;
    return reply({ error: code, detail: msg }, msg === 'FREE_LIMIT' ? 429 : 500);
  }
});
