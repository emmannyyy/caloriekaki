import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, PixelRatio, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { ShareIcon } from '../../../components/AppIcons';
import { AchievementBadge, Kaki, KakiBackdrop } from '../../../components/kaki';
import { useApp } from '../../../context/AppContext';
import { playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import type { Journey } from '../engine';
import { useJourney } from '../look';
import { computeWeeklyRecap } from '../recap';
import { OtterMarkBadge } from './ShareBrand';

type CardFormat = '4:5' | '9:16';

export function WeeklyRecapView({
  journey,
  initialFormat,
}: {
  journey: Journey;
  initialFormat?: CardFormat;
}) {
  const { allMeals, recentWorkouts, activeDateKeys, goals, biometrics, weightLogs, todayDateKey } = useApp();
  const { look, badges, referralStatus } = useJourney();
  const [format, setFormat] = useState<CardFormat>(initialFormat ?? '4:5');
  useEffect(() => {
    if (initialFormat) setFormat(initialFormat);
  }, [initialFormat]);
  // Strict privacy default: weight is NEVER shown unless toggled ON.
  const [includeWeight, setIncludeWeight] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shotRef = useRef<ViewShotRef | null>(null);

  const latestWeight = weightLogs.length > 0 ? weightLogs[weightLogs.length - 1]?.weightKg : biometrics?.currentWeightKg ?? null;
  const recap = useMemo(
    () =>
      computeWeeklyRecap({
        meals: allMeals,
        workouts: recentWorkouts,
        activeDateKeys,
        goals,
        journey,
        badges: badges.badges,
        todayDateKey,
        includeWeight,
        weightKg: latestWeight,
      }),
    [activeDateKeys, allMeals, badges.badges, goals, includeWeight, journey, latestWeight, recentWorkouts, todayDateKey],
  );

  const exportW = 1080;
  const exportH = format === '9:16' ? 1920 : 1350;
  const previewW = format === '9:16' ? 236 : 292;
  const previewH = format === '9:16' ? 420 : 365;
  const darkBg = look.background === 'marina_bay';

  const share = async () => {
    if (sharing) return;
    playTap();
    setSharing(true);
    await new Promise((r) => setTimeout(r, 200));
    try {
      const uri = await shotRef.current?.capture?.();
      const Sharing = await import('expo-sharing');
      if (!uri || !(await Sharing.isAvailableAsync())) throw new Error('unavailable');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Kaki weekly recap' });
    } catch {
      Alert.alert('Couldn’t share that', 'Please try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  const renderCardContent = (forExport: boolean) => {
    const isStory = format === '9:16';
    const w = forExport ? (isStory ? 360 : 360) : previewW;
    const h = forExport ? (isStory ? 640 : 450) : previewH;
    const kakiSize = forExport ? (isStory ? 236 : 186) : isStory ? 168 : 136;
    const textMain = darkBg ? '#FFFFFF' : '#141311';
    const textSub = darkBg ? 'rgba(255,255,255,0.82)' : '#57534E';
    const cardFill = darkBg ? 'rgba(15,23,42,0.72)' : 'rgba(255,255,255,0.92)';
    const cardBorder = darkBg ? 'rgba(255,255,255,0.2)' : '#EAE5DC';

    return (
      <View style={[styles.poster, { width: w, height: h, backgroundColor: darkBg ? '#0F172A' : '#FCFAF7' }]}>
        {look.background ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <KakiBackdrop background={look.background} width={w} height={h} idPrefix={forExport ? 'rce' : 'rcp'} />
          </View>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: '#FEF1EC' }]} />
        )}
        <View style={[styles.posterInner, { paddingVertical: forExport ? 26 : 16, paddingHorizontal: forExport ? 22 : 14 }]}>
          <View style={[styles.headerPill, { backgroundColor: cardFill, borderColor: cardBorder }]}>
            <Text allowFontScaling={false} style={[styles.headerEyebrow, { color: darkBg ? '#FDE68A' : colors.primaryDark }]}>
              {recap.dateRangeLabel.toUpperCase()}
            </Text>
            <Text allowFontScaling={false} style={[styles.headerTitle, { color: textMain, fontSize: forExport ? 21 : 15 }]}>
              My Kaki Week · {recap.vibeLabel}
            </Text>
          </View>

          <View style={[styles.heroArea, isStory && { flex: 1, justifyContent: 'center' }]}>
            <Kaki
              size={kakiSize}
              pose={recap.vibe === 'rested' ? 'float' : recap.vibe === 'radiant' ? 'cheer' : 'wave'}
              mood={recap.vibe === 'radiant' ? 'proud' : recap.vibe === 'rested' ? 'sleepy' : 'happy'}
              stage={look.stage}
              outfit={look.outfit}
              accessory={look.accessory}
              pet={look.pet}
              vibe={look.vibe}
            />
          </View>

          <View style={[styles.statsPanel, { backgroundColor: cardFill, borderColor: cardBorder }]}>
            <View style={[styles.statsGrid, isStory && styles.statsGridStory]}>
              {recap.stats.map((stat) => (
                <View key={stat.label} style={[styles.statBox, isStory && styles.statBoxStory]}>
                  <Text allowFontScaling={false} style={[styles.statVal, { color: textMain, fontSize: forExport ? 20 : 15 }]}>
                    {stat.value}
                  </Text>
                  <Text allowFontScaling={false} style={[styles.statLbl, { color: textSub, fontSize: forExport ? 11 : 9.5 }]} numberOfLines={1}>
                    {stat.label}
                  </Text>
                </View>
              ))}
            </View>
            {recap.weightLabel ? (
              <Text allowFontScaling={false} style={[styles.weightTag, { color: textSub }]}>
                Weight: {recap.weightLabel}
              </Text>
            ) : null}
            {recap.topBadges.length > 0 ? (
              <View style={styles.miniBadges}>
                {recap.topBadges.map((b) => (
                  <AchievementBadge key={b.id} badgeId={b.id} size={forExport ? 36 : 26} />
                ))}
              </View>
            ) : null}
          </View>

          <View style={[styles.footerPill, { backgroundColor: cardFill, borderColor: cardBorder }]}>
            <OtterMarkBadge inviteCode={referralStatus?.code} inverse={darkBg} />
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      {/* Format Switcher */}
      <View style={styles.formatRow}>
        {(['4:5', '9:16'] as const).map((entry) => {
          const active = format === entry;
          return (
            <Pressable
              key={entry}
              onPress={() => {
                playTap();
                setFormat(entry);
              }}
              style={[styles.formatBtn, active && styles.formatBtnActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text maxFontSizeMultiplier={1.2} style={[styles.formatText, active && styles.formatTextActive]}>
                {entry === '4:5' ? 'Post (4:5)' : 'Story (9:16)'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Live Preview */}
      <View style={styles.previewWrap}>
        <View style={styles.previewShadow}>{renderCardContent(false)}</View>
      </View>

      {/* Weight Opt-In Toggle (OFF by default) */}
      <View style={styles.toggleRow}>
        <View style={styles.toggleCopy}>
          <Text maxFontSizeMultiplier={1.3} style={styles.toggleTitle}>Include weight</Text>
          <Text maxFontSizeMultiplier={1.25} style={styles.toggleSub}>
            Hidden by default so you only share what feels good.
          </Text>
        </View>
        <Switch
          value={includeWeight}
          onValueChange={(next) => {
            playTap();
            setIncludeWeight(next);
          }}
          trackColor={{ false: colors.surfacePressed, true: colors.primary }}
          thumbColor="#FFFFFF"
          accessibilityLabel="Include weight on share card"
        />
      </View>

      <Pressable
        onPress={() => void share()}
        disabled={sharing}
        style={({ pressed }) => [styles.shareBtn, (pressed || sharing) && styles.pressed]}
        accessibilityRole="button"
      >
        <ShareIcon size={18} color={colors.inkInverse} />
        <Text maxFontSizeMultiplier={1.25} style={styles.shareBtnText}>
          {sharing ? 'Preparing picture…' : `Share ${format === '4:5' ? 'post' : 'story'} recap`}
        </Text>
      </Pressable>

      {/* Offscreen full-resolution export */}
      {sharing ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ViewShot
            ref={shotRef}
            options={{
              format: 'png',
              quality: 1,
              width: exportW / PixelRatio.get(),
              height: exportH / PixelRatio.get(),
            }}
          >
            {renderCardContent(true)}
          </ViewShot>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  formatRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: 4,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  formatBtn: { flex: 1, minHeight: 38, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  formatBtnActive: { backgroundColor: colors.surface, ...shadows.soft },
  formatText: { fontSize: 13.5, fontWeight: '700', color: colors.inkSecondary },
  formatTextActive: { color: colors.ink },
  previewWrap: { alignItems: 'center', paddingVertical: spacing.xs },
  previewShadow: { borderRadius: radii.xl, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, ...shadows.elevated },
  poster: { overflow: 'hidden' },
  posterInner: { flex: 1, justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  headerPill: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  headerEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  headerTitle: { fontWeight: '800', letterSpacing: -0.3, textAlign: 'center', marginTop: 1 },
  heroArea: { alignItems: 'center', justifyContent: 'center' },
  statsPanel: {
    alignSelf: 'stretch',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  statsGrid: { flexDirection: 'row', justifyContent: 'space-between' },
  statsGridStory: { flexWrap: 'wrap', rowGap: 6 },
  statBox: { flex: 1, alignItems: 'center', gap: 1 },
  statBoxStory: { flex: 0, width: '48%', alignItems: 'center', gap: 1 },
  statVal: { fontWeight: '800', ...tabularNums },
  statLbl: { fontWeight: '600' },
  weightTag: { fontSize: 11, fontWeight: '700', textAlign: 'center', ...tabularNums },
  miniBadges: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 2 },
  footerPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  toggleCopy: { flex: 1, gap: 2 },
  toggleTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  toggleSub: { fontSize: 12.5, lineHeight: 17, color: colors.inkSecondary },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 50,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  shareBtnText: { fontSize: 15.5, fontWeight: '800', color: colors.inkInverse },
  pressed: { opacity: 0.8 },
  offscreen: { position: 'absolute', left: -2600, top: 0 },
});
