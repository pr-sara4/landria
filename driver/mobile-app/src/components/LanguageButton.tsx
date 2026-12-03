// زر اللغة (EN فوق) ونافذة اختيار اللغة: العربية، English، اردو
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, ROW, T } from './ui';
import { LANG, LANGS, setLang, t } from '@/lib/i18n';
import { colors } from '@/lib/theme';

// العربي والأردو يشوفون «EN»، والإنجليزي يشوف «ع»
const SHORT = LANG === 'en' ? 'ع' : 'EN';

export function LanguageButton({ light }: { light?: boolean }) {
  const [open, setOpen] = useState(false);
  const fg = light ? '#fff' : colors.blue;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('language')}
        style={({ pressed }) => [s.btn, light ? s.btnLight : s.btnDark, pressed && { opacity: 0.7 }]}>
        <Icon name="globe" size={16} color={fg} />
        <T weight="bold" style={[s.btnText, { color: fg }]}>{SHORT}</T>
      </Pressable>
      <LanguageSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function LanguageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={t('close')} />
      <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <T weight="bold" style={s.title}>{t('chooseLanguage')}</T>
        {LANGS.map(l => {
          const on = l.key === LANG;
          return (
            <Pressable key={l.key} onPress={() => { onClose(); setLang(l.key); }} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={({ pressed }) => [s.row, on && s.rowOn, pressed && { opacity: 0.8 }]}>
              <T weight={on ? 'bold' : 'medium'} style={[s.rowText, on && { color: colors.blue }]}>{l.label}</T>
              {on ? <Icon name="check" size={20} color={colors.blue} /> : null}
            </Pressable>
          );
        })}
        <Pressable onPress={onClose} style={s.cancel} accessibilityRole="button">
          <T weight="semibold" style={{ color: colors.ink2, textAlign: 'center' }}>{t('cancel')}</T>
        </Pressable>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  btn: { flexDirection: ROW, alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 11, borderRadius: 10 },
  btnLight: { backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  btnDark: { backgroundColor: colors.blueSoft },
  btnText: { fontSize: 13, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 18, gap: 8 },
  title: { fontSize: 17, marginBottom: 4 },
  row: { flexDirection: ROW, alignItems: 'center', justifyContent: 'space-between', minHeight: 54, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.line },
  rowOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  rowText: { fontSize: 16, flex: 1 },
  cancel: { minHeight: 48, justifyContent: 'center', marginTop: 4 },
});
