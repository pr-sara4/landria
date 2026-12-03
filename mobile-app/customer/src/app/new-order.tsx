import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import { Redirect, router } from 'expo-router';
import { useSession } from '../lib/session';
import { CustomerAddress, PriceItem, createOrder, loadAddresses, loadPriceItems, saveAddress } from '../lib/data';
import { errorMessage } from '../lib/supabase';

const blue = '#1162B4';
const field = { backgroundColor: 'white', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', textAlign: 'right' as const, color: '#14263D' };
export default function NewOrderScreen() {
  const { profile } = useSession();
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [items, setItems] = useState<PriceItem[]>([]);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [label, setLabel] = useState('المنزل');
  const [address, setAddress] = useState('');
  const [addressNotes, setAddressNotes] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState('');
  const [pickupWindow, setPickupWindow] = useState('any');
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([loadAddresses(), loadPriceItems()]).then(([a, p]) => {
      setAddresses(a); setItems(p);
      if (a[0]) { setAddressId(a[0].id); setAddress(a[0].address); setLabel(a[0].label); setCoords({ lat: a[0].lat, lng: a[0].lng }); }
    }).catch(e => setError(errorMessage(e))).finally(() => setLoading(false));
  }, []);
  if (!profile) return <Redirect href="/login" />;

  async function locate() {
    setLocating(true); setError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('فعّل إذن الموقع عشان نحدد مكان الاستلام.');
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
      setAddressId(null);
    } catch (e) { setError(errorMessage(e)); }
    finally { setLocating(false); }
  }

  async function submit() {
    const lines = Object.entries(qty).map(([id, value]) => ({ item_id: Number(id), qty: Number(value) }))
      .filter(x => Number.isInteger(x.qty) && x.qty > 0 && x.qty <= 9999);
    if (!lines.length) return setError('حدد كمية لقطعة واحدة على الأقل.');
    if (!addressId && (!address.trim() || !coords)) return setError('اكتب عنوانك وحدد موقع الاستلام.');
    if (Object.values(qty).some(v => v && (!/^\d+$/.test(v) || Number(v) > 9999))) return setError('الكمية لازم تكون رقم من 1 إلى 9999.');
    setSaving(true); setError('');
    try {
      let savedId = addressId;
      if (!savedId) {
        const saved = await saveAddress({ label, address, lat: coords!.lat, lng: coords!.lng, notes: addressNotes });
        savedId = saved.id;
      }
      await createOrder(savedId!, lines, notes, pickupWindow);
      router.replace('/orders');
    } catch (e) { setError(errorMessage(e)); }
    finally { setSaving(false); }
  }

  return <ScrollView contentContainerStyle={{ padding: 20, gap: 14, backgroundColor: '#F5F7FA' }}>
    <Text style={{ fontSize: 24, fontWeight: '700', color: '#14263D', textAlign: 'right' }}>طلب غسيل جديد</Text>
    <Text style={{ color: '#64748B', textAlign: 'right' }}>اختر القطع وحدد مكان استلامها من منزلك.</Text>
    {loading ? <ActivityIndicator color={blue} /> : <>
      <Text style={{ color: '#14263D', fontWeight: '700', textAlign: 'right' }}>عنوان الاستلام</Text>
      {addresses.map(a => <Pressable key={a.id} onPress={() => { setAddressId(a.id); setAddress(a.address); setLabel(a.label); setCoords({ lat: a.lat, lng: a.lng }); }}
        style={{ backgroundColor: 'white', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: addressId === a.id ? blue : '#E2E8F0', gap: 5 }}>
        <Text style={{ textAlign: 'right', color: '#14263D', fontWeight: '700' }}>{a.label}</Text>
        <Text style={{ textAlign: 'right', color: '#64748B' }}>{a.address}</Text>
      </Pressable>)}
      <Pressable onPress={() => { setAddressId(null); setAddress(''); setCoords(null); setLabel('المنزل'); }}
        style={{ padding: 10, alignItems: 'center' }}><Text style={{ color: blue }}>+ إضافة عنوان جديد</Text></Pressable>
      {!addressId && <>
        <TextInput value={label} onChangeText={setLabel} placeholder="اسم العنوان مثل المنزل" style={field} />
        <TextInput value={address} onChangeText={setAddress} placeholder="المدينة، الحي، الشارع، رقم المبنى" style={field} />
        <TextInput value={addressNotes} onChangeText={setAddressNotes} placeholder="وصف إضافي للمندوب (اختياري)" style={field} />
        <Pressable onPress={locate} disabled={locating} style={{ backgroundColor: '#E8F1FA', borderRadius: 12, padding: 14, alignItems: 'center' }}>
          {locating ? <ActivityIndicator color={blue} /> : <Text style={{ color: blue, fontWeight: '700' }}>{coords ? 'تم تحديد موقعك ✓ · اضغط للتحديث' : 'تحديد موقعي الحالي'}</Text>}
        </Pressable>
        {!!coords && <Text style={{ color: '#64748B', textAlign: 'right', fontSize: 12 }}>تم تحديد الإحداثيات. تأكد أن العنوان المكتوب يطابق موقعك.</Text>}
      </>}
      <Text style={{ color: '#14263D', fontWeight: '700', textAlign: 'right', marginTop: 8 }}>متى يناسبك استلام الملابس؟</Text>
      <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 }}>
        {[{ value: 'any', label: 'أي وقت' }, { value: 'morning', label: 'الصباح' }, { value: 'noon', label: 'الظهر' }, { value: 'evening', label: 'المساء' }].map(x => <Pressable key={x.value} onPress={() => setPickupWindow(x.value)} style={{ paddingVertical: 11, paddingHorizontal: 16, borderRadius: 12, backgroundColor: pickupWindow === x.value ? '#E8F1FA' : 'white', borderWidth: 1, borderColor: pickupWindow === x.value ? blue : '#E2E8F0' }}><Text style={{ color: pickupWindow === x.value ? blue : '#334155', fontWeight: '600' }}>{x.label}</Text></Pressable>)}
      </View>
      <Text style={{ color: '#14263D', fontWeight: '700', textAlign: 'right', marginTop: 8 }}>وش الملابس اللي تبي تغسلها؟</Text>
      {items.map(item => <View key={item.id} style={{ backgroundColor: 'white', padding: 14, borderRadius: 12, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flex: 1, gap: 4 }}><Text style={{ textAlign: 'right', color: '#14263D', fontWeight: '600' }}>{item.name}</Text>{item.price != null && <Text style={{ textAlign: 'right', color: '#64748B' }}>{item.price} ر.س للقطعة</Text>}</View>
        <TextInput value={qty[item.id] || ''} onChangeText={v => setQty(old => ({ ...old, [item.id]: v.replace(/[^0-9]/g, '') }))} keyboardType="number-pad" placeholder="0" style={{ width: 76, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 10, textAlign: 'center' }} />
      </View>)}
      <TextInput value={notes} onChangeText={setNotes} multiline placeholder="ملاحظات للطلب (اختياري)" textAlign="right" style={[field, { minHeight: 90, textAlignVertical: 'top' }]} />
      {!!error && <Text style={{ color: '#B42318', textAlign: 'right' }}>{error}</Text>}
      <Pressable disabled={saving || !items.length} onPress={submit} style={{ backgroundColor: blue, borderRadius: 12, padding: 16, alignItems: 'center', opacity: saving ? 0.6 : 1 }}>
        {saving ? <ActivityIndicator color="white" /> : <Text style={{ color: 'white', fontWeight: '700' }}>تأكيد طلب الاستلام</Text>}
      </Pressable>
    </>}
  </ScrollView>;
}
