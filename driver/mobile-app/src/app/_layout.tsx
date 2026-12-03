// الأساس: الخطوط، الجلسة، والتنقل (الدخول ← الطلبات)
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Poppins_600SemiBold, Poppins_700Bold } from '@expo-google-fonts/poppins';
import {
  IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { SessionProvider, useSession } from '@/lib/session';
import { OrdersProvider } from '@/lib/orders-store';
import { t } from '@/lib/i18n';
import { TasksProvider } from '@/lib/tasks-store';
import { colors, fonts } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

function Navigator() {
  const { profile, ready } = useSession();
  useEffect(() => { if (ready) SplashScreen.hideAsync().catch(() => {}); }, [ready]);
  if (!ready) return null;
  const loggedIn = !!profile;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.blue },
        headerTintColor: '#fff',
        headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17 },
        headerTitleAlign: 'center',
        contentStyle: { backgroundColor: colors.bg },
      }}>
      <Stack.Protected guard={!loggedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={loggedIn}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="order/[id]" options={{ title: t('orderDetails') }} />
        <Stack.Screen name="account" options={{ title: t('account') }} />
        <Stack.Screen name="change-password" options={{ title: t('changePassword') }} />
        <Stack.Screen name="photo" options={{ presentation: 'fullScreenModal', headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold,
    Poppins_600SemiBold, Poppins_700Bold,
  });
  if (!loaded && !error) return null;
  return (
    <SessionProvider>
      <OrdersProvider>
        <TasksProvider>
          <StatusBar style="light" />
          <Navigator />
        </TasksProvider>
      </OrdersProvider>
    </SessionProvider>
  );
}
