import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const SUPABASE_URL = 'https://zktdfjklyemsddarjsxl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Qm8KGWjqlQvph8yh_-w7JQ_0ZeGEZY6';

export const EMAIL_DOMAIN = 'laundria.local';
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
  if (/Invalid login credentials/i.test(message)) return 'اسم المستخدم أو كلمة المرور غير صحيحة.';
  if (/Failed to fetch|Network request failed/i.test(message)) return 'تعذر الاتصال بالإنترنت. حاول مرة ثانية.';
  if (/PROFILE_INCOMPLETE/i.test(message)) return 'كمّلوا بيانات المنشأة والفروع من بوابة المنشأة أولًا.';
  if (/NO_LAUNDRY/i.test(message)) return 'ما فيه مغسلة متاحة تخدم موقع الفرع حاليًا.';
  if (/BAD_BRANCH/i.test(message)) return 'الفرع المحدد غير متاح.';
  if (/NOT_ALLOWED/i.test(message)) return 'ما عندك صلاحية لتنفيذ هذا الإجراء.';
  return message || 'صار خطأ غير متوقع.';
}

export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
