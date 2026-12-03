// بطاقة المهمة: مكان واحد (استلام أو تسليم)، وأزرار الموقع والاتصال،
// وفي «قيد التوصيل» الخطوات بالترتيب: امسح الأكياس ← صوّرها ← تم
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Button, CHEVRON, Icon, ROW, T, startEdge, type IconName } from './ui';
import { confirmAsk, notify } from '@/lib/confirm';
import { count, t } from '@/lib/i18n';
import { callPhone, openMaps } from '@/lib/maps';
import { placeOf, scheduleText, taskOf, type DriverStatus, type Laundry, type Leg, type Order } from '@/lib/orders';
import { useTasks } from '@/lib/tasks-store';
import { colors } from '@/lib/theme';

export function TaskCard({ order, status, laundry, now, onOpen, onAccept, accepting }: {
  order: Order; status: DriverStatus; laundry: Laundry | null; now: number;
  onOpen?: () => void;            // فتح التفاصيل (ما يكون في صفحة التفاصيل نفسها)
  onAccept?: () => void;          // للطلبات الجديدة
  accepting?: boolean;
}) {
  const task = taskOf(status);
  const place = placeOf(order, task.place, laundry);
  const pickup = task.kind === 'pickup';
  const bags = order.bags_count ?? null;
  const who = [place.contact.title, place.contact.name].filter(Boolean).join(' · ');

  const body = (
    <>
      <View style={s.top}>
        <View style={s.badges}>
          <View style={[s.kind, { backgroundColor: pickup ? colors.blueSoft : colors.greenSoft }]}>
            <Icon name={pickup ? 'arrowDown' : 'arrowUp'} size={14} color={pickup ? colors.blue : colors.green} />
            <T weight="bold" style={[s.kindText, { color: pickup ? colors.blue : colors.green }]}>{pickup ? t('pickup') : t('drop')}</T>
          </View>
          {order.urgent ? <View style={s.urgent}><T weight="bold" style={s.urgentText}>{t('urgent')}</T></View> : null}
        </View>
        <View style={s.when}>
          <Icon name="clock" size={14} color={colors.ink3} />
          <T style={s.whenText}>{scheduleText(order, status, now)}</T>
        </View>
      </View>

      <T weight="bold" style={s.name} numberOfLines={2}>{place.name}</T>
      {place.area ? <T style={s.area} numberOfLines={2}>{place.area}</T> : null}

      {bags ? (
        <View style={s.bags}>
          <Icon name="bag" size={16} color={colors.ink2} />
          <T weight="semibold" style={s.bagsText}>{count('bag', bags)}</T>
        </View>
      ) : null}

      {place.note ? (
        <View style={s.note}>
          <Icon name="info" size={17} color={colors.amber} />
          <T style={s.noteText}>{place.note}</T>
        </View>
      ) : null}

      <View style={s.actions}>
        <Action icon="pin" title={t('location')} onPress={() => openMaps(place).catch(() => notify(t('mapFail')))} />
        <Action icon="phone" title={t('call')} sub={who || undefined} disabled={!place.contact.phone}
          onPress={() => { if (place.contact.phone) callPhone(place.contact.phone); }} />
      </View>

      {onAccept ? <Button title={t('accept')} onPress={onAccept} busy={accepting} style={s.main} /> : null}
      {!onAccept && task.leg ? <Steps order={order} leg={task.leg} pickup={pickup} /> : null}
    </>
  );

  const cardStyle = [s.card, order.urgent && s.cardUrgent];
  if (!onOpen) return <View style={cardStyle}>{body}</View>;
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${pickup ? t('pickup') : t('drop')}: ${place.name}`}
      style={({ pressed }) => [...cardStyle, pressed && { opacity: 0.92 }]}>
      {body}
    </Pressable>
  );
}

// زر الموقع/الاتصال، وتحت «اتصال» اسم الشخص وصفته
function Action({ icon, title, sub, onPress, disabled }: { icon: IconName; title: string; sub?: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={sub ? `${title}: ${sub}` : title}
      style={({ pressed }) => [s.action, disabled && { opacity: 0.45 }, pressed && { backgroundColor: colors.blueSoft }]}>
      <View style={s.actionRow}>
        <Icon name={icon} size={18} color={colors.blue} />
        <T weight="bold" style={s.actionText}>{title}</T>
      </View>
      {sub ? <T style={s.actionSub} numberOfLines={1}>{sub}</T> : null}
    </Pressable>
  );
}

// الاستلام: زر «تم الاستلام» مباشرة. التسليم: صوّر الطلبية بالكاميرا ← «تم التسليم»
function Steps({ order, leg, pickup }: { order: Order; leg: Leg; pickup: boolean }) {
  const { stepOf, finish, isPending } = useTasks();
  const step = stepOf(order.id, leg);

  if (isPending(order.id)) {
    return (
      <View style={s.pending} accessibilityLiveRegion="polite">
        <View style={s.pendingHead}>
          <Icon name="clock" size={18} color={colors.amber} />
          <T weight="bold" style={{ color: colors.amber }}>{t('pending')}</T>
        </View>
        <T style={s.pendingHint}>{t('pendingHint')}</T>
      </View>
    );
  }

  if (pickup) {
    return (
      <View style={s.steps}>
        <Button title={t('finishPickup')} kind="success" icon="check" style={s.main} onPress={async () => {
          if (await confirmAsk(t('finishPickupQ'), `#${order.id}`, t('finishPickup'))) finish(order.id, leg);
        }} />
      </View>
    );
  }

  const ready = !!step.photo;
  return (
    <View style={s.steps}>
      <StepRow n={1} label={t('stepPhoto')} done={ready}
        onPress={() => router.push({ pathname: '/photo', params: { id: String(order.id), leg } })} />
      <Button title={t('finishDrop')} kind="success" icon="check" disabled={!ready}
        onPress={() => finish(order.id, leg)} style={s.main} />
      {!ready ? <T style={s.lockedHint}>{t('finishLocked')}</T> : null}
    </View>
  );
}

function StepRow({ n, label, done, onPress }: { n: number; label: string; done: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ checked: done }} accessibilityLabel={`${n}. ${label}`}
      style={({ pressed }) => [s.step, done && s.stepDone, pressed && { opacity: 0.8 }]}>
      <View style={[s.stepNum, done && { backgroundColor: colors.green, borderColor: colors.green }]}>
        {done ? <Icon name="check" size={15} color="#fff" /> : <T weight="bold" style={s.stepNumText}>{n}</T>}
      </View>
      <View style={{ flex: 1 }}>
        <T weight="semibold" style={[s.stepText, done && { color: colors.green }]}>{label}</T>
      </View>
      {done ? <T weight="semibold" style={{ color: colors.green, fontSize: 13 }}>{t('done')}</T> : <Icon name={CHEVRON} size={18} color={colors.ink3} />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 14 },
  cardUrgent: { borderColor: '#F3C4C0', ...startEdge(4, colors.red) },
  top: { flexDirection: ROW, alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badges: { flexDirection: ROW, alignItems: 'center', gap: 6 },
  kind: { flexDirection: ROW, alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  kindText: { fontSize: 13 },
  urgent: { backgroundColor: colors.redSoft, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  urgentText: { color: colors.red, fontSize: 13, textAlign: 'center' },
  when: { flexDirection: ROW, alignItems: 'center', gap: 4, flexShrink: 1 },
  whenText: { color: colors.ink3, fontSize: 12.5 },
  name: { fontSize: 19, marginTop: 12, lineHeight: 28 },
  area: { color: colors.ink2, fontSize: 13.5, marginTop: 1 },
  bags: { flexDirection: ROW, alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#F1F3F7', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  bagsText: { fontSize: 13, color: colors.ink2 },
  note: { flexDirection: ROW, gap: 8, marginTop: 10, backgroundColor: '#FFF6D6', borderWidth: 1, borderColor: '#F5DE95', borderRadius: 10, padding: 10 },
  noteText: { flex: 1, color: '#7A5600', fontSize: 13.5, lineHeight: 21 },
  actions: { flexDirection: ROW, gap: 10, marginTop: 12 },
  action: { flex: 1, minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: colors.blueLine, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 8 },
  actionRow: { flexDirection: ROW, alignItems: 'center', gap: 6 },
  actionText: { color: colors.blue, fontSize: 15, textAlign: 'center' },
  actionSub: { color: colors.ink3, fontSize: 11.5, textAlign: 'center', marginTop: 1 },
  main: { marginTop: 12, minHeight: 50 },
  steps: { marginTop: 14, gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
  step: { flexDirection: ROW, alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, backgroundColor: colors.surface },
  stepDone: { borderColor: '#BFE3C8', backgroundColor: colors.greenSoft },
  stepNum: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: colors.blue, fontSize: 13, textAlign: 'center' },
  stepText: { fontSize: 14.5 },
  lockedHint: { color: colors.ink3, fontSize: 12.5, textAlign: 'center' },
  pending: { marginTop: 14, backgroundColor: colors.amberSoft, borderRadius: 12, padding: 12, gap: 4 },
  pendingHead: { flexDirection: ROW, alignItems: 'center', gap: 6 },
  pendingHint: { color: colors.amber, fontSize: 12.5 },
});
