// فتح المكان في خرائط قوقل مباشرة (بدون سؤال عن تطبيق ثاني)، والاتصال
import { Linking, Platform } from 'react-native';
import type { Place } from './orders';

export async function openMaps(p: Place) {
  const has = p.lat != null && p.lng != null;
  const dest = has ? `${p.lat},${p.lng}` : encodeURIComponent(p.query);
  // أندرويد: google.navigation يفتح قوقل ماب على الملاحة مباشرة. آيفون: تطبيق قوقل ماب لو موجود
  const app = Platform.OS === 'android' ? `google.navigation:q=${dest}&mode=d`
    : Platform.OS === 'ios' ? `comgooglemaps://?daddr=${dest}&directionsmode=driving`
    : null;
  if (app) {
    try { await Linking.openURL(app); return; } catch {}
  }
  await Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`);
}

export function callPhone(phone: string) {
  return Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`);
}
