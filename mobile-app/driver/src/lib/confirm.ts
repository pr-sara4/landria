// سؤال تأكيد (نافذة الجوال، وفي المتصفح confirm)
import { Alert, Platform } from 'react-native';
import { t } from './i18n';

export function confirmAsk(title: string, message: string, ok = t('confirm')): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise(resolve => {
    Alert.alert(title, message, [
      { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: ok, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function notify(title: string, message = '') {
  if (Platform.OS === 'web') { window.alert(message ? `${title}\n\n${message}` : title); return; }
  Alert.alert(title, message);
}
