// عناصر الواجهة المشتركة بخط وألوان الهوية
import type { ReactNode } from 'react';
import {
  ActivityIndicator, I18nManager, Platform, Pressable, StyleSheet, Text, View,
  type StyleProp, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { IS_RTL } from '@/lib/i18n';
import { colors, fonts, radius } from '@/lib/theme';

/** سهم «ادخل» في القوائم: يأشر لجهة نهاية القراءة */
export const CHEVRON = IS_RTL ? 'chevronL' : 'chevronR';

// ── الاتجاه ───────────────────────────────────────────────────────────
// اتجاه الواجهة من لغة التطبيق (عربي/أردو من اليمين، إنجليزي من اليسار).
// والجوال نفسه ممكن يكون RTL أو لا (حسب لغته وExpo Go)، وإذا كان RTL يقلب «row»
// ومحاذاة النص left/right لحاله. فنحسب الفرق وقت التشغيل، والنتيجة على الشاشة صحيحة دائمًا.
const NATIVE_RTL = I18nManager.isRTL;
export const RTL = IS_RTL;
type Side = 'left' | 'right';
const flip = (side: Side): Side => (side === 'left' ? 'right' : 'left');
/** جهة بداية القراءة على الشاشة */
export const START: Side = RTL ? 'right' : 'left';

/** صف يبدأ من جهة بداية القراءة: أول عنصر يمين في العربي ويسار في الإنجليزي */
export const ROW: ViewStyle['flexDirection'] = RTL === NATIVE_RTL ? 'row' : 'row-reverse';
/** محاذاة نص على جهة ثابتة في الشاشة */
export const align = (side: Side): Side => (NATIVE_RTL ? flip(side) : side);
/** محاذاة حقل كتابة: أندرويد ما يقلب حقول الكتابة، الآيفون يقلبها */
export const inputAlign = (side: Side): Side => (NATIVE_RTL && Platform.OS === 'ios' ? flip(side) : side);
/** حد على جهة بداية القراءة (شريط العاجل) */
export const startEdge = (width: number, color: string): ViewStyle =>
  (START === 'right') === NATIVE_RTL ? { borderStartWidth: width, borderStartColor: color } : { borderEndWidth: width, borderEndColor: color };

export const textStart: TextStyle = { textAlign: align(START), writingDirection: RTL ? 'rtl' : 'ltr' };

// ── الأيقونات (SF Symbols في الآيفون، Material في أندرويد) ─────────────
const ICONS = {
  eye: ['eye', 'visibility'],
  eyeOff: ['eye.slash', 'visibility_off'],
  camera: ['camera.fill', 'photo_camera'],
  torchOn: ['flashlight.on.fill', 'flashlight_on'],
  torchOff: ['flashlight.off.fill', 'flashlight_off'],
  qr: ['qrcode.viewfinder', 'qr_code_scanner'],
  phone: ['phone.fill', 'call'],
  pin: ['mappin.and.ellipse', 'location_on'],
  close: ['xmark', 'close'],
  settings: ['gearshape.fill', 'settings'],
  keyboard: ['keyboard', 'keyboard'],
  person: ['person', 'person'],
  lock: ['lock.fill', 'lock'],
  logout: ['rectangle.portrait.and.arrow.right', 'logout'],
  chevronL: ['chevron.left', 'chevron_left'],
  chevronR: ['chevron.right', 'chevron_right'],
  laundry: ['washer.fill', 'local_laundry_service'],
  arrowDown: ['arrow.down', 'arrow_downward'],
  arrowUp: ['arrow.up', 'arrow_upward'],
  bag: ['bag.fill', 'shopping_bag'],
  globe: ['globe', 'language'],
  clock: ['clock', 'schedule'],
  check: ['checkmark', 'check'],
  info: ['info.circle.fill', 'info'],
  scan: ['viewfinder', 'crop_free'],
} as const satisfies Record<string, readonly [SFSymbol, AndroidSymbol]>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, color = colors.night, style }: { name: IconName; size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const [ios, android] = ICONS[name];
  return <SymbolView name={{ ios, android, web: android }} size={size} tintColor={color} style={[{ width: size, height: size }, style]} />;
}

// ── النصوص ───────────────────────────────────────────────────────────
export function T({ style, weight = 'regular', ...p }: TextProps & { weight?: keyof typeof fonts }) {
  return <Text {...p} style={[s.text, { fontFamily: fonts[weight] }, style]} />;
}

// أرقام وإنجليزي بخط Poppins
export function Num({ style, ...p }: TextProps) {
  return <Text {...p} style={[s.num, style]} />;
}

// ── الأزرار ──────────────────────────────────────────────────────────
type BtnKind = 'primary' | 'light' | 'danger' | 'success' | 'dark';
export function Button({ title, onPress, kind = 'primary', busy, disabled, icon, style }: {
  title: string; onPress: () => void; kind?: BtnKind; busy?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
}) {
  const k = BTN[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy }}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.btn, { backgroundColor: k.bg, borderColor: k.border }, (disabled || busy) && { opacity: 0.6 }, pressed && { opacity: 0.85 }, style]}>
      {busy ? <ActivityIndicator color={k.fg} /> : (
        <View style={s.btnRow}>
          {icon ? <Icon name={icon} size={20} color={k.fg} /> : null}
          <T weight="bold" style={[s.btnText, { color: k.fg }]}>{title}</T>
        </View>
      )}
    </Pressable>
  );
}
const BTN: Record<BtnKind, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.blue, fg: '#fff', border: colors.blue },
  light: { bg: colors.surface, fg: colors.blue, border: colors.blueLine },
  danger: { bg: colors.surface, fg: colors.red, border: '#F3C4C0' },
  success: { bg: colors.green, fg: '#fff', border: colors.green },
  dark: { bg: colors.navy, fg: '#fff', border: colors.navy },
};

const TONES = {
  blue: [colors.blueSoft, colors.blue], amber: [colors.amberSoft, colors.amber], green: [colors.greenSoft, colors.green],
  purple: [colors.purpleSoft, colors.purple], gray: ['#EEF0F3', colors.ink2], red: [colors.redSoft, colors.red],
} as const;
export function Badge({ label, tone = 'blue' }: { label: string; tone?: keyof typeof TONES }) {
  const [bg, fg] = TONES[tone];
  return <View style={[s.badge, { backgroundColor: bg }]}><T weight="semibold" style={[s.badgeText, { color: fg }]}>{label}</T></View>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

const s = StyleSheet.create({
  text: { color: colors.night, fontSize: 15, ...textStart },
  num: { fontFamily: fonts.latin, color: colors.night, fontSize: 15 },
  btn: { minHeight: 50, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnRow: { flexDirection: ROW, alignItems: 'center', gap: 8 },
  btnText: { fontSize: 16, textAlign: 'center' },
  badge: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12.5, textAlign: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius, borderWidth: 1, borderColor: colors.line, padding: 14 },
});
