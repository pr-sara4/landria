import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { EMAIL_DOMAIN, errorMessage, supabase } from './supabase';

export type CustomerProfile = {
  id: string; name: string; username: string; phone: string | null;
  role: string; active: boolean; org_id: string | null; branch_id: number | null;
};
type SessionContextValue = {
  profile: CustomerProfile | null; ready: boolean; signIn: (username: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};
const Context = createContext<SessionContextValue | null>(null);

async function loadProfile(id: string) {
  const { data, error } = await supabase.from('profiles')
    .select('id,name,username,phone,role,active,org_id,branch_id').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as CustomerProfile | null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const p = data.session ? await loadProfile(data.session.user.id).catch(() => null) : null;
      if (!alive) return;
      if (p?.role === 'hotel' && p.active) setProfile(p);
      else if (data.session) await supabase.auth.signOut({ scope: 'local' });
      setReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') setProfile(null);
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  async function signIn(username: string, password: string) {
    const user = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(user)) return 'اكتبوا اسم المستخدم بشكل صحيح.';
    if (!password) return 'اكتبوا كلمة المرور.';
    const { data, error } = await supabase.auth.signInWithPassword({ email: `${user}@${EMAIL_DOMAIN}`, password });
    if (error || !data.user) return errorMessage(error);
    const p = await loadProfile(data.user.id).catch(() => null);
    if (!p || p.role !== 'hotel') {
      await supabase.auth.signOut({ scope: 'local' });
      return 'هذا التطبيق مخصص لحسابات المنشآت.';
    }
    if (!p.active) {
      await supabase.auth.signOut({ scope: 'local' });
      return 'الحساب موقوف. تواصلوا مع الإدارة.';
    }
    setProfile(p);
    return null;
  }

  async function signOut() {
    await supabase.auth.signOut({ scope: 'local' });
    setProfile(null);
  }

  return <Context.Provider value={{ profile, ready, signIn, signOut }}>{children}</Context.Provider>;
}
export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
