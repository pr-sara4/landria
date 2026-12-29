// =====================================================
// manage-users — الحسابات في لاندريا
// signup: المنشأة أو المغسلة تسجّل بنفسها (الحساب + البيانات + أول فرع)
// forgot / reset: نسيت كلمة المرور (رمز من 6 أرقام يوصل للإيميل المسجّل)
// create / update: المغسلة (admin) تدير مناديبها (الحين من لندريا) وحسابها
// laundry_user_create / laundry_user_update: المغسلة تدير موظفين فروعها (laundry_staff) وصلاحيات أقسامهم
// driver_create / driver_update: فريق لندريا (laundries.edit) يدير المناديب: إضافة، تعديل، نقل لمغسلة ثانية، إيقاف
// branch_user_create / update: الحساب الرئيسي للمنشأة يدير حسابات فروعه
// staff_bootstrap: أول حساب لإدارة لاندريا (مرة وحدة، برمز الإعداد)
// staff_create / staff_update: فريق لاندريا (team.create / team.edit)، وإيقاف/تفعيل أو كلمة مرور جديدة للمغاسل والمنشآت (laundries.edit / facilities.edit)
// الدور يحدد الصلاحيات (staff_roles)، وتقدر تخصّصها للموظف (perms). ولا أحد يعطي صلاحية ما يملكها هو
// تسجيل الدخول باسم مستخدم: نحوله داخليًا إلى بريد <username>@laundria.local
// =====================================================
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const EMAIL_DOMAIN = 'laundria.local';
const ROLES = ['admin', 'hotel', 'driver', 'staff', 'laundry_staff'];
// أقسام المغسلة (receive..deliver) + manage = الإحصائيات والسجل والبلاغات
const LAUNDRY_PERMS = ['receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver', 'manage'];
const LAUNDRY_TITLES = ['manager', 'supervisor', 'general', 'receive', 'sort', 'wash', 'iron', 'quality', 'pack', 'deliver', 'custom'];
const STAFF_PERMS = [
  'overview', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'research', 'field', 'team',
  'zones', 'branches', 'departments', 'roles', 'reports', 'hr',
  'laundries.edit', 'facilities.edit', 'finance.approve', 'expenses.create', 'expenses.delete', 'prices.edit',
  'team.create', 'team.edit', 'zones.create', 'zones.edit', 'branches.create', 'branches.edit',
  'departments.create', 'departments.edit', 'roles.edit', 'hr.edit', 'hr.approve',
];
const BAN_FOREVER = '876000h';
// إرسال الإيميل: يحتاج مفتاح Resend في أسرار الدوال (RESEND_API_KEY) وعنوان المرسل (RESET_EMAIL_FROM)
const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const EMAIL_FROM = Deno.env.get('RESET_EMAIL_FROM') || 'Landria <onboarding@resend.dev>';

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
const HOTEL_TYPES = ['hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'];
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
    facility_type_other: t('facility_type_other', 40),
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
  if (kind === 'laundry') { row.facility_type = 'laundry'; row.facility_type_other = ''; }
  else if (!HOTEL_TYPES.includes(row.facility_type)) throw new Fail('BAD_FACILITY');
  if (row.facility_type !== 'other') row.facility_type_other = '';
  else if (!row.facility_type_other) throw new Fail('BAD_FACILITY');
  if (!row.brand_name || !row.cr_name || !row.manager_name || !row.contact_name || !row.contact_title) throw new Fail('BAD_FACILITY');
  if (!/^\d{10}$/.test(row.cr_number) || !/^3\d{13}3$/.test(row.vat_number)) throw new Fail('BAD_FACILITY');
  if (!phoneOk(row.manager_phone) || !phoneOk(row.contact_phone)) throw new Fail('BAD_FACILITY');
  if (!mailOk(row.manager_email) || !mailOk(row.contact_email)) throw new Fail('BAD_FACILITY');
  return row;
}

// دور الفريق (من جدول staff_roles) + معرّف اختياري (قسم/فرع)
async function staffRole(key: unknown) {
  const k = typeof key === 'string' ? key : '';
  const { data } = await sb.from('staff_roles').select('key,perms').eq('key', k).maybeSingle();
  if (!data) throw new Fail('BAD_ROLE');
  return data as { key: string; perms: string[] };
}
// صلاحيات مخصّصة من الصفحة: بس المعروفة، بدون تكرار
const cleanPerms = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && STAFF_PERMS.includes(x)))].sort() : null);
const samePerms = (a: string[], b: string[]) => a.length === new Set(b).size && a.every((x) => b.includes(x));
const optId = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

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
    manager_name: clean(b.manager_name, 100) || '',
    manager_phone: digits(b.manager_phone),
    lat: Number(b.lat),
    lng: Number(b.lng),
  };
  if (!row.name || row.address.length < 3 || !row.district || !row.street) throw new Fail('BAD_BRANCH');
  if (!/^\d{4}$/.test(row.building_no) || !/^\d{5}$/.test(row.postal_code)) throw new Fail('BAD_BRANCH');
  if (row.additional_no && !/^\d{4}$/.test(row.additional_no)) throw new Fail('BAD_BRANCH');
  if (!row.manager_name || !phoneOk(row.manager_phone)) throw new Fail('BAD_BRANCH');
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

// extra: حقول يحددها السيرفر بس (المغسلة/المنشأة/الفرع اللي يتبعها الحساب)
async function createAccount(
  input: Record<string, unknown>,
  extra: { laundry_id?: string | null; org_id?: string | null; branch_id?: number | null; staff_perms?: string[]; staff_custom?: boolean; staff_title?: string | null; staff_role?: string | null; laundry_perms?: string[]; laundry_title?: string | null; staff_dept?: number | null; staff_branch?: number | null; must_change_password?: boolean } = {},
) {
  const role = String(input.role);
  if (!ROLES.includes(role)) throw new Fail('BAD_ROLE');
  const username = checkUsername(input.username);
  const password = checkPassword(input.password);
  const name = clean(input.name, 80);
  if (!name) throw new Fail('MISSING_FIELDS');
  const email = clean(input.email, 150)?.toLowerCase() || null;
  if (email && !mailOk(email)) throw new Fail('BAD_EMAIL');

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
    phone: digits(input.phone) || null,
    email,
    laundry_id: extra.laundry_id ?? null,
    org_id: extra.org_id ?? null,
    branch_id: extra.branch_id ?? null,
    must_change_password: extra.must_change_password ?? false,
    ...(role === 'laundry_staff' ? { laundry_perms: extra.laundry_perms ?? [], laundry_title: extra.laundry_title ?? null } : {}),
    ...(role === 'staff' ? { staff_perms: extra.staff_perms ?? [], staff_custom: extra.staff_custom ?? false, staff_title: extra.staff_title ?? null, staff_role: extra.staff_role ?? null, staff_dept: extra.staff_dept ?? null, staff_branch: extra.staff_branch ?? null } : {}),
  };
  const { data: row, error: e2 } = await sb.from('profiles').insert(profile).select().single();
  if (e2) {
    await sb.auth.admin.deleteUser(data.user.id);
    throw new Fail(`DB_ERROR: ${e2.message}`, 500);
  }
  return row;
}

// ---- نسيت كلمة المرور ----
async function hashCode(uid: string, code: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${uid}:${code}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const maskEmail = (e: string) => {
  const [u, d] = e.split('@');
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(2, u.length - 2))}@${d}`;
};
const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
async function sendResetEmail(to: string, name: string, code: string) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [to],
      subject: 'رمز استعادة كلمة المرور — لاندريا',
      html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#0f1f3d">
        <p>أهلاً ${escHtml(name)}،</p>
        <p>رمز استعادة كلمة المرور في لاندريا:</p>
        <p style="font-size:30px;font-weight:bold;letter-spacing:6px;color:#1d4ed8">${code}</p>
        <p>الرمز صالح لمدة 15 دقيقة. إذا ما طلبتوا استعادة كلمة المرور تجاهلوا هذا الإيميل.</p></div>`,
    }),
  });
  if (!res.ok) throw new Fail('EMAIL_FAILED', 502);
}

// ---- بيانات دخول الموظف الجديد على إيميله ----
// الرابط من الصفحة نقبله بس لو https على دومين لاندريا، وإلا الرابط الافتراضي
const DEFAULT_LOGIN_URL = 'https://survey.lundria.com/admin/index.html';
function loginUrl(v: unknown) {
  try {
    const u = new URL(String(v || ''));
    if (u.protocol === 'https:' && /(^|\.)lundria\.com$/.test(u.hostname)) return u.origin + u.pathname;
  } catch { /* */ }
  return DEFAULT_LOGIN_URL;
}
// يرجّع null لو انرسل، أو سبب الفشل
async function sendWelcomeEmail(to: string, name: string, username: string, password: string, url: string): Promise<string | null> {
  if (!RESEND_KEY) return 'EMAIL_NOT_CONFIGURED';
  const row = (k: string, v: string) => `<tr><td style="padding:6px 0;color:#5b6b8c">${k}</td><td style="padding:6px 12px;font-weight:bold;direction:ltr;text-align:left">${escHtml(v)}</td></tr>`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [to],
        subject: 'حسابك في لاندريا جاهز',
        html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#0f1f3d;line-height:1.7">
          <p>أهلاً ${escHtml(name)}،</p>
          <p>انضاف لك حساب في لوحة لاندريا. هذي بيانات دخولك:</p>
          <table style="border-collapse:collapse">${row('اسم المستخدم', username)}${row('كلمة المرور المؤقتة', password)}</table>
          <p style="margin:18px 0"><a href="${escHtml(url)}" style="background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">دخول لاندريا</a></p>
          <p>أول ما تدخل بيطلب منك تغيّر كلمة المرور. لا تشارك هالبيانات مع أحد.</p></div>`,
      }),
    });
    if (!res.ok) return `EMAIL_FAILED_${res.status}`;
    return null;
  } catch { return 'EMAIL_FAILED'; }
}

// ---- سجل التدقيق: حركات السيرفر باسم اللي سوّاها (لو الجدول مو موجود يتجاهل بهدوء) ----
async function audit(me: Record<string, any>, action: string, entity: string, entityId: string | number | null, summary: string, details: unknown = null) {
  try {
    await sb.from('audit_log').insert({ actor: me.id, actor_name: me.name, action, entity, entity_id: entityId == null ? null : String(entityId), summary, details });
  } catch { /* السجل ما يوقف الحركة */ }
}

// ---- تعديل حساب: البيانات، كلمة المرور، التفعيل ----
async function updateAccount(me: Record<string, any>, target: Record<string, any>, input: Record<string, unknown>) {
  const patch: Record<string, unknown> = {};
  if ('name' in input) {
    const name = clean(input.name, 80);
    if (!name) throw new Fail('MISSING_FIELDS');
    patch.name = name;
  }
  if ('phone' in input) patch.phone = digits(input.phone) || null;
  if ('email' in input) {
    const email = clean(input.email, 150)?.toLowerCase() || null;
    if (email && !mailOk(email)) throw new Fail('BAD_EMAIL');
    patch.email = email;
  }
  if ('active' in input) {
    if (target.id === me.id) throw new Fail('CANNOT_DISABLE_SELF');
    patch.active = Boolean(input.active);
  }
  // الإدارة عطت موظف كلمة مرور جديدة: يغيّرها أول ما يدخل
  if (input.password && target.role === 'staff' && target.id !== me.id) patch.must_change_password = true;

  const authPatch: Record<string, unknown> = {};
  if (input.password) authPatch.password = checkPassword(input.password);
  if ('active' in patch) authPatch.ban_duration = patch.active ? 'none' : BAN_FOREVER;
  if (Object.keys(authPatch).length) {
    const { error } = await sb.auth.admin.updateUserById(target.id, authPatch);
    if (error) throw new Fail(`AUTH_ERROR: ${error.message}`, 500);
  }

  let row = target;
  if (Object.keys(patch).length) {
    const { data, error } = await sb.from('profiles').update(patch).eq('id', target.id).select().single();
    if (error) throw new Fail(`DB_ERROR: ${error.message}`, 500);
    row = data;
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
      const row = await createAccount({ ...input, role: 'admin' });
      await sb.from('app_setup').delete().eq('token', token);
      return reply({ profile: row });
    }

    // ---- أول حساب لإدارة لاندريا (مرة وحدة، يحتاج رمز الإعداد، وما يشتغل إذا فيه فريق) ----
    if (action === 'staff_bootstrap') {
      const token = typeof input.token === 'string' ? input.token : '';
      const { data: ok } = await sb.from('app_setup').select('token').eq('token', token).maybeSingle();
      if (!token || !ok) throw new Fail('NOT_ALLOWED', 403);
      const { count } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'staff');
      if (count) throw new Fail('NOT_ALLOWED', 403);
      const row = await createAccount({ ...input, role: 'staff' }, { staff_perms: STAFF_PERMS, staff_role: 'owner', staff_title: clean(input.title, 60) || 'مدير النظام' });
      await sb.from('app_setup').delete().eq('token', token);
      return reply({ profile: row });
    }

    // ---- تسجيل منشأة أو مغسلة جديدة بنفسها: الحساب + البيانات + أول فرع ----
    if (action === 'signup') {
      const kind = input.kind === 'laundry' ? 'laundry' : 'hotel';
      const facility = checkFacility(input.facility, kind);
      const branch = checkBranch(input.branch);
      const profile = await createAccount({
        role: kind === 'laundry' ? 'admin' : 'hotel', username: input.username, password: input.password,
        name: facility.brand_name, phone: facility.contact_phone, email: facility.contact_email,
      });
      const { error: e1 } = await sb.from('facilities').insert({ id: profile.id, ...facility });
      const { error: e2 } = e1 ? { error: null } : await sb.from('branches').insert({ owner_id: profile.id, ...branch });
      if (e1 || e2) {
        await sb.auth.admin.deleteUser(profile.id);  // يحذف الحساب وكل اللي تبعه (cascade)
        throw new Fail(`DB_ERROR: ${(e1 || e2)!.message}`, 500);
      }
      return reply({ profile });
    }

    // ---- نسيت كلمة المرور: نرسل رمز للإيميل المسجّل ----
    if (action === 'forgot') {
      const username = checkUsername(input.username);
      const { data: p } = await sb.from('profiles').select('id,name,email,active').eq('username', username).maybeSingle();
      if (!p || !p.active) throw new Fail('NOT_FOUND', 404);
      if (!p.email) throw new Fail('NO_EMAIL');
      if (!RESEND_KEY) throw new Fail('EMAIL_NOT_CONFIGURED', 503);
      const { data: last } = await sb.from('password_resets').select('created_at,attempts').eq('user_id', p.id).maybeSingle();
      if (last && Date.now() - Date.parse(last.created_at) < 60_000) throw new Fail('TOO_SOON', 429);
      // بعد 5 محاولات غلط: ما فيه رمز جديد لين تمر ساعة (عشان ما أحد يجرّب الأرقام بطلب رموز ورا بعض)
      const recent = last && Date.now() - Date.parse(last.created_at) < 3_600_000;
      if (recent && (last?.attempts ?? 0) >= 5) throw new Fail('TOO_SOON', 429);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
      await sb.from('password_resets').upsert({
        user_id: p.id,
        code_hash: await hashCode(p.id, code),
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        attempts: recent ? (last?.attempts ?? 0) : 0,
        created_at: new Date().toISOString(),
      });
      await sendResetEmail(p.email, p.name, code);
      return reply({ sent: true, email: maskEmail(p.email) });
    }

    // ---- نسيت كلمة المرور: نتحقق من الرمز ونغيّر كلمة المرور ----
    if (action === 'reset') {
      const username = checkUsername(input.username);
      const code = digits(input.code);
      const password = checkPassword(input.password);
      const { data: p } = await sb.from('profiles').select('id,active').eq('username', username).maybeSingle();
      if (!p || !p.active) throw new Fail('BAD_CODE');
      const { data: r } = await sb.from('password_resets').select('*').eq('user_id', p.id).maybeSingle();
      if (!r || Date.parse(r.expires_at) < Date.now() || r.attempts >= 5) throw new Fail('CODE_EXPIRED');
      const { data: claimed } = await sb.from('password_resets').update({ attempts: r.attempts + 1 })
        .eq('user_id', p.id).eq('attempts', r.attempts).select('user_id');
      if (!claimed?.length) throw new Fail('BAD_CODE');
      if (!/^\d{6}$/.test(code) || (await hashCode(p.id, code)) !== r.code_hash) throw new Fail('BAD_CODE');
      const { error } = await sb.auth.admin.updateUserById(p.id, { password });
      if (error) throw new Fail(`AUTH_ERROR: ${error.message}`, 500);
      await sb.from('password_resets').delete().eq('user_id', p.id);
      return reply({ ok: true });
    }

    const me = await callerProfile(req);
    if (!me || !me.active) throw new Fail('NOT_ALLOWED', 403);
    const isLaundry = me.role === 'admin';
    const isOrgOwner = me.role === 'hotel' && !me.org_id;
    const isLaundryOwner = isLaundry && !me.org_id;

    const isStaff = me.role === 'staff';
    const can = (perm: string) => isStaff && Array.isArray(me.staff_perms) && me.staff_perms.includes(perm);

    // ما أحد يعطي صلاحيات ما يملكها هو
    const grantable = (perms: string[]) => perms.every((x) => (me.staff_perms || []).includes(x));

    // ---- فريق لاندريا: حساب جديد (team.create) ----
    if (action === 'staff_create') {
      if (!can('team.create')) throw new Fail('NOT_ALLOWED', 403);
      const email = clean(input.email, 150)?.toLowerCase() || '';
      if (!mailOk(email)) throw new Fail('BAD_EMAIL');
      const role = await staffRole(input.role_key);
      const perms = cleanPerms(input.perms) ?? role.perms;
      if (!perms.length) throw new Fail('BAD_PERMS');
      if (!grantable(perms)) throw new Fail('NOT_ALLOWED', 403);
      const profile = await createAccount({ ...input, role: 'staff' }, {
        staff_perms: perms, staff_custom: !samePerms(perms, role.perms), staff_role: role.key, staff_title: clean(input.title, 60), staff_dept: optId(input.dept), staff_branch: optId(input.branch),
        must_change_password: true,
      });
      // نرسل البيانات على إيميله. لو ما انرسل، الحساب ينحفظ عادي والصفحة تعرض البيانات للنسخ
      const mailErr = await sendWelcomeEmail(email, profile.name, profile.username, String(input.password), loginUrl(input.login_url));
      await audit(me, 'staff_create', 'staff', profile.id, `أضاف الموظف «${profile.name}» (@${profile.username})`, { role: role.key, perms });
      return reply({ profile, emailed: !mailErr, email_error: mailErr });
    }

    // ---- فريق لاندريا: حذف حساب موظف نهائيًا (team.edit) ----
    // لو له بيانات مسجلة (منشآت، زيارات، مصروفات، حضور، إجازات): يرجع العدد، واللي يحذف يختار
    // mode=transfer (تنتقل لموظف ثاني to) أو mode=purge (تنحذف معه)
    if (action === 'staff_delete') {
      if (!can('team.edit')) throw new Fail('NOT_ALLOWED', 403);
      const id = typeof input.id === 'string' ? input.id : '';
      const { data: target } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      if (!target || target.role !== 'staff') throw new Fail('NOT_FOUND', 404);
      if (target.id === me.id) throw new Fail('CANNOT_DELETE_SELF');
      if (!grantable(target.staff_perms || [])) throw new Fail('NOT_ALLOWED', 403);
      // بياناته المسجلة (تنعرض للي يحذف عشان يختار: ينقلها لموظف ثاني أو تنحذف معه)
      const cnt = async (t: string, c: string) => (await sb.from(t).select(c, { count: 'exact', head: true }).eq(c, id)).count || 0;
      const counts = {
        leads: await cnt('field_leads', 'created_by'), events: await cnt('lead_events', 'by_user'), expenses: await cnt('expenses', 'created_by'),
        attendance: await cnt('staff_attendance', 'staff_id'), leaves: await cnt('staff_leaves', 'staff_id'),
      };
      const hasData = Object.values(counts).some((n) => n > 0);
      const mode = input.mode === 'transfer' || input.mode === 'purge' ? input.mode : null;
      if (hasData && !mode) return reply({ error: 'HAS_RECORDS', counts }, 409);
      if (hasData) {
        const to = mode === 'transfer' && typeof input.to === 'string' ? input.to : null;
        if (mode === 'transfer' && (!to || to === id)) throw new Fail('BAD_TARGET');
        // كله في عملية وحدة في القاعدة (staff_remove)
        const { data: r, error: e } = await sb.rpc('staff_remove', { p_id: id, p_mode: mode, p_to: to });
        if (e) {
          if (/BAD_TARGET/.test(e.message)) throw new Fail('BAD_TARGET');
          if (/staff_remove/.test(e.message)) throw new Fail('SETUP_NEEDED', 503);
          throw new Fail(`DB_ERROR: ${e.message}`, 500);
        }
        const files = (r?.files || []).filter((p: unknown) => typeof p === 'string');
        if (files.length) await sb.storage.from('lead-files').remove(files);
      } else {
        // ما عنده بيانات: سجلات اعتمدها لغيره ينشال اسمه منها، ولو كان مدير قسم أو فرع يصير شاغر
        await sb.from('staff_attendance').update({ recorded_by: null }).eq('recorded_by', id);
        await sb.from('staff_leaves').update({ decided_by: null }).eq('decided_by', id);
        await sb.from('staff_departments').update({ manager_id: null }).eq('manager_id', id);
        await sb.from('landria_branches').update({ manager_id: null }).eq('manager_id', id);
      }
      const { error } = await sb.auth.admin.deleteUser(id);   // يحذف الملف الشخصي معه (cascade)
      if (error) {
        if (/foreign key|violates/i.test(error.message)) throw new Fail('HAS_RECORDS', 409);
        throw new Fail(`AUTH_ERROR: ${error.message}`, 500);
      }
      let how = '';
      if (hasData && mode === 'transfer') {
        const { data: t } = await sb.from('profiles').select('name').eq('id', input.to as string).maybeSingle();
        how = ` ونقل بياناته لـ«${t?.name || 'موظف'}»`;
      } else if (hasData) how = ' مع بياناته';
      await audit(me, 'staff_delete', 'staff', id, `حذف حساب الموظف «${target.name}» (@${target.username})${how}`, { counts, mode });
      return reply({ ok: true });
    }

    // ---- جميع المنشآت: حذف منشآت محددة (research = يشوف كل الباحثين) ----
    // تنحذف مع زياراتها (cascade) وصورها من التخزين
    if (action === 'leads_delete') {
      if (!can('research')) throw new Fail('NOT_ALLOWED', 403);
      const ids = Array.isArray(input.ids)
        ? [...new Set(input.ids.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 2000) : [];
      if (!ids.length) throw new Fail('MISSING_FIELDS');
      let deleted = 0;
      const gone: string[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        const { data: rows, error: e1 } = await sb.from('field_leads').select('id,name,details').in('id', part);
        (rows || []).forEach((r) => gone.push(r.name));
        if (e1) throw new Fail(`DB_ERROR: ${e1.message}`, 500);
        const files = (rows || []).flatMap((r) => (Array.isArray(r.details?.files) ? r.details.files : []))
          .map((x: { path?: unknown }) => x?.path).filter((p: unknown): p is string => typeof p === 'string');
        const { error: e2, count } = await sb.from('field_leads').delete({ count: 'exact' }).in('id', part);
        if (e2) throw new Fail(`DB_ERROR: ${e2.message}`, 500);
        deleted += count || 0;
        if (files.length) await sb.storage.from('lead-files').remove(files);
      }
      if (deleted) await audit(me, 'leads_delete', 'field_leads', null,
        `حذف ${deleted === 1 ? `منشأة «${gone[0]}»` : `${deleted} منشآت: ${gone.slice(0, 5).map((n) => `«${n}»`).join('، ')}${gone.length > 5 ? ' …' : ''}`}`, { ids, names: gone });
      return reply({ deleted });
    }

    // ---- المنشآت والمغاسل: حذف حسابات محددة (facilities.edit / laundries.edit) ----
    // اللي عنده طلبات ما ينحذف (عشان الفواتير والسجل)، ويرجع اسمه في skipped
    if (action === 'accounts_delete') {
      const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((x): x is string => typeof x === 'string'))].slice(0, 500) : [];
      if (!ids.length) throw new Fail('MISSING_FIELDS');
      let deleted = 0;
      const skipped: string[] = [], gone: string[] = [];
      for (const id of ids) {
        const { data: t } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
        if (!t || t.org_id || t.laundry_id || !['hotel', 'admin'].includes(t.role)) continue;
        if (!can(t.role === 'hotel' ? 'facilities.edit' : 'laundries.edit')) continue;
        const { data: f } = await sb.from('facilities').select('brand_name').eq('id', id).maybeSingle();
        const name = f?.brand_name || t.name;
        const { count } = await sb.from('orders').select('id', { count: 'exact', head: true }).eq(t.role === 'hotel' ? 'hotel_id' : 'laundry_id', id);
        if (count) { skipped.push(name); continue; }
        const { data: kids } = await sb.from('profiles').select('id').or(`org_id.eq.${id},laundry_id.eq.${id}`);
        for (const k of kids || []) await sb.auth.admin.deleteUser(k.id);   // حسابات الفروع / المناديب
        const { error } = await sb.auth.admin.deleteUser(id);              // يحذف البيانات والفروع معه (cascade)
        if (error) { skipped.push(name); continue; }
        deleted++;
        gone.push(name);
      }
      if (deleted) await audit(me, 'accounts_delete', 'accounts', null, `حذف ${deleted === 1 ? `حساب «${gone[0]}»` : `${deleted} حسابات: ${gone.slice(0, 5).map((n) => `«${n}»`).join('، ')}${gone.length > 5 ? ' …' : ''}`}`, { names: gone });
      return reply({ deleted, skipped });
    }

    // ---- جميع المنشآت: تحويل منشأة مرصودة لعميل (حساب + بيانات المنشأة + أول فرع) ----
    if (action === 'lead_convert') {
      if (!can('research')) throw new Fail('NOT_ALLOWED', 403);
      const { data: l } = await sb.from('field_leads').select('*').eq('id', Number(input.id)).maybeSingle();
      if (!l) throw new Fail('NOT_FOUND', 404);
      if (l.details?.account_id) throw new Fail('ALREADY_CONVERTED');
      const kind = l.facility_type === 'laundry' ? 'laundry' : 'hotel';
      const mgrName = l.manager_name || l.contact_name, mgrPhone = l.manager_phone || l.contact_phone, mgrEmail = l.manager_email || l.contact_email;
      const ctName = l.contact_name || l.manager_name, ctPhone = l.contact_phone || l.manager_phone, ctEmail = l.contact_email || l.manager_email;
      const facility = checkFacility({
        facility_type: l.facility_type, facility_type_other: l.facility_type_other, brand_name: l.name, cr_name: l.cr_name,
        cr_number: l.cr_number, vat_number: l.vat_number, manager_name: mgrName, manager_phone: mgrPhone, manager_email: mgrEmail,
        contact_name: ctName, contact_phone: ctPhone, contact_email: ctEmail, contact_title: l.contact_title || (l.contact_name ? 'الشخص المسؤول' : 'المدير المفوض'),
      }, kind);
      const branch = checkBranch({
        name: 'الفرع الرئيسي', address: l.address || [l.street, l.district].filter(Boolean).join('، '), district: l.district, street: l.street,
        building_no: l.building_no, postal_code: l.postal_code, additional_no: l.additional_no, manager_name: mgrName, manager_phone: mgrPhone, lat: l.lat, lng: l.lng,
      });
      const profile = await createAccount({
        role: kind === 'laundry' ? 'admin' : 'hotel', username: input.username, password: input.password,
        name: facility.brand_name, phone: facility.contact_phone, email: facility.contact_email,
      }, { must_change_password: true });   // كلمة مرور مؤقتة من الموظف: العميل يغيّرها أول دخول
      const { error: e1 } = await sb.from('facilities').insert({ id: profile.id, ...facility });
      const { error: e2 } = e1 ? { error: null } : await sb.from('branches').insert({ owner_id: profile.id, ...branch });
      if (e1 || e2) {
        await sb.auth.admin.deleteUser(profile.id);
        throw new Fail(`DB_ERROR: ${(e1 || e2)!.message}`, 500);
      }
      await sb.from('field_leads').update({ status: 'signed', details: { ...(l.details || {}), account_id: profile.id, account_username: profile.username, converted_at: new Date().toISOString() } }).eq('id', l.id);
      await sb.from('lead_events').insert({ lead_id: l.id, by_user: me.id, kind: 'status', note: `صارت عميل في لاندريا (@${profile.username})`, status_after: 'signed' });
      await audit(me, 'lead_convert', 'field_leads', l.id, `حوّل «${l.name}» لعميل في لاندريا (@${profile.username})`);
      return reply({ profile });
    }

    // ---- أي حساب: يغيّر كلمة مروره بنفسه (إجباري أول دخول للموظف الجديد) ----
    if (action === 'change_own_password') {
      const password = checkPassword(input.password);
      // ما تكون نفس كلمة المرور الحالية (المؤقتة). نجرّب الدخول بعميل منفصل عشان ما تتغير صلاحيات العميل الأساسي
      const probe = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: same } = await probe.auth.signInWithPassword({ email: `${me.username}@${EMAIL_DOMAIN}`, password });
      // نقفل جلسة التجربة هذي بس (local)، مو كل جلسات الموظف
      if (!same) { await probe.auth.signOut({ scope: 'local' }).catch(() => {}); throw new Fail('SAME_PASSWORD'); }
      const { error } = await sb.auth.admin.updateUserById(me.id, { password });
      if (error) throw new Fail(`AUTH_ERROR: ${error.message}`, 500);
      await sb.from('profiles').update({ must_change_password: false }).eq('id', me.id);
      if (me.role === 'staff') await audit(me, 'own_password', 'staff', me.id, 'غيّر كلمة مروره');
      return reply({ ok: true });
    }

    // ---- فريق لاندريا: تعديل عضو (team.edit)، أو إيقاف/تفعيل مغسلة أو منشأة (laundries.edit / facilities.edit) ----
    if (action === 'staff_update') {
      const id = typeof input.id === 'string' ? input.id : '';
      const { data: target } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      if (!target) throw new Fail('NOT_FOUND', 404);
      if (target.role === 'staff') {
        if (!can('team.edit')) throw new Fail('NOT_ALLOWED', 403);
        // ما يعدّل حساب موظف عنده صلاحيات أكثر منه (عشان ما يغيّر كلمة مرور المالك ويدخل بحسابه)
        if (target.id !== me.id && !grantable(target.staff_perms || [])) throw new Fail('NOT_ALLOWED', 403);
        const patch: Record<string, unknown> = {};
        if ('title' in input) patch.staff_title = clean(input.title, 60);
        if ('dept' in input) patch.staff_dept = optId(input.dept);
        if ('branch' in input) patch.staff_branch = optId(input.branch);
        if ('role_key' in input || 'perms' in input) {
          const role = await staffRole('role_key' in input ? input.role_key : target.staff_role);
          const perms = cleanPerms(input.perms) ?? role.perms;
          if (!perms.length) throw new Fail('BAD_PERMS');
          // ما يعطي صلاحية جديدة ما يملكها هو
          if (!grantable(perms.filter((x) => !(target.staff_perms || []).includes(x)))) throw new Fail('NOT_ALLOWED', 403);
          // ما يسحب صلاحية تعديل الفريق من نفسه (عشان ما ينقفل خارج الإدارة)
          if (target.id === me.id && !perms.includes('team.edit')) throw new Fail('CANNOT_DISABLE_SELF');
          patch.staff_role = role.key;
          patch.staff_perms = perms;
          patch.staff_custom = !samePerms(perms, role.perms);
        }
        if (Object.keys(patch).length) {
          const { error } = await sb.from('profiles').update(patch).eq('id', target.id);
          if (error) throw new Fail(`DB_ERROR: ${error.message}`, 500);
        }
        const row = await updateAccount(me, target, input);
        const { data: fresh } = await sb.from('profiles').select('*').eq('id', row.id).single();
        // وش تغيّر (للسجل)
        const did: string[] = [];
        if ('active' in input && Boolean(input.active) !== target.active) did.push(input.active ? 'فعّل الحساب' : 'أوقف الحساب');
        if (input.password) did.push('عطاه كلمة مرور جديدة');
        if (patch.staff_perms && !samePerms(patch.staff_perms as string[], target.staff_perms || [])) {
          const add = (patch.staff_perms as string[]).filter((p) => !(target.staff_perms || []).includes(p));
          const rm = (target.staff_perms || []).filter((p: string) => !(patch.staff_perms as string[]).includes(p));
          did.push(`عدّل الصلاحيات${add.length ? ` (+${add.length})` : ''}${rm.length ? ` (−${rm.length})` : ''}`);
        }
        if (patch.staff_role && patch.staff_role !== target.staff_role) did.push('غيّر الدور');
        if (['name', 'email', 'phone', 'title', 'dept'].some((k) => k in input && String((input as any)[k] ?? '') !== String((k === 'title' ? target.staff_title : k === 'dept' ? target.staff_dept : target[k]) ?? ''))) did.push('عدّل البيانات');
        if (did.length) await audit(me, 'staff_update', 'staff', target.id, `${did.join('، ')} — «${target.name}»`,
          { role: patch.staff_role ?? null, perms: patch.staff_perms ?? null, active: 'active' in input ? input.active : null });
        return reply({ profile: fresh });
      }
      // مغسلة (ومناديبها) أو منشأة (وحسابات فروعها): تفعيل / إيقاف، أو كلمة مرور جديدة
      const perm = target.role === 'hotel' ? 'facilities.edit' : 'laundries.edit';
      if (!can(perm) || !('active' in input || input.password)) throw new Fail('NOT_ALLOWED', 403);
      const upd: Record<string, unknown> = {};
      if ('active' in input) upd.active = input.active;
      if (input.password) upd.password = input.password;
      const row = await updateAccount(me, target, upd);
      // الإيقاف يشمل التابعين (حسابات الفروع / المناديب). التفعيل للحساب الرئيسي بس، والتابعين يفعّلهم صاحب الحساب.
      if ('active' in input && !input.active && !target.org_id && !target.laundry_id) {
        const { data: kids } = await sb.from('profiles').select('*').or(`org_id.eq.${target.id},laundry_id.eq.${target.id}`).eq('active', true);
        for (const k of kids || []) await updateAccount(me, k, { active: false });
      }
      const kind = target.role === 'hotel' ? 'المنشأة' : target.role === 'driver' ? 'المندوب' : target.role === 'laundry_staff' ? 'موظف المغسلة' : 'المغسلة';
      await audit(me, 'account_update', target.role === 'hotel' ? 'facilities' : 'laundries', target.id,
        `${'active' in input ? (input.active ? 'فعّل' : 'أوقف') : 'عطى كلمة مرور جديدة لـ'} حساب ${kind} «${target.name}»`);
      return reply({ profile: row });
    }

    // ---- فريق لندريا: المناديب (laundries.edit) ----
    if (action === 'driver_create' || action === 'driver_update') {
      if (!can('laundries.edit')) throw new Fail('NOT_ALLOWED', 403);
      // المغسلة اللي يتبعها المندوب لازم تكون حساب مغسلة رئيسي
      const laundryOf = async (v: unknown) => {
        const id = typeof v === 'string' ? v : '';
        const { data: l } = await sb.from('profiles').select('id,name').eq('id', id).eq('role', 'admin').is('org_id', null).maybeSingle();
        if (!l) throw new Fail('BAD_LAUNDRY');
        return l;
      };
      if (action === 'driver_create') {
        const l = await laundryOf(input.laundry_id);
        const profile = await createAccount({ ...input, role: 'driver' }, { laundry_id: l.id });
        await audit(me, 'driver_create', 'laundries', profile.id, `أضاف المندوب «${profile.name}» (@${profile.username}) لمغسلة «${l.name}»`);
        return reply({ profile });
      }
      const id = typeof input.id === 'string' ? input.id : '';
      const { data: target } = await sb.from('profiles').select('*').eq('id', id).eq('role', 'driver').maybeSingle();
      if (!target) throw new Fail('NOT_FOUND', 404);
      const upd: Record<string, unknown> = {};
      for (const k of ['name', 'phone', 'active', 'password']) if (k in input) upd[k] = input[k];
      let row = await updateAccount(me, target, upd);
      const did: string[] = [];
      if ('name' in input || 'phone' in input) did.push('عدّل البيانات');
      if ('active' in input) did.push(input.active ? 'فعّل الحساب' : 'أوقف الحساب');
      if (input.password) did.push('عطى كلمة مرور جديدة');
      // النقل لمغسلة ثانية: بس لو ما عنده مشوار مفتوح (عشان ما يضيع طلب بين مغسلتين)
      if ('laundry_id' in input && input.laundry_id !== target.laundry_id) {
        const l = await laundryOf(input.laundry_id);
        const { count } = await sb.from('orders').select('id', { count: 'exact', head: true })
          .is('cancelled_at', null).is('delivered_at', null)
          .or(`pickup_driver_id.eq.${target.id},return_driver_id.eq.${target.id}`);
        if (count) throw new Fail('DRIVER_BUSY');
        const { data, error } = await sb.from('profiles').update({ laundry_id: l.id }).eq('id', target.id).select().single();
        if (error) throw new Fail(`DB_ERROR: ${error.message}`, 500);
        row = data;
        did.push(`نقله لمغسلة «${l.name}»`);
      }
      if (did.length) await audit(me, 'driver_update', 'laundries', target.id, `${did.join('، ')} للمندوب «${target.name}»`);
      return reply({ profile: row });
    }

    // ---- المغسلة: مندوب جديد يتبعها ----
    if (action === 'create') {
      if (!isLaundry || input.role !== 'driver') throw new Fail('NOT_ALLOWED', 403);
      return reply({ profile: await createAccount({ ...input, role: 'driver' }, { laundry_id: me.id }) });
    }

    // ---- المنشأة: حساب جديد لفرع من فروعها ----
    if (action === 'branch_user_create') {
      if (!isOrgOwner) throw new Fail('NOT_ALLOWED', 403);
      const branchId = Number(input.branch_id);
      const { data: b } = await sb.from('branches').select('id').eq('id', branchId).eq('owner_id', me.id).maybeSingle();
      if (!b) throw new Fail('BAD_BRANCH');
      const email = clean(input.email, 150)?.toLowerCase() || '';
      if (!mailOk(email)) throw new Fail('BAD_EMAIL');
      return reply({ profile: await createAccount({ ...input, role: 'hotel' }, { org_id: me.id, branch_id: branchId }) });
    }

    // ---- المغسلة: موظف لفرع من فروعها، بصلاحيات أقسام ----
    if (action === 'laundry_user_create') {
      if (!isLaundryOwner) throw new Fail('NOT_ALLOWED', 403);
      const branchId = Number(input.branch_id);
      const { data: b } = await sb.from('branches').select('id').eq('id', branchId).eq('owner_id', me.id).maybeSingle();
      if (!b) throw new Fail('BAD_BRANCH');
      const perms = Array.isArray(input.perms) ? [...new Set(input.perms.filter((x): x is string => typeof x === 'string' && LAUNDRY_PERMS.includes(x)))].sort() : [];
      if (!perms.length) throw new Fail('BAD_PERMS');
      const title = typeof input.title === 'string' && LAUNDRY_TITLES.includes(input.title) ? input.title : 'custom';
      return reply({ profile: await createAccount({ ...input, role: 'laundry_staff' }, { org_id: me.id, branch_id: branchId, laundry_perms: perms, laundry_title: title }) });
    }

    // ---- تعديل حساب: المغسلة (حسابها ومناديبها وموظفينها) أو المنشأة (حسابات فروعها) ----
    if (action === 'update' || action === 'branch_user_update' || action === 'laundry_user_update') {
      const id = typeof input.id === 'string' ? input.id : '';
      const { data: target } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      if (!target) throw new Fail('NOT_FOUND', 404);
      const allowed = (isLaundry && (target.id === me.id || target.laundry_id === me.id))
        || (isLaundryOwner && target.role === 'laundry_staff' && target.org_id === me.id)
        || (isOrgOwner && target.org_id === me.id);
      if (!allowed) throw new Fail('NOT_ALLOWED', 403);
      return reply({ profile: await updateAccount(me, target, input) });
    }

    throw new Fail('BAD_ACTION');
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.code }, e.status);
    console.error(e);
    return reply({ error: 'SERVER_ERROR' }, 500);
  }
});
