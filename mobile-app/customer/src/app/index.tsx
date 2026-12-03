import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSession } from '../lib/session';
import { CustomerOrder, loadOrders, orderStatus } from '../lib/data';
import { errorMessage } from '../lib/supabase';

const blue = '#1162B4';
const styles = { page: { flex: 1, backgroundColor: '#F5F7FA' }, pad: { padding: 20, gap: 16 } } as const;
export default function HomeScreen() {
  const { profile, ready, signOut } = useSession();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function refresh() {
    setBusy(true); setError('');
    try { setOrders(await loadOrders()); } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (profile) refresh(); }, [profile?.id]);
  if (!ready) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={blue} /></View>;
  if (!profile) return <Redirect href="/login" />;
  const active = orders.filter(o => !o.delivered_at && !o.cancelled_at);
  const latest = orders.slice(0, 4);
  return <ScrollView style={styles.page} contentContainerStyle={styles.pad}>
    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
      <View><Text style={{ color: '#64748B', fontSize: 13 }}>مرحبًا</Text><Text style={{ color: '#14263D', fontSize: 22, fontWeight: '700' }}>{profile.name}</Text></View>
      <Pressable onPress={signOut} style={{ padding: 10 }}><Text style={{ color: blue }}>خروج</Text></Pressable>
    </View>
    <View style={{ backgroundColor: blue, borderRadius: 22, padding: 22, gap: 12 }}>
      <Text style={{ color: 'white', fontSize: 15 }}>إدارة طلبات الغسيل</Text>
      <Text style={{ color: 'white', fontSize: 25, fontWeight: '700' }}>غسيل منشأتكم، صار أسهل</Text>
      <Text style={{ color: '#E6F1FF', lineHeight: 24 }}>أنشئوا طلب جديد وتابعوا حالة الاستلام والغسيل والتوصيل من مكان واحد.</Text>
      <Pressable onPress={() => router.push('/new-order')} style={{ backgroundColor: 'white', borderRadius: 12, padding: 14, alignItems: 'center' }}><Text style={{ color: blue, fontWeight: '700' }}>+ طلب جديد</Text></Pressable>
    </View>
    <View style={{ flexDirection: 'row-reverse', gap: 12 }}>
      <View style={{ flex: 1, backgroundColor: 'white', padding: 18, borderRadius: 16 }}><Text style={{ color: '#64748B' }}>الطلبات النشطة</Text><Text style={{ color: '#14263D', fontSize: 30, fontWeight: '700' }}>{active.length}</Text></View>
      <View style={{ flex: 1, backgroundColor: 'white', padding: 18, borderRadius: 16 }}><Text style={{ color: '#64748B' }}>إجمالي الطلبات</Text><Text style={{ color: '#14263D', fontSize: 30, fontWeight: '700' }}>{orders.length}</Text></View>
    </View>
    <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontSize: 18, fontWeight: '700', color: '#14263D' }}>آخر الطلبات</Text><Pressable onPress={() => router.push('/orders')}><Text style={{ color: blue }}>عرض الكل</Text></Pressable></View>
    {busy ? <ActivityIndicator color={blue} /> : latest.map(o => <Pressable key={o.id} onPress={() => router.push('/orders')} style={{ backgroundColor: 'white', borderRadius: 14, padding: 16, gap: 6 }}>
      <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between' }}><Text style={{ fontWeight: '700', color: '#14263D' }}>طلب #{o.id}</Text><Text style={{ color: blue }}>{orderStatus(o)}</Text></View>
      <Text style={{ color: '#64748B' }}>{o.branch_name || 'فرع المنشأة'} · {o.items} قطعة</Text>
    </Pressable>)}
    {!!error && <Text style={{ color: '#B42318', textAlign: 'right' }}>{error}</Text>}
    <Pressable onPress={refresh} style={{ padding: 12, alignItems: 'center' }}><Text style={{ color: blue }}>تحديث البيانات</Text></Pressable>
  </ScrollView>;
}
