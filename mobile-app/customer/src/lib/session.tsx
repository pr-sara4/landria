import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { errorMessage, supabase } from './supabase';

export type CustomerProfile = { id: string; name: string; phone: string; active: boolean };
type SessionContextValue = {
  profile: CustomerProfile | null;
  ready: boolean;
  sendCode: (phone: string, name: string) => Promise<string | null>;
  verifyCode: (phone: string, code: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};
const Context = createContext<SessionContextValue | null>(null);

async function loadCustomer(id: string) {
  const { data, error } = await supabase.from('customer_accounts')
    .select('id,name,phone,active').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as CustomerProfile | null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const customer = data.session ? await loadCustomer(data.session.user.id).catch(() => null) : null;
      if (!alive) return;
      if (customer?.active) setProfile(customer);
      else if (data.session) await supabase.auth.signOut({ scope: 'local' });
      setReady(true);
    })();
    const { data: listener } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') setProfile(null);
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  async function sendCode(phoneInput: string, name: string) {
    const phone = phoneInput.replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return 'اكتب رقم الجوال بالصيغة الدولية، مثل +9665XXXXXXXX.';
    if (!name.trim()) return 'اكتب اسمك.';
    const { error } = await supabase.auth.signInWithOtp({
      phone,
      options: { shouldCreateUser: true, data: { account_type: 'customer', name: name.trim() } },
    });
    if (error) return errorMessage(error);
    return null;
  }

  async function verifyCode(phoneInput: string, code: string) {
    const phone = phoneInput.replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return 'رقم الجوال غير صحيح.';
    if (!/^\d{4,8}$/.test(code.trim())) return 'اكتب رمز التحقق بشكل صحيح.';
    const { data, error } = await supabase.auth.verifyOtp({ phone, token: code.trim(), type: 'sms' });
    if (error || !data.user) return errorMessage(error);
    const customer = await loadCustomer(data.user.id).catch(() => null);
    if (!customer?.active) {
      await supabase.auth.signOut({ scope: 'local' });
      return 'ما قدرنا نكمل إنشاء حسابك. حاول مرة ثانية أو تواصل مع الدعم.';
    }
    setProfile(customer);
    return null;
  }

  async function signOut() {
    await supabase.auth.signOut({ scope: 'local' });
    setProfile(null);
  }

  return <Context.Provider value={{ profile, ready, sendCode, verifyCode, signOut }}>{children}</Context.Provider>;
}

export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
