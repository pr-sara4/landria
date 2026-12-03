// الرئيسية: جديدة · قيد التوصيل
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { LanguageButton } from '@/components/LanguageButton';
import { TaskCard } from '@/components/TaskCard';
import { CHEVRON, Icon, Num, ROW, T } from '@/components/ui';
import { notify } from '@/lib/confirm';
import { t, todayDone } from '@/lib/i18n';
import { ACTIVE, AVAILABLE, acceptOrder, byUrgency, doneToday, driverStatus, type DriverStatus, type Order } from '@/lib/orders';
import { useOrders } from '@/lib/orders-store';
import { useSession } from '@/lib/session';
import { errText } from '@/lib/supabase';
import { useTasks } from '@/lib/tasks-store';
import { colors } from '@/lib/theme';

type Tab = 'new' | 'active';
type Item = { o: Order; st: DriverStatus };

export default function Home() {
  const insets = useSafeAreaInsets();
  const { profile } = useSession();
  const { orders, laundry, loading, error, refresh, upsert } = useOrders();
  const { online: net } = useTasks();
  const [tab, setTab] = useState<Tab>('new');
  const [pulling, setPulling] = useState(false);
  const [accepting, setAccepting] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const me = profile?.id ?? '';
  // زر «متصل / غير متصل» مخفي للحين: كل الطلبات الجديدة تطلع للكل
  const available = true;

  // «قبل 5 دقائق» تتحدث كل نص دقيقة
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const lists = useMemo(() => {
    const g: Record<Tab, Item[]> = { new: [], active: [] };
    for (const o of orders) {
      const st = driverStatus(o, me);
      if (AVAILABLE.includes(st)) g.new.push({ o, st });
      else if (ACTIVE.includes(st)) g.active.push({ o, st });
    }
    g.new.sort(byUrgency);
    g.active.sort(byUrgency);
    // غير متصل = ما يشوف طلبات جديدة
    if (!available) g.new = [];
    return g;
  }, [orders, me, available]);

  const done = useMemo(() => doneToday(orders, me, now), [orders, me, now]);
  const list = lists[tab];
  const off = tab === 'new' && !available;

  const open = (o: Order) => router.push({ pathname: '/order/[id]', params: { id: String(o.id) } });

  async function accept(o: Order) {
    setAccepting(o.id);
    try {
      const r = await acceptOrder(o.id);
      if (r?.id) upsert(r);
      setTab('active');
    } catch (e) {
      notify(t('acceptFail'), errText(e));
      refresh();
    } finally { setAccepting(null); }
  }

  const firstName = (profile?.name || '').trim().split(/\s+/)[0];
  const TABS: { key: Tab; label: string }[] = [{ key: 'new', label: t('tabNew') }, { key: 'active', label: t('tabActive') }];

  return (
    <View style={s.page}>
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <View style={s.row}>
          <Image source={require('../../assets/brand/wordmark-white.png')} style={s.logo} resizeMode="contain" accessibilityLabel="LUNDRIA" />
          <LanguageButton light />
        </View>

        <View style={[s.row, { marginTop: 18 }]}>
          <Pressable onPress={() => router.push('/account')} accessibilityRole="button" accessibilityLabel={t('account')}
            style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.75 }]}>
            <View style={s.helloRow}>
              <T weight="bold" style={s.hello} numberOfLines={1}>{t('hello', { name: firstName })}</T>
              <Icon name={CHEVRON} size={16} color="rgba(255,255,255,0.75)" />
            </View>
            <T style={s.sub}>{todayDone(done)}</T>
          </Pressable>
        </View>
      </View>

      <View style={s.tabs} accessibilityRole="tablist">
        {TABS.map(x => {
          const on = tab === x.key;
          const n = lists[x.key].length;
          return (
            <Pressable key={x.key} onPress={() => setTab(x.key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={[s.tab, on && s.tabOn]}>
              <T weight="semibold" style={[s.tabText, on && { color: '#fff' }]} numberOfLines={1}>{x.label}</T>
              <View style={[s.count, on && s.countOn]}><Num style={[s.countText, on && { color: '#fff' }]}>{n}</Num></View>
            </Pressable>
          );
        })}
      </View>

      {!net ? (
        <View style={s.netBar}>
          <Icon name="info" size={16} color={colors.amber} />
          <T style={s.netText}>{t('noNetwork')}</T>
        </View>
      ) : null}
      {list.length ? <T style={s.hint}>{tab === 'new' ? t('hintNew') : t('hintActive')}</T> : null}
      {error && net ? <T style={s.error}>{error}</T> : null}

      <FlatList
        data={list}
        keyExtractor={x => String(x.o.id)}
        contentContainerStyle={[s.list, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} tintColor={colors.blue} colors={[colors.blue]} />}
        renderItem={({ item }) => (
          <TaskCard
            order={item.o} status={item.st} laundry={laundry} now={now} onOpen={() => open(item.o)}
            onAccept={tab === 'new' ? () => accept(item.o) : undefined} accepting={accepting === item.o.id} />
        )}
        ListEmptyComponent={loading ? undefined : (
          <View style={s.empty}>
            <T weight="bold" style={{ fontSize: 16, textAlign: 'center' }}>
              {off ? t('offEmpty') : tab === 'new' ? t('emptyNew') : t('emptyActive')}
            </T>
            <T style={{ color: colors.ink3, textAlign: 'center', marginTop: 6 }}>
              {off ? t('offEmptyHint') : tab === 'new' ? t('emptyNewHint') : t('emptyActiveHint')}
            </T>
          </View>
        )}
      />
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  header: { backgroundColor: colors.blue, paddingHorizontal: 16, paddingBottom: 18 },
  row: { flexDirection: ROW, alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  logo: { width: 104, height: 20 },
  helloRow: { flexDirection: ROW, alignItems: 'center', gap: 4 },
  hello: { color: '#fff', fontSize: 19, flexShrink: 1 },
  sub: { color: '#D8E9FA', fontSize: 13, marginTop: 2 },
  avail: { flexDirection: ROW, alignItems: 'center', gap: 7, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, height: 36 },
  availDot: { width: 8, height: 8, borderRadius: 4 },
  availText: { color: colors.blueDeep, fontSize: 13 },
  tabs: { flexDirection: ROW, gap: 8, paddingHorizontal: 16, marginTop: 14 },
  tab: {
    flex: 1, flexDirection: ROW, alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, paddingHorizontal: 10,
    borderRadius: 11, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line,
  },
  tabOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  tabText: { color: colors.night, fontSize: 14, textAlign: 'center' },
  count: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countOn: { backgroundColor: 'rgba(255,255,255,0.25)' },
  countText: { fontSize: 12, color: colors.blue, lineHeight: 17 },
  netBar: { flexDirection: ROW, alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 12, backgroundColor: colors.amberSoft, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  netText: { flex: 1, color: colors.amber, fontSize: 12.5 },
  hint: { color: colors.ink3, fontSize: 12.5, paddingHorizontal: 16, marginTop: 12 },
  error: { backgroundColor: colors.redSoft, color: colors.red, padding: 10, marginTop: 10, textAlign: 'center' },
  list: { padding: 16, paddingTop: 10, flexGrow: 1 },
  empty: { paddingVertical: 60, paddingHorizontal: 20 },
});
