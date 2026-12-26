import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { analyzeLeftovers } from '../ai/analyzer';
import { applyLeftovers, caloriesBefore, leftoversEffect, type Leftovers } from '../ai/leftovers';
import { useApp } from '../context/AppContext';
import { useScanQueue } from '../context/ScanQueueContext';
import { useHoldCelebrations, whileOpen } from '../features/journey/hold';
import { explainScanError, NeedsTrialError } from '../services/scanErrors';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import type { MealItem } from '../types';
import { CameraIcon, GalleryIcon, MinusIcon, PlusIcon, XIcon } from './AppIcons';
import { MealPhoto } from './MealPhoto';

export interface LeftoversSheetProps {
  visible: boolean;
  /** The dishes that can have leftovers. */
  items: MealItem[];
  photoUris: string[];
  onClose: () => void;
  onApply: (left: Leftovers) => void;
}

type Problem = { title: string; message: string; trial?: boolean; settings?: boolean };
type Step = { at: 'start' } | { at: 'comparing' } | { at: 'result'; left: Leftovers } | { at: 'problem'; problem: Problem };

const STEP = 0.05;
const kcal = (value: number) => Math.round(value).toLocaleString('en-SG');

/** Takes what's left on the plate off the meal, from a photo. It can only ever take food off. */
export function LeftoversSheet({ visible, items, photoUris, onClose, onApply }: LeftoversSheetProps) {
  const insets = useSafeAreaInsets();
  const { recordProScanUsed, refreshCloudUsage, saveSubscriptionPlan, cloudUsage } = useApp();
  const { resolveScanConfig } = useScanQueue();
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [photo, setPhoto] = useState<string | null>(null);
  // Closing or retaking makes an answer still on its way too late.
  const run = useRef(0);
  useHoldCelebrations(visible);

  useEffect(() => {
    run.current += 1;
    if (!visible) return;
    setStep({ at: 'start' });
    setPhoto(null);
  }, [visible]);

  const compare = async (uri: string, trialAccepted = false) => {
    const mine = (run.current += 1);
    const show = (next: Step) => {
      if (run.current === mine) setStep(next);
    };
    setPhoto(uri);
    setStep({ at: 'comparing' });
    try {
      const config = await resolveScanConfig(true, trialAccepted);
      const left = await analyzeLeftovers({ items, mealPhotoUris: photoUris, leftoversUri: uri }, config);
      if (config.mode === 'openrouter_paid') {
        if (left) void recordProScanUsed();
        void refreshCloudUsage();
      }
      if (!left) {
        show({ at: 'problem', problem: { title: 'That doesn’t look like this meal', message: 'Nothing was changed. Take a photo of what’s left on the plate, with the whole plate in view.' } });
      } else if (items.every((item) => (left[item.id] ?? 0) >= 0.98)) {
        show({ at: 'problem', problem: { title: 'Looks like it’s all still there', message: 'Nothing was changed. Take the photo once you’ve finished eating.' } });
      } else {
        show({ at: 'result', left });
      }
    } catch (error) {
      if (error instanceof NeedsTrialError) {
        show({ at: 'problem', problem: { title: 'Ready when you are', message: 'This uses a photo scan. You get 3 a day, free for 3 days. No card needed, and nothing is charged when it ends. Your photo is sent securely to our AI provider to be read.', trial: true } });
        return;
      }
      const { title, message } = explainScanError(error, { hasPhotos: true, paid: cloudUsage?.tier === 'paid_pro' });
      show({ at: 'problem', problem: { title, message } });
    }
  };

  const pick = async (from: 'camera' | 'library') => {
    const mine = run.current;
    try {
      if (from === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setStep({ at: 'problem', problem: { title: 'Camera is off', message: 'Allow the camera in Settings, or choose a photo instead.', settings: true } });
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
      const result = await whileOpen(from === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
      const uri = result.canceled ? undefined : result.assets[0]?.uri;
      if (uri && run.current === mine) await compare(uri);
    } catch {
      if (run.current === mine) setStep({ at: 'problem', problem: { title: 'Couldn’t open that', message: 'Try again, or choose a photo instead.' } });
    }
  };

  const startTrial = async () => {
    if (!photo) return;
    await saveSubscriptionPlan('trial');
    await compare(photo, true);
  };

  const left = step.at === 'result' ? step.left : null;
  const effect = left ? leftoversEffect(items, left) : null;
  const eaten = left ? applyLeftovers(items, left) : items;
  const nudge = (id: string, by: number) =>
    left && setStep({ at: 'result', left: { ...left, [id]: Math.min(1, Math.max(0, Math.round((left[id] + by) / STEP) * STEP)) } });

  const photoButtons = (
    <View style={styles.buttons}>
      <Pressable onPress={() => void pick('camera')} style={({ pressed }) => [styles.primary, pressed && styles.pressed]} accessibilityRole="button" testID="leftovers-camera">
        <CameraIcon size={19} color={colors.inkInverse} />
        <Text maxFontSizeMultiplier={1.5} style={styles.primaryText}>Take photo</Text>
      </Pressable>
      <Pressable onPress={() => void pick('library')} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} accessibilityRole="button" testID="leftovers-library">
        <GalleryIcon size={18} color={colors.ink} />
        <Text maxFontSizeMultiplier={1.5} style={styles.secondaryText}>Choose from photos</Text>
      </Pressable>
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]} testID="leftovers-sheet">
          <View style={styles.head}>
            <Text style={styles.title}>
              {step.at === 'start' ? 'Didn’t finish it?' : step.at === 'comparing' ? 'Checking what’s left' : step.at === 'result' ? 'What you ate' : step.problem.title}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          {step.at === 'start' ? (
            <>
              <Text style={styles.message}>Snap what’s left and we’ll take it off this meal. Uses one photo scan.</Text>
              {photoButtons}
            </>
          ) : null}

          {step.at === 'comparing' ? (
            <View style={styles.compare} accessibilityLiveRegion="polite" accessibilityLabel="Comparing the photos">
              <View style={styles.pair}>
                {photoUris[0] ? <MealPhoto uri={photoUris[0]} style={styles.pairPhoto} /> : null}
                {photo ? <MealPhoto uri={photo} style={styles.pairPhoto} /> : null}
              </View>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : null}

          {step.at === 'problem' ? (
            <>
              <Text style={styles.message} testID="leftovers-problem">{step.problem.message}</Text>
              {step.problem.trial ? (
                <Pressable onPress={() => void startTrial()} style={({ pressed }) => [styles.primary, pressed && styles.pressed]} accessibilityRole="button">
                  <Text maxFontSizeMultiplier={1.5} style={styles.primaryText}>Start free trial</Text>
                </Pressable>
              ) : (
                photoButtons
              )}
              {step.problem.settings ? (
                <Pressable onPress={() => void Linking.openSettings()} style={styles.link} accessibilityRole="button">
                  <Text style={styles.linkText}>Open Settings</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}

          {left && effect ? (
            <>
              <ScrollView showsVerticalScrollIndicator={false} style={styles.list} contentContainerStyle={styles.card}>
                {items.map((item, index) => {
                  const percent = Math.round(left[item.id] * 100);
                  return (
                    <View key={item.id} style={[styles.row, index > 0 && styles.divider]}>
                      <View style={styles.copy}>
                        <Text style={styles.dish}>{item.name}</Text>
                        <Text style={styles.sub}>
                          {percent === 0 ? `${kcal(caloriesBefore(item))} kcal, all eaten` : `${kcal(caloriesBefore(item))} → ${kcal(eaten[index].calories)} kcal`}
                        </Text>
                      </View>
                      <View style={styles.stepper}>
                        <Pressable onPress={() => nudge(item.id, -STEP)} style={styles.stepBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Less ${item.name} left`}>
                          <MinusIcon size={16} color={colors.ink} />
                        </Pressable>
                        <Text maxFontSizeMultiplier={1.2} style={styles.stepValue}>{percent}% left</Text>
                        <Pressable onPress={() => nudge(item.id, STEP)} style={styles.stepBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`More ${item.name} left`}>
                          <PlusIcon size={16} color={colors.ink} />
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
              <Pressable onPress={() => onApply(left)} style={({ pressed }) => [styles.primary, pressed && styles.pressed]} accessibilityRole="button" testID="leftovers-apply">
                <Text maxFontSizeMultiplier={1.5} style={styles.primaryText}>
                  Count {kcal(effect.after)} of {kcal(effect.before)} kcal
                </Text>
              </Pressable>
              <Pressable onPress={() => setStep({ at: 'start' })} style={styles.link} accessibilityRole="button">
                <Text style={styles.linkText}>Retake photo</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrimMedium },
  sheet: { maxHeight: '88%', backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: spacing.xl, paddingHorizontal: spacing.xl, gap: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  message: { fontSize: 16, lineHeight: 23, color: colors.inkSecondary },
  buttons: { gap: spacing.sm },
  primary: { minHeight: 52, flexDirection: 'row', gap: spacing.sm, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  primaryText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse, ...tabularNums },
  secondary: { minHeight: 52, flexDirection: 'row', gap: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  secondaryText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  link: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
  compare: { gap: spacing.lg, alignItems: 'center', paddingBottom: spacing.lg },
  pair: { flexDirection: 'row', gap: spacing.md, alignSelf: 'stretch' },
  pairPhoto: { flex: 1, height: 170, borderRadius: radii.lg, backgroundColor: colors.surfacePressed },
  list: { flexGrow: 0, flexShrink: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  copy: { flex: 1, gap: 2 },
  dish: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  sub: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceSubtle, borderRadius: 22 },
  stepBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 66, textAlign: 'center', fontSize: 14, fontWeight: '700', color: colors.ink, ...tabularNums },
  pressed: { opacity: 0.85 },
});
