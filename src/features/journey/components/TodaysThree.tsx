import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraIcon, CheckIcon, DropletIcon, DumbbellIcon, PencilIcon, TargetIcon, UtensilsIcon } from '../../../components/AppIcons';
import { useApp } from '../../../context/AppContext';
import { playGoalComplete, playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import type { Journey } from '../engine';
import { useJourney } from '../look';
import { todaysThree, type ThreeGoal } from '../today';
import { useReduceMotion } from '../useReduceMotion';

/** The day already cheered for, so finishing again after an undo stays quiet. */
let cheeredDay: number | null = null;

function GoalIcon({ goal, byHand }: { goal: ThreeGoal; byHand: boolean }) {
  if (goal.done) return <CheckIcon size={18} color={colors.inkInverse} strokeWidth={3} />;
  const color = colors.primaryDark;
  if (goal.kind === 'meal') return byHand ? <PencilIcon size={17} color={color} /> : <CameraIcon size={18} color={color} />;
  if (goal.kind === 'second_meal') return <UtensilsIcon size={18} color={color} />;
  if (goal.kind === 'move') return <DumbbellIcon size={18} color={color} />;
  if (goal.water) return <DropletIcon size={18} color={color} />;
  return <TargetIcon size={18} color={color} />;
}

export interface TodaysThreeProps {
  onLogMeal: () => void;
  onMove: () => void;
}

/** Three small goals for today. Shown on today only. */
export function TodaysThree(props: TodaysThreeProps) {
  const { journey, selectedDateKey, todayDateKey, todaySummary } = useApp();
  if (!journey || selectedDateKey !== todayDateKey || todaySummary.dateKey !== todayDateKey) return null;
  // Keyed by day, so yesterday's finished goals can't set off today's cheer.
  return <Three key={journey.today} journey={journey} {...props} />;
}

function Three({ journey, onLogMeal, onMove }: TodaysThreeProps & { journey: Journey }) {
  const { todaySummary, goals, workoutsToday, recentWorkouts, habits, habitLogs, health, toggleHabit, todayDateKey, trackByHandEnabled } = useApp();
  const { celebrating } = useJourney();
  const reduce = useReduceMotion();
  const pop = useRef(new Animated.Value(1)).current;

  const three = useMemo(
    () =>
      todaysThree({
        journey,
        mealCount: todaySummary.mealCount,
        proteinG: todaySummary.totalProteinG,
        proteinGoalG: goals.proteinG,
        workoutsToday: workoutsToday.filter((workout) => workout.dateKey === todayDateKey).length,
        workoutDays: recentWorkouts.map((workout) => workout.dateKey),
        steps: health.day?.dateKey === todayDateKey ? health.day.steps ?? undefined : undefined,
        habits,
        habitCounts: new Map(habitLogs.filter((log) => log.dateKey === todayDateKey).map((log) => [log.habitId, log.count])),
      }),
    [goals.proteinG, habitLogs, habits, health.day, journey, recentWorkouts, todayDateKey, todaySummary, workoutsToday],
  );
  const count = three.filter((goal) => goal.done).length;
  const finished = count === three.length;

  // Everything settles for a moment after the screen appears; only a change after that is a finish.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), 1500);
    return () => clearTimeout(timer);
  }, []);
  const wasFinished = useRef(finished);
  useEffect(() => {
    const justFinished = armed && finished && !wasFinished.current;
    wasFinished.current = finished;
    if (!justFinished || cheeredDay === journey.today) return;
    cheeredDay = journey.today;
    AccessibilityInfo.announceForAccessibility('Today’s three, all done.');
    if (!reduce) {
      pop.setValue(0.9);
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 80, useNativeDriver: true }).start();
    }
    // The bigger celebration brings its own fanfare.
    if (!celebrating) setTimeout(playGoalComplete, 500);
  }, [armed, celebrating, finished, journey.today, pop, reduce]);

  const press = (goal: ThreeGoal) => {
    if (goal.kind === 'move') {
      playTap();
      onMove();
    } else if (goal.kind === 'habit' && goal.habitId) {
      playTap();
      void toggleHabit(goal.habitId, 1);
    } else {
      playTap();
      onLogMeal();
    }
  };

  if (finished) {
    return (
      <Animated.View style={[styles.finished, { transform: [{ scale: pop }] }]} accessible>
        <View style={styles.ticks}>
          {three.map((goal, index) => (
            <View key={goal.kind} style={[styles.tick, index > 0 && styles.tickNext]}>
              <CheckIcon size={16} color={colors.inkInverse} strokeWidth={3.2} />
            </View>
          ))}
        </View>
        <View style={styles.finishedCopy}>
          <Text maxFontSizeMultiplier={1.5} style={styles.finishedTitle}>Today’s three, done!</Text>
          <Text maxFontSizeMultiplier={1.5} style={styles.finishedText}>The rest of the day is yours.</Text>
        </View>
      </Animated.View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">Today’s three</Text>
        <Text maxFontSizeMultiplier={1.4} style={styles.count}>{count} of 3</Text>
      </View>
      <View style={styles.tiles}>
        {three.map((goal) => (
          <Pressable
            key={goal.kind}
            onPress={() => press(goal)}
            disabled={goal.done}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ disabled: goal.done }}
            accessibilityLabel={`${goal.title}. ${goal.done ? 'Done' : goal.detail}`}
            accessibilityHint={goal.done ? undefined : goal.kind === 'habit' ? 'Adds one' : 'Opens logging'}
          >
            <View style={[styles.icon, goal.done && styles.iconDone]}>
              <GoalIcon goal={goal} byHand={trackByHandEnabled} />
            </View>
            <Text maxFontSizeMultiplier={1.25} style={styles.tileTitle} numberOfLines={2}>{goal.title}</Text>
            <Text maxFontSizeMultiplier={1.25} style={styles.tileDetail} numberOfLines={2}>{goal.detail}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md, padding: spacing.md, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.soft },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.xs },
  title: { flexShrink: 1, fontSize: 15.5, fontWeight: '700', letterSpacing: -0.25, color: colors.ink },
  count: { fontSize: 13, fontWeight: '700', color: colors.inkSecondary, ...tabularNums },
  tiles: { flexDirection: 'row', gap: spacing.xs },
  tile: { flex: 1, minWidth: 0, minHeight: 88, alignItems: 'center', gap: 3 },
  icon: { width: 40, height: 40, borderRadius: 20, marginBottom: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  iconDone: { backgroundColor: colors.protein },
  tileTitle: { fontSize: 14, lineHeight: 18, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  tileDetail: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary, textAlign: 'center', ...tabularNums },
  finished: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.proteinBorder, backgroundColor: colors.proteinSoft },
  ticks: { flexDirection: 'row' },
  tick: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.proteinSoft, backgroundColor: colors.protein },
  tickNext: { marginLeft: -9 },
  finishedCopy: { flex: 1, gap: 2 },
  finishedTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.protein },
  finishedText: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary },
  pressed: { opacity: 0.6 },
});
