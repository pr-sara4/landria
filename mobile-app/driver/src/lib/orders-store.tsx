// قائمة الطلبات المشتركة بين الشاشات: تتحدث لحظيًا، وكل 30 ثانية، ولما يرجع التطبيق للواجهة
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { alertNewOrder, prepareAlerts } from './alerts';
import { AVAILABLE, driverStatus, loadLaundry, loadOrders, watchOrders, type Laundry, type Order } from './orders';
import { errText } from './supabase';
import { useSession } from './session';

type Ctx = {
  orders: Order[];
  laundry: Laundry | null;   // اسم مغسلة المندوب وفروعها (للبطاقات والمسافة)
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
  upsert: (o: Order) => void;   // بعد أي أمر: نحدّث الطلب في القائمة على طول
};
const OrdersContext = createContext<Ctx | null>(null);

export function OrdersProvider({ children }: { children: ReactNode }) {
  const { profile } = useSession();
  const me = profile?.id ?? null;   // نربط بالرقم بس، عشان تغيير «متصل» ما يعيد التحميل
  // زر «متصل / غير متصل» مخفي للحين: كل الطلبات الجديدة تطلع للكل
  const available = true;
  // القائمة مربوطة بالمندوب اللي حمّلها (لو طلع ودخل غيره ما تطلع طلبات الأول)
  const [data, setData] = useState<{ owner: string | null; list: Order[] }>({ owner: null, list: [] });
  const [lau, setLau] = useState<{ owner: string | null; value: Laundry | null }>({ owner: null, value: null });
  const [error, setError] = useState('');
  const orders = me && data.owner === me ? data.list : [];
  const laundry = me && lau.owner === me ? lau.value : null;
  const loading = !me || data.owner !== me;
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (!me || busy.current) return;
    busy.current = true;
    try {
      const list = await loadOrders();
      setData({ owner: me, list });
      setError('');
    } catch (e) {
      setError(errText(e));
    } finally {
      busy.current = false;
    }
  }, [me]);

  // بيانات المغسلة ما تتغير كثير: مرة وحدة لكل دخول
  useEffect(() => {
    if (!me) return;
    let alive = true;
    loadLaundry().then(v => { if (alive) setLau({ owner: me, value: v }); }).catch(() => {});
    return () => { alive = false; };
  }, [me]);

  useEffect(() => {
    if (!me) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const soon = (ms = 250) => { if (t) clearTimeout(t); t = setTimeout(refresh, ms); };
    soon(0);   // أول تحميل
    const stopLive = watchOrders(() => soon());
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh(); }, 30_000);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') soon(); });
    return () => { stopLive(); clearInterval(timer); sub.remove(); if (t) clearTimeout(t); };
  }, [me, refresh]);

  // تنبيه (صوت + اهتزاز) لما يوصل طلب جديد والمندوب متصل. أول تحميل ما ينبّه.
  const seen = useRef<{ owner: string; ids: Set<number> } | null>(null);
  useEffect(() => { if (me) prepareAlerts(); }, [me]);
  useEffect(() => {
    if (!me || data.owner !== me) return;
    const avail = data.list.filter(o => AVAILABLE.includes(driverStatus(o, me)));
    const prev = seen.current?.owner === me ? seen.current.ids : null;
    if (prev && available) {
      const fresh = avail.filter(o => !prev.has(o.id));
      if (fresh.length) alertNewOrder(fresh[0].customer);
    }
    seen.current = { owner: me, ids: new Set(avail.map(o => o.id)) };
  }, [data, me, available]);

  const upsert = useCallback((o: Order) => {
    setData(d => {
      const i = d.list.findIndex(x => x.id === o.id);
      const list = i === -1 ? [o, ...d.list] : d.list.map(x => (x.id === o.id ? o : x));
      return { ...d, list };
    });
  }, []);

  return <OrdersContext.Provider value={{ orders, laundry, loading, error, refresh, upsert }}>{children}</OrdersContext.Provider>;
}

export function useOrders() {
  const c = useContext(OrdersContext);
  if (!c) throw new Error('useOrders outside OrdersProvider');
  return c;
}
