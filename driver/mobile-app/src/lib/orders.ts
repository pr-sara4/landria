// الطلبات من جهة المندوب: الحالة، المهمة الحالية (استلام أو تسليم في مكان واحد)، والأوامر في قاعدة البيانات
import { LANG, ago, t, type StrKey } from './i18n';
import { rpc, supabase } from './supabase';

export type OrderLine = { name: string; qty: number; price?: number | null };
export type Order = {
  id: number;
  customer: string;
  customer_type: string | null;
  phone: string | null;
  address: string | null;
  branch_name: string | null;
  lat: number | null;
  lng: number | null;
  items: number | null;
  lines: OrderLine[] | null;
  notes: string | null;
  urgent: boolean;
  pickup_window: string | null;
  requested_at: string;
  pickup_driver_id: string | null;
  pickup_accepted_at: string | null;
  collected_at: string | null;
  stage: number | null;
  return_driver_id: string | null;
  return_accepted_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  laundry_branch_id: number | null;
  times: string[] | null;   // وقت وصول كل مرحلة: times[0] وصل المغسلة، times[3] جهز
  // حقول جاية من قاعدة البيانات لاحقًا (تطلع تلقائيًا أول ما تنضاف)
  bags_count?: number | null;
  hotel_contact_name?: string | null;
  hotel_contact_title?: string | null;
  hotel_contact_phone?: string | null;
  hotel_entry_note?: string | null;
  laundry_contact_name?: string | null;
  laundry_contact_title?: string | null;
  laundry_contact_phone?: string | null;
  laundry_entry_note?: string | null;
};

// وش وضع الطلب بالنسبة لهذا المندوب
export type DriverStatus =
  | 'pickup_available'   // طلب جديد من فندق: ينتظر مندوب يستلمه
  | 'return_available'   // غسيل جاهز في المغسلة: ينتظر مندوب يوصله
  | 'go_pickup'          // قبلته: روح الفندق واستلم الغسيل
  | 'to_laundry'         // استلمته من الفندق: سلّمه للمغسلة
  | 'return_assigned'    // قبلت توصيله: استلمه من المغسلة
  | 'out'                // معك من المغسلة: سلّمه للفندق
  | 'at_laundry'         // سلّمته للمغسلة
  | 'delivered'          // سلّمته للفندق
  | 'other';

export function driverStatus(o: Order, me: string): DriverStatus {
  if (o.cancelled_at) return 'other';
  if (o.stage == null) {
    if (!o.pickup_driver_id) return 'pickup_available';
    if (o.pickup_driver_id !== me) return 'other';
    return o.collected_at ? 'to_laundry' : 'go_pickup';
  }
  if (o.stage === 3) {
    if (!o.return_driver_id) return 'return_available';
    if (o.return_driver_id === me) return 'return_assigned';
    return o.pickup_driver_id === me ? 'at_laundry' : 'other';
  }
  if (o.stage === 4) {
    if (o.return_driver_id === me) return o.delivered_at ? 'delivered' : 'out';
    return o.pickup_driver_id === me ? 'at_laundry' : 'other';
  }
  return o.pickup_driver_id === me ? 'at_laundry' : 'other';
}

export const AVAILABLE: DriverStatus[] = ['pickup_available', 'return_available'];
export const ACTIVE: DriverStatus[] = ['go_pickup', 'to_laundry', 'return_assigned', 'out'];

// ── المهمة: مكان واحد، استلام أو تسليم ───────────────────────────────
// الخطوة (leg) تحدد وش يصير بعد «تم الاستلام / تم التسليم» في قاعدة البيانات
export type Leg = 'hotel_pickup' | 'laundry_drop' | 'laundry_pickup' | 'hotel_drop';
export type Task = { kind: 'pickup' | 'drop'; place: 'hotel' | 'laundry'; leg: Leg | null };

export function taskOf(st: DriverStatus): Task {
  switch (st) {
    case 'pickup_available': return { kind: 'pickup', place: 'hotel', leg: null };
    case 'go_pickup': return { kind: 'pickup', place: 'hotel', leg: 'hotel_pickup' };
    case 'to_laundry': return { kind: 'drop', place: 'laundry', leg: 'laundry_drop' };
    case 'return_available': return { kind: 'drop', place: 'hotel', leg: null };   // مهمة التوصيل: الفندق هو الوجهة
    case 'return_assigned': return { kind: 'pickup', place: 'laundry', leg: 'laundry_pickup' };
    case 'out': return { kind: 'drop', place: 'hotel', leg: 'hotel_drop' };
    default: return { kind: 'drop', place: 'hotel', leg: null };
  }
}

// الأمر اللي ينفذ آخر خطوة («تم الاستلام» أو «تم التسليم»)
export function finishLeg(leg: Leg, id: number): Promise<Order> {
  switch (leg) {
    case 'hotel_pickup': return rpc<Order>('driver_collect', { p_id: id, p_items: null });
    case 'laundry_drop': return rpc<Order>('receive_at_laundry', { p_id: id });
    case 'laundry_pickup': return rpc<Order>('driver_take_from_laundry', { p_id: id });
    case 'hotel_drop': return rpc<Order>('driver_deliver', { p_id: id });
  }
}

// ── مغسلة المندوب (الاسم والفروع) من الدالة driver_laundry ──────────────
export type LaundryBranch = { id: number; district: string | null; street?: string | null; lat: number | null; lng: number | null };
export type Laundry = { name: string | null; branches: LaundryBranch[] };
export const loadLaundry = () => rpc<Laundry>('driver_laundry', {});
export const saveAvailable = (v: boolean) => rpc<boolean>('driver_set_available', { p_available: v });

export function laundryTitle(l: Laundry | null) {
  const n = l?.name?.trim();
  if (!n) return t('laundry');
  if (LANG !== 'ar') return n;
  return /^(ال)?مغسل/.test(n) ? n : `مغسلة ${n}`;   // «مغسلة النقاء»
}
const laundryBranch = (l: Laundry | null, o: Order) =>
  l?.branches.find(b => b.id === o.laundry_branch_id) ?? l?.branches[0] ?? null;

// ── المكان: الاسم، الحي والشارع، الموقع، الشخص المسؤول، ملاحظة الدخول ────
export type Place = {
  name: string;
  area: string;
  lat: number | null;
  lng: number | null;
  query: string;   // للبحث في الخرائط لو ما فيه إحداثيات
  contact: { name: string | null; title: string | null; phone: string | null };
  note: string | null;
};

const clean = (v?: string | null) => (v && v.trim() ? v.trim() : null);

// «شارع 48، حي العليا، الرياض 12212 · مبنى 7627» ← الحي «العليا» والشارع «شارع 48»
function splitAddress(address: string | null) {
  const a = address || '';
  const district = /حي\s+([^،,·\d]+)/.exec(a)?.[1]?.trim() || null;
  const street = a.split(/[،,·]/).map(x => x.trim()).find(x => /^(شارع|طريق|ط\s)/.test(x)) || null;
  return { district, street };
}

export function placeOf(o: Order, place: Task['place'], laundry: Laundry | null): Place {
  if (place === 'laundry') {
    const b = laundryBranch(laundry, o);
    const name = laundryTitle(laundry);
    return {
      name,
      area: [b?.district, b?.street].filter(Boolean).join(' · '),
      lat: b?.lat ?? null, lng: b?.lng ?? null, query: name,
      contact: { name: clean(o.laundry_contact_name), title: clean(o.laundry_contact_title), phone: clean(o.laundry_contact_phone) },
      note: clean(o.laundry_entry_note),
    };
  }
  const { district, street } = splitAddress(o.address);
  return {
    name: o.customer,
    area: [district, street].filter(Boolean).join(' · ') || o.address || o.branch_name || '',
    lat: o.lat, lng: o.lng, query: o.address || o.customer,
    // لو ما فيه شخص مسؤول، رقم الفندق نفسه
    contact: { name: clean(o.hotel_contact_name), title: clean(o.hotel_contact_title), phone: clean(o.hotel_contact_phone) || clean(o.phone) },
    note: clean(o.hotel_entry_note),
  };
}

// ── الموعد والترتيب ─────────────────────────────────────────────────────
const WINDOW_START: Record<string, number> = { morning: 8, noon: 12, evening: 16, after_close: 22 };

/** متى المفروض تنفّذ المهمة: موعد الاستلام المفضل، أو وقت جاهزية الغسيل */
export function dueAt(o: Order, st: DriverStatus): number {
  if (st === 'pickup_available' || st === 'go_pickup') {
    const req = new Date(o.requested_at);
    const h = o.pickup_window ? WINDOW_START[o.pickup_window] : undefined;
    if (h != null) {
      const d = new Date(req);
      d.setHours(h, 0, 0, 0);
      return Math.max(d.getTime(), req.getTime());
    }
    return req.getTime();
  }
  const ready = o.times?.[3] || o.collected_at || o.requested_at;
  return new Date(ready).getTime();
}

/** العاجل أول، وبعده الأقرب موعدًا */
export const byUrgency = (a: { o: Order; st: DriverStatus }, b: { o: Order; st: DriverStatus }) =>
  Number(b.o.urgent) - Number(a.o.urgent) || dueAt(a.o, a.st) - dueAt(b.o, b.st) || a.o.id - b.o.id;

/** نص الموعد في البطاقة */
export function scheduleText(o: Order, st: DriverStatus, now: number): string {
  const task = taskOf(st);
  if (task.kind === 'pickup' && task.place === 'hotel' && o.pickup_window && o.pickup_window in WINDOW_START) {
    return t(`win_${o.pickup_window}` as StrKey);
  }
  if (st === 'return_available' || st === 'return_assigned') return t('readySince', { ago: timeAgo(o.times?.[3] || o.collected_at, now) });
  return timeAgo(o.requested_at, now);
}

// ── الوقت ────────────────────────────────────────────────────────────────
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return t('now');
  if (min < 60) return ago(min, 'minute');
  const h = Math.floor(min / 60);
  if (h < 24) return ago(h, 'hour');
  const d = Math.floor(h / 24);
  if (d < 30) return ago(d, 'day');
  return fmtTime(iso);
}

export const fmtTime = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const h = d.getHours();
  const today = new Date().toDateString() === d.toDateString();
  return `${today ? t('today') : `${d.getDate()}/${d.getMonth() + 1}`} · ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? t('am') : t('pm')}`;
};

const sameDay = (iso: string | null | undefined, now: number) => !!iso && new Date(iso).toDateString() === new Date(now).toDateString();

/** كم طلب خلّصه المندوب اليوم (سلّمه للمغسلة أو للفندق) */
export const doneToday = (orders: Order[], me: string, now: number) =>
  orders.filter(o => (o.pickup_driver_id === me && sameDay(o.times?.[0], now)) || (o.return_driver_id === me && sameDay(o.delivered_at, now))).length;

export const piecesOf = (o: Order) =>
  Array.isArray(o.lines) && o.lines.length ? o.lines.reduce((n, l) => n + (Number(l.qty) || 0), 0) : o.items || 0;

// ── القاعدة ───────────────────────────────────────────────────────────────
export async function loadOrders(): Promise<Order[]> {
  // الصلاحيات في القاعدة ترجّع للمندوب: المتاح في مغسلته + طلباته هو
  const { data, error } = await supabase.from('orders').select('*').order('id', { ascending: false }).limit(300);
  if (error) throw error;
  return (data || []) as Order[];
}

export const acceptOrder = (id: number) => rpc<Order>('driver_accept', { p_id: id });
export const releaseOrder = (id: number) => rpc<Order>('driver_release', { p_id: id });

// باركود الأكياس: laundria:order:<رقم الطلب> أو laundria:order:<رقم الطلب>:<رقم الكيس>
export function parseBagCode(data: string): { order: number; bag: number | null } | null {
  const m = /^laundria:(?:order|bag):(\d{1,12})(?::(\d{1,4}))?$/.exec(String(data).trim());
  return m ? { order: Number(m[1]), bag: m[2] ? Number(m[2]) : null } : null;
}

// إشارة لحظية: أي تغيير في الطلبات يحدّث القائمة
export function watchOrders(onChange: () => void) {
  const ch = supabase.channel('driver-live')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live_ping' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(ch); };
}
