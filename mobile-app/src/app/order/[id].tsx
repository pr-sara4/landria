// تفاصيل الطلب: بطاقة المهمة وخطواتها، والغسيل، وملاحظة الطلب، والمواعيد
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { TaskCard } from '@/components/TaskCard';
import { Button, Card, Num, ROW, T } from '@/components/ui';
import { confirmAsk, notify } from '@/lib/confirm';
import { t, type StrKey } from '@/lib/i18n';
import { acceptOrder, driverStatus, fmtTime, piecesOf, releaseOrder } from '@/lib/orders';
import { useOrders } from '@/lib/orders-store';
import { useSession } from '@/lib/session';
import { errText } from '@/lib/supabase';
import { useTasks } from '@/lib/tasks-store';
import { colors } from '@/lib/theme';

export default function OrderDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const { orders, laundry, upsert, refresh } = useOrders();
  const { isPending } = useTasks();
  const order = orders.find(o => o.id === Number(id));
  const [busy, setBusy] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (!order || !profile) {
    return (
      <View style={s.center}>
        <T weight="bold" style={{ fontSize: 16, textAlign: 'center' }}>{t('orderGone')}</T>
        <T style={{ color: colors.ink3, textAlign: 'center', marginTop: 6 }}>{t('orderGoneHint')}</T>
        <Button title={t('backToOrders')} kind="light" onPress={() => router.back()} style={{ marginTop: 16, alignSelf: 'stretch' }} />
      </View>
    );
  }
  const st = driverStatus(order, profile.id);
  const pieces = piecesOf(order);
  const isNew = st === 'pickup_available' || st === 'return_available';
  const canRelease = (st === 'go_pickup' || st === 'return_assigned') && !isPending(order.id);

  async function accept() {
    setBusy('accept');
    try {
      const r = await acceptOrder(order!.id);
      if (r?.id) upsert(r);
    } catch (e) {
      notify(t('acceptFail'), errText(e));
      refresh();
    } finally { setBusy(''); }
  }

  async function release() {
    if (!(await confirmAsk(t('releaseQ'), t('releaseBody'), t('release')))) return;
    setBusy('release');
    try {
      const r = await releaseOrder(order!.id);
      if (r?.id) upsert(r);
    } catch (e) {
      notify(t('actionFail'), errText(e));
      refresh();
    } finally { setBusy(''); }
  }

  const times: [StrKey, string | null][] = [
    ['t_requested', order.requested_at],
    ['t_pickupAccepted', order.pickup_accepted_at],
    ['t_collected', order.collected_at],
    ['t_returnAccepted', order.return_accepted_at],
    ['t_delivered', order.delivered_at],
  ];

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: t('orderTitle', { id: order.id }) }} />
      <ScrollView contentContainerStyle={s.page}>
        <TaskCard order={order} status={st} laundry={laundry} now={now}
          onAccept={isNew ? accept : undefined} accepting={busy === 'accept'} />

        {Array.isArray(order.lines) && order.lines.length ? (
          <Card>
            <T weight="bold" style={s.cardTitle}>{t('items')}</T>
            {order.lines.map((l, i) => (
              <View key={i} style={s.line}>
                <T style={{ flex: 1 }}>{l.name}</T>
                <Num>{l.qty}</Num>
              </View>
            ))}
            <View style={[s.line, s.total]}>
              <T weight="bold" style={{ flex: 1 }}>{t('totalPieces')}</T>
              <Num style={{ color: colors.blue }}>{pieces}</Num>
            </View>
          </Card>
        ) : null}

        {order.notes ? (
          <Card>
            <T weight="bold" style={s.cardTitle}>{t('orderNote')}</T>
            <T style={{ color: colors.ink2 }}>{order.notes}</T>
          </Card>
        ) : null}

        <Card>
          <T weight="bold" style={s.cardTitle}>{t('timeline')}</T>
          {times.filter(([, v]) => v).map(([k, v]) => (
            <View key={k} style={s.line}>
              <T style={{ flex: 1, color: colors.ink2 }}>{t(k)}</T>
              <T>{fmtTime(v)}</T>
            </View>
          ))}
        </Card>

        {canRelease ? <Button title={t('release')} kind="danger" busy={busy === 'release'} onPress={release} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 12, paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg },
  cardTitle: { fontSize: 15, marginBottom: 6 },
  line: { flexDirection: ROW, alignItems: 'center', gap: 10, paddingVertical: 5 },
  total: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 4, paddingTop: 8 },
});
