import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppContext';
import { useHoldCelebrations } from '../../features/journey';
import { playGoalComplete, playTap } from '../../services/feedback';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import { ChevronRightIcon, HeartIcon, XIcon } from '../AppIcons';

/** Where each brand's own app turns on its link to Apple Health. */
const DEVICES = [
  { name: 'Apple Watch', how: 'Works straight away.' },
  { name: 'WHOOP', how: 'In the WHOOP app, look for Apple Health under integrations. Workouts, sleep and resting heart rate come across.' },
  { name: 'Fitbit', how: 'In the Google Health app (it replaced Fitbit), connect Apple Health. It updates when you open that app.' },
  { name: 'Garmin, Oura, Polar, Amazfit and others', how: 'Turn on Apple Health in that brand’s app.' },
  { name: 'PineTime (open source)', how: 'Turn on Apple Health in the InfiniLink app.' },
];

const asHours = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

export function HealthCard({ compact = false }: { compact?: boolean }) {
  const { health } = useApp();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  useHoldCelebrations(open);
  const [busy, setBusy] = useState(false);
  if (!health.available) return null;

  const connect = async () => {
    setBusy(true);
    const ok = await health.connect();
    setBusy(false);
    if (ok) playGoalComplete();
    else Alert.alert('Couldn’t open Apple Health', 'Please try again. If it keeps happening, restart your phone.');
  };

  const { day } = health;
  const stats = [
    { label: 'Steps', value: day?.steps != null ? day.steps.toLocaleString('en-SG') : null },
    { label: 'Active kcal', value: day?.activeKcal != null ? day.activeKcal.toLocaleString('en-SG') : null },
    { label: 'Sleep', value: day?.asleepMin != null ? asHours(day.asleepMin) : null },
    { label: 'Resting HR', value: day?.restingHr != null ? String(day.restingHr) : null },
  ].filter((stat): stat is { label: string; value: string } => stat.value !== null);

  return (
    <>
      <Pressable
        onPress={() => {
          playTap();
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={health.connected ? 'Apple Health, connected' : 'Connect a watch or Apple Health'}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      >
        {health.connected && stats.length > 0 ? (
          <View style={styles.stats}>
            {stats.map((stat) => (
              <View key={stat.label} style={styles.stat}>
                <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{stat.value}</Text>
                <Text style={styles.statLabel} numberOfLines={1}>{stat.label}</Text>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.row}>
            <HeartIcon size={20} color={colors.primary} />
            <View style={styles.copy}>
              <Text style={styles.title}>{health.connected ? 'Apple Health connected' : 'Connect your watch'}</Text>
              <Text style={styles.text}>
                {health.connected
                  ? health.syncing ? 'Looking for new data…' : 'No data yet today. Tap for help.'
                  : compact ? 'Apple Watch, WHOOP, Fitbit and more' : 'Workouts, steps and sleep from Apple Watch, WHOOP, Fitbit and more.'}
              </Text>
            </View>
            <ChevronRightIcon size={18} color={colors.inkMuted} />
          </View>
        )}
      </Pressable>

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>Watch and Apple Health</Text>
            <Pressable onPress={() => setOpen(false)} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: insets.bottom + spacing.xxl }]}>
            <Text style={styles.lead}>
              Most watches and bands save to Apple Health. Connect it once and your workouts appear here by themselves.
            </Text>

            {health.connected ? (
              <View style={styles.block}>
                <Text style={styles.text}>
                  {health.lastSync ? `Last updated ${new Date(health.lastSync).toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' })}.` : 'Not updated yet.'}
                  {' '}It also updates whenever you open the app.
                </Text>
                <Pressable
                  onPress={() => {
                    playTap();
                    void health.sync();
                  }}
                  disabled={health.syncing}
                  style={({ pressed }) => [styles.button, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  {health.syncing ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Update now</Text>}
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => void connect()} disabled={busy} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
                {busy ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Connect Apple Health</Text>}
              </Pressable>
            )}

            <View style={styles.block}>
              <Text style={styles.heading}>Set up your device</Text>
              {DEVICES.map((device) => (
                <View key={device.name} style={styles.device}>
                  <Text style={styles.deviceName}>{device.name}</Text>
                  <Text style={styles.text}>{device.how}</Text>
                </View>
              ))}
            </View>

            <View style={styles.block}>
              <Text style={styles.heading}>How it’s used</Text>
              <Text style={styles.text}>
                Log a workout here that your watch also recorded, and we keep one entry with the watch’s calories.
              </Text>
              <Text style={styles.text}>
                Only workouts count as calories burned. Your daily target already allows for steps and normal movement.
              </Text>
              <Text style={styles.text}>Watch calories are estimates too, so treat them as a guide.</Text>
              <Text style={styles.text}>
                What we read from Apple Health stays on this phone. It isn’t sent to Kaki’s AI or to us. Workouts you log here are added to Apple Health.
              </Text>
            </View>

            {health.connected ? (
              <View style={styles.block}>
                <Text style={styles.heading}>Something missing?</Text>
                <Text style={styles.text}>
                  In the Health app, tap your picture, then Privacy, then Apps, then Otterly Fit, and turn on what you want to share.
                </Text>
                <Pressable onPress={() => void Linking.openURL('x-apple-health://')} style={styles.link} accessibilityRole="button">
                  <Text style={styles.linkText}>Open the Health app</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    Alert.alert('Disconnect Apple Health?', 'Workouts already here stay in your log.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Disconnect', style: 'destructive', onPress: () => void health.disconnect() },
                    ])
                  }
                  style={styles.link}
                  accessibilityRole="button"
                >
                  <Text style={[styles.linkText, { color: colors.danger }]}>Disconnect</Text>
                </Pressable>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  stats: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1, gap: 2 },
  statValue: { fontSize: 18, lineHeight: 23, fontWeight: '700', color: colors.ink, ...tabularNums },
  statLabel: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary },
  sheet: { flex: 1, backgroundColor: colors.background },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  sheetTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  sheetBody: { paddingHorizontal: spacing.lg, gap: spacing.xl },
  lead: { fontSize: 16, lineHeight: 23, color: colors.ink },
  block: { gap: spacing.md },
  heading: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  device: { gap: 2 },
  deviceName: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  button: { minHeight: 50, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
});
