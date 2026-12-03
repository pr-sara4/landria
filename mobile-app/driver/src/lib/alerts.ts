// تنبيه الطلب الجديد: اهتزاز قوي + إشعار بصوت (يطلع حتى لو التطبيق بالخلفية)
// ملاحظة: لو التطبيق مقفول تمامًا يحتاج إشعارات عن بُعد (Push) من الخادم — مو مفعّلة للحين.
import { Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import { t } from './i18n';

const CHANNEL = 'new-orders';
const PATTERN = [0, 700, 250, 700, 250, 1000];

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
  });
}

let ready: Promise<boolean> | null = null;

/** قناة التنبيه (أندرويد) وإذن الإشعارات — مرة وحدة */
export function prepareAlerts(): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(false);
  ready ??= (async () => {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: t('newOrderTitle'),
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: PATTERN,
        enableVibrate: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
    }
    const p = await Notifications.requestPermissionsAsync();
    return p.granted;
  })().catch(() => false);
  return ready;
}

export async function alertNewOrder(place: string) {
  Vibration.vibrate(PATTERN);
  if (!(await prepareAlerts())) return;
  await Notifications.scheduleNotificationAsync({
    content: { title: t('newOrderTitle'), body: t('newOrderBody', { place }), sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  }).catch(() => {});
}
