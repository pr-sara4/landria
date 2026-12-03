// حقول الكتابة: حقل بإطار يتلوّن وقت الكتابة، وحقل كلمة مرور فيه عين على اليمين
import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, ROW, inputAlign } from './ui';
import { t } from '@/lib/i18n';
import { colors, fonts } from '@/lib/theme';

type InputRef = Ref<ComponentRef<typeof TextInput>>;

export function Field({ side, ref, invalid, ...p }: TextInputProps & { side?: ReactNode; ref?: InputRef; invalid?: boolean }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={[s.field, focus && s.fieldOn, invalid && s.fieldBad]}>
      {side}
      <TextInput
        ref={ref} {...p} style={s.input} placeholderTextColor={colors.ink3}
        onFocus={e => { setFocus(true); p.onFocus?.(e); }} onBlur={e => { setFocus(false); p.onBlur?.(e); }} />
    </View>
  );
}

// كلمة مرور: مخفية، والعين تظهرها
export function PasswordField(p: Omit<TextInputProps, 'secureTextEntry'> & { ref?: InputRef; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <Field
      {...p} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} placeholder={p.placeholder ?? '••••••••'}
      side={
        <Pressable onPress={() => setShow(v => !v)} hitSlop={10} style={s.eye}
          accessibilityRole="button" accessibilityLabel={show ? t('hidePassword') : t('showPassword')}>
          <Icon name={show ? 'eyeOff' : 'eye'} size={22} color={colors.ink3} />
        </Pressable>
      } />
  );
}

const s = StyleSheet.create({
  field: {
    flexDirection: ROW, alignItems: 'center', height: 52, borderWidth: 1.5, borderColor: colors.line,
    borderRadius: 12, backgroundColor: '#fff', paddingHorizontal: 14, gap: 10,
  },
  fieldOn: { borderColor: colors.blue },
  fieldBad: { borderColor: colors.red },
  // اسم المستخدم وكلمة المرور إنجليزي، فتنكتب من اليسار
  input: {
    flex: 1, height: '100%', fontSize: 16, fontFamily: fonts.latin, color: colors.night,
    textAlign: inputAlign('left'), writingDirection: 'ltr', paddingVertical: 0,
  },
  eye: { height: '100%', justifyContent: 'center' },
});
