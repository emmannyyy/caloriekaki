import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '../../context/AppContext';
import { playTap } from '../../services/feedback';
import { healthConnectHintCopy, healthPlatformName, healthSourcesCopy, phoneLabel } from '../../services/platformCopy';
import { getHealthPromptHidden, setHealthPromptHidden } from '../../services/secureKeys';
import { colors, radii, shadows, spacing } from '../../theme/tokens';
import { CheckIcon, HeartIcon, XIcon } from '../AppIcons';
import { useConnectHealth } from './HealthCard';

/** On Today until it's connected or closed. It stays in Profile and Train either way. */
export function HealthPrompt() {
  const { health } = useApp();
  const { busy, connect } = useConnectHealth();
  // Starts hidden, so someone who closed it never sees it flash.
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let live = true;
    void getHealthPromptHidden().then((value) => {
      if (live) setHidden(value);
    });
    return () => {
      live = false;
    };
  }, []);
  if (hidden || !health.available || health.connected) return null;
  const platform = healthPlatformName();
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <HeartIcon size={20} color={colors.primary} />
        </View>
        <View style={styles.copy}>
          <Text maxFontSizeMultiplier={1.5} style={styles.title}>Connect {platform}</Text>
          <Text maxFontSizeMultiplier={1.5} style={styles.text}>See your steps, workouts and sleep here. You don’t need a watch.</Text>
        </View>
        <Pressable
          onPress={() => {
            playTap();
            setHidden(true);
            void setHealthPromptHidden(true).catch(() => undefined);
          }}
          hitSlop={12}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel={`Hide the ${platform} card`}
        >
          <XIcon size={15} color={colors.inkMuted} />
        </Pressable>
      </View>
      <Pressable
        onPress={() => {
          playTap();
          void connect();
        }}
        disabled={busy}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Connect ${platform}`}
      >
        {busy ? <ActivityIndicator size="small" color={colors.inkInverse} /> : <Text maxFontSizeMultiplier={1.4} style={styles.buttonText}>Connect</Text>}
      </Pressable>
    </View>
  );
}

/** What connecting brings, shown while someone sets up their plan. */
export function HealthIntro() {
  const platform = healthPlatformName();
  const rows = [
    { title: 'Steps', text: `Counted by your ${phoneLabel()}, even without a watch.` },
    { title: 'Workouts', text: `They show up by themselves. ${healthSourcesCopy()} all work.` },
    { title: 'Sleep and heart rate', text: 'See how today compares with your own usual.' },
  ];
  return (
    <View style={styles.intro}>
      <View style={styles.perks}>
        {rows.map((row) => (
          <View key={row.title} style={styles.perk}>
            <View style={styles.check}>
              <CheckIcon size={13} color={colors.protein} strokeWidth={2.8} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.title}>{row.title}</Text>
              <Text style={styles.text}>{row.text}</Text>
            </View>
          </View>
        ))}
      </View>
      <Text style={styles.text}>{healthConnectHintCopy()}</Text>
      <Text style={styles.text}>
        What we read from {platform} stays on this phone. It isn’t sent to Kaki’s AI or to us. Workouts you log here are added to {platform}.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.lg,
    gap: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.ink },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 46, borderRadius: radii.lg, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15.5, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.8 },
  intro: { gap: spacing.lg },
  perks: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.lg,
    ...shadows.soft,
  },
  perk: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  check: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.proteinSoft, alignItems: 'center', justifyContent: 'center' },
});
