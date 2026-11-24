// =====================================================
// manage-users — إنشاء وتعديل حسابات الفنادق والمناديب
// signup: المنشأة أو المغسلة تسجّل بنفسها (الحساب + البيانات + أول فرع).
// create/update: المغسلة (admin) تدير مناديبها بس.
// تسجيل الدخول باسم مستخدم: نحوله داخليًا إلى بريد <username>@laundria.local
// =====================================================
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const EMAIL_DOMAIN = 'laundria.local';
const ROLES = ['admin', 'hotel', 'driver'];
const BAN_FOREVER = '876000h';

const sb = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

class Fail extends Error {
  constructor(public code: string, public status = 400) { super(code); }
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const clean = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.slice(0, max) : null;
};

function checkUsername(v: unknown) {
  const u = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) throw new Fail('BAD_USERNAME');
  return u;
}
function checkPassword(v: unknown) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 72) throw new Fail('BAD_PASSWORD');
  return v;
}

// ---- التحقق من بيانات المنشأة والفرع (نفس شروط الصفحة) ----
const HOTEL_TYPES = ['hotel', 'furnished_apartments', 'restaurant'];
const digits = (v: unknown) => (typeof v === 'string' ? v : '')
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
  .replace(/\s+/g, '');
const phoneOk = (p: string) => /^(05\d{8}|\+?9665\d{8})$/.test(p);
const mailOk = (m: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m) && m.length <= 150;

function checkFacility(v: unknown, kind: string) {
  const f = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const t = (k: string, max: number) => clean(f[k], max) || '';
  const row = {
    facility_type: t('facility_type', 30),
    brand_name: t('brand_name', 120),
    cr_name: t('cr_name', 150),
    cr_number: digits(f.cr_number),
    vat_number: digits(f.vat_number),
    manager_name: t('manager_name', 100),
    manager_phone: digits(f.manager_phone),
    manager_email: t('manager_email', 150).toLowerCase(),
    contact_name: t('contact_name', 100),
    contact_phone: digits(f.contact_phone),
    contact_email: t('contact_email', 150).toLowerCase(),
    contact_title: t('contact_title', 100),
  };
  if (kind === 'laundry') row.facility_type = 'laundry';
  else if (!HOTEL_TYPES.includes(row.facility_type)) throw new Fail('BAD_FACILITY');
  if (!row.brand_name || !row.cr_name || !row.manager_name || !row.contact_name || !row.contact_title) throw new Fail('BAD_FACILITY');
  if (!/^\d{10}$/.test(row.cr_number) || !/^3\d{13}3$/.test(row.vat_number)) throw new Fail('BAD_FACILITY');
  if (!phoneOk(row.manager_phone) || !phoneOk(row.contact_phone)) throw new Fail('BAD_FACILITY');
  if (!mailOk(row.manager_email) || !mailOk(row.contact_email)) throw new Fail('BAD_FACILITY');
  return row;
}

function checkBranch(v: unknown) {
  const b = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const row = {
    name: clean(b.name, 80) || '',
    address: clean(b.address, 300) || '',
    city: 'الرياض',
    district: clean(b.district, 80) || '',
    street: clean(b.street, 120) || '',
    building_no: digits(b.building_no),
    postal_code: digits(b.postal_code),
    additional_no: digits(b.additional_no) || null,
    address_note: clean(b.address_note, 200),
    lat: Number(b.lat),
    lng: Number(b.lng),
  };
  if (!row.name || row.address.length < 3 || !row.district || !row.street) throw new Fail('BAD_BRANCH');
  if (!/^\d{4}$/.test(row.building_no) || !/^\d{5}$/.test(row.postal_code)) throw new Fail('BAD_BRANCH');
  if (row.additional_no && !/^\d{4}$/.test(row.additional_no)) throw new Fail('BAD_BRANCH');
  // داخل الرياض بس
  if (!(row.lat >= 24.30 && row.lat <= 25.20 && row.lng >= 46.20 && row.lng <= 47.30)) throw new Fail('BAD_BRANCH');
  return row;
}

async function callerProfile(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data, error } = await sb.auth.getUser(jwt);
  if (error || !data.user) return null;
  const { data: p } = await sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  return p;
}

async function createAccount(input: Record<string, unknown>) {
  const role = String(input.role);
  if (!ROLES.includes(role)) throw new Fail('BAD_ROLE');
  const username = checkUsername(input.username);
  const password = checkPassword(input.password);
  const name = clean(input.name, 80);
  if (!name) throw new Fail('MISSING_FIELDS');

  const { data: taken } = await sb.from('profiles').select('id').eq('username', username).maybeSingle();
  if (taken) throw new Fail('USERNAME_TAKEN');

  const { data, error } = await sb.auth.admin.createUser({
    email: `${username}@${EMAIL_DOMAIN}`,
    password,
    email_confirm: true,
    app_metadata: { role },
  });
  if (error || !data.user) {
    if (/already|registered|exists/i.test(error?.message || '')) throw new Fail('USERNAME_TAKEN');
    throw new Fail(`AUTH_ERROR: ${error?.message || 'unknown'}`, 500);
  }

  const profile = {
    id: data.user.id,
    role,
    username,
    name,
    phone: clean(input.phone, 20),
    address: clean(input.address, 300),
    laundry_id: typeof input.laundry_id === 'string' ? input.laundry_id : null,
  };
  const { data: row, error: e2 } = await sb.from('profiles').insert(profile).select().single();
  if (e2) {
    await sb.auth.admin.deleteUser(data.user.id);
    throw new Fail(`DB_ERROR: ${e2.message}`, 500);
  }
  return row;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'METHOD' }, 405);

  try {
    const input = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = input.action;

    // ---- أول حساب للمغسلة (مرة وحدة، يحتاج رمز الإعداد) ----
    if (action === 'bootstrap') {
      const token = typeof input.token === 'string' ? input.token : '';
      const { data: ok } = await sb.from('app_setup').select('token').eq('token', token).maybeSingle();
      if (!token || !ok) throw new Fail('NOT_ALLOWED', 403);
      const { count } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin');
      if (count) throw new Fail('NOT_ALLOWED', 403);
      const row = await createAccount({ ...input, role: 'admin', laundry_id: null });
      await sb.from('app_setup').delete().eq('token', token);
      return reply({ profile: row });
    }

    // ---- تسجيل منشأة أو مغسلة جديدة بنفسها: الحساب + البيانات + أول فرع ----
    if (action === 'signup') {
      const kind = input.kind === 'laundry' ? 'laundry' : 'hotel';
      const facility = checkFacility(input.facility, kind);
      const branch = checkBranch(input.branch);
      const profile = await createAccount({
        role: kind === 'laundry' ? 'admin' : 'hotel', username: input.username, password: input.password, name: facility.brand_name,
        phone: facility.contact_phone,
      });
      const { error: e1 } = await sb.from('facilities').insert({ id: profile.id, ...facility });
      const { error: e2 } = e1 ? { error: null } : await sb.from('branches').insert({ owner_id: profile.id, ...branch });
      if (e1 || e2) {
        await sb.auth.admin.deleteUser(profile.id);  // يحذف الحساب وكل اللي تبعه (cascade)
        throw new Fail(`DB_ERROR: ${(e1 || e2)!.message}`, 500);
      }
      return reply({ profile });
    }

    const me = await callerProfile(req);
    if (!me || me.role !== 'admin' || !me.active) throw new Fail('NOT_ALLOWED', 403);

    // ---- مندوب جديد يتبع هذي المغسلة ----
    if (action === 'create') {
      if (input.role !== 'driver') throw new Fail('BAD_ROLE');
      return reply({ profile: await createAccount({ ...input, laundry_id: me.id }) });
    }

    // ---- تعديل حساب: البيانات، كلمة المرور، التفعيل ----
    if (action === 'update') {
      const id = typeof input.id === 'string' ? input.id : '';
      const { data: target } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      if (!target) throw new Fail('NOT_FOUND', 404);
      // المغسلة تعدّل حسابها ومناديبها بس
      if (target.id !== me.id && target.laundry_id !== me.id) throw new Fail('NOT_ALLOWED', 403);

      const patch: Record<string, unknown> = {};
      if ('name' in input) {
        const name = clean(input.name, 80);
        if (!name) throw new Fail('MISSING_FIELDS');
        patch.name = name;
      }
      if ('phone' in input) patch.phone = clean(input.phone, 20);
      if ('address' in input) patch.address = clean(input.address, 300);
      if ('active' in input) {
        if (target.id === me.id) throw new Fail('CANNOT_DISABLE_SELF');
        patch.active = Boolean(input.active);
      }

      const authPatch: Record<string, unknown> = {};
      if (input.password) authPatch.password = checkPassword(input.password);
      if ('active' in patch) authPatch.ban_duration = patch.active ? 'none' : BAN_FOREVER;
      if (Object.keys(authPatch).length) {
        const { error } = await sb.auth.admin.updateUserById(id, authPatch);
        if (error) throw new Fail(`AUTH_ERROR: ${error.message}`, 500);
      }

      let row = target;
      if (Object.keys(patch).length) {
        const { data, error } = await sb.from('profiles').update(patch).eq('id', id).select().single();
        if (error) throw new Fail(`DB_ERROR: ${error.message}`, 500);
        row = data;
      }
      return reply({ profile: row });
    }

    throw new Fail('BAD_ACTION');
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.code }, e.status);
    console.error(e);
    return reply({ error: 'SERVER_ERROR' }, 500);
  }
});
