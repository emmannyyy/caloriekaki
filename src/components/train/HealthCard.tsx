import React, { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppContext';
import { useBodyStore } from '../../features/body/store';
import { useHoldCelebrations } from '../../features/journey';
import { playGoalComplete, playTap } from '../../services/feedback';
import { openHealthSettings, wasLastHealthAccessDenied } from '../../services/health';
import {
  healthCardSubtitleCopy,
  healthConnectHintCopy,
  healthConnectSettingsNote,
  healthDevices,
  healthFoodPermissionDeniedCopy,
  healthPlatformName,
  openHealthAppLabel,
} from '../../services/platformCopy';
import { pageSheetTopInset } from '../../theme/platform';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import { ChevronRightIcon, HeartIcon, XIcon } from '../AppIcons';

const asHours = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

/** Opens the platform health permission sheet and says so plainly when it couldn't. */
export function useConnectHealth(): { busy: boolean; connect: () => Promise<boolean> } {
  const { health } = useApp();
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    const ok = await health.connect();
    setBusy(false);
    if (ok) {
      playGoalComplete();
    } else if (await wasLastHealthAccessDenied()) {
      Alert.alert(
        `${healthPlatformName()} not connected`,
        `You didn’t allow access. You can turn it on anytime in ${healthPlatformName()}.`,
      );
    } else {
      Alert.alert(`Couldn’t open ${healthPlatformName()}`, 'Please try again. If it keeps happening, restart your phone.');
    }
    return ok;
  };
  return { busy, connect };
}

export function HealthCard({ compact = false }: { compact?: boolean }) {
  const { health, todayDateKey } = useApp();
  const { history } = useBodyStore();
  const [open, setOpen] = useState(false);
  if (!health.available) return null;

  const platform = healthPlatformName();
  const { day } = health;
  // Once Body has been read, its night is the one to show, so the two never disagree.
  const asleepMin = history ? history.nights.find((night) => night.dateKey === todayDateKey)?.asleepMin ?? null : day?.asleepMin ?? null;
  const stats = [
    { label: 'Steps', value: day?.steps != null ? day.steps.toLocaleString('en-SG') : null },
    { label: 'Active kcal', value: day?.activeKcal != null ? day.activeKcal.toLocaleString('en-SG') : null },
    { label: 'Sleep', value: asleepMin !== null ? asHours(asleepMin) : null },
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
        accessibilityLabel={health.connected ? `${platform}, connected` : `Connect ${platform}`}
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
              <Text style={styles.title}>{health.connected ? `${platform} connected` : `Connect ${platform}`}</Text>
              <Text style={styles.text}>
                {health.connected
                  ? health.syncing ? 'Looking for new data…' : 'No data yet today. Tap for help.'
                  : healthCardSubtitleCopy(compact)}
              </Text>
            </View>
            <ChevronRightIcon size={18} color={colors.inkMuted} />
          </View>
        )}
      </Pressable>

      <HealthSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Meals and weight to Apple Health / Health Connect: its own switch and its own question. */
function FoodSwitch() {
  const { health } = useApp();
  const [busy, setBusy] = useState(false);
  const platform = healthPlatformName();
  const stop = async (remove: boolean) => {
    setBusy(true);
    const done = await health.stopFood(remove);
    setBusy(false);
    if (!done) Alert.alert('Couldn’t remove them yet', `${platform} didn’t answer. Please try again in a moment.`);
  };
  const change = async (on: boolean) => {
    playTap();
    if (!on) {
      Alert.alert(`Stop adding to ${platform}?`, `You can keep the meals and weight Otterly Fit already added there, or remove them.`, [
        { text: 'Keep them', onPress: () => void stop(false) },
        { text: 'Remove them', style: 'destructive', onPress: () => void stop(true) },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    setBusy(true);
    const ok = await health.startFood();
    setBusy(false);
    if (!ok) {
      Alert.alert('Not allowed yet', healthFoodPermissionDeniedCopy());
    }
  };
  return (
    <View style={styles.block}>
      <View style={styles.switchRow}>
        <Text style={[styles.heading, styles.copy]}>Add meals and weight to {platform}</Text>
        {busy ? <ActivityIndicator color={colors.primary} /> : (
          <Switch
            value={health.foodOn}
            onValueChange={(on) => void change(on)}
            trackColor={{ true: colors.primary, false: colors.borderStrong }}
            accessibilityLabel={`Add meals and weight to ${platform}`}
          />
        )}
      </View>
      <Text style={styles.text}>
        {health.foodOn
          ? `On. Edit or delete a meal here and ${platform} follows.`
          : 'Starts from today: calories, protein, carbs and fat, plus fibre, sugar and sodium when we know them, and any weight you type in.'}
      </Text>
    </View>
  );
}

/** Everything about the connection: turning it on, updating it, food, help and disconnecting. */
export function HealthSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { health } = useApp();
  const insets = useSafeAreaInsets();
  useHoldCelebrations(open);
  const { busy, connect } = useConnectHealth();
  const platform = healthPlatformName();
  const devices = healthDevices();
  return (
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
        <View style={[styles.sheet, { paddingTop: pageSheetTopInset(insets.top) }]}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{platform}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: insets.bottom + spacing.xxl }]}>
            <Text style={styles.lead}>
              Connect it once and your steps, workouts and sleep appear here by themselves. Most watches and bands save to {platform} too.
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
                    void health.sync({ everything: true });
                  }}
                  disabled={health.syncing}
                  style={({ pressed }) => [styles.button, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  {health.syncing ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Update now</Text>}
                </Pressable>
                {health.moreToShare ? (
                  <Pressable onPress={() => void connect()} disabled={busy} style={styles.link} accessibilityRole="button">
                    <Text style={styles.linkText}>See more from {platform}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={styles.block}>
                <Pressable onPress={() => void connect()} disabled={busy} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
                  {busy ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Connect {platform}</Text>}
                </Pressable>
                <Text style={styles.text}>{healthConnectHintCopy()}</Text>
              </View>
            )}

            {health.connected ? <FoodSwitch /> : null}

            <View style={styles.block}>
              <Text style={styles.heading}>Set up your device</Text>
              {devices.map((device) => (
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
                Only workouts count as calories burned. Your daily target already allows for steps and everyday movement.
              </Text>
              <Text style={styles.text}>Watch calories are estimates too, so treat them as a guide.</Text>
              <Text style={styles.text}>
                What we read from {platform} stays on this phone. It isn’t sent to Kaki’s AI or to us. Workouts you log here are added to {platform}, and so are meals and weight if you turn that on.
              </Text>
            </View>

            {health.connected ? (
              <View style={styles.block}>
                <Text style={styles.heading}>Something missing?</Text>
                <Text style={styles.text}>
                  {healthConnectSettingsNote()}
                </Text>
                <Pressable onPress={() => void openHealthSettings()} style={styles.link} accessibilityRole="button">
                  <Text style={styles.linkText}>{openHealthAppLabel()}</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    Alert.alert(`Disconnect ${platform}?`, `Workouts already here stay in your log. Anything Otterly Fit added to ${platform} stays there too.`, [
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
  switchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  deviceName: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  button: { minHeight: 50, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
});
