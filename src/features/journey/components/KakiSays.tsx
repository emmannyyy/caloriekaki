import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '../../../context/AppContext';
import type { DayState } from '../../../services/dayCoach';
import { playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing } from '../../../theme/tokens';
import { MyKaki, useJourney } from '../look';
import { kakiNow } from '../today';

/** Long enough to be seen after the scan sheet has closed. */
const REACT_MS = 9000;

/** What was logged for today in the last few seconds, by watching the counts go up. */
function useJustLogged(): 'meal' | 'workout' | null {
  const { recentWorkouts, todayDateKey, todaySummary } = useApp();
  const [just, setJust] = useState<'meal' | 'workout' | null>(null);
  const workouts = recentWorkouts.filter((workout) => workout.dateKey === todayDateKey).length;
  const meals = todaySummary.dateKey === todayDateKey ? todaySummary.meals.length : null;
  const seen = useRef({ day: todayDateKey, meals, workouts });
  useEffect(() => {
    const before = seen.current;
    seen.current = { day: todayDateKey, meals: meals ?? before.meals, workouts };
    if (before.day !== todayDateKey) return undefined;
    const next = workouts > before.workouts ? 'workout' : meals !== null && before.meals !== null && meals > before.meals ? 'meal' : null;
    if (next) setJust(next);
    return undefined;
  }, [meals, todayDateKey, workouts]);
  useEffect(() => {
    if (!just) return undefined;
    const timer = setTimeout(() => setJust(null), REACT_MS);
    return () => clearTimeout(timer);
  }, [just, meals, workouts]);
  return just;
}

/** Kaki's read on the day, in a speech bubble. Opens the coach. */
export function KakiSays({ day, onPress }: { day: DayState; onPress: () => void }) {
  const { journey, trackByHandEnabled } = useApp();
  const { weeklyVibe } = useJourney();
  const just = useJustLogged();
  const kaki = useMemo(
    () => kakiNow({ journey, day, just, byHand: trackByHandEnabled, weeklyVibe: weeklyVibe.vibe }),
    [day, journey, just, trackByHandEnabled, weeklyVibe.vibe],
  );
  return (
    <Pressable
      onPress={() => {
        playTap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Kaki says: ${kaki.line} Open coach`}
    >
      <View style={styles.kakiFrame}>
        <MyKaki size={92} pose={kaki.pose} mood={kaki.mood} animated rest={8} />
      </View>
      <View style={styles.bubble}>
        <View style={styles.tail} />
        <Text maxFontSizeMultiplier={1.6} style={styles.line}>{kaki.line}</Text>
        <View style={styles.metaRow}>
          <Text maxFontSizeMultiplier={1.6} style={styles.ask}>Ask Kaki</Text>
          <View style={styles.vibeTag}>
            <Text maxFontSizeMultiplier={1.2} style={styles.vibeTagText}>{weeklyVibe.badgeLabel} week</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginLeft: -spacing.xs },
  kakiFrame: { width: 92, height: 92, borderRadius: radii.xl, overflow: 'hidden' },
  bubble: { flex: 1, gap: 4, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.soft },
  tail: { position: 'absolute', left: -7, top: '50%', width: 13, height: 13, borderLeftWidth: 1, borderBottomWidth: 1, borderBottomLeftRadius: 3, borderColor: colors.border, backgroundColor: colors.surface, transform: [{ rotate: '45deg' }] },
  line: { fontSize: 15.5, lineHeight: 21, fontWeight: '600', color: colors.ink },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  ask: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.primaryDark },
  vibeTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radii.pill, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder },
  vibeTagText: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  pressed: { opacity: 0.8 },
});
