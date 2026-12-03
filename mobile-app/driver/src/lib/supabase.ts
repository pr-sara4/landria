// الاتصال بقاعدة بيانات لاندريا (نفس مشروع Supabase اللي يستخدمه الموقع)
// المفتاح «publishable» عام بطبيعته، والحماية من صلاحيات قاعدة البيانات (RLS):
// المندوب يشوف بس طلبات مغسلته المتاحة وطلباته هو.
import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { t, type StrKey } from './i18n';
import { AppState, Platform } from 'react-native';

const SUPABASE_URL = 'https://zktdfjklyemsddarjsxl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Qm8KGWjqlQvph8yh_-w7JQ_0ZeGEZY6';

// الدخول باسم مستخدم: داخليًا يصير إيميل <username>@laundria.local (نفس الموقع)
export const EMAIL_DOMAIN = 'laundria.local';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: localStorage,
    storageKey: 'landria-driver-auth',
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// تجديد الجلسة بس والتطبيق مفتوح قدام المندوب
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', state => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

// رسائل الأخطاء بلغة التطبيق
const ERRORS: Record<string, StrKey> = {
  'Invalid login credentials': 'e_login',
  ORDER_TAKEN: 'e_taken',
  BAD_STATE: 'e_state',
  CANNOT_RELEASE: 'e_release',
  BAD_ITEMS: 'e_items',
  NOT_ALLOWED: 'e_notAllowed',
  NOT_AVAILABLE: 'e_notAvailable',
  'Failed to fetch': 'e_network',
  'Network request failed': 'e_network',
};
const msgOf = (e: unknown) => String((e as { message?: string })?.message ?? e ?? '');

export function errText(e: unknown): string {
  const m = msgOf(e);
  const key = Object.keys(ERRORS).find(k => m.includes(k));
  return t(key ? ERRORS[key] : 'e_unknown');
}

/** الخطأ سببه الشبكة (نعيد المحاولة لاحقًا) مو رفض من القاعدة */
export function isNetworkError(e: unknown): boolean {
  return /Failed to fetch|Network request failed|NetworkError|timed? ?out|AbortError/i.test(msgOf(e));
}

export async function rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
