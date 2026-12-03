import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useSession } from '../lib/session';

export default function LoginScreen() {
  const { profile, ready, signIn } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!ready) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color="#1162B4" /></View>;
  if (profile) return <Redirect href="/" />;
  async function submit() {
    setBusy(true); setError('');
    const message = await signIn(username, password);
    setError(message || '');
    setBusy(false);
  }
  return <View style={{ flex: 1, backgroundColor: '#F5F7FA', justifyContent: 'center', padding: 24, gap: 18 }}>
    <View style={{ gap: 8, alignItems: 'flex-end' }}><Text style={{ color: '#1162B4', fontSize: 15, fontWeight: '700' }}>LUNDRIA</Text><Text style={{ color: '#14263D', fontSize: 28, fontWeight: '700' }}>دخول المنشآت</Text><Text style={{ color: '#64748B', textAlign: 'right' }}>سجّلوا الدخول بحساب المنشأة لمتابعة طلبات الغسيل.</Text></View>
    <View style={{ backgroundColor: 'white', borderRadius: 18, padding: 18, gap: 12 }}>
      <Text style={{ color: '#334155', textAlign: 'right' }}>اسم المستخدم</Text>
      <TextInput value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} textAlign="right" placeholder="اسم المستخدم" style={{ borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 14, color: '#14263D' }} />
      <Text style={{ color: '#334155', textAlign: 'right' }}>كلمة المرور</Text>
      <TextInput value={password} onChangeText={setPassword} secureTextEntry textAlign="right" placeholder="كلمة المرور" style={{ borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 14, color: '#14263D' }} />
      {!!error && <Text style={{ color: '#B42318', textAlign: 'right' }}>{error}</Text>}
      <Pressable disabled={busy} onPress={submit} style={{ backgroundColor: '#1162B4', borderRadius: 12, padding: 15, alignItems: 'center', opacity: busy ? 0.6 : 1 }}>{busy ? <ActivityIndicator color="white" /> : <Text style={{ color: 'white', fontWeight: '700' }}>تسجيل الدخول</Text>}</Pressable>
    </View>
  </View>;
}
