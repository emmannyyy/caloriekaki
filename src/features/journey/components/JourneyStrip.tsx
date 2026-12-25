import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useEffect, useRef } from 'react';
import { CheckIcon, ChevronRightIcon } from '../../../components/AppIcons';
import { useApp } from '../../../context/AppContext';
import { colors, spacing } from '../../../theme/tokens';
import { nextUnlock, weekView, type DayCell } from '../engine';
import { useJourney } from '../look';
import { comebackLine } from '../today';
import { useReduceMotion } from '../useReduceMotion';
import { RestIcon } from './RestIcon';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function Dot({ cell }: { cell: DayCell }) {
  const done = cell.status === 'done';
  const pass = cell.status === 'pass';
  const reduce = useReduceMotion();
  const pop = useRef(new Animated.Value(1)).current;
  const wasDone = useRef(done);
  useEffect(() => {
    const filled = done && !wasDone.current;
    wasDone.current = done;
    if (!filled || reduce) return;
    pop.setValue(0.4);
    Animated.spring(pop, { toValue: 1, delay: 500, friction: 4, tension: 90, useNativeDriver: true }).start();
  }, [done, pop, reduce]);
  return (
    <Animated.View
      style={[
        styles.dot,
        done && styles.done,
        pass && styles.pass,
        cell.status === 'future' && styles.future,
        cell.isToday && !done && styles.today,
        { transform: [{ scale: pop }] },
      ]}
    >
      {done ? <CheckIcon size={13} color={colors.inkInverse} strokeWidth={3} /> : pass ? <RestIcon size={12} /> : null}
    </Animated.View>
  );
}

/** This week at a glance. The whole row opens the journey. */
export function JourneyStrip() {
  const { journey } = useApp();
  const { openJourney } = useJourney();
  // Same height while loading, so the rings below don't jump.
  if (!journey) return <View style={styles.strip} />;

  const week = weekView(journey);
  const doneCount = week.filter((cell) => cell.status === 'done').length;
  const line = comebackLine(journey) ?? nextUnlock(journey)?.text ?? `Best streak ${journey.best} days`;
  const label = [
    `${journey.streak} day streak.`,
    `${doneCount} active ${doneCount === 1 ? 'day' : 'days'} this week.`,
    journey.todayDone ? 'Today is logged.' : 'Today is still open.',
    line,
  ].join(' ');

  return (
    <Pressable
      onPress={() => openJourney('journey')}
      style={({ pressed }) => [styles.strip, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens your journey"
    >
      <View style={styles.week}>
        {week.map((cell, index) => (
          <View key={cell.day} style={styles.day}>
            <Text maxFontSizeMultiplier={1.2} style={[styles.letter, cell.isToday && styles.letterToday]}>
              {LETTERS[index]}
            </Text>
            <Dot cell={cell} />
          </View>
        ))}
      </View>
      <View style={styles.next}>
        <Text maxFontSizeMultiplier={1.5} style={styles.line}>{line}</Text>
        <ChevronRightIcon size={14} color={colors.primaryDark} strokeWidth={2.4} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Pulled up a little: the date row above already has room under it.
  strip: { minHeight: 72, marginTop: -spacing.xs, gap: spacing.sm, justifyContent: 'center' },
  week: { flexDirection: 'row' },
  day: { flex: 1, alignItems: 'center', gap: 3 },
  letter: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: colors.inkMuted },
  letterToday: { color: colors.primaryDark, fontWeight: '800' },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfacePressed },
  done: { backgroundColor: colors.primary },
  pass: { backgroundColor: colors.fatSoft, borderWidth: 1, borderColor: colors.fatBorder },
  future: { backgroundColor: colors.surfaceSubtle },
  today: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.primary },
  next: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 },
  line: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.primaryDark, textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
