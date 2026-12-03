// تغيير كلمة المرور: الحالية، الجديدة، وتأكيدها
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { PasswordField } from '@/components/Field';
import { Button, T } from '@/components/ui';
import { notify } from '@/lib/confirm';
import { t } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

const MIN = 8;

export default function ChangePassword() {
  const { changePassword } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const nextRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);

  const short = next.length > 0 && next.length < MIN;
  const mismatch = confirm.length > 0 && confirm !== next;

  async function save() {
    if (!current || !next || !confirm) { setErr(t('fillAll')); return; }
    if (next.length < MIN) { setErr(t('passwordShort', { n: MIN })); return; }
    if (next !== confirm) { setErr(t('passwordMismatch')); return; }
    setErr('');
    setBusy(true);
    const msg = await changePassword(current, next);
    setBusy(false);
    if (msg) { setErr(msg); return; }
    notify(t('passwordChanged'), t('passwordChangedBody'));
    router.back();
  }

  return (
    <SafeAreaView edges={['bottom']} style={s.page}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.card}>
            <T weight="medium" style={[s.label, { marginTop: 0 }]}>{t('currentPassword')}</T>
            <PasswordField
              value={current} onChangeText={setCurrent} autoComplete="current-password" textContentType="password"
              returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => nextRef.current?.focus()} accessibilityLabel={t('currentPassword')} />

            <T weight="medium" style={s.label}>{t('newPassword')}</T>
            <PasswordField
              ref={nextRef} value={next} onChangeText={setNext} invalid={short} autoComplete="new-password" textContentType="newPassword"
              returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => confirmRef.current?.focus()} accessibilityLabel={t('newPassword')} />
            <T style={[s.help, short && { color: colors.red }]}>{t('passwordRule', { n: MIN })}</T>

            <T weight="medium" style={s.label}>{t('confirmPassword')}</T>
            <PasswordField
              ref={confirmRef} value={confirm} onChangeText={setConfirm} invalid={mismatch} autoComplete="new-password" textContentType="newPassword"
              returnKeyType="done" onSubmitEditing={save} accessibilityLabel={t('confirmPassword')} />
            {mismatch ? <T style={[s.help, { color: colors.red }]}>{t('passwordMismatch')}</T> : null}

            {err ? <View style={s.errBox}><T style={s.err} accessibilityLiveRegion="polite">{err}</T></View> : null}
            <Button title={t('savePassword')} onPress={save} busy={busy} style={{ marginTop: 22 }} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 16, paddingBottom: 32 },
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 18 },
  label: { color: colors.ink2, fontSize: 14, marginTop: 14, marginBottom: 6 },
  help: { color: colors.ink3, fontSize: 12.5, marginTop: 6 },
  errBox: { backgroundColor: colors.redSoft, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginTop: 16 },
  err: { color: colors.red, fontSize: 13.5 },
});
