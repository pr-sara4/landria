import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSession } from '../lib/session';
import { Branch, PriceItem, createOrder, loadBranches, loadPriceItems } from '../lib/data';
import { errorMessage } from '../lib/supabase';

const blue = '#1162B4';
export default function NewOrderScreen() {
  const { profile } = useSession();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [items, setItems] = useState<PriceItem[]>([]);
  const [branchId, setBranchId] = useState<number | null>(null);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [urgent, setUrgent] = useState(false);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([loadBranches(), loadPriceItems()]).then(([b, p]) => { setBranches(b); setItems(p); setBranchId(b[0]?.id ?? null); })
      .catch(e => setError(errorMessage(e))).finally(() => setLoading(false));
  }, []);
  if (!profile) return <Redirect href="/login" />;
  async function submit() {
    const lines = Object.entries(qty).map(([id, value]) => ({ item_id: Number(id), qty: Number(value) })).filter(x => Number.isInteger(x.qty) && x.qty > 0 && x.qty <= 9999);
    if (!branchId) return setError('اختاروا الفرع.');
    if (!lines.length) return setError('حددوا كمية لنوع واحد على الأقل.');
    if (Object.values(qty).some(v => v && (!/^\d+$/.test(v) || Number(v) > 9999))) return setError('الكمية لازم تكون رقم من 1 إلى 9999.');
    setSaving(true); setError('');
    try { await createOrder(branchId, lines, urgent, notes); router.replace('/orders'); }
    catch (e) { setError(errorMessage(e)); }
    finally { setSaving(false); }
  }
  return <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
    <Text style={{ fontSize: 24, fontWeight: '700', color: '#14263D', textAlign: 'right' }}>طلب غسيل جديد</Text>
    {loading ? <ActivityIndicator color={blue} /> : <>
      <Text style={{ textAlign: 'right', color: '#334155', fontWeight: '600' }}>الفرع</Text>
      {branches.map(b => <Pressable key={b.id} onPress={() => setBranchId(b.id)} style={{ backgroundColor: 'white', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: branchId === b.id ? blue : '#E2E8F0' }}><Text style={{ textAlign: 'right', color: '#14263D', fontWeight: '600' }}>{b.name}</Text><Text style={{ textAlign: 'right', color: '#64748B' }}>{b.address}</Text></Pressable>)}
      <Text style={{ textAlign: 'right', color: '#334155', fontWeight: '600' }}>أنواع القطع والكميات</Text>
      {items.map(item => <View key={item.id} style={{ backgroundColor: 'white', padding: 14, borderRadius: 12, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}><Text style={{ textAlign: 'right', color: '#14263D', fontWeight: '600' }}>{item.name}</Text>{item.price != null && <Text style={{ textAlign: 'right', color: '#64748B' }}>{item.price} ر.س</Text>}</View>
        <TextInput value={qty[item.id] || ''} onChangeText={v => setQty(old => ({ ...old, [item.id]: v.replace(/[^0-9]/g, '') }))} keyboardType="number-pad" placeholder="0" style={{ width: 76, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 10, textAlign: 'center' }} />
      </View>)}
      <View style={{ backgroundColor: 'white', borderRadius: 12, padding: 14, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: '#14263D' }}>طلب مستعجل</Text><Switch value={urgent} onValueChange={setUrgent} /></View>
      <TextInput value={notes} onChangeText={setNotes} multiline placeholder="ملاحظات إضافية (اختياري)" textAlign="right" style={{ backgroundColor: 'white', borderRadius: 12, padding: 14, minHeight: 90, textAlignVertical: 'top' }} />
      {!!error && <Text style={{ color: '#B42318', textAlign: 'right' }}>{error}</Text>}
      <Pressable disabled={saving || !branches.length || !items.length} onPress={submit} style={{ backgroundColor: blue, borderRadius: 12, padding: 15, alignItems: 'center', opacity: saving ? 0.6 : 1 }}>{saving ? <ActivityIndicator color="white" /> : <Text style={{ color: 'white', fontWeight: '700' }}>إرسال الطلب</Text>}</Pressable>
    </>}
  </ScrollView>;
}
