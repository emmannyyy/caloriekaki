import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { useRef } from 'react';
import { ShareIcon, XIcon } from '../../../components/AppIcons';
import {
  AchievementBadge,
  ClamIcon,
  Kaki,
  MilestoneBadge,
  OtterMarkBadge,
  type MilestoneDays,
} from './ShareBrand';
import { playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import { BADGE_GROUPS, type BadgeGroup, type BadgeProgress } from '../badges';
import { MILESTONES, type Journey } from '../engine';
import { STREAK_CLAM_REWARDS } from '../clams';
import { useJourney } from '../look';
import { pictureSize } from '../../../services/sharePicture';

type Filter = 'all' | BadgeGroup;

export function BadgeCabinetView({ journey }: { journey: Journey }) {
  const { badges, look, referralStatus } = useJourney();
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<BadgeProgress | null>(null);
  const [sharing, setSharing] = useState(false);
  const shotRef = useRef<ViewShotRef | null>(null);

  const streakItems = MILESTONES.map((days) => ({
    days,
    earned: journey.best >= days,
    clams: STREAK_CLAM_REWARDS[days],
  }));

  const earnedNonStreak = badges.badges.filter((b) => b.earned).length;
  const earnedStreak = streakItems.filter((s) => s.earned).length;
  const totalEarned = earnedNonStreak + earnedStreak;
  const totalAll = badges.badges.length + streakItems.length;

  const visibleBadges =
    filter === 'all'
      ? badges.badges
      : filter === 'streaks'
        ? []
        : badges.badges.filter((b) => b.group === filter);
  const showStreaks = filter === 'all' || filter === 'streaks';

  const shareSelected = async (badge: BadgeProgress) => {
    if (sharing) return;
    playTap();
    setSharing(true);
    await new Promise((r) => setTimeout(r, 180));
    try {
      const uri = await shotRef.current?.capture?.();
      const Sharing = await import('expo-sharing');
      if (!uri || !(await Sharing.isAvailableAsync())) throw new Error('unavailable');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: badge.name });
    } catch {
      Alert.alert('Couldn’t share that', 'Please try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.summary}>
        <View style={styles.summaryCopy}>
          <Text maxFontSizeMultiplier={1.4} style={styles.summaryTitle}>Badge cabinet</Text>
          <Text maxFontSizeMultiplier={1.3} style={styles.summarySub}>
            {totalEarned} of {totalAll} earned · keep showing up!
          </Text>
        </View>
        <View style={styles.summaryPill}>
          <ClamIcon size={14} />
          <Text maxFontSizeMultiplier={1.2} style={styles.summaryPillText}>
            +{badges.earnedClams}
          </Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {[{ id: 'all' as Filter, label: 'All' }, ...BADGE_GROUPS].map((entry) => {
          const active = filter === entry.id;
          return (
            <Pressable
              key={entry.id}
              onPress={() => {
                playTap();
                setFilter(entry.id);
              }}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text maxFontSizeMultiplier={1.2} style={[styles.chipText, active && styles.chipTextActive]}>
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Selected Badge Inline Detail Card (no nested Modal on iOS) */}
      {selected ? (
        <View style={styles.detailCard}>
          <View style={styles.detailTop}>
            <AchievementBadge badgeId={selected.id} size={76} locked={!selected.earned} />
            <View style={styles.detailCopy}>
              <Text maxFontSizeMultiplier={1.35} style={styles.detailTitle}>{selected.name}</Text>
              <Text maxFontSizeMultiplier={1.3} style={styles.detailDesc}>{selected.description}</Text>
              <View style={styles.detailMeta}>
                <ClamIcon size={13} />
                <Text maxFontSizeMultiplier={1.2} style={styles.detailClams}>+{selected.clams} clams</Text>
                <Text maxFontSizeMultiplier={1.2} style={styles.detailProgress}>
                  · {selected.earned ? 'Earned' : `${selected.current} / ${selected.target}`}
                </Text>
              </View>
            </View>
            <Pressable onPress={() => setSelected(null)} hitSlop={8} style={styles.detailClose} accessibilityLabel="Close badge details">
              <XIcon size={16} color={colors.inkSecondary} />
            </Pressable>
          </View>
          {selected.earned ? (
            <Pressable
              onPress={() => void shareSelected(selected)}
              disabled={sharing}
              style={({ pressed }) => [styles.shareBtn, (pressed || sharing) && styles.pressed]}
              accessibilityRole="button"
            >
              <ShareIcon size={16} color={colors.inkInverse} />
              <Text maxFontSizeMultiplier={1.25} style={styles.shareBtnText}>
                {sharing ? 'Preparing…' : 'Share badge card'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {visibleBadges.length > 0 ? (
        <View style={styles.grid}>
          {visibleBadges.map((badge) => {
            const pct = Math.round((badge.current / Math.max(1, badge.target)) * 100);
            return (
              <Pressable
                key={badge.id}
                onPress={() => {
                  playTap();
                  setSelected(badge);
                }}
                style={({ pressed }) => [
                  styles.cell,
                  badge.earned && styles.cellEarned,
                  selected?.id === badge.id && styles.cellSelected,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${badge.name}, ${badge.earned ? 'earned' : `${badge.current} of ${badge.target}`}, plus ${badge.clams} clams`}
              >
                <AchievementBadge badgeId={badge.id} size={58} locked={!badge.earned} />
                <Text maxFontSizeMultiplier={1.2} style={styles.cellName} numberOfLines={2}>
                  {badge.name}
                </Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${badge.earned ? 100 : Math.max(4, pct)}%`, backgroundColor: badge.earned ? colors.protein : colors.primary }]} />
                </View>
                <Text maxFontSizeMultiplier={1.15} style={styles.cellMeta} numberOfLines={1}>
                  {badge.earned ? `+${badge.clams} clams` : `${badge.current}/${badge.target}`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {showStreaks ? (
        <View style={styles.streakSection}>
          <Text maxFontSizeMultiplier={1.4} style={styles.streakTitle}>Streak milestones</Text>
          <View style={styles.streakGrid}>
            {streakItems.map((entry) => (
              <View key={entry.days} style={styles.streakCell} accessible accessibilityLabel={`${entry.days} day streak, ${entry.earned ? 'earned' : 'locked'}, plus ${entry.clams} clams`}>
                <MilestoneBadge days={entry.days as MilestoneDays} size={64} locked={!entry.earned} />
                <Text maxFontSizeMultiplier={1.15} style={styles.cellMeta}>+{entry.clams}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Offscreen share capture for earned badge */}
      {selected && sharing ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ViewShot
            ref={shotRef}
            options={{ format: 'png', quality: 1, ...pictureSize(1080, 1350) }}
            style={styles.shareCard}
          >
            <View style={styles.shareBadgeRow}>
              <AchievementBadge badgeId={selected.id} size={112} />
            </View>
            <Kaki
              size={180}
              pose="cheer"
              mood="proud"
              stage={look.stage}
              outfit={look.outfit}
              accessory={look.accessory}
              pet={look.pet}
              background={look.background}
              vibe={look.vibe}
            />
            <Text allowFontScaling={false} style={styles.shareTitle}>{selected.name}!</Text>
            <Text allowFontScaling={false} style={styles.shareDesc}>{selected.description}</Text>
            <View style={styles.shareClamPill}>
              <ClamIcon size={16} />
              <Text allowFontScaling={false} style={styles.shareClamText}>+{selected.clams} clams earned</Text>
            </View>
            <View style={styles.shareFooter}>
              <OtterMarkBadge inviteCode={referralStatus?.code} inverse />
            </View>
          </ViewShot>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  summaryCopy: { flex: 1, minWidth: 0 },
  summaryTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  summarySub: { fontSize: 13, color: colors.inkSecondary, marginTop: 2, ...tabularNums },
  summaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.carbsSoft,
    borderWidth: 1,
    borderColor: colors.carbsBorder,
  },
  summaryPillText: { fontSize: 13, fontWeight: '800', color: colors.carbsDark, ...tabularNums },
  filterRow: { gap: spacing.xs, paddingVertical: 2 },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.inkSecondary },
  chipTextActive: { color: colors.inkInverse },
  detailCard: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  detailTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  detailCopy: { flex: 1, gap: 2 },
  detailTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  detailDesc: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  detailMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  detailClams: { fontSize: 12.5, fontWeight: '700', color: colors.carbsDark, ...tabularNums },
  detailProgress: { fontSize: 12.5, fontWeight: '600', color: colors.inkSecondary, ...tabularNums },
  detailClose: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 42,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  shareBtnText: { fontSize: 14, fontWeight: '700', color: colors.inkInverse },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: {
    width: '31.5%',
    alignItems: 'center',
    gap: 5,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  cellEarned: { borderColor: colors.proteinBorder, backgroundColor: colors.proteinSoft },
  cellSelected: { borderColor: colors.primary, borderWidth: 2 },
  cellName: { fontSize: 12, lineHeight: 15, fontWeight: '700', color: colors.ink, textAlign: 'center', minHeight: 30 },
  barTrack: { alignSelf: 'stretch', height: 5, borderRadius: 3, backgroundColor: colors.surfacePressed, marginHorizontal: 6, overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3 },
  cellMeta: { fontSize: 11, fontWeight: '700', color: colors.inkSecondary, ...tabularNums },
  streakSection: { gap: spacing.sm, marginTop: spacing.xs },
  streakTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  streakGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
  streakCell: { width: '25%', alignItems: 'center', gap: 2 },
  pressed: { opacity: 0.78 },
  offscreen: { position: 'absolute', left: -2400, top: 0 },
  shareCard: {
    width: 360,
    height: 450,
    alignItems: 'center',
    paddingTop: 28,
    paddingHorizontal: 24,
    backgroundColor: '#16803C',
  },
  shareBadgeRow: { marginBottom: -22, zIndex: 2 },
  shareTitle: { marginTop: 12, fontSize: 30, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  shareDesc: { marginTop: 4, fontSize: 15, fontWeight: '500', color: 'rgba(255,255,255,0.9)', textAlign: 'center' },
  shareClamPill: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: '#FFF6E6',
  },
  shareClamText: { fontSize: 14, fontWeight: '800', color: '#92400E' },
  shareFooter: { position: 'absolute', bottom: 20, left: 24, right: 24, alignItems: 'center' },
});
