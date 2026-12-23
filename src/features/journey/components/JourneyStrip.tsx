import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckIcon } from '../../../components/AppIcons';
import { useApp } from '../../../context/AppContext';
import { getSgtClock } from '../../../db/repository';
import { colors, radii, spacing } from '../../../theme/tokens';
import { weekView, type DayCell } from '../engine';
import { MyKaki, useJourney } from '../look';
import { comebackLine, kakiFace } from '../today';
import { RestIcon } from './RestIcon';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function Dot({ cell }: { cell: DayCell }) {
  const done = cell.status === 'done';
  const pass = cell.status === 'pass';
  return (
    <View
      style={[
        styles.dot,
        done && styles.done,
        pass && styles.pass,
        cell.status === 'future' && styles.future,
        cell.isToday && !done && styles.today,
      ]}
    >
      {done ? <CheckIcon size={13} color={colors.inkInverse} strokeWidth={3} /> : pass ? <RestIcon size={12} /> : null}
    </View>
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
  const line = comebackLine(journey);
  const label = [
    `${journey.streak} day streak.`,
    `${doneCount} active ${doneCount === 1 ? 'day' : 'days'} this week.`,
    journey.todayDone ? 'Today is logged.' : 'Today is still open.',
    line ?? '',
  ].join(' ');

  return (
    <Pressable
      onPress={openJourney}
      style={({ pressed }) => [styles.strip, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens your journey"
    >
      <View style={styles.row}>
        <MyKaki size={44} face mood={kakiFace(journey, getSgtClock().hour)} />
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
      </View>
      {line ? <Text maxFontSizeMultiplier={1.5} style={styles.line}>{line}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Pulled up a little: the date row above already has room under it.
  strip: { minHeight: 48, marginTop: -spacing.xs, gap: spacing.xs, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  week: { flex: 1, flexDirection: 'row' },
  day: { flex: 1, alignItems: 'center', gap: 3 },
  letter: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: colors.inkMuted },
  letterToday: { color: colors.primaryDark, fontWeight: '800' },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfacePressed },
  done: { backgroundColor: colors.primary },
  pass: { backgroundColor: colors.fatSoft, borderWidth: 1, borderColor: colors.fatBorder },
  future: { backgroundColor: colors.surfaceSubtle },
  today: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.primary },
  line: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.primaryDark, paddingHorizontal: spacing.xs, borderRadius: radii.sm },
  pressed: { opacity: 0.7 },
});
