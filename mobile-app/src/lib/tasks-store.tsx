// خطوات المهمة (امسح الأكياس ← صوّرها ← تم) وطابور الإرسال بدون شبكة.
// كل شي ينحفظ على الجوال: لو الشبكة مقطوعة، «تم الاستلام/التسليم» ينتظر ويترسل تلقائيًا لما ترجع.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import * as Network from 'expo-network';
import { notify } from './confirm';
import { t } from './i18n';
import { finishLeg, type Leg } from './orders';
import { useOrders } from './orders-store';
import { errText, isNetworkError } from './supabase';

export type Photo = { uri: string; takenAt: string; lat: number | null; lng: number | null; accuracy: number | null };
export type StepState = { codes: string[]; scanned: boolean; photo: Photo | null };
type OutItem = { id: string; orderId: number; leg: Leg; at: string };
// صور الإثبات محفوظة على الجوال (تنرفع لقاعدة البيانات أول ما يتجهز مكانها هناك)
export type Proof = Photo & { orderId: number; leg: Leg; codes: string[]; uploaded: boolean };
type Saved = { steps: Record<string, StepState>; outbox: OutItem[]; proofs: Proof[] };

const KEY = 'landria-tasks-v1';
const EMPTY_STEP: StepState = { codes: [], scanned: false, photo: null };
const keyOf = (orderId: number, leg: Leg) => `${orderId}:${leg}`;

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<Saved>;
      return { steps: v.steps ?? {}, outbox: v.outbox ?? [], proofs: v.proofs ?? [] };
    }
  } catch {}
  return { steps: {}, outbox: [], proofs: [] };
}

type Ctx = {
  online: boolean;
  stepOf: (orderId: number, leg: Leg) => StepState;
  saveScan: (orderId: number, leg: Leg, codes: string[]) => void;
  savePhoto: (orderId: number, leg: Leg, photo: Photo) => void;
  finish: (orderId: number, leg: Leg) => void;
  isPending: (orderId: number) => boolean;
  pendingCount: number;
};
const TasksContext = createContext<Ctx | null>(null);

export function TasksProvider({ children }: { children: ReactNode }) {
  const { upsert, refresh } = useOrders();
  const [data, setData] = useState<Saved>(load);
  const [online, setOnline] = useState(true);
  const ref = useRef(data);
  ref.current = data;
  const flushing = useRef(false);

  // نحفظ على الجوال مع كل تغيير
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
  }, [data]);

  // حالة الشبكة
  useEffect(() => {
    const apply = (s: Network.NetworkState) => setOnline(s.isConnected !== false && s.isInternetReachable !== false);
    Network.getNetworkStateAsync().then(apply).catch(() => {});
    const sub = Network.addNetworkStateListener(apply);
    return () => sub.remove();
  }, []);

  // يرسل اللي بالطابور بالترتيب. لو الشبكة طاحت يوقف ويحاول بعدين
  const flush = useCallback(async () => {
    if (flushing.current || !ref.current.outbox.length) return;
    flushing.current = true;
    try {
      for (const item of [...ref.current.outbox]) {
        try {
          const r = await finishLeg(item.leg, item.orderId);
          if (r?.id) upsert(r);
        } catch (e) {
          if (isNetworkError(e)) break;   // نعيد المحاولة لما ترجع الشبكة
          // رفض من القاعدة: غالبًا الخطوة انحسبت من قبل (BAD_STATE)، أو الطلب تغيّر
          if (!/BAD_STATE/.test(String((e as Error)?.message))) notify(t('sendFail'), `#${item.orderId} — ${errText(e)}`);
          refresh();
        }
        setData(d => ({ ...d, outbox: d.outbox.filter(x => x.id !== item.id) }));
        ref.current = { ...ref.current, outbox: ref.current.outbox.filter(x => x.id !== item.id) };
      }
    } finally {
      flushing.current = false;
    }
  }, [upsert, refresh]);

  // نحاول نرسل: لما ترجع الشبكة، لما يرجع التطبيق للواجهة، وكل 20 ثانية
  useEffect(() => { if (online) flush(); }, [online, flush]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') flush(); });
    const timer = setInterval(() => flush(), 20_000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [flush]);

  const stepOf = useCallback((orderId: number, leg: Leg) => data.steps[keyOf(orderId, leg)] ?? EMPTY_STEP, [data.steps]);

  const saveScan = useCallback((orderId: number, leg: Leg, codes: string[]) => {
    const k = keyOf(orderId, leg);
    setData(d => ({ ...d, steps: { ...d.steps, [k]: { ...(d.steps[k] ?? EMPTY_STEP), codes, scanned: true } } }));
  }, []);

  const savePhoto = useCallback((orderId: number, leg: Leg, photo: Photo) => {
    const k = keyOf(orderId, leg);
    setData(d => ({ ...d, steps: { ...d.steps, [k]: { ...(d.steps[k] ?? EMPTY_STEP), photo } } }));
  }, []);

  const finish = useCallback((orderId: number, leg: Leg) => {
    const k = keyOf(orderId, leg);
    const step = ref.current.steps[k];
    const item: OutItem = { id: `${k}:${Date.now()}`, orderId, leg, at: new Date().toISOString() };
    const next: Saved = {
      steps: Object.fromEntries(Object.entries(ref.current.steps).filter(([key]) => key !== k)),
      outbox: [...ref.current.outbox, item],
      proofs: step?.photo ? [...ref.current.proofs, { ...step.photo, orderId, leg, codes: step.codes, uploaded: false }] : ref.current.proofs,
    };
    ref.current = next;
    setData(next);
    flush();
  }, [flush]);

  const value = useMemo<Ctx>(() => ({
    online,
    stepOf,
    saveScan,
    savePhoto,
    finish,
    isPending: (orderId: number) => data.outbox.some(x => x.orderId === orderId),
    pendingCount: data.outbox.length,
  }), [online, stepOf, saveScan, savePhoto, finish, data.outbox]);

  return <TasksContext.Provider value={value}>{children}</TasksContext.Provider>;
}

export function useTasks() {
  const c = useContext(TasksContext);
  if (!c) throw new Error('useTasks outside TasksProvider');
  return c;
}
