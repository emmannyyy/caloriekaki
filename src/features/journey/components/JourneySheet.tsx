import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeftIcon, ChevronRightIcon, ShareIcon, XIcon } from '../../../components/AppIcons';
import { ClamIcon, MilestoneBadge, Kaki } from '../../../components/kaki';
import { playTap } from '../../../services/feedback';
import { pageSheetTopInset } from '../../../theme/platform';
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
import { useJourney, type JourneyTab, type RecapCardFormat } from '../look';
import { BadgeCabinetView } from './BadgeCabinetView';
import { InviteFriendsView } from './InviteFriendsView';
import { KakiShopView } from './KakiShopView';
import { RestIcon } from './RestIcon';
import { TapKaki } from './TapKaki';
import { WeeklyRecapView } from './WeeklyRecapView';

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

function Wardrobe({ journey, onWear }: { journey: Journey; onWear: () => void }) {
  const { look, wear } = useJourney();
  // Opens with what Kaki has on in view.
  const [start] = useState(() => ({ x: Math.max(0, OUTFITS.findIndex((entry) => entry.id === look.outfit) - 1) * 120, y: 0 }));
  return (
    <ScrollView horizontal contentOffset={start} showsHorizontalScrollIndicator={false} style={styles.rail} contentContainerStyle={styles.wardrobe}>
      {OUTFITS.map((entry) => {
        const unlocked = isOutfitUnlocked(entry.id, journey);
        const worn = unlocked && look.outfit === entry.id;
        return (
          <Pressable
            key={entry.id}
            onPress={() => {
              playTap();
              wear(worn ? 'none' : entry.id);
              if (!worn) onWear();
            }}
            disabled={!unlocked}
            style={({ pressed }) => [styles.outfit, worn && styles.outfitWorn, !unlocked && styles.outfitLocked, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: worn, disabled: !unlocked }}
            accessibilityLabel={unlocked ? `${entry.name}${worn ? ', wearing' : ''}` : `${entry.name}, locked. Unlocks at ${unlockText(entry)}`}
            accessibilityHint={unlocked ? (worn ? 'Takes it off' : 'Puts it on Kaki') : undefined}
          >
            <Kaki size={84} stage={look.stage} outfit={entry.id} silhouette={!unlocked} />
            <Text maxFontSizeMultiplier={1.25} style={styles.outfitName} numberOfLines={1}>{entry.name}</Text>
            <Text maxFontSizeMultiplier={1.25} style={[styles.outfitNote, worn && styles.outfitNoteWorn]} numberOfLines={2}>
              {worn ? 'Wearing' : unlocked ? 'Tap to wear' : unlockText(entry)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Every size Kaki grows through, the ones ahead as shadows. */
function Growth({ journey }: { journey: Journey }) {
  const now = STAGES.findIndex((entry) => entry.id === journey.stage);
  return (
    <View style={styles.growth}>
      {STAGES.map((entry, index) => {
        const reached = index <= now;
        return (
          <View
            key={entry.id}
            style={styles.growthStep}
            accessible
            accessibilityLabel={`${entry.name}, ${index === now ? 'now' : reached ? 'reached' : `at ${entry.at} active days`}`}
          >
            {index > 0 ? <View style={[styles.growthLine, styles.growthBefore, reached && styles.growthLineOn]} /> : null}
            {index < STAGES.length - 1 ? <View style={[styles.growthLine, styles.growthAfter, index < now && styles.growthLineOn]} /> : null}
            <View style={[styles.growthFace, reached && styles.growthFaceOn, index === now && styles.growthFaceNow]}>
              <Kaki size={44} face stage={entry.id} silhouette={!reached} />
            </View>
            <Text maxFontSizeMultiplier={1.15} style={[styles.growthName, index === now && styles.growthNameNow]} numberOfLines={1} adjustsFontSizeToFit>
              {entry.name}
            </Text>
            <Text maxFontSizeMultiplier={1.15} style={styles.growthAt} numberOfLines={1}>
              {index === now ? 'Now' : entry.at === 0 ? 'Start' : `${entry.at} days`}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Body({
  journey,
  moving,
  onOpenTab,
}: {
  journey: Journey;
  moving: boolean;
  onOpenTab: (tab: JourneyTab) => void;
}) {
  const { height } = useWindowDimensions();
  const { clams, weeklyVibe, badges, referralStatus } = useJourney();
  const [dressed, setDressed] = useState(0);
  const stage = STAGES.find((entry) => entry.id === journey.stage)!;
  const next = journey.nextStage;
  const progress = next ? (journey.total - stage.at) / (next.at - stage.at) : 1;
  const nextText = next ? `${plural(next.at - journey.total, 'more active day')} to ${next.name}` : 'Fully grown. What a journey!';
  const unlocked = OUTFITS.filter((entry) => isOutfitUnlocked(entry.id, journey)).length;
  const earnedBadgesCount = badges.badges.filter((b) => b.earned).length + MILESTONES.filter((d) => journey.best >= d).length;
  const totalBadgesCount = badges.badges.length + MILESTONES.length;

  return (
    <>
      <View style={styles.hero}>
        <View style={styles.heroTopRow}>
          <View style={styles.vibeBadge}>
            <Text maxFontSizeMultiplier={1.2} style={styles.vibeBadgeText}>{weeklyVibe.badgeLabel} week</Text>
          </View>
          <Pressable
            onPress={() => {
              playTap();
              onOpenTab('shop');
            }}
            style={styles.clamBadge}
            accessibilityRole="button"
            accessibilityLabel={`${clams.balance} clams, open shop`}
          >
            <ClamIcon size={14} />
            <Text maxFontSizeMultiplier={1.2} style={styles.clamBadgeText}>{clams.balance.toLocaleString('en-SG')}</Text>
          </Pressable>
        </View>
        <View style={styles.heroKakiBox}>
          <TapKaki
            size={height < 700 ? 156 : 192}
            pose={weeklyVibe.vibe === 'rested' ? 'float' : journey.todayDone ? 'cheer' : 'wave'}
            mood={weeklyVibe.vibe === 'rested' ? 'sleepy' : journey.todayDone ? 'proud' : 'happy'}
            cue={dressed}
            moving={moving}
          />
        </View>
        <Text maxFontSizeMultiplier={1.4} style={styles.stage}>Kaki the {stage.name}</Text>
        <Text maxFontSizeMultiplier={1.4} style={styles.vibeLine}>{weeklyVibe.shortLine}</Text>
        <View style={styles.progress} accessible accessibilityLabel={nextText}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round(Math.max(0.04, progress) * 100)}%` }]} />
          </View>
          <Text maxFontSizeMultiplier={1.5} style={styles.progressText}>{nextText}</Text>
        </View>
        <View style={styles.quickRow}>
          <Pressable
            onPress={() => {
              playTap();
              onOpenTab('recap');
            }}
            style={({ pressed }) => [styles.quickBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <ShareIcon size={15} color={colors.primaryDark} />
            <Text maxFontSizeMultiplier={1.2} style={styles.quickBtnText}>Share recap</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              playTap();
              onOpenTab('invite');
            }}
            style={({ pressed }) => [styles.quickBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text maxFontSizeMultiplier={1.2} style={styles.quickBtnText}>
              {referralStatus?.code ? `Invite · ${referralStatus.code}` : 'Bring your friends'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.stats}>
        <Stat label="Day streak" value={journey.streak} />
        <View style={styles.statLine} />
        <Stat label="Best streak" value={journey.best} />
        <View style={styles.statLine} />
        <Stat label="Active days" value={journey.total} />
      </View>

      <View style={styles.section}>
        <View style={styles.headingRow}>
          <Text maxFontSizeMultiplier={1.6} style={styles.heading} accessibilityRole="header">Wardrobe</Text>
          <Pressable onPress={() => onOpenTab('shop')} hitSlop={8} accessibilityRole="button">
            <Text maxFontSizeMultiplier={1.4} style={styles.linkText}>Open shop · {unlocked}/{OUTFITS.length}</Text>
          </Pressable>
        </View>
        <Wardrobe journey={journey} onWear={() => setDressed((count) => count + 1)} />
      </View>

      <View style={styles.section}>
        <Text maxFontSizeMultiplier={1.6} style={styles.heading} accessibilityRole="header">Growing up</Text>
        <Growth journey={journey} />
      </View>

      <View style={styles.section}>
        <View style={styles.headingRow}>
          <Text maxFontSizeMultiplier={1.6} style={styles.heading} accessibilityRole="header">Badges</Text>
          <Pressable onPress={() => onOpenTab('badges')} hitSlop={8} accessibilityRole="button">
            <Text maxFontSizeMultiplier={1.4} style={styles.linkText}>See all · {earnedBadgesCount}/{totalBadgesCount}</Text>
          </Pressable>
        </View>
        <Text maxFontSizeMultiplier={1.8} style={styles.small}>
          {journey.nextMilestone
            ? `Next streak badge: ${journey.nextMilestone} days, ${journey.nextMilestone - journey.streak} to go`
            : 'You’ve reached every streak badge'}
        </Text>
        <View style={styles.badges}>
          {MILESTONES.map((days) => {
            const reached = journey.best >= days;
            return (
              <View key={days} style={styles.badge} accessible accessibilityLabel={`${days} day streak, ${reached ? 'reached' : 'not yet'}`}>
                <MilestoneBadge days={days} size={70} locked={!reached} />
              </View>
            );
          })}
        </View>
      </View>

      <Calendar journey={journey} />

      <View style={styles.pass} accessible>
        <View style={styles.passIcon}><RestIcon size={20} /></View>
        <View style={styles.passCopy}>
          <Text maxFontSizeMultiplier={1.8} style={styles.passTitle}>
            {journey.passes === 0 ? 'No rest day passes yet' : `${journey.passes} rest day ${journey.passes === 1 ? 'pass' : 'passes'}`}
          </Text>
          <Text maxFontSizeMultiplier={1.8} style={styles.passText}>
            A pass covers a day off so your streak stays. Every {DAYS_PER_PASS} active days in a row earns one, and you can hold {MAX_PASSES}.
          </Text>
        </View>
      </View>
    </>
  );
}

const MAIN_TABS: ReadonlyArray<{ id: 'journey' | 'shop' | 'badges'; label: string }> = [
  { id: 'journey', label: 'Journey' },
  { id: 'shop', label: 'Shop' },
  { id: 'badges', label: 'Badges' },
];

const SHEET_TITLES: Record<JourneyTab, string> = {
  journey: 'Kaki world',
  shop: 'Kaki’s shop',
  badges: 'Badge cabinet',
  recap: 'Weekly recap',
  invite: 'Bring your friends',
};

export function JourneySheet({
  visible,
  journey,
  initialTab = 'journey',
  initialRecapFormat,
  onClose,
}: {
  visible: boolean;
  journey: Journey;
  initialTab?: JourneyTab;
  initialRecapFormat?: RecapCardFormat;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<import('react').ComponentRef<typeof ScrollView>>(null);
  const [opened, setOpened] = useState(0);
  const [tab, setTab] = useState<JourneyTab>(initialTab);
  // Kaki holds still once scrolled out of sight.
  const [atTop, setAtTop] = useState(true);
  // Always opens on this month and the requested tab.
  useEffect(() => {
    if (!visible) return;
    setOpened((count) => count + 1);
    setTab(initialTab);
    setAtTop(true);
  }, [initialTab, visible]);

  const isSubpage = tab === 'recap' || tab === 'invite';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => (isSubpage ? setTab('journey') : onClose())}>
      <View style={[styles.sheet, { paddingTop: pageSheetTopInset(insets.top) }]}>
        <View style={styles.top}>
          {isSubpage ? (
            <Pressable
              onPress={() => {
                playTap();
                setTab('journey');
              }}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Back to Kaki world"
            >
              <ChevronLeftIcon size={20} color={colors.ink} />
            </Pressable>
          ) : null}
          <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">
            {SHEET_TITLES[tab]}
          </Text>
          <Pressable onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Close">
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        {!isSubpage ? (
          <View style={styles.tabRow}>
            {MAIN_TABS.map((entry) => {
              const active = tab === entry.id;
              return (
                <Pressable
                  key={entry.id}
                  onPress={() => {
                    playTap();
                    setTab(entry.id);
                    setAtTop(true);
                  }}
                  style={[styles.tabBtn, active && styles.tabBtnActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text maxFontSizeMultiplier={1.2} style={[styles.tabText, active && styles.tabTextActive]}>
                    {entry.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* The friend's code box sits low on the page. iOS scrolls it clear of the keyboard; Android needs the room made. */}
        <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          automaticallyAdjustKeyboardInsets
          key={`${opened}-${tab}`}
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xxl }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={100}
          onScroll={({ nativeEvent }) => setAtTop(nativeEvent.contentOffset.y < 240)}
        >
          {tab === 'journey' ? <Body journey={journey} moving={atTop} onOpenTab={setTab} /> : null}
          {tab === 'shop' ? <KakiShopView journey={journey} onOpenInvite={() => setTab('invite')} /> : null}
          {tab === 'badges' ? <BadgeCabinetView journey={journey} /> : null}
          {tab === 'recap' ? <WeeklyRecapView journey={journey} initialFormat={initialRecapFormat} /> : null}
          {tab === 'invite' ? (
            <InviteFriendsView
              onInputFocus={
                Platform.OS === 'android'
                  ? () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 260)
                  : undefined
              }
            />
          ) : null}
        </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboard: { flex: 1 },
  sheet: { flex: 1, backgroundColor: colors.background },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingLeft: spacing.xl, paddingRight: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
  title: { flex: 1, fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.5, color: colors.ink },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.lg },
  tabRow: {
    flexDirection: 'row',
    gap: 4,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xs,
    padding: 4,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  tabBtn: { flex: 1, minHeight: 36, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  tabBtnActive: { backgroundColor: colors.surface, ...shadows.soft },
  tabText: { fontSize: 13.5, fontWeight: '700', color: colors.inkSecondary },
  tabTextActive: { color: colors.ink },
  hero: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.lg, borderRadius: radii.xxl, borderWidth: 1, borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
  heroTopRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs },
  vibeBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primaryBorder },
  vibeBadgeText: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  clamBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill, backgroundColor: colors.carbsSoft, borderWidth: 1, borderColor: colors.carbsBorder },
  clamBadgeText: { fontSize: 12.5, fontWeight: '800', color: colors.carbsDark, ...tabularNums },
  heroKakiBox: { borderRadius: radii.xl, overflow: 'hidden' },
  vibeLine: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary, textAlign: 'center', paddingHorizontal: spacing.md },
  quickRow: { alignSelf: 'stretch', flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingTop: spacing.xs },
  quickBtn: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radii.md, borderWidth: 1, borderColor: colors.primaryBorder, backgroundColor: colors.surface },
  quickBtnText: { fontSize: 13.5, fontWeight: '700', color: colors.primaryDark },
  linkText: { fontSize: 13.5, fontWeight: '700', color: colors.primaryDark, ...tabularNums },
  stage: { fontSize: 25, lineHeight: 31, fontWeight: '800', letterSpacing: -0.6, color: colors.ink, textAlign: 'center' },
  progress: { alignSelf: 'stretch', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xxl },
  track: { alignSelf: 'stretch', height: 12, borderRadius: 6, backgroundColor: colors.surface, overflow: 'hidden' },
  fill: { height: 12, borderRadius: 6, backgroundColor: colors.primary },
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
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  heading: { fontSize: 18, lineHeight: 23, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  small: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary, ...tabularNums },
  badges: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md, paddingTop: spacing.sm },
  badge: { width: '25%', alignItems: 'center' },
  // Runs to the screen edges, so the next outfit peeks in.
  rail: { marginHorizontal: -spacing.lg },
  wardrobe: { gap: spacing.sm, paddingTop: spacing.sm, paddingHorizontal: spacing.lg },
  outfit: { width: 112, overflow: 'hidden', alignItems: 'center', gap: 2, paddingTop: spacing.xs, paddingBottom: spacing.md, paddingHorizontal: spacing.xs, borderRadius: radii.lg, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  outfitWorn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  outfitLocked: { backgroundColor: colors.surfaceSubtle, borderColor: colors.surfaceSubtle },
  growth: { flexDirection: 'row', paddingTop: spacing.md },
  growthStep: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
  growthLine: { position: 'absolute', top: 27, width: '50%', height: 4, backgroundColor: colors.surfacePressed },
  growthBefore: { left: 0 },
  growthAfter: { right: 0 },
  growthLineOn: { backgroundColor: colors.primary },
  growthFace: { width: 58, height: 58, borderRadius: 29, marginBottom: 2, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surfacePressed, backgroundColor: colors.surfaceSubtle },
  growthFaceOn: { borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
  growthFaceNow: { borderWidth: 3, borderColor: colors.primary },
  growthName: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.inkSecondary },
  growthNameNow: { fontWeight: '800', color: colors.primaryDark },
  growthAt: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary, ...tabularNums },
  outfitName: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  outfitNote: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary, textAlign: 'center' },
  outfitNoteWorn: { fontWeight: '700', color: colors.primaryDark },
  pressed: { opacity: 0.7 },
});
