import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { playTap, playTimerDone } from '../../services/feedback';
import { cancelRestAlert, scheduleRestAlert } from '../../services/notifications';
import { formatDuration } from '../../services/workoutEngine';
import { colors, radii, shadows, spacing, tabularNums } from '../../theme/tokens';

/** Counts to a clock time, so it stays right while the phone is locked. */
export function RestTimer({ endsAt, onChange }: { endsAt: number; onChange: (endsAt: number | null) => void }) {
  const [now, setNow] = useState(Date.now());
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time < endsAt) return;
      // Coming back long after it ended needs no late buzz.
      if (time - endsAt < 3000) playTimerDone();
      change.current(null);
    };
    tick();
    const timer = setInterval(tick, 250);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background') void scheduleRestAlert(endsAt);
      if (state === 'active') void cancelRestAlert();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [endsAt]);

  const shift = (seconds: number) => {
    playTap();
    onChange(Math.max(Date.now(), endsAt + seconds * 1000));
  };

  return (
    <View style={styles.bar}>
      <View style={styles.copy} accessible accessibilityLabel={`Rest, ${Math.ceil((endsAt - now) / 1000)} seconds left`}>
        <Text style={styles.label}>Rest</Text>
        <Text style={styles.time}>{formatDuration(Math.max(0, Math.ceil((endsAt - now) / 1000)))}</Text>
      </View>
      <Pressable onPress={() => shift(-15)} style={styles.step} accessibilityRole="button" accessibilityLabel="15 seconds less rest">
        <Text style={styles.stepText}>−15</Text>
      </Pressable>
      <Pressable onPress={() => shift(15)} style={styles.step} accessibilityRole="button" accessibilityLabel="15 seconds more rest">
        <Text style={styles.stepText}>+15</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          playTap();
          onChange(null);
        }}
        style={[styles.step, styles.skip]}
        accessibilityRole="button"
      >
        <Text style={[styles.stepText, styles.skipText]}>Skip</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, paddingLeft: spacing.lg, borderRadius: radii.lg, backgroundColor: colors.ink, ...shadows.card },
  copy: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  label: { fontSize: 14, color: 'rgba(255,255,255,0.72)' },
  time: { fontSize: 22, fontWeight: '700', color: colors.inkInverse, ...tabularNums },
  step: { minWidth: 48, minHeight: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: spacing.md },
  stepText: { fontSize: 15, fontWeight: '600', color: colors.inkInverse, ...tabularNums },
  skip: { backgroundColor: colors.surface },
  skipText: { color: colors.ink },
});
