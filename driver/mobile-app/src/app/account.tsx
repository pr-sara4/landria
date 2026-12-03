// حسابي: بيانات المندوب، تغيير كلمة المرور، وتسجيل الخروج
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { CHEVRON, Icon, Num, ROW, T, type IconName } from '@/components/ui';
import { confirmAsk } from '@/lib/confirm';
import { t } from '@/lib/i18n';
import { laundryTitle } from '@/lib/orders';
import { useOrders } from '@/lib/orders-store';
import { useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

export default function Account() {
  const { profile, signOut } = useSession();
  const { laundry } = useOrders();
  if (!profile) return null;

  const initial = profile.name.trim().charAt(0) || '؟';
  const lau = laundryTitle(laundry);

  async function logout() {
    if (await confirmAsk(t('logoutQ'), t('logoutBody'), t('logout'))) signOut();
  }

  return (
    <SafeAreaView edges={['bottom']} style={s.page}>
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.hero}>
          <View style={s.avatar}><T weight="bold" style={s.avatarText}>{initial}</T></View>
          <T weight="bold" style={s.name}>{profile.name}</T>
          <T style={s.role}>{t('roleDriver')} · {lau}</T>
        </View>

        <T weight="semibold" style={s.section}>{t('myInfo')}</T>
        <View style={s.group}>
          <Row icon="laundry" label={t('laundry')} value={lau} />
          {profile.phone ? <Row icon="phone" label={t('phone')} value={<Num style={s.value}>{profile.phone}</Num>} /> : null}
        </View>
        <T style={s.note}>{t('editInfoNote')}</T>

        <T weight="semibold" style={s.section}>{t('security')}</T>
        <View style={s.group}>
          <Row icon="lock" label={t('changePassword')} onPress={() => router.push('/change-password')} />
        </View>

        <View style={[s.group, { marginTop: 24 }]}>
          <Row icon="logout" label={t('logout')} danger onPress={logout} />
        </View>

        <T style={s.version}>{t('version', { v: Constants.expoConfig?.version ?? '' })}</T>
      </ScrollView>
    </SafeAreaView>
  );
}

// سطر في القائمة: أيقونة يمين، العنوان، والقيمة أو سهم الدخول يسار
function Row({ icon, label, value, onPress, danger }: { icon: IconName; label: string; value?: ReactNode; onPress?: () => void; danger?: boolean }) {
  const tint = danger ? colors.red : colors.blue;
  const body = (
    <>
      <View style={[s.rowIcon, { backgroundColor: danger ? colors.redSoft : colors.blueSoft }]}><Icon name={icon} size={18} color={tint} /></View>
      <T weight="medium" style={[s.rowLabel, danger && { color: colors.red }]}>{label}</T>
      {typeof value === 'string' ? <T style={s.value} numberOfLines={1}>{value}</T> : value}
      {onPress && !danger ? <Icon name={CHEVRON} size={18} color={colors.ink3} /> : null}
    </>
  );
  if (!onPress) return <View style={s.row}>{body}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: '#F5F7FA' }]}>
      {body}
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 16, paddingBottom: 32 },
  hero: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.line, paddingVertical: 22, paddingHorizontal: 16 },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 30, color: colors.blue, textAlign: 'center' },
  name: { fontSize: 19, marginTop: 12, textAlign: 'center' },
  role: { color: colors.ink3, fontSize: 13.5, marginTop: 2, textAlign: 'center' },
  section: { color: colors.ink3, fontSize: 13, marginTop: 22, marginBottom: 8, paddingHorizontal: 4 },
  group: { backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  row: { flexDirection: ROW, alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { flex: 1, fontSize: 15 },
  value: { color: colors.ink2, fontSize: 14, maxWidth: '55%' },
  note: { color: colors.ink3, fontSize: 12.5, marginTop: 8, paddingHorizontal: 4 },
  version: { color: colors.ink3, fontSize: 12, textAlign: 'center', marginTop: 28 },
});
