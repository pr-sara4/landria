// تسجيل دخول المندوب (الحساب تسويه المغسلة من صفحة «المناديب»)
import { useRef, useState, type ComponentRef } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Field, PasswordField } from '@/components/Field';
import { LanguageButton } from '@/components/LanguageButton';
import { Button, T } from '@/components/ui';
import { t } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

export default function Login() {
  const { signIn } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const passRef = useRef<ComponentRef<typeof TextInput>>(null);

  async function submit() {
    if (!username.trim() || !password) { setErr(t('fillLogin')); return; }
    setErr('');
    setBusy(true);
    const msg = await signIn(username, password);
    setBusy(false);
    if (msg) setErr(msg);
  }

  return (
    <SafeAreaView style={s.page}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={s.langRow}><LanguageButton light /></View>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <Image source={require('../../assets/brand/wordmark-white.png')} style={s.logo} resizeMode="contain" accessibilityLabel="لاندريا LUNDRIA" />
          <T weight="medium" style={s.tag}>{t('appTag')}</T>
          <View style={s.card}>
            <T weight="bold" style={s.title}>{t('signIn')}</T>
            <T style={s.subtitle}>{t('signInSub')}</T>

            <T weight="medium" style={s.label}>{t('username')}</T>
            <Field
              value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
              autoComplete="username" textContentType="username" placeholder="driver-ahmed"
              returnKeyType="next" onSubmitEditing={() => passRef.current?.focus()} submitBehavior="submit"
              accessibilityLabel={t('username')} />

            <T weight="medium" style={s.label}>{t('password')}</T>
            <PasswordField
              ref={passRef} value={password} onChangeText={setPassword}
              autoComplete="current-password" textContentType="password"
              onSubmitEditing={submit} returnKeyType="go" accessibilityLabel={t('password')} />

            {err ? <View style={s.errBox}><T style={s.err} accessibilityLiveRegion="polite">{err}</T></View> : null}
            <Button title={t('loginBtn')} onPress={submit} busy={busy} style={{ marginTop: 20 }} />
          </View>
          <T style={s.help}>{t('forgot')}</T>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}


const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.blue },
  langRow: { alignItems: 'flex-end', paddingHorizontal: 16, paddingTop: 8 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  logo: { width: 210, height: 40, alignSelf: 'center' },
  tag: { color: '#D8E9FA', textAlign: 'center', marginTop: 8, marginBottom: 22 },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 20 },
  title: { fontSize: 20 },
  subtitle: { color: colors.ink3, fontSize: 13.5, marginTop: 2, marginBottom: 4 },
  label: { color: colors.ink2, fontSize: 14, marginTop: 14, marginBottom: 6 },
  errBox: { backgroundColor: colors.redSoft, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginTop: 14 },
  err: { color: colors.red, fontSize: 13.5 },
  help: { color: '#D8E9FA', fontSize: 13, textAlign: 'center', marginTop: 18 },
});
