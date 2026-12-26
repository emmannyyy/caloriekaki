import React, { useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from '../context/AppContext';
import { redeemTesterCode } from '../services/cloudSession';
import { playGoalComplete, playTap } from '../services/feedback';
import { colors, radii, spacing } from '../theme/tokens';

/** TestFlight only. Must be false in the App Store version; see docs/LAUNCH.md. */
export const TESTER_CODES_ENABLED: boolean = false;

export function TesterCodeCard() {
  const { ensureAndSyncCloudSession, refreshCloudUsage, saveSubscriptionPlan, subscriptionPlan } = useApp();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    if (busy || !code.trim()) return;
    playTap();
    // The keyboard would cover the answer.
    Keyboard.dismiss();
    setBusy(true);
    setProblem(null);
    try {
      const token = await ensureAndSyncCloudSession();
      const failure = token
        ? await redeemTesterCode(code, token)
        : 'Couldn’t check the code. Check your internet and try again.';
      if (failure) {
        setProblem(failure);
        return;
      }
      // Turns on Otterly Fit AI for someone who skipped the trial.
      if (subscriptionPlan === 'none') await saveSubscriptionPlan('trial');
      playGoalComplete();
      await refreshCloudUsage();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Have a tester code?</Text>
      <Text style={styles.text}>It gives you more photo scans. We’ll see how many scans and chats you use, not what’s in them.</Text>
      <View style={styles.row}>
        <TextInput
          value={code}
          onChangeText={(value) => {
            setCode(value);
            setProblem(null);
          }}
          onSubmitEditing={() => void submit()}
          placeholder="Paste your code"
          placeholderTextColor={colors.inkMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          style={styles.input}
          accessibilityLabel="Tester code"
        />
        <Pressable
          onPress={() => void submit()}
          disabled={busy || !code.trim()}
          style={({ pressed }) => [styles.button, !code.trim() && styles.off, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          {busy ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Use code</Text>}
        </Pressable>
      </View>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  input: { flex: 1, minWidth: 180, minHeight: 48, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.background, paddingHorizontal: spacing.md, paddingVertical: 0, fontSize: 15, color: colors.ink },
  button: { minHeight: 48, minWidth: 96, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  off: { opacity: 0.4 },
  buttonText: { fontSize: 15, fontWeight: '700', color: colors.inkInverse },
  problem: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.danger },
  pressed: { opacity: 0.7 },
});
