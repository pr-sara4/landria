import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, Redirect, router } from 'expo-router';
import { useSession } from '../lib/session';
import { CustomerOrder, loadOrders, orderStatus, cancelOrder } from '../lib/data';
import { errorMessage } from '../lib/supabase';

const blue = '#1162B4';
const PICKUP_LABELS: Record<string, string> = { morning: 'الصباح', noon: 'الظهر', evening: 'المساء', after_close: 'بعد الإغلاق' };
export default function OrdersScreen() {
  const { profile } = useSession();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { setOrders(await loadOrders()); } catch (e) { setError(errorMessage(e)); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { if (profile) refresh(); }, [profile?.id, refresh]));
  if (!profile) return <Redirect href="/login" />;
  async function onCancel(id: number) {
    try { await cancelOrder(id); await refresh(); } catch (e) { setError(errorMessage(e)); }
  }
  return <ScrollView contentContainerStyle={{ padding: 20, gap: 14, backgroundColor: '#F5F7FA', flexGrow: 1 }}>
    <Text style={{ fontSize: 24, fontWeight: '700', color: '#14263D', textAlign: 'right' }}>طلباتي</Text>
    {loading ? <ActivityIndicator color={blue} /> : orders.map(o => <View key={o.id} style={{ backgroundColor: 'white', borderRadius: 16, padding: 16, gap: 9 }}>
      <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '700', color: '#14263D' }}>طلب #{o.id}</Text>
        <Text style={{ color: blue }}>{orderStatus(o)}</Text>
      </View>
      <Text style={{ color: '#64748B', textAlign: 'right' }}>{o.items} قطعة · {o.address || 'عنوان الاستلام'}{o.pickup_window && o.pickup_window !== 'any' ? ` · ${PICKUP_LABELS[o.pickup_window] || ''}` : ''}</Text>
      {o.lines?.map((line, i) => <Text key={i} style={{ color: '#334155', textAlign: 'right' }}>{line.name} × {line.qty}</Text>)}
      {o.amount != null && <Text style={{ color: '#14263D', textAlign: 'right', fontWeight: '700' }}>الإجمالي: {o.amount} ر.س</Text>}
      {!!o.notes && <Text style={{ color: '#64748B', textAlign: 'right' }}>{o.notes}</Text>}
      {!o.cancelled_at && !o.delivered_at && o.stage == null && !o.pickup_accepted_at && <Pressable onPress={() => onCancel(o.id)} style={{ borderWidth: 1, borderColor: '#F2B8B5', padding: 10, borderRadius: 10, alignItems: 'center' }}><Text style={{ color: '#B42318' }}>إلغاء الطلب</Text></Pressable>}
    </View>)}
    {!loading && !orders.length && <Text style={{ textAlign: 'center', color: '#64748B', marginTop: 30 }}>ما عندك طلبات حتى الآن.</Text>}
    {!!error && <Text style={{ color: '#B42318', textAlign: 'right' }}>{error}</Text>}
    <Pressable onPress={() => router.replace('/')} style={{ padding: 12, alignItems: 'center' }}><Text style={{ color: blue }}>العودة للرئيسية</Text></Pressable>
  </ScrollView>;
}
