import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BrandBowlMark,
  CheckIcon,
  ExternalLinkIcon,
  KeyIcon,
  ShieldIcon,
  SparklesIcon,
} from '../components/AppIcons';
import { useApp } from '../context/AppContext';
import { testGeminiApiKey } from '../services/secureKeys';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { DailyGoals } from '../types';

export interface OnboardingModalProps {
  visible: boolean;
}

const MODES: Array<{
  id: DailyGoals['goalMode'];
  title: string;
  desc: string;
  kcal: number;
  proteinRatio: number;
  carbsRatio: number;
  fatRatio: number;
}> = [
  {
    id: 'cut',
    title: 'Cut',
    desc: 'Sustainable fat loss while keeping Singapore food enjoyable',
    kcal: 1750,
    proteinRatio: 0.32,
    carbsRatio: 0.4,
    fatRatio: 0.28,
  },
  {
    id: 'maintain',
    title: 'Maintain',
    desc: 'Steady daily energy with balanced hawker & restaurant macros',
    kcal: 2050,
    proteinRatio: 0.28,
    carbsRatio: 0.44,
    fatRatio: 0.28,
  },
  {
    id: 'bulk',
    title: 'Bulk',
    desc: 'Clean surplus to fuel lifting, runs & muscle gain',
    kcal: 2550,
    proteinRatio: 0.26,
    carbsRatio: 0.48,
    fatRatio: 0.26,
  },
];

export function OnboardingModal({ visible }: OnboardingModalProps) {
  const { goals, completeOnboarding } = useApp();

  const [step, setStep] = useState<1 | 2>(1);
  const [goalMode, setGoalMode] = useState<DailyGoals['goalMode']>('maintain');
  const [kcalInput, setKcalInput] = useState('2050');
  const [geminiKey, setGeminiKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const selectedMeta = MODES.find((m) => m.id === goalMode) ?? MODES[1];
  const numericKcal = Math.max(1000, Number.parseInt(kcalInput, 10) || selectedMeta.kcal);
  const previewProtein = Math.round((numericKcal * selectedMeta.proteinRatio) / 4);
  const previewCarbs = Math.round((numericKcal * selectedMeta.carbsRatio) / 4);
  const previewFat = Math.round((numericKcal * selectedMeta.fatRatio) / 9);

  const buildGoals = (): DailyGoals => ({
    ...goals,
    goalMode,
    caloriesKcal: numericKcal,
    proteinG: previewProtein,
    carbsG: previewCarbs,
    fatG: previewFat,
  });

  const handleFinishOffline = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await completeOnboarding({ mode: 'local_heuristic', goals: buildGoals() });
  };

  const handleFinishWithKey = async () => {
    const trimmed = geminiKey.trim();
    if (!trimmed) {
      await handleFinishOffline();
      return;
    }
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await testGeminiApiKey(trimmed);
      if (res.valid) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        await completeOnboarding({
          mode: 'gemini_byok',
          geminiKey: trimmed,
          goals: buildGoals(),
        });
      } else {
        setTestMsg({ ok: false, text: res.error || 'Key check failed. You can also start offline.' });
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen">
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Progress + Skip */}
          <View style={styles.topRow}>
            <View style={styles.stepDots}>
              <View style={[styles.dot, styles.dotActive]} />
              <View style={[styles.dot, step === 2 && styles.dotActive]} />
            </View>
            <Pressable
              onPress={() => void handleFinishOffline()}
              style={styles.skipBtn}
            >
              <Text style={styles.skipText}>Skip</Text>
            </Pressable>
          </View>

          {/* Brand Hero */}
          <View style={styles.hero}>
            <BrandBowlMark size={48} />
            <Text style={styles.brand}>CalorieKaki</Text>
            <Text style={styles.tagline}>
              Open-source Singapore calorie tracker. 2,782 HPB & local chain foods built right in.
            </Text>
          </View>

          {step === 1 ? (
            <View style={styles.card}>
              <Text style={styles.stepOverline}>STEP 1 OF 2</Text>
              <Text style={styles.stepTitle}>What&apos;s your daily goal?</Text>

              <View style={styles.modesWrap}>
                {MODES.map((m) => {
                  const active = goalMode === m.id;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setGoalMode(m.id);
                        setKcalInput(String(m.kcal));
                      }}
                      style={[styles.modeTile, active && styles.modeTileActive]}
                    >
                      <View style={styles.modeHead}>
                        <Text style={[styles.modeTitle, active && styles.modeTitleActive]}>
                          {m.title}
                        </Text>
                        <Text style={[styles.modeKcal, active && styles.modeKcalActive]}>
                          {m.kcal} kcal
                        </Text>
                      </View>
                      <Text style={styles.modeDesc}>{m.desc}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>DAILY CALORIE TARGET (KCAL)</Text>
              <TextInput
                value={kcalInput}
                onChangeText={setKcalInput}
                keyboardType="number-pad"
                style={styles.input}
                placeholder="2000"
                placeholderTextColor={colors.inkMuted}
              />

              <View style={styles.macroPreview}>
                <View style={styles.macroCell}>
                  <Text style={[styles.macroVal, { color: colors.protein }]}>{previewProtein}g</Text>
                  <Text style={styles.macroLbl}>Protein</Text>
                </View>
                <View style={styles.macroPipe} />
                <View style={styles.macroCell}>
                  <Text style={[styles.macroVal, { color: colors.carbsDark }]}>{previewCarbs}g</Text>
                  <Text style={styles.macroLbl}>Carbs</Text>
                </View>
                <View style={styles.macroPipe} />
                <View style={styles.macroCell}>
                  <Text style={[styles.macroVal, { color: colors.fatDark }]}>{previewFat}g</Text>
                  <Text style={styles.macroLbl}>Fat</Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setStep(2);
                }}
                style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
              >
                <Text style={styles.primaryBtnText}>Continue</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.stepOverline}>STEP 2 OF 2 · OPTIONAL</Text>
              <Text style={styles.stepTitle}>Bring your free Gemini key</Text>
              <Text style={styles.stepDesc}>
                CalorieKaki is free forever with your own Google AI Studio key stored in iOS Keychain. No key right now? Start offline immediately — search & heuristics still work!
              </Text>

              <View style={styles.trustRow}>
                <ShieldIcon size={15} color={colors.protein} />
                <Text style={styles.trustText}>Stored locally in iOS Keychain. Never hits our servers.</Text>
              </View>

              <View style={styles.inputWrap}>
                <KeyIcon size={16} color={colors.inkMuted} />
                <TextInput
                  value={geminiKey}
                  onChangeText={setGeminiKey}
                  placeholder="Paste AIzaSy... Gemini key (optional)"
                  placeholderTextColor={colors.inkMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  style={styles.keyInput}
                />
              </View>

              <Pressable
                onPress={() => void Linking.openURL('https://aistudio.google.com/apikey')}
                style={styles.linkRow}
              >
                <ExternalLinkIcon size={14} color={colors.primaryDark} />
                <Text style={styles.linkText}>Get a free key at aistudio.google.com</Text>
              </Pressable>

              {testMsg && (
                <View style={[styles.msgBox, !testMsg.ok && styles.msgErr]}>
                  <Text style={[styles.msgText, !testMsg.ok && { color: colors.danger }]}>
                    {testMsg.text}
                  </Text>
                </View>
              )}

              <Pressable
                onPress={() => void handleFinishWithKey()}
                disabled={testing}
                style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
              >
                {testing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : geminiKey.trim() ? (
                  <CheckIcon size={17} color="#FFFFFF" />
                ) : (
                  <SparklesIcon size={17} color="#FFFFFF" />
                )}
                <Text style={styles.primaryBtnText}>
                  {testing
                    ? 'Verifying key…'
                    : geminiKey.trim()
                      ? 'Verify Key & Start'
                      : 'Start Free Offline'}
                </Text>
              </Pressable>

              {geminiKey.trim().length > 0 && (
                <Pressable
                  onPress={() => void handleFinishOffline()}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Skip Key · Start Offline</Text>
                </Pressable>
              )}

              <Pressable onPress={() => setStep(1)} style={styles.backBtn}>
                <Text style={styles.backText}>Back to Goal</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
  },
  stepDots: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.borderStrong,
  },
  dotActive: {
    width: 24,
    backgroundColor: colors.primary,
  },
  skipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  brand: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: colors.ink,
  },
  tagline: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.md,
    ...shadows.card,
  },
  stepOverline: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.primaryDark,
  },
  stepTitle: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  stepDesc: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  modesWrap: {
    gap: spacing.sm,
  },
  modeTile: {
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: 3,
  },
  modeTileActive: {
    backgroundColor: colors.surfaceWarm,
    borderColor: colors.primary,
  },
  modeHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modeTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
  },
  modeTitleActive: {
    color: colors.primaryDark,
  },
  modeKcal: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  modeKcalActive: {
    color: colors.primaryDark,
  },
  modeDesc: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
    ...tabularNums,
  },
  macroPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: '#F0DEC8',
  },
  macroCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  macroVal: {
    fontSize: 16,
    fontWeight: '800',
    ...tabularNums,
  },
  macroLbl: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  macroPipe: {
    width: 1,
    height: 24,
    backgroundColor: '#E8D6C3',
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  trustText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.protein,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  keyInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 14.5,
    color: colors.ink,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  msgBox: {
    backgroundColor: colors.proteinSoft,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  msgErr: {
    backgroundColor: colors.dangerSoft,
  },
  msgText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.protein,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    marginTop: spacing.xs,
    ...shadows.button,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 12,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  backBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  backText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
  },
});
