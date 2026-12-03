import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const SUPABASE_URL = 'https://zktdfjklyemsddarjsxl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Qm8KGWjqlQvph8yh_-w7JQ_0ZeGEZY6';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: localStorage,
    storageKey: 'landria-customer-auth',
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', state => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export function errorMessage(error: unknown): string {
  const message = String((error as { message?: string })?.message ?? error ?? '');
  if (/Invalid login credentials/i.test(message)) return 'بيانات الدخول غير صحيحة.';
  if (/Failed to fetch|Network request failed/i.test(message)) return 'تعذر الاتصال بالإنترنت. حاول مرة ثانية.';
  if (/ORDERS_CLOSED/i.test(message)) return 'استقبال الطلبات متوقف حاليًا. جرّب مرة ثانية لاحقًا.';
  if (/BAD_PICKUP_WINDOW/i.test(message)) return 'اختر فترة استلام صحيحة.';
  if (/BAD_ADDRESS/i.test(message)) return 'حدد عنوانًا صحيحًا وموقعه على الخريطة.';
  if (/NO_LAUNDRY/i.test(message)) return 'عذرًا، ما فيه مغسلة تخدم موقعك حاليًا.';
  if (/BAD_LINES/i.test(message)) return 'حدد كمية لقطعة واحدة على الأقل.';
  if (/CANNOT_CANCEL/i.test(message)) return 'ما عاد تقدر تلغي الطلب بعد استلام المندوب له.';
  if (/NOT_ALLOWED/i.test(message)) return 'الحساب غير نشط أو ما عندك صلاحية.';
  return message || 'صار خطأ غير متوقع.';
}

export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
