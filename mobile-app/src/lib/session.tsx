// الجلسة: مين داخل (حساب مندوب نشط بس)
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { t } from './i18n';
import { saveAvailable } from './orders';
import { EMAIL_DOMAIN, errText, supabase } from './supabase';

export type Profile = {
  id: string; name: string; username: string; phone: string | null; role: string; active: boolean; laundry_id: string | null;
  available: boolean;   // «متاح للطلبات»
};

type Ctx = {
  profile: Profile | null;
  ready: boolean;
  signIn: (username: string, password: string) => Promise<string | null>;   // يرجّع رسالة الخطأ أو null
  signOut: () => Promise<void>;
  setAvailable: (v: boolean) => Promise<void>;
  changePassword: (current: string, next: string) => Promise<string | null>;   // يرجّع رسالة الخطأ أو null
};
const SessionContext = createContext<Ctx | null>(null);

async function loadDriver(uid: string): Promise<Profile | null> {
  const { data } = await supabase.from('profiles').select('id,name,username,phone,role,active,laundry_id,available').eq('id', uid).maybeSingle();
  return (data as Profile | null) ?? null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const p = data.session ? await loadDriver(data.session.user.id).catch(() => null) : null;
      if (!alive) return;
      if (p && p.role === 'driver' && p.active) setProfile(p);
      else if (data.session) await supabase.auth.signOut({ scope: 'local' });
      setReady(true);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') setProfile(null);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  async function signIn(username: string, password: string) {
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(u)) return t('badUsername');
    if (!password) return t('fillLogin');
    const { data, error } = await supabase.auth.signInWithPassword({ email: `${u}@${EMAIL_DOMAIN}`, password });
    if (error || !data.user) return errText(error);
    const p = await loadDriver(data.user.id).catch(() => null);
    if (!p || p.role !== 'driver') {
      await supabase.auth.signOut({ scope: 'local' });
      return t('onlyDrivers');
    }
    if (!p.active) {
      await supabase.auth.signOut({ scope: 'local' });
      return t('suspended');
    }
    setProfile(p);
    return null;
  }

  async function signOut() {
    await supabase.auth.signOut({ scope: 'local' });
    setProfile(null);
  }

  // يتغير على الشاشة على طول، ولو فشل الحفظ يرجع زي ما كان
  async function setAvailable(v: boolean) {
    setProfile(p => (p ? { ...p, available: v } : p));
    try {
      await saveAvailable(v);
    } catch (e) {
      setProfile(p => (p ? { ...p, available: !v } : p));
      throw e;
    }
  }

  // تغيير كلمة المرور: نتأكد من الحالية (بدخول من جديد) وبعدين نحفظ الجديدة
  async function changePassword(current: string, next: string) {
    const { data: s } = await supabase.auth.getSession();
    const email = s.session?.user.email;
    if (!email) return t('sessionEnded');
    const check = await supabase.auth.signInWithPassword({ email, password: current });
    if (check.error) return check.error.code === 'invalid_credentials' || /Invalid login/.test(check.error.message) ? t('wrongCurrent') : errText(check.error);
    const { error } = await supabase.auth.updateUser({ password: next });
    if (!error) return null;
    if (error.code === 'same_password') return t('samePassword');
    if (error.code === 'weak_password') return t('weakPassword');
    return errText(error);
  }

  return <SessionContext.Provider value={{ profile, ready, signIn, signOut, setAvailable, changePassword }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const c = useContext(SessionContext);
  if (!c) throw new Error('useSession outside SessionProvider');
  return c;
}
