import React, { useEffect, useRef, useState } from 'react';
import { Alert, PixelRatio, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { ChevronLeftIcon } from '../../../components/AppIcons';
import { colors, radii, spacing } from '../../../theme/tokens';
import { shareSecret } from '../../../services/trainStore';
import { useKakiLook } from '../../journey';
import type { LatLng, RecordedRun } from '../types';
import { RunShareCard, SHARE_CARD } from './RunShareCard';

/** Lets the full-size picture be drawn before it is captured. */
const DRAW_MS = 180;

/** The share sheet shows the file's name, so give it one a person would. */
async function named(uri: string): Promise<string> {
  try {
    const fs = await import('expo-file-system/legacy');
    const to = `${fs.cacheDirectory}Otterly-Fit-run.png`;
    await fs.deleteAsync(to, { idempotent: true });
    await fs.copyAsync({ from: uri.startsWith('file:') ? uri : `file://${uri}`, to });
    return to;
  } catch {
    return uri;
  }
}

/** Fills the run summary rather than opening another modal, which iOS can hide behind this one. */
export function RunShareView({ run, path, best, onBack }: { run: RecordedRun; path: readonly LatLng[]; best?: string; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const look = useKakiLook();
  const shot = useRef<ViewShotRef | null>(null);
  // On every time: runs usually start at home, and one careless post is enough.
  const [hideEnds, setHideEnds] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  useEffect(() => {
    void shareSecret().then(setSecret, () => setSecret(null));
  }, []);
  const scale = Math.min(1, (width - spacing.lg * 2) / SHARE_CARD.width, Math.max(0.6, (height - 330) / SHARE_CARD.height));
  const card = <RunShareCard run={run} path={path} hideEnds={hideEnds} secret={secret} best={best} look={look} />;

  const share = async () => {
    if (sharing || !secret) return;
    setSharing(true);
    await new Promise((resolve) => setTimeout(resolve, DRAW_MS));
    try {
      const uri = await shot.current?.capture?.();
      const Sharing = await import('expo-sharing');
      if (!uri || !(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable');
      await Sharing.shareAsync(await named(uri), { mimeType: 'image/png', dialogTitle: 'Share your run' });
    } catch {
      Alert.alert('Couldn’t share that', 'Please try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={styles.root} accessibilityViewIsModal onAccessibilityEscape={onBack}>
      <View style={styles.head}>
        <Pressable onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to your run">
          <ChevronLeftIcon size={20} color={colors.ink} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">Share your run</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <View
          style={{ width: SHARE_CARD.width * scale, height: SHARE_CARD.height * scale, borderRadius: radii.lg, overflow: 'hidden' }}
          accessible
          accessibilityRole="image"
          accessibilityLabel="Preview of the picture: your route’s shape, distance, time and pace"
        >
          <View style={{ ...SHARE_CARD, transformOrigin: 'top left', transform: [{ scale }] }}>{card}</View>
        </View>
        {path.length > 1 ? (
          <View style={styles.option}>
            <View style={styles.copy}>
              <Text style={styles.name}>Hide start and finish</Text>
              <Text style={styles.text}>
                {hideEnds ? 'Leaves out about 300 m around both, so the picture doesn’t lead to your door.' : 'The whole route shows, including where you started.'}
              </Text>
            </View>
            <Switch value={hideEnds} onValueChange={setHideEnds} trackColor={{ true: colors.success }} accessibilityLabel="Hide start and finish" />
          </View>
        ) : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
        <Pressable
          onPress={() => void share()}
          disabled={sharing}
          style={({ pressed }) => [styles.button, (pressed || sharing) && styles.pressed]}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>{sharing ? 'Making your picture…' : 'Share picture'}</Text>
        </Pressable>
      </View>
      {sharing ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ViewShot
            ref={shot}
            options={{ format: 'png', quality: 1, width: 1080 / PixelRatio.get(), height: 1920 / PixelRatio.get() }}
            style={SHARE_CARD}
          >
            {card}
          </ViewShot>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  back: { width: 44, height: 44, borderRadius: radii.pill, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  body: { alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  option: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: colors.ink },
  text: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  button: { minHeight: 48, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
  offscreen: { position: 'absolute', left: -2000, top: 0 },
});
