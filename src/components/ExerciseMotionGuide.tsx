import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { clipFor, type ClipBody } from '../data/exerciseClips';
import { findExerciseId, getExerciseGuide } from '../data/exerciseGuides';
import { playTap } from '../services/feedback';
import { bodyFor, ExerciseMotion } from './ExerciseMotion';
import { colors, radii, shadows, spacing } from '../theme/tokens';
import { DumbbellIcon, XIcon } from './AppIcons';

/* -------------------------------------------------------------------------- */
/*  Form Guide Sheet Modal                                                    */
/* -------------------------------------------------------------------------- */

export interface ExerciseGuideModalProps {
  visible: boolean;
  exerciseName: string;
  muscleGroup?: string;
  equipment?: string;
  onClose: () => void;
}

function formatEquipment(equipment?: string): string | null {
  if (!equipment) return null;
  return equipment.charAt(0).toUpperCase() + equipment.slice(1);
}

export function ExerciseGuideModal({
  visible,
  exerciseName,
  muscleGroup,
  equipment,
  onClose,
}: ExerciseGuideModalProps) {
  const guide = getExerciseGuide(exerciseName, muscleGroup);
  const insets = useSafeAreaInsets();
  const { biometrics } = useApp();
  const { width } = useWindowDimensions();
  const [body, setBody] = useState<ClipBody>(bodyFor(biometrics?.sex));
  const exerciseId = findExerciseId(exerciseName);
  const hasClip = clipFor(exerciseId, body) !== null;
  const stageSize = Math.min(width - spacing.lg * 2 - spacing.md * 2, 420);

  useEffect(() => {
    if (visible) setBody(bodyFor(biometrics?.sex));
  }, [visible, biometrics?.sex]);

  const equipmentLabel = formatEquipment(equipment);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <View style={[styles.modalSheet, { paddingBottom: Math.max(spacing.xxl, insets.bottom + spacing.md) }]}>
          <View style={styles.dragHandle} />

          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderText}>
              <Text style={styles.modalLabel}>FORM & MOTION GUIDE</Text>
              <Text style={styles.modalTitle} numberOfLines={2}>
                {guide.title}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close exercise guide"
              hitSlop={10}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && { opacity: 0.7 },
              ]}
            >
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.modalScrollContent}
          >
            <View style={styles.heroMotionCard}>
              <ExerciseMotion exerciseId={exerciseId} body={body} size={stageSize} playing={visible} />
              {hasClip ? (
                <View style={styles.bodySwitch} accessibilityRole="radiogroup">
                  {(['man', 'woman'] as const).map((option) => (
                    <Pressable
                      key={option}
                      onPress={() => {
                        playTap();
                        setBody(option);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: body === option }}
                      style={[styles.bodyOption, body === option && styles.bodyOptionActive]}
                    >
                      <Text style={[styles.bodyText, body === option && styles.bodyTextActive]}>
                        {option === 'man' ? 'Man' : 'Woman'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>

            {/* Target muscles & equipment pills */}
            <View style={styles.metaPillsRow}>
              <View style={styles.musclePill}>
                <View style={styles.muscleDot} />
                <Text style={styles.musclePillText}>{guide.targetMuscles}</Text>
              </View>
              {equipmentLabel && (
                <View style={styles.equipmentPill}>
                  <DumbbellIcon size={13} color={colors.inkSecondary} />
                  <Text style={styles.equipmentPillText}>{equipmentLabel}</Text>
                </View>
              )}
            </View>

            {/* Breathing cue */}
            <View style={styles.breathingCard}>
              <Text style={styles.breathingLabel}>BREATHING</Text>
              <Text style={styles.breathingText}>{guide.breathingTip}</Text>
            </View>

            {/* 3 crisp form cues */}
            <View style={styles.cuesCard}>
              <Text style={styles.sectionHeading}>How to do it</Text>
              <View style={styles.cuesList}>
                {guide.cues.map((cue, idx) => (
                  <View key={idx} style={styles.cueRow}>
                    <View style={styles.cueIndexCircle}>
                      <Text style={styles.cueIndexText}>{idx + 1}</Text>
                    </View>
                    <Text style={styles.cueText}>{cue}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Watch out for */}
            <View style={styles.mistakeCard}>
              <Text style={styles.mistakeLabel}>WATCH OUT FOR</Text>
              <Text style={styles.mistakeText}>{guide.commonMistake}</Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({

  // Modal sheet
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '89%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  dragHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  modalHeaderText: {
    flex: 1,
  },
  modalLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.primary,
    marginBottom: 2,
  },
  modalTitle: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.ink,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScrollContent: {
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },

  // Hero SVG card
  bodySwitch: { flexDirection: 'row', padding: 4, borderRadius: radii.md, backgroundColor: colors.surfaceSubtle },
  bodyOption: { minWidth: 96, minHeight: 40, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  bodyOptionActive: { backgroundColor: colors.surface },
  bodyText: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary },
  bodyTextActive: { color: colors.ink },
  heroMotionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadows.soft,
  },

  // Meta pills
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  musclePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  muscleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  musclePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  equipmentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  equipmentPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },

  // Breathing card
  breathingCard: {
    backgroundColor: colors.proteinSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    gap: 3,
  },
  breathingLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.protein,
  },
  breathingText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: colors.ink,
  },

  // Form cues list
  cuesCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  sectionHeading: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
  },
  cuesList: {
    gap: spacing.sm,
  },
  cueRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  cueIndexCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  cueIndexText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.ink,
  },
  cueText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.inkSecondary,
  },

  // Mistake callout
  mistakeCard: {
    backgroundColor: colors.carbsSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.carbsBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    gap: 3,
  },
  mistakeLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.carbsDark,
  },
  mistakeText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: colors.ink,
  },
});
