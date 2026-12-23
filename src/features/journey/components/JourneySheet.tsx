import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from '../../../components/AppIcons';
import { Kaki } from '../../../components/kaki';
import { playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import {
  DAYS_PER_PASS,
  isOutfitUnlocked,
  MAX_PASSES,
  MILESTONES,
  monthOf,
  monthView,
  OUTFITS,
  shiftMonth,
  STAGES,
  unlockText,
  type DayCell,
  type Journey,
} from '../engine';
import { MyKaki, useJourney } from '../look';
import { MilestoneBadge } from './MilestoneBadge';
import { RestIcon } from './RestIcon';

const plural = (count: number, word: string) => `${count.toLocaleString('en-SG')} ${word}${count === 1 ? '' : 's'}`;

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text maxFontSizeMultiplier={1.4} style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value.toLocaleString('en-SG')}
      </Text>
      <Text maxFontSizeMultiplier={1.3} style={styles.statLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function Day({ cell }: { cell: DayCell | null }) {
  if (!cell) return <View style={styles.day} />;
  const done = cell.status === 'done';
  const pass = cell.status === 'pass';
  return (
    <View style={styles.day}>
      <View style={[styles.dayDot, done && styles.dayDone, pass && styles.dayPass, cell.isToday && !done && styles.dayToday]}>
        <Text
          maxFontSizeMultiplier={1.2}
          style={[
            styles.dayText,
            done && styles.dayTextDone,
            pass && styles.dayTextPass,
            cell.status === 'future' && styles.dayTextFuture,
          ]}
        >
          {cell.dayOfMonth}
        </Text>
      </View>
    </View>
  );
}

function Calendar({ journey }: { journey: Journey }) {
  const thisMonth = monthOf(journey.today);
  const [month, setMonth] = useState(thisMonth);
  const view = monthView(journey, month);
  const earliest = journey.firstDay === null ? thisMonth : monthOf(journey.firstDay);
  const go = (by: number) => {
    playTap();
    setMonth(shiftMonth(month, by));
  };
  const summary = `${plural(view.doneCount, 'active day')}${view.passCount > 0 ? `, ${view.passCount} covered by a pass` : ''}`;
  const arrow = (by: -1 | 1, disabled: boolean) => {
    const Icon = by < 0 ? ChevronLeftIcon : ChevronRightIcon;
    return (
      <Pressable
        onPress={() => go(by)}
        disabled={disabled}
        style={({ pressed }) => [styles.arrow, disabled && styles.arrowOff, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={by < 0 ? 'Previous month' : 'Next month'}
      >
        <Icon size={20} color={colors.ink} />
      </Pressable>
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.monthRow}>
        {arrow(-1, month <= earliest)}
        <View style={styles.monthCopy} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${view.label}. ${summary}`}>
          <Text maxFontSizeMultiplier={1.4} style={styles.month}>{view.label}</Text>
          <Text maxFontSizeMultiplier={1.4} style={styles.small}>{summary}</Text>
        </View>
        {arrow(1, month >= thisMonth)}
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.week}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter, index) => (
            <View key={index} style={styles.weekday}>
              <Text maxFontSizeMultiplier={1.2} style={styles.weekdayText}>{letter}</Text>
            </View>
          ))}
        </View>
        {view.weeks.map((week, index) => (
          <View key={index} style={styles.week}>
            {week.map((cell, column) => <Day key={column} cell={cell} />)}
          </View>
        ))}
      </View>
    </View>
  );
}

function Wardrobe({ journey }: { journey: Journey }) {
  const { look, wear } = useJourney();
  return (
    <View style={styles.wardrobe}>
      {OUTFITS.map((entry) => {
        const unlocked = isOutfitUnlocked(entry.id, journey);
        const worn = unlocked && look.outfit === entry.id;
        return (
          <Pressable
            key={entry.id}
            onPress={() => {
              playTap();
              wear(worn ? 'none' : entry.id);
            }}
            disabled={!unlocked}
            style={({ pressed }) => [styles.outfit, worn && styles.outfitWorn, !unlocked && styles.outfitLocked, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: worn, disabled: !unlocked }}
            accessibilityLabel={unlocked ? `${entry.name}${worn ? ', wearing' : ''}` : `${entry.name}, locked. Unlocks at ${unlockText(entry)}`}
            accessibilityHint={unlocked ? (worn ? 'Takes it off' : 'Puts it on Kaki') : undefined}
          >
            <Kaki size={68} stage={look.stage} outfit={entry.id} silhouette={!unlocked} />
            <Text maxFontSizeMultiplier={1.25} style={styles.outfitName} numberOfLines={1}>{entry.name}</Text>
            <Text maxFontSizeMultiplier={1.25} style={[styles.outfitNote, worn && styles.outfitNoteWorn]} numberOfLines={2}>
              {worn ? 'Wearing' : unlocked ? 'Tap to wear' : unlockText(entry)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Body({ journey }: { journey: Journey }) {
  const { height } = useWindowDimensions();
  const stage = STAGES.find((entry) => entry.id === journey.stage)!;
  const next = journey.nextStage;
  const progress = next ? (journey.total - stage.at) / (next.at - stage.at) : 1;
  const nextText = next ? `${plural(next.at - journey.total, 'more active day')} to ${next.name}` : 'Fully grown. What a journey!';

  return (
    <>
      <View style={styles.hero}>
        <MyKaki size={height < 700 ? 152 : 190} pose={journey.todayDone ? 'cheer' : 'wave'} mood={journey.todayDone ? 'proud' : 'happy'} animated />
        <Text maxFontSizeMultiplier={1.4} style={styles.stage}>Kaki the {stage.name}</Text>
        <View style={styles.progress} accessible accessibilityLabel={nextText}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round(Math.max(0.04, progress) * 100)}%` }]} />
          </View>
          <Text maxFontSizeMultiplier={1.5} style={styles.progressText}>{nextText}</Text>
        </View>
      </View>

      <View style={styles.stats}>
        <Stat label="Day streak" value={journey.streak} />
        <View style={styles.statLine} />
        <Stat label="Best streak" value={journey.best} />
        <View style={styles.statLine} />
        <Stat label="Active days" value={journey.total} />
      </View>

      <View style={styles.pass} accessible>
        <View style={styles.passIcon}><RestIcon size={20} /></View>
        <View style={styles.passCopy}>
          <Text style={styles.passTitle}>
            {journey.passes === 0 ? 'No rest day passes yet' : `${journey.passes} rest day ${journey.passes === 1 ? 'pass' : 'passes'}`}
          </Text>
          <Text style={styles.passText}>
            {DAYS_PER_PASS} active days in a row earns a pass. It covers a day off so your streak stays. You can hold {MAX_PASSES}.
          </Text>
        </View>
      </View>

      <Calendar journey={journey} />

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">Milestones</Text>
        <Text style={styles.small}>
          {journey.nextMilestone
            ? `Next up: ${journey.nextMilestone} days, ${journey.nextMilestone - journey.streak} to go`
            : 'You’ve reached every one'}
        </Text>
        <View style={styles.badges}>
          {MILESTONES.map((days) => {
            const reached = journey.best >= days;
            return (
              <View key={days} style={styles.badge} accessible accessibilityLabel={`${days} day streak, ${reached ? 'reached' : 'not yet'}`}>
                <MilestoneBadge days={days} size={62} locked={!reached} />
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">Wardrobe</Text>
        <Text style={styles.small}>Tap to dress Kaki. Tap again to take it off.</Text>
        <Wardrobe journey={journey} />
      </View>
    </>
  );
}

export function JourneySheet({ visible, journey, onClose }: { visible: boolean; journey: Journey; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [opened, setOpened] = useState(0);
  // Always opens on this month.
  useEffect(() => {
    if (visible) setOpened((count) => count + 1);
  }, [visible]);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.sheet}>
        <View style={styles.top}>
          <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">Your journey</Text>
          <Pressable onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Close">
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>
        <ScrollView
          key={opened}
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xxl }]}
          showsVerticalScrollIndicator={false}
        >
          <Body journey={journey} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.background },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingLeft: spacing.xl, paddingRight: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
  title: { flex: 1, fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.5, color: colors.ink },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.lg },
  hero: { alignItems: 'center', gap: spacing.sm },
  stage: { fontSize: 25, lineHeight: 31, fontWeight: '800', letterSpacing: -0.6, color: colors.ink, textAlign: 'center' },
  progress: { alignSelf: 'stretch', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xxl },
  track: { alignSelf: 'stretch', height: 10, borderRadius: 5, backgroundColor: colors.surfacePressed, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5, backgroundColor: colors.primary },
  progressText: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.inkSecondary, textAlign: 'center', ...tabularNums },
  stats: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.lg, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.soft },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingHorizontal: spacing.sm },
  statLine: { width: 1, height: 36, backgroundColor: colors.divider },
  statValue: { fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -0.6, color: colors.ink, textAlign: 'center', ...tabularNums },
  statLabel: { fontSize: 13, lineHeight: 17, color: colors.inkSecondary, textAlign: 'center' },
  pass: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.fatBorder, backgroundColor: colors.fatSoft },
  passIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  passCopy: { flex: 1, gap: 2 },
  passTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.fatDark },
  passText: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  card: { padding: spacing.sm, paddingBottom: spacing.md, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.soft },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: spacing.xs },
  monthCopy: { flex: 1, alignItems: 'center' },
  month: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrowOff: { opacity: 0.25 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, alignItems: 'center', paddingVertical: spacing.xs },
  weekdayText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.inkMuted },
  day: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  dayDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayDone: { backgroundColor: colors.primary },
  dayPass: { backgroundColor: colors.fatSoft, borderWidth: 1, borderColor: colors.fatBorder },
  dayToday: { borderWidth: 2, borderColor: colors.primary },
  dayText: { fontSize: 14, fontWeight: '500', color: colors.inkSecondary, ...tabularNums },
  dayTextDone: { fontWeight: '700', color: colors.inkInverse },
  dayTextPass: { fontWeight: '700', color: colors.fatDark },
  dayTextFuture: { color: colors.borderStrong },
  section: { gap: spacing.xs },
  heading: { fontSize: 18, lineHeight: 23, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  small: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary, ...tabularNums },
  badges: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md, paddingTop: spacing.sm },
  badge: { width: '25%', alignItems: 'center' },
  wardrobe: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingTop: spacing.sm },
  // Three to a row at any width: the leftover space is shared out.
  outfit: { flexGrow: 1, flexBasis: '30%', minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: spacing.md, paddingHorizontal: spacing.xs, borderRadius: radii.lg, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  outfitWorn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  outfitLocked: { backgroundColor: colors.surfaceSubtle, borderColor: colors.surfaceSubtle },
  outfitName: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  outfitNote: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary, textAlign: 'center' },
  outfitNoteWorn: { fontWeight: '700', color: colors.primaryDark },
  pressed: { opacity: 0.7 },
});
