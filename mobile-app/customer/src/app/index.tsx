import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useSession } from '../lib/session';
import { CustomerOrder, loadOrders, orderStatus } from '../lib/data';
import { errorMessage } from '../lib/supabase';

const blue = '#1162B4';
export default function HomeScreen() {
  const { profile, ready, signOut } = useSession();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    setBusy(true); setError('');
    try { setOrders(await loadOrders()); } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }, []);
  useFocusEffect(useCallback(() => { if (profile) refresh(); }, [profile?.id, refresh]));
  if (!ready) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={blue} /></View>;
  if (!profile) return <Redirect href="/login" />;
  const active = orders.filter(o => !o.delivered_at && !o.cancelled_at);
  return <ScrollView style={{ flex: 1, backgroundColor: '#F5F7FA' }}
    contentContainerStyle={{ padding: 20, gap: 18 }}
    refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={blue} />}>
    <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={{ color: '#64748B', fontSize: 13 }}>أهلًا وسهلًا</Text>
        <Text style={{ color: '#14263D', fontSize: 22, fontWeight: '700' }}>{profile.name}</Text>
      </View>
      <Pressable onPress={signOut} style={{ padding: 10 }}><Text style={{ color: blue }}>تسجيل خروج</Text></Pressable>
    </View>
    <View style={{ backgroundColor: blue, borderRadius: 22, padding: 22, gap: 12 }}>
      <Text style={{ color: '#DCEBFA', fontSize: 14 }}>لاندريا · غسيلك من بيتك</Text>
      <Text style={{ color: 'white', fontSize: 26, fontWeight: '700', textAlign: 'right' }}>ملابسك علينا، ووقتك لك</Text>
      <Text style={{ color: '#E6F1FF', lineHeight: 24, textAlign: 'right' }}>اطلب استلام ملابسك من المنزل، وتابع الغسيل لين يرجع لك نظيف.</Text>
      <Pressable onPress={() => router.push('/new-order')} style={{ backgroundColor: 'white', borderRadius: 12, padding: 15, alignItems: 'center' }}>
        <Text style={{ color: blue, fontWeight: '700' }}>اطلب غسيلك الآن</Text>
      </Pressable>
    </View>
    <View style={{ flexDirection: 'row-reverse', gap: 12 }}>
      <View style={{ flex: 1, backgroundColor: 'white', padding: 18, borderRadius: 16, gap: 5 }}>
        <Text style={{ color: '#64748B', textAlign: 'right' }}>طلبات نشطة</Text>
        <Text style={{ color: '#14263D', fontSize: 30, fontWeight: '700', textAlign: 'right' }}>{active.length}</Text>
      </View>
      <View style={{ flex: 1, backgroundColor: 'white', padding: 18, borderRadius: 16, gap: 5 }}>
        <Text style={{ color: '#64748B', textAlign: 'right' }}>كل الطلبات</Text>
        <Text style={{ color: '#14263D', fontSize: 30, fontWeight: '700', textAlign: 'right' }}>{orders.length}</Text>
      </View>
    </View>
    <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ fontSize: 18, fontWeight: '700', color: '#14263D' }}>طلباتك الأخيرة</Text>
      <Pressable onPress={() => router.push('/orders')}><Text style={{ color: blue }}>عرض الكل</Text></Pressable>
    </View>
    {busy && !orders.length ? <ActivityIndicator color={blue} /> : orders.slice(0, 3).map(o =>
      <Pressable key={o.id} onPress={() => router.push('/orders')} style={{ backgroundColor: 'white', borderRadius: 14, padding: 16, gap: 7 }}>
        <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between' }}>
          <Text style={{ fontWeight: '700', color: '#14263D' }}>طلب #{o.id}</Text>
          <Text style={{ color: blue }}>{orderStatus(o)}</Text>
        </View>
        <Text style={{ color: '#64748B', textAlign: 'right' }}>{o.items} قطعة · {o.address || 'عنوان الاستلام'}</Text>
      </Pressable>
    )}
    {!busy && !orders.length && <Text style={{ textAlign: 'center', color: '#64748B' }}>ما عندك طلبات حتى الآن. ابدأ بأول طلب لك.</Text>}
    {!!error && <Text style={{ color: '#B42318', textAlign: 'right' }}>{error}</Text>}
    <Pressable onPress={() => router.push('/orders')} style={{ padding: 12, alignItems: 'center' }}><Text style={{ color: blue }}>سجل الطلبات</Text></Pressable>
  </ScrollView>;
}
