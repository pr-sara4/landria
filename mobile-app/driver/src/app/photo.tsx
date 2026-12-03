// الخطوة 2: تصوير الأكياس. الصورة تنحفظ على الجوال مع وقت التصوير وموقع المندوب
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import * as Linking from 'expo-linking';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Icon, ROW, T } from '@/components/ui';
import { notify } from '@/lib/confirm';
import { t } from '@/lib/i18n';
import type { Leg } from '@/lib/orders';
import { useTasks, type Photo } from '@/lib/tasks-store';
import { colors, fonts } from '@/lib/theme';

type Pos = { lat: number; lng: number; accuracy: number | null } | null;

// موقع المندوب (لو سمح). ما نعطّل التصوير لو تأخر أو رفض
async function currentPosition(): Promise<Pos> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const timeout = new Promise<null>(r => setTimeout(() => r(null), 8000));
    const fix = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), timeout])
      ?? await Location.getLastKnownPositionAsync();
    return fix ? { lat: fix.coords.latitude, lng: fix.coords.longitude, accuracy: fix.coords.accuracy ?? null } : null;
  } catch {
    return null;
  }
}

export default function PhotoStep() {
  const { id, leg } = useLocalSearchParams<{ id: string; leg: Leg }>();
  const orderId = Number(id);
  const { savePhoto } = useTasks();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [shot, setShot] = useState<{ uri: string; takenAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pos = useRef<Promise<Pos> | null>(null);

  // نبدأ نجيب الموقع من أول ما تنفتح الشاشة عشان ما ينتظر بعد التصوير
  useEffect(() => { pos.current = currentPosition(); }, []);

  async function take() {
    if (!cam.current || busy) return;
    setBusy(true);
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.5, shutterSound: false });
      setShot({ uri: pic.uri, takenAt: new Date().toISOString() });
    } catch {
      notify(t('photoFail'));
    } finally { setBusy(false); }
  }

  async function use() {
    if (!shot) return;
    setBusy(true);
    try {
      // ننقلها لمجلد التطبيق الدائم (الكاش ممكن ينمسح)
      const dir = new Directory(Paths.document, 'proofs');
      dir.create({ idempotent: true, intermediates: true });
      const dest = new File(dir, `${orderId}-${leg}-${Date.now()}.jpg`);
      await new File(shot.uri).copy(dest);
      const p = await (pos.current ?? currentPosition());
      const photo: Photo = { uri: dest.uri, takenAt: shot.takenAt, lat: p?.lat ?? null, lng: p?.lng ?? null, accuracy: p?.accuracy ?? null };
      savePhoto(orderId, leg, photo);
      router.back();
    } catch {
      notify(t('photoFail'));
      setBusy(false);
    }
  }

  const granted = !!permission?.granted;
  const blocked = !!permission && !permission.granted && !permission.canAskAgain;

  return (
    <View style={s.page}>
      <StatusBar style="light" />
      {shot ? <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        : granted ? <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" /> : null}

      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('close')} style={s.round}>
          <Icon name="close" size={22} color="#fff" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <T weight="bold" style={s.topTitle}>{t('photoTitle')}</T>
          <T style={s.topSub}>#{orderId}</T>
        </View>
        <View style={{ width: 44 }} />
      </View>

      <View style={s.middle}>
        {!permission ? <ActivityIndicator color="#fff" size="large" /> : !granted ? (
          <View style={s.ask}>
            <View style={s.askIcon}><Icon name="camera" size={34} color={colors.blue} /></View>
            <T weight="bold" style={s.askTitle}>{blocked ? t('camBlockedTitle') : t('camAllowTitle')}</T>
            <T style={s.askBody}>{blocked ? t('camBlockedBody') : t('camAllowBody')}</T>
            {blocked
              ? <Button title={t('openSettings')} icon="settings" onPress={() => Linking.openSettings()} style={s.askBtn} />
              : <Button title={t('camAllowBtn')} onPress={requestPermission} style={s.askBtn} />}
          </View>
        ) : !shot ? (
          <View style={s.hint} pointerEvents="none"><T weight="medium" style={s.hintText}>{t('photoHint')}</T></View>
        ) : null}
      </View>

      {granted ? (
        <View style={[s.bottom, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          {shot ? (
            <View style={s.choices}>
              <Button title={t('retake')} kind="light" onPress={() => setShot(null)} disabled={busy} style={{ flex: 1 }} />
              <Button title={t('usePhoto')} kind="success" icon="check" onPress={use} busy={busy} style={{ flex: 1.4 }} />
            </View>
          ) : (
            <Pressable onPress={take} disabled={busy} accessibilityRole="button" accessibilityLabel={t('takePhoto')}
              style={({ pressed }) => [s.shutter, pressed && { transform: [{ scale: 0.94 }] }]}>
              {busy ? <ActivityIndicator color={colors.blue} /> : <View style={s.shutterInner} />}
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  top: { flexDirection: ROW, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8, gap: 8, backgroundColor: 'rgba(0,0,0,0.35)' },
  topTitle: { color: '#fff', fontSize: 17, textAlign: 'center' },
  topSub: { color: '#D8E9FA', fontSize: 13, textAlign: 'center', fontFamily: fonts.latin },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', padding: 20 },
  hint: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  hintText: { color: '#fff', fontSize: 14, textAlign: 'center' },
  ask: { backgroundColor: colors.surface, borderRadius: 20, padding: 22, alignItems: 'center', alignSelf: 'stretch', maxWidth: 420, marginBottom: 'auto', marginTop: 'auto' },
  askIcon: { width: 68, height: 68, borderRadius: 34, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  askTitle: { fontSize: 18, textAlign: 'center', marginTop: 14 },
  askBody: { color: colors.ink2, fontSize: 14.5, textAlign: 'center', marginTop: 6, lineHeight: 23 },
  askBtn: { marginTop: 18, alignSelf: 'stretch' },
  bottom: { alignItems: 'center', paddingTop: 16, paddingHorizontal: 16, backgroundColor: 'rgba(0,0,0,0.35)' },
  choices: { flexDirection: ROW, gap: 10, alignSelf: 'stretch' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff' },
});
