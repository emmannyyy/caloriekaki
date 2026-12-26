import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rememberStart, workoutDay, type Started } from '../services/startDay';
import {
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckCircleIcon,
  CheckIcon,
  DumbbellIcon,
  FlameIcon,
  MinusIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from '../components/AppIcons';
import {
  ExerciseGuideModal,
} from '../components/ExerciseMotionGuide';
import { bodyFor, ExerciseMotion } from '../components/ExerciseMotion';
import { HealthCard } from '../components/train/HealthCard';
import { BodyView, useBodyStore } from '../features/body';
import { ProgressView } from '../components/train/ProgressView';
import { RestTimer } from '../components/train/RestTimer';
import { MyKaki, useHoldCelebrations, useJourney } from '../features/journey';
import { SessionSheet } from '../components/train/SessionSheet';
import { useApp } from '../context/AppContext';
import { addDaysToDateKey } from '../db/repository';
import { RunningHub } from '../features/running';
import { ACTIVITIES } from '../data/activities';
import {
  BFT_CLASSES,
  EXERCISES,
  F45_CLASSES,
  formatF45Title,
  HYROX_DIVISION_WEIGHTS,
  HYROX_STATIONS,
  REVEL_CLASSES,
  searchExercises,
  type HyroxDivision,
} from '../data/exercises';
import {
  playGoalComplete,
  playStreakEvolve,
  playTap,
  playTimerDone,
} from '../services/feedback';
import {
  calculateIpptScore,
  formatRunTime,
  get2400mSplits,
  getIpptAgeGroup,
  IPPT_MAX_POINTS,
} from '../services/ippt';
import {
  calculateEpley1RM,
  computeWorkoutVolumeKg,
  computeWorkoutXp,
  estimateRunCalories,
  estimateWorkoutCalories,
  formatDuration,
  predictRaceTimeRiegel,
  RACE_DISTANCES_KM,
  resolveWorkoutCalories,
  type WorkoutIntensity,
} from '../services/workoutEngine';
import {
  describeSet,
  gymMinutes,
  lastPerformance,
  newestFirst,
  suggestNext,
  targetReps,
  weeklyTotals,
} from '../services/trainProgress';
import { loadTrainStore, updateTrainStore, type GymDraft } from '../services/trainStore';
import { trainNav, useTrainNavRequest } from '../services/trainNavigation';
import { pageSheetTopInset } from '../theme/platform';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type {
  BftSessionMetrics,
  EquipmentType,
  ExerciseDefinition,
  F45SessionMetrics,
  HyroxSplit,
  IpptAward,
  IpptVocation,
  RevelSessionMetrics,
  RunMetrics,
  TrainingStyle,
  WorkoutExerciseLog,
  WorkoutSession,
  WorkoutSet,
} from '../types';

/* -------------------------------------------------------------------------- */
/*  Public Props                                                              */
/* -------------------------------------------------------------------------- */

export interface TrainScreenProps {
  workoutsToday?: WorkoutSession[];
  recentWorkouts?: WorkoutSession[];
  totalXp?: number;
  strictStreakDays?: number;
  userWeightKg?: number;
  /** Their resting burn a day. */
  restingKcal?: number;
  userAge?: number;
  dateKey?: string;
  onSaveWorkout?: (session: WorkoutSession) => Promise<void>;
  onDeleteWorkout?: (id: string) => Promise<void>;
}

/* -------------------------------------------------------------------------- */
/*  Constants & Helpers                                                       */
/* -------------------------------------------------------------------------- */

const DISCIPLINES: ReadonlyArray<{ key: TrainingStyle; label: string }> = [
  { key: 'gym', label: 'Gym' },
  { key: 'running', label: 'Run' },
  { key: 'hyrox', label: 'HYROX' },
  { key: 'bft', label: 'BFT' },
  { key: 'revel', label: 'Revel' },
  { key: 'f45', label: 'F45' },
  { key: 'ippt', label: 'IPPT' },
  { key: 'other', label: 'Other' },
];

const DISCIPLINE_BADGE_META: Record<
  TrainingStyle,
  { label: string; bg: string; fg: string; border: string }
> = {
  gym: {
    label: 'GYM',
    bg: colors.surfaceSubtle,
    fg: colors.ink,
    border: colors.borderStrong,
  },
  running: {
    label: 'RUN',
    bg: colors.fatSoft,
    fg: colors.fatDark,
    border: colors.fatBorder,
  },
  hyrox: {
    label: 'HYROX',
    bg: colors.primarySoft,
    fg: colors.primaryDark,
    border: colors.primaryBorder,
  },
  bft: {
    label: 'BFT',
    bg: colors.carbsSoft,
    fg: colors.carbsDark,
    border: colors.carbsBorder,
  },
  revel: {
    label: 'REVEL',
    bg: '#F3F0FA',
    fg: '#5B21B6',
    border: '#DDD6FE',
  },
  f45: {
    label: 'F45',
    bg: '#E6F4F1',
    fg: '#0F766E',
    border: '#99F6E4',
  },
  ippt: {
    label: 'IPPT',
    bg: colors.proteinSoft,
    fg: colors.protein,
    border: colors.proteinBorder,
  },
  other: {
    label: 'SPORT',
    bg: colors.surfaceSubtle,
    fg: colors.inkSecondary,
    border: colors.border,
  },
};

const REST_CHOICES = [0, 60, 90, 120, 180];
const EFFORTS: ReadonlyArray<{ key: WorkoutIntensity; label: string }> = [
  { key: 'low', label: 'Easy' },
  { key: 'moderate', label: 'Moderate' },
  { key: 'high', label: 'Hard' },
];

type RunPresetKey = '5k' | '10k' | 'half_marathon' | 'marathon' | 'custom';

const RUN_PRESETS: ReadonlyArray<{
  key: RunPresetKey;
  label: string;
  shortLabel: string;
  distanceKm: number;
  defaultSec: number;
}> = [
  { key: '5k', label: '5K', shortLabel: '5K', distanceKm: RACE_DISTANCES_KM['5k'], defaultSec: 27 * 60 + 30 },
  { key: '10k', label: '10K', shortLabel: '10K', distanceKm: RACE_DISTANCES_KM['10k'], defaultSec: 58 * 60 },
  { key: 'half_marathon', label: '21.1K Half', shortLabel: 'Half', distanceKm: RACE_DISTANCES_KM.half_marathon, defaultSec: 2 * 3600 + 8 * 60 },
  { key: 'marathon', label: '42.2K Full', shortLabel: 'Full', distanceKm: RACE_DISTANCES_KM.marathon, defaultSec: 4 * 3600 + 28 * 60 },
  { key: 'custom', label: 'Custom', shortLabel: 'Custom', distanceKm: 6, defaultSec: 36 * 60 },
];

const HYROX_DIVISIONS: ReadonlyArray<{ key: HyroxDivision; label: string }> = [
  { key: 'men_open', label: 'Men Open' },
  { key: 'men_pro', label: 'Men Pro' },
  { key: 'women_open', label: 'Women Open' },
  { key: 'women_pro', label: 'Women Pro' },
];

const BFT_MEDALS: ReadonlyArray<'None' | NonNullable<BftSessionMetrics['medal']>> = [
  'None',
  'Bronze',
  'Silver',
  'Gold',
];

const EQUIPMENT_OPTIONS: ReadonlyArray<{ key: 'all' | EquipmentType; label: string }> = [
  { key: 'all', label: 'All gear' },
  { key: 'barbell', label: 'Barbell' },
  { key: 'dumbbell', label: 'Dumbbell' },
  { key: 'cable', label: 'Cable' },
  { key: 'machine', label: 'Machine' },
  { key: 'kettlebell', label: 'Kettlebell' },
  { key: 'bodyweight', label: 'Bodyweight' },
  { key: 'erg', label: 'Erg' },
  { key: 'sled', label: 'Sled' },
  { key: 'sandbag', label: 'Sandbag' },
  { key: 'cardio', label: 'Cardio' },
];

const PRIORITY_MUSCLES = [
  'Chest',
  'Back',
  'Legs',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Glutes',
  'Core',
  'Full Body',
  'Cardio',
];

const MUSCLE_OPTIONS: string[] = [
  'All',
  ...PRIORITY_MUSCLES,
  ...Array.from(new Set(EXERCISES.map((e) => e.muscleGroup)))
    .filter((m) => !PRIORITY_MUSCLES.includes(m))
    .sort(),
];

const GYM_TEMPLATES: ReadonlyArray<{ label: string; exerciseIds: string[] }> = [
  {
    label: 'Push',
    exerciseIds: ['gym-barbell-bench-press', 'gym-incline-dumbbell-press', 'gym-lateral-raise', 'gym-triceps-pushdown'],
  },
  {
    label: 'Pull',
    exerciseIds: ['gym-barbell-row', 'gym-lat-pulldown', 'gym-seated-cable-row', 'gym-dumbbell-curl'],
  },
  {
    label: 'Legs',
    exerciseIds: ['gym-back-squat', 'gym-romanian-deadlift', 'gym-leg-press', 'gym-standing-calf-raise'],
  },
];

interface HyroxRowState {
  key: string;
  kind: 'run' | 'station';
  order: number; // 1..8
  stationName: string;
  runLabel: string;
  splitText: string;
  completed: boolean;
}

function buildInitialHyroxRows(): HyroxRowState[] {
  const rows: HyroxRowState[] = [];
  for (const st of HYROX_STATIONS) {
    rows.push({
      key: `run-${st.order}`,
      kind: 'run',
      order: st.order,
      stationName: `Run ${st.order} (1 km)`,
      runLabel: '1 km run',
      splitText: '5:00',
      completed: false,
    });
    rows.push({
      key: `station-${st.order}`,
      kind: 'station',
      order: st.order,
      stationName: st.name,
      runLabel: '',
      splitText: st.order === 2 || st.order === 3 ? '3:00' : st.order === 6 ? '2:30' : '4:30',
      completed: false,
    });
  }
  return rows;
}

function getDefaultSgtDateKey(): string {
  const sgtMs = Date.now() + 8 * 60 * 60 * 1000;
  const d = new Date(sgtMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseSplitToSec(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  if (clean.includes(':')) {
    const parts = clean.split(':').map((p) => Number.parseInt(p, 10) || 0);
    if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1]);
    if (parts.length === 3) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  const n = Number.parseInt(clean, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatNumberCompact(value: number): string {
  if (value >= 1000) return value.toLocaleString('en-SG', { maximumFractionDigits: 0 });
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function getAwardTone(award: IpptAward): { bg: string; fg: string; border: string } {
  if (award === 'Gold') {
    return { bg: '#FEF3C7', fg: '#92400E', border: '#FCD34D' };
  }
  if (award === 'Silver') {
    return { bg: '#F1F5F9', fg: '#334155', border: '#CBD5E1' };
  }
  if (award === 'Pass (Incentive)' || award === 'Pass') {
    return { bg: colors.proteinSoft, fg: colors.protein, border: colors.proteinBorder };
  }
  return { bg: colors.dangerSoft, fg: colors.danger, border: colors.dangerBorder };
}

function getMedalTone(medal: 'None' | 'Bronze' | 'Silver' | 'Gold') {
  switch (medal) {
    case 'Gold':
      return { bg: '#FEF3C7', fg: '#92400E', border: '#F59E0B' };
    case 'Silver':
      return { bg: '#F1F5F9', fg: '#334155', border: '#94A3B8' };
    case 'Bronze':
      return { bg: '#FFEDD5', fg: '#9A3412', border: '#EA580C' };
    default:
      return { bg: colors.surfaceSubtle, fg: colors.inkSecondary, border: colors.border };
  }
}

function getRunMetaSummary(m: RunMetrics): string {
  return `${m.distanceKm.toFixed(m.distanceKm % 1 === 0 ? 0 : 1)} km · ${formatRunTime(m.paceSecPerKm)}/km`;
}

function getSessionDetail(session: WorkoutSession): string {
  if (session.runMetrics) return getRunMetaSummary(session.runMetrics);
  if (session.ipptResult) {
    return `${session.ipptResult.totalPts}/100 · ${session.ipptResult.award}${
      session.ipptResult.cashAwardSgd > 0 ? ` · S$${session.ipptResult.cashAwardSgd}` : ''
    }`;
  }
  if (session.hyroxSplits) {
    const stationsDone = session.hyroxSplits.filter(
      (s) => s.completed && !s.station.toLowerCase().startsWith('run '),
    ).length;
    const divLabel = session.hyroxDivision ? HYROX_DIVISION_WEIGHTS[session.hyroxDivision].label : 'HYROX';
    return `${divLabel} · ${stationsDone}/8 stations`;
  }
  if (session.bftMetrics) {
    const parts: string[] = [session.bftMetrics.classType];
    if (session.bftMetrics.medal) parts.push(session.bftMetrics.medal);
    if (session.bftMetrics.avgHrPct) parts.push(`${session.bftMetrics.avgHrPct}% HR`);
    return parts.join(' · ');
  }
  if (session.revelMetrics) {
    const parts: string[] = [session.revelMetrics.classType];
    if (session.revelMetrics.avgOutputW) parts.push(`${session.revelMetrics.avgOutputW}W`);
    if (session.revelMetrics.avgCadenceRpm) parts.push(`${session.revelMetrics.avgCadenceRpm} RPM`);
    return parts.join(' · ');
  }
  if (session.f45Metrics) {
    const parts: string[] = [session.f45Metrics.classType];
    if (session.f45Metrics.effort) {
      const label = EFFORTS.find((e) => e.key === session.f45Metrics?.effort)?.label;
      if (label) parts.push(label);
    }
    return parts.join(' · ');
  }
  if (session.totalVolumeKg && session.totalVolumeKg > 0) {
    return `${formatNumberCompact(session.totalVolumeKg)} kg lifted`;
  }
  if (session.exercises.length > 0) {
    return `${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'}`;
  }
  return '';
}

function formatSessionDateShort(sessionDateKey: string, todayKey: string): string {
  if (sessionDateKey === todayKey) return 'Today';
  const parts = sessionDateKey.split('-');
  if (parts.length !== 3) return sessionDateKey;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Math.max(0, Math.min(11, Number.parseInt(parts[1], 10) - 1));
  return `${Number.parseInt(parts[2], 10)} ${months[monthIdx]}`;
}

/* -------------------------------------------------------------------------- */
/*  Minimal Local SVG Icons                                                   */
/* -------------------------------------------------------------------------- */

function InfoIcon({ size = 14, color = colors.inkMuted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={2} />
      <Line x1={12} y1={11} x2={12} y2={16} stroke={color} strokeWidth={2.1} strokeLinecap="round" />
      <Circle cx={12} cy={7.8} r={1.1} fill={color} />
    </Svg>
  );
}

function PlayIcon({ size = 14, color = colors.inkInverse }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 5L19 12L7 19V5Z" fill={color} />
    </Svg>
  );
}

function PauseIcon({ size = 14, color = colors.inkInverse }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={6} y={5} width={4.2} height={14} rx={1.2} fill={color} />
      <Rect x={13.8} y={5} width={4.2} height={14} rx={1.2} fill={color} />
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Gym Exercise Draft State                                                  */
/* -------------------------------------------------------------------------- */

interface GymSetDraft {
  key: string;
  weightText: string;
  repsText: string;
  durationText: string;
  completed: boolean;
}

interface GymExerciseDraft {
  key: string;
  definition: ExerciseDefinition;
  sets: GymSetDraft[];
}

function createSetDraft(weightText = '', repsText = '10', durationText = '60'): GymSetDraft {
  return {
    key: makeId('set'),
    weightText,
    repsText,
    durationText,
    completed: false,
  };
}

function parseDraftSet(
  set: GymSetDraft,
  idx: number,
  trackingType: ExerciseDefinition['trackingType'],
  historicalBest1Rm: number,
): WorkoutSet {
  const weightKg = Number.parseFloat(set.weightText);
  const reps = Number.parseInt(set.repsText, 10);
  const durationSec = Number.parseInt(set.durationText, 10);
  const validWeight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : undefined;
  const validReps = Number.isFinite(reps) && reps > 0 ? reps : undefined;
  const validDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined;

  const est1Rm =
    trackingType === 'weight_reps' && validWeight && validReps
      ? calculateEpley1RM(validWeight, validReps)
      : 0;
  const isAutoPr = historicalBest1Rm > 0 && est1Rm > historicalBest1Rm;

  return {
    setNumber: idx + 1,
    weightKg: trackingType === 'weight_reps' ? validWeight : undefined,
    reps: trackingType === 'time_only' ? undefined : validReps,
    durationSec: trackingType === 'time_only' ? validDur : undefined,
    completed: set.completed,
    isPr: isAutoPr,
  };
}

/** Last time's sets when there is a last time, otherwise three sets at the target reps. */
function startingSets(def: ExerciseDefinition, history: readonly WorkoutSession[]): GymSetDraft[] {
  const last = lastPerformance(history, def.id);
  if (last) {
    return last.sets.map((set) =>
      createSetDraft(set.weightKg ? String(set.weightKg) : '', String(set.reps ?? 10), String(set.durationSec ?? 45)),
    );
  }
  const reps = String(targetReps(def.defaultTarget)?.high ?? 10);
  return Array.from({ length: 3 }, () => createSetDraft('', reps, '45'));
}

/* -------------------------------------------------------------------------- */
/*  Exercise Picker Modal                                                     */
/* -------------------------------------------------------------------------- */

function ExercisePickerModal({
  visible,
  existingIds,
  onClose,
  onSelect,
}: {
  visible: boolean;
  existingIds: Set<string>;
  onClose: () => void;
  onSelect: (exercise: ExerciseDefinition) => void;
}) {
  const insets = useSafeAreaInsets();
  const { biometrics } = useApp();
  const body = bodyFor(biometrics?.sex);
  const [query, setQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState<string>('All');
  const [equipmentFilter, setEquipmentFilter] = useState<'all' | EquipmentType>('all');
  const [previewExercise, setPreviewExercise] = useState<ExerciseDefinition | null>(null);

  // An old search would hide everything the next time this opens.
  useEffect(() => {
    if (!visible) setQuery('');
  }, [visible]);

  const filtered = useMemo(() => {
    const base = searchExercises(query);
    return base.filter((ex) => {
      if (muscleFilter !== 'All' && ex.muscleGroup !== muscleFilter) return false;
      if (equipmentFilter !== 'all' && ex.equipment !== equipmentFilter) return false;
      return true;
    });
  }, [query, muscleFilter, equipmentFilter]);

  const handleClose = () => {
    playTap();
    setPreviewExercise(null);
    onClose();
  };

  const renderItem = useCallback(
    ({ item }: { item: ExerciseDefinition }) => {
      const added = existingIds.has(item.id);
      return (
        <View style={styles.pickerRow}>
          <Pressable
            onPress={() => {
              playTap();
              setPreviewExercise(item);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Preview form guide for ${item.name}`}
            style={({ pressed }) => [styles.pickerThumbBtn, pressed && { opacity: 0.72 }]}
          >
            <ExerciseMotion exerciseId={item.id} body={body} size={44} />
          </Pressable>

          <Pressable
            onPress={() => {
              playTap();
              onSelect(item);
            }}
            style={({ pressed }) => [styles.pickerRowMain, pressed && styles.pickerRowPressed]}
          >
            <View style={styles.pickerRowCopy}>
              <View style={styles.pickerNameRow}>
                <Text style={styles.pickerName} numberOfLines={1}>
                  {item.name}
                </Text>
                {item.category === 'gym' ? null : (
                  <View style={styles.pickerCatPill}>
                    <Text style={styles.pickerCatText}>{item.category.toUpperCase()}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.pickerMeta} numberOfLines={1}>
                {item.muscleGroup} · {item.equipment}
                {item.defaultTarget ? ` · ${item.defaultTarget.replace(/ x /gi, ' × ')}` : ''}
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={() => {
              playTap();
              setPreviewExercise(item);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`How to do ${item.name}`}
            style={({ pressed }) => [styles.pickerInfoBtn, pressed && styles.pressedSubtle]}
          >
            <InfoIcon size={15} color={colors.inkSecondary} />
          </Pressable>

          <Pressable
            onPress={() => {
              playTap();
              onSelect(item);
            }}
            accessibilityRole="button"
            accessibilityLabel={added ? `${item.name} already added` : `Add ${item.name}`}
            style={[styles.pickerAddBadge, added && styles.pickerAddBadgeDone]}
          >
            {added ? (
              <CheckIcon size={14} color={colors.protein} strokeWidth={2.5} />
            ) : (
              <PlusIcon size={15} color={colors.ink} strokeWidth={2.3} />
            )}
          </Pressable>
        </View>
      );
    },
    [body, existingIds, onSelect],
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={[styles.modalRoot, { paddingTop: pageSheetTopInset(insets.top) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.modalHeader}>
          <View>
            <Text style={styles.modalTitle}>Add an exercise</Text>
            <Text style={styles.modalSubtitle}>
              {filtered.length} of {EXERCISES.length} movements
            </Text>
          </View>
          <Pressable
            onPress={handleClose}
            accessibilityLabel="Close exercise picker"
            hitSlop={6}
            style={({ pressed }) => [styles.iconCloseBtn, pressed && { opacity: 0.7 }]}
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        <View style={styles.searchWrap}>
          <SearchIcon size={17} color={colors.inkMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search bench, squat, sled, rowing..."
            placeholderTextColor={colors.inkMuted}
            style={styles.searchInput}
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
          {query.length > 0 && Platform.OS !== 'ios' && (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <XIcon size={15} color={colors.inkMuted} />
            </Pressable>
          )}
        </View>

        <View style={styles.filterGroup}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            {MUSCLE_OPTIONS.map((m) => {
              const active = muscleFilter === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => {
                    playTap();
                    setMuscleFilter(m);
                  }}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {m}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            {EQUIPMENT_OPTIONS.map((eq) => {
              const active = equipmentFilter === eq.key;
              return (
                <Pressable
                  key={eq.key}
                  onPress={() => {
                    playTap();
                    setEquipmentFilter(eq.key);
                  }}
                  style={[styles.eqChip, active && styles.eqChipActive]}
                >
                  <Text style={[styles.eqChipText, active && styles.eqChipTextActive]}>
                    {eq.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.pickerList}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No matching exercises</Text>
              <Text style={styles.emptyDesc}>Try clearing filters or a shorter keyword.</Text>
            </View>
          }
        />

        <ExerciseGuideModal
          visible={Boolean(previewExercise)}
          exerciseName={previewExercise?.id ?? ''}
          muscleGroup={previewExercise?.muscleGroup}
          equipment={previewExercise?.equipment}
          onClose={() => {
            playTap();
            setPreviewExercise(null);
          }}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Compact Stepper Primitive                                                 */
/* -------------------------------------------------------------------------- */

function StepperRow({
  label,
  valueText,
  subText,
  onStep,
  smallStep = 1,
  largeStep,
  onPressInfo,
  infoLabel = 'Form',
}: {
  label: string;
  valueText: string;
  subText?: string;
  onStep: (delta: number) => void;
  smallStep?: number;
  largeStep?: number;
  onPressInfo?: () => void;
  infoLabel?: string;
}) {
  return (
    <View style={styles.stepperCard}>
      <View style={styles.stepperMeta}>
        <View style={styles.stepperLabelRow}>
          <Text style={styles.stepperLabel}>{label}</Text>
          {onPressInfo ? (
            <Pressable
              onPress={() => {
                playTap();
                onPressInfo();
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`View ${label} form guide`}
              style={({ pressed }) => [styles.inlineFormPill, pressed && styles.pressedSubtle]}
            >
              <InfoIcon size={11} color={colors.primaryDark} />
              <Text style={styles.inlineFormPillText}>{infoLabel}</Text>
            </Pressable>
          ) : null}
        </View>
        {subText ? <Text style={styles.stepperSub}>{subText}</Text> : null}
      </View>
      <View style={styles.stepperControls}>
        {largeStep ? (
          <Pressable
            onPress={() => {
              playTap();
              onStep(-largeStep);
            }}
            hitSlop={{ top: 8, bottom: 8, left: 5, right: 5 }}
            style={({ pressed }) => [styles.stepPill, pressed && styles.pressedSubtle]}
          >
            <Text style={styles.stepPillText}>-{largeStep}</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => {
            playTap();
            onStep(-smallStep);
          }}
          hitSlop={{ top: 8, bottom: 8, left: 5, right: 5 }}
          style={({ pressed }) => [styles.stepCircle, pressed && styles.pressedSubtle]}
        >
          <MinusIcon size={15} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.stepperValue}>{valueText}</Text>
        <Pressable
          onPress={() => {
            playTap();
            onStep(smallStep);
          }}
          hitSlop={{ top: 8, bottom: 8, left: 5, right: 5 }}
          style={({ pressed }) => [styles.stepCircle, pressed && styles.pressedSubtle]}
        >
          <PlusIcon size={15} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        {largeStep ? (
          <Pressable
            onPress={() => {
              playTap();
              onStep(largeStep);
            }}
            hitSlop={{ top: 8, bottom: 8, left: 5, right: 5 }}
            style={({ pressed }) => [styles.stepPill, pressed && styles.pressedSubtle]}
          >
            <Text style={styles.stepPillText}>+{largeStep}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Main TrainScreen                                                          */
/* -------------------------------------------------------------------------- */

const noopSave = async () => {};
const noopDelete = async () => {};

export function TrainScreen({
  workoutsToday = [],
  recentWorkouts = [],
  strictStreakDays = 0,
  userWeightKg = 70,
  restingKcal,
  userAge = 26,
  dateKey = getDefaultSgtDateKey(),
  onSaveWorkout = noopSave,
  onDeleteWorkout = noopDelete,
}: TrainScreenProps) {
  const { streakDays: appStreakDays, todayDateKey, setSelectedDateKey, biometrics } = useApp();
  const body = bodyFor(biometrics?.sex);
  const unifiedStreakDays = appStreakDays ?? strictStreakDays;
  const { openJourney } = useJourney();
  const [view, setView] = useState<'log' | 'progress' | 'body'>('log');
  const { openRequests } = useBodyStore();
  // The line on Today asked for the Body view.
  const [seenRequests, setSeenRequests] = useState(0);
  if (openRequests !== seenRequests) {
    setSeenRequests(openRequests);
    setView('body');
  }
  const [pickedDiscipline, setDiscipline] = useState<TrainingStyle | null>(null);
  const [openSession, setOpenSession] = useState<WorkoutSession | null>(null);
  const [weeklyGoal, setWeeklyGoal] = useState(4);
  const [restSec, setRestSec] = useState(90);
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [guideExercise, setGuideExercise] = useState<{
    name: string;
    muscleGroup?: string;
    equipment?: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const safeWeightKg = userWeightKg > 0 ? userWeightKg : 70;
  const burner = useMemo(() => ({ weightKg: safeWeightKg, restingKcal }), [safeWeightKg, restingKcal]);
  const safeAge = userAge >= 16 && userAge <= 80 ? Math.round(userAge) : 26;

  /* -------------------------- Deduplicated History ------------------------- */

  const allSessions = useMemo(() => {
    const map = new Map<string, WorkoutSession>();
    for (const s of workoutsToday) map.set(s.id, s);
    for (const s of recentWorkouts) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values()).sort(newestFirst);
  }, [workoutsToday, recentWorkouts]);

  const historicalBest1RmByExercise = useMemo(() => {
    const best = new Map<string, number>();
    for (const session of allSessions) {
      for (const ex of session.exercises) {
        for (const set of ex.sets) {
          if (!set.completed || !set.weightKg || !set.reps) continue;
          const epley = calculateEpley1RM(set.weightKg, set.reps);
          const prev = best.get(ex.exerciseId) ?? 0;
          if (epley > prev) best.set(ex.exerciseId, epley);
        }
      }
    }
    return best;
  }, [allSessions]);

  const todayStats = useMemo(() => {
    let kcal = 0;
    for (const s of workoutsToday) kcal += s.caloriesBurned;
    return { count: workoutsToday.length, kcal };
  }, [workoutsToday]);

  const weeklyWorkoutsCount = useMemo(
    () => weeklyTotals(allSessions, todayDateKey, 1)[0].workouts,
    [allSessions, todayDateKey],
  );

  // Open on whatever was logged last, so regulars never have to switch.
  const discipline = pickedDiscipline ?? allSessions.find((s) => !s.health?.imported)?.category ?? 'gym';

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openGuide = useCallback(
    (name: string, muscleGroup?: string, equipment?: string) => {
      playTap();
      setGuideExercise({ name, muscleGroup, equipment });
    },
    [],
  );

  const persistWorkout = useCallback(
    async (session: WorkoutSession) => {
      setSaving(true);
      try {
        await onSaveWorkout(session);
        const hasPr = session.exercises.some((ex) =>
          ex.sets.some((st) => st.completed && st.isPr),
        );
        if (hasPr) {
          playStreakEvolve();
        } else {
          playGoalComplete();
        }
        showToast(
          hasPr
            ? `New personal best! Logged ${session.title} · ${session.caloriesBurned} kcal burned`
            : `Logged ${session.title} · ${session.durationMin} min · ${session.caloriesBurned} kcal burned`,
        );
        return true;
      } catch {
        Alert.alert('Could not save workout', 'Please try again in a moment.');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [onSaveWorkout, showToast],
  );

  // A live run keeps its draft unless the save really worked, so a failure has to throw.
  const saveLiveRun = useCallback(
    async (session: WorkoutSession) => {
      if (!(await persistWorkout(session))) throw new Error('Run was not saved');
    },
    [persistWorkout],
  );
  const [runView, setRunView] = useState<'routes' | 'manual'>('routes');
  const [autoStartRun, setAutoStartRun] = useState<{ seq: number; resume?: boolean } | null>(null);
  const navRequest = useTrainNavRequest();
  const seenNavSeqRef = useRef(0);

  /* ----------------------------- 1. GYM STATE ------------------------------ */

  const [gymTitle, setGymTitle] = useState('');
  const [manualMin, setManualMin] = useState<number | null>(null);
  const [gymStartedAt, setGymStartedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [gymExercises, setGymExercises] = useState<GymExerciseDraft[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  useHoldCelebrations(pickerOpen || guideExercise !== null || openSession !== null);

  const gymExistingIds = useMemo(
    () => new Set(gymExercises.map((e) => e.definition.id)),
    [gymExercises],
  );

  // Bring back a workout that was still open when the app closed.
  const draftReady = useRef(false);
  useEffect(() => {
    void loadTrainStore().then(({ draft, weeklyGoal: goal, restSec: rest }) => {
      setWeeklyGoal(goal);
      setRestSec(rest);
      if (draft && draft.exercises.length > 0) {
        setDiscipline((prev) => prev ?? 'gym');
        setGymTitle(draft.title);
        setGymStartedAt(draft.startedAt);
        setManualMin(draft.manualMin);
        setGymExercises(
          draft.exercises.flatMap(({ id, sets }) => {
            const definition = EXERCISES.find((e) => e.id === id);
            return definition
              ? [{
                  key: makeId('ex'),
                  definition,
                  sets: sets.map((set) => ({ ...createSetDraft(set.weight, set.reps, set.seconds), completed: set.done })),
                }]
              : [];
          }),
        );
      }
      draftReady.current = true;
    });
  }, []);

  useEffect(() => {
    if (!draftReady.current) return;
    const draft: GymDraft | null =
      gymExercises.length === 0
        ? null
        : {
            title: gymTitle,
            startedAt: gymStartedAt,
            manualMin,
            exercises: gymExercises.map(({ definition, sets }) => ({
              id: definition.id,
              sets: sets.map((set) => ({ weight: set.weightText, reps: set.repsText, seconds: set.durationText, done: set.completed })),
            })),
          };
    const timer = setTimeout(() => void updateTrainStore(() => ({ draft })), 400);
    return () => clearTimeout(timer);
  }, [gymExercises, gymTitle, gymStartedAt, manualMin]);

  const gymOpen = gymExercises.length > 0;
  useEffect(() => {
    if (!gymOpen) return;
    setGymStartedAt((started) => started ?? Date.now());
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [gymOpen]);

  const clearGym = useCallback(() => {
    setGymExercises([]);
    setGymTitle('');
    setManualMin(null);
    setGymStartedAt(null);
    setRestEndsAt(null);
  }, []);

  const handleAddExercise = useCallback(
    (def: ExerciseDefinition) => {
      setGymExercises((prev) =>
        prev.some((item) => item.definition.id === def.id)
          ? prev
          : [...prev, { key: makeId('ex'), definition: def, sets: startingSets(def, allSessions) }],
      );
      setPickerOpen(false);
    },
    [allSessions],
  );

  const pageRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const startGym = useCallback(
    (title: string, exerciseIds: string[]) => {
      playTap();
      const begin = () => {
        clearGym();
        setDiscipline('gym');
        setView('log');
        // It can be started from the list at the bottom, far from the workout itself.
        pageRef.current?.scrollTo({ y: 0, animated: true });
        setGymTitle(title);
        setGymExercises(
          exerciseIds.flatMap((id) => {
            const definition = EXERCISES.find((e) => e.id === id);
            return definition ? [{ key: makeId('ex'), definition, sets: startingSets(definition, allSessions) }] : [];
          }),
        );
      };
      if (!gymExercises.some((ex) => ex.sets.some((set) => set.completed))) {
        begin();
        return;
      }
      Alert.alert('Replace your current workout?', 'The sets you’ve ticked will be lost.', [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: begin },
      ]);
    },
    [allSessions, clearGym, gymExercises],
  );

  // Handles one-shot navigation requests sent from Today, the + menu or ScanScreen.
  useEffect(() => {
    if (!navRequest || navRequest.seq === seenNavSeqRef.current) return;
    seenNavSeqRef.current = navRequest.seq;
    trainNav.clear();
    setView('log');
    if (navRequest.kind === 'start_run') {
      setDiscipline('running');
      setRunView('routes');
      setAutoStartRun({ seq: navRequest.seq, resume: navRequest.resume });
    } else if (navRequest.kind === 'past_run') {
      setDiscipline('running');
      setRunView('manual');
    } else if (navRequest.kind === 'gym') {
      setDiscipline('gym');
    } else if (navRequest.kind === 'repeat_gym') {
      startGym(navRequest.title, navRequest.exerciseIds);
    }
  }, [navRequest, startGym]);

  /** Workouts to start in one tap: their own first, then the basics. */
  const quickStarts = useMemo(() => {
    const own: Array<{ label: string; title: string; exerciseIds: string[] }> = [];
    for (const session of allSessions) {
      const title = session.title.trim();
      if (session.category !== 'gym' || session.exercises.length === 0) continue;
      if (own.some((item) => item.title.toLowerCase() === title.toLowerCase())) continue;
      own.push({ label: title.replace(/ day$/i, ''), title, exerciseIds: session.exercises.map((e) => e.exerciseId) });
      if (own.length === 3) break;
    }
    const basics = GYM_TEMPLATES.filter(
      ({ label }) => !own.some((item) => item.title.toLowerCase() === `${label} day`.toLowerCase()),
    ).map(({ label, exerciseIds }) => ({ label, title: `${label} Day`, exerciseIds }));
    return [...own, ...basics];
  }, [allSessions]);

  const updateGymSet = useCallback(
    (exKey: string, setKey: string, patch: Partial<GymSetDraft>) => {
      setGymExercises((prev) =>
        prev.map((ex) =>
          ex.key !== exKey
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((s) => (s.key === setKey ? { ...s, ...patch } : s)),
              },
        ),
      );
    },
    [],
  );

  const addGymSet = useCallback((exKey: string) => {
    playTap();
    setGymExercises((prev) =>
      prev.map((ex) => {
        if (ex.key !== exKey) return ex;
        const last = ex.sets[ex.sets.length - 1];
        return {
          ...ex,
          sets: [
            ...ex.sets,
            createSetDraft(last?.weightText ?? '', last?.repsText ?? '10', last?.durationText ?? '45'),
          ],
        };
      }),
    );
  }, []);

  const removeGymSet = useCallback((exKey: string, setKey: string) => {
    playTap();
    setGymExercises((prev) =>
      prev.map((ex) => {
        if (ex.key !== exKey || ex.sets.length <= 1) return ex;
        return { ...ex, sets: ex.sets.filter((s) => s.key !== setKey) };
      }),
    );
  }, []);

  const removeGymExercise = (exKey: string) => {
    playTap();
    const exercise = gymExercises.find((ex) => ex.key === exKey);
    const remove = () => setGymExercises((prev) => prev.filter((ex) => ex.key !== exKey));
    if (!exercise?.sets.some((set) => set.completed)) {
      remove();
      return;
    }
    Alert.alert(`Remove ${exercise.definition.name}?`, 'The sets you’ve ticked will be lost.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: remove },
    ]);
  };

  const gymComputed = useMemo(() => {
    const logs: WorkoutExerciseLog[] = gymExercises.map((ex) => {
      const histBest = historicalBest1RmByExercise.get(ex.definition.id) ?? 0;
      return {
        exerciseId: ex.definition.id,
        name: ex.definition.name,
        equipment: ex.definition.equipment,
        sets: ex.sets.map((s, idx) => parseDraftSet(s, idx, ex.definition.trackingType, histBest)),
      };
    });
    const totalVolumeKg = computeWorkoutVolumeKg(logs);
    const totalSets = logs.reduce((acc, ex) => acc + ex.sets.length, 0);
    const completedSets = logs.reduce(
      (acc, ex) => acc + ex.sets.filter((s) => s.completed).length,
      0,
    );
    const prCount = logs.reduce(
      (acc, ex) => acc + ex.sets.filter((s) => s.completed && s.isPr).length,
      0,
    );
    const gymDurationMin = gymMinutes({ startedAt: gymStartedAt, now: clock, completedSets, manual: manualMin });
    const intensity: WorkoutIntensity =
      totalVolumeKg >= 6000 || prCount > 0 ? 'high' : 'moderate';
    const caloriesBurned =
      completedSets > 0 ? estimateWorkoutCalories('gym', gymDurationMin, burner, intensity) : 0;
    const xpEarned = computeWorkoutXp({
      category: 'gym',
      durationMin: gymDurationMin,
      totalVolumeKg,
      exercises: logs,
    });
    return { logs, totalVolumeKg, totalSets, completedSets, prCount, caloriesBurned, xpEarned, durationMin: gymDurationMin };
  }, [clock, gymExercises, gymStartedAt, historicalBest1RmByExercise, manualMin, burner]);
  const gymDurationMin = gymComputed.durationMin;

  const toggleSet = (exKey: string, set: GymSetDraft) => {
    playTap();
    updateGymSet(exKey, set.key, { completed: !set.completed });
    // The rest timer would start out of sight behind it.
    Keyboard.dismiss();
    if (!set.completed && restSec > 0) setRestEndsAt(Date.now() + restSec * 1000);
  };

  const handleLogGym = async () => {
    if (gymExercises.length === 0) {
      Alert.alert('Add an exercise first', 'Tap Add exercise, or pick a workout.');
      return;
    }
    if (gymComputed.completedSets === 0) {
      Alert.alert('No sets ticked yet', 'Tick each set as you finish it, or tick them all now.', [
        { text: 'Keep going', style: 'cancel' },
        {
          text: 'Tick all sets',
          onPress: () =>
            setGymExercises((prev) =>
              prev.map((exercise) => ({
                ...exercise,
                sets: exercise.sets.map((set) => ({ ...set, completed: true })),
              })),
            ),
        },
      ]);
      return;
    }
    const title = gymTitle.trim() || `${gymExercises[0].definition.muscleGroup} Session`;
    const session: WorkoutSession = {
      id: makeId('wo_gym'),
      loggedAt: new Date().toISOString(),
      dateKey: workoutDay(gymStartedAt, dateKey, todayDateKey),
      category: 'gym',
      title,
      durationMin: gymDurationMin,
      caloriesBurned: gymComputed.caloriesBurned,
      totalVolumeKg: gymComputed.totalVolumeKg,
      xpEarned: gymComputed.xpEarned,
      exercises: gymComputed.logs,
    };
    if (await persistWorkout(session)) clearGym();
  };

  /* ----------------------------- 2. RUN STATE ------------------------------ */

  const [runPreset, setRunPreset] = useState<RunPresetKey>('5k');
  const [runDistanceText, setRunDistanceText] = useState('5');
  const [runHoursText, setRunHoursText] = useState('0');
  const [runMinsText, setRunMinsText] = useState('27');
  const [runSecsText, setRunSecsText] = useState('30');
  const [runAvgHrText, setRunAvgHrText] = useState('');
  const [runNote, setRunNote] = useState('');

  const selectRunPreset = (preset: (typeof RUN_PRESETS)[number]) => {
    playTap();
    setRunPreset(preset.key);
    setRunDistanceText(String(preset.distanceKm));
    const h = Math.floor(preset.defaultSec / 3600);
    const m = Math.floor((preset.defaultSec % 3600) / 60);
    const s = preset.defaultSec % 60;
    setRunHoursText(String(h));
    setRunMinsText(String(m));
    setRunSecsText(String(s).padStart(2, '0'));
  };

  const runComputed = useMemo(() => {
    const distanceKm = Math.max(0, Number.parseFloat(runDistanceText) || 0);
    const h = Math.max(0, Number.parseInt(runHoursText, 10) || 0);
    const m = Math.max(0, Number.parseInt(runMinsText, 10) || 0);
    const s = Math.max(0, Math.min(59, Number.parseInt(runSecsText, 10) || 0));
    const durationSec = h * 3600 + m * 60 + s;
    const durationMin = Math.max(1, Math.round(durationSec / 60));
    const paceSecPerKm = distanceKm > 0 && durationSec > 0 ? durationSec / distanceKm : 0;

    const caloriesBurned = estimateRunCalories({ distanceKm, movingSec: durationSec, weightKg: safeWeightKg });
    const runType: RunMetrics['runType'] =
      runPreset === '5k' || runPreset === '10k' || runPreset === 'half_marathon' || runPreset === 'marathon'
        ? runPreset
        : distanceKm >= 14
        ? 'long'
        : 'easy';

    const runMetrics: RunMetrics = {
      distanceKm,
      durationSec,
      paceSecPerKm: Math.round(paceSecPerKm),
      runType,
      avgHr: Number.parseInt(runAvgHrText, 10) || undefined,
      route: runNote.trim() || undefined,
    };

    const predictions =
      distanceKm > 0 && durationSec > 0
        ? ([
            { key: '5k', label: '5K', km: RACE_DISTANCES_KM['5k'] },
            { key: '10k', label: '10K', km: RACE_DISTANCES_KM['10k'] },
            { key: 'half_marathon', label: 'Half Marathon', km: RACE_DISTANCES_KM.half_marathon },
            { key: 'marathon', label: 'Full Marathon', km: RACE_DISTANCES_KM.marathon },
          ] as const).map((target) => {
            const predSec = predictRaceTimeRiegel(distanceKm, durationSec, target.km);
            return {
              ...target,
              predSec,
              paceLabel: `${formatRunTime(predSec / target.km)}/km`,
            };
          })
        : [];

    const xpEarned = computeWorkoutXp({
      category: 'running',
      durationMin,
      runMetrics,
    });

    return { distanceKm, durationSec, durationMin, paceSecPerKm, caloriesBurned, runMetrics, predictions, xpEarned };
  }, [runDistanceText, runHoursText, runMinsText, runSecsText, runAvgHrText, runNote, runPreset, safeWeightKg]);

  const handleLogRun = async () => {
    if (runComputed.distanceKm <= 0 || runComputed.durationSec <= 0) {
      Alert.alert('Enter distance and time', 'Both distance and duration must be greater than zero.');
      return;
    }
    const labelMap: Record<RunPresetKey, string> = {
      '5k': '5K Run',
      '10k': '10K Run',
      half_marathon: 'Half Marathon (21.1K)',
      marathon: 'Full Marathon (42.2K)',
      custom: `${runComputed.distanceKm.toFixed(1)} km Run`,
    };
    const session: WorkoutSession = {
      id: makeId('wo_run'),
      loggedAt: new Date().toISOString(),
      dateKey,
      category: 'running',
      title: labelMap[runPreset],
      durationMin: runComputed.durationMin,
      caloriesBurned: runComputed.caloriesBurned,
      xpEarned: runComputed.xpEarned,
      notes: runNote.trim() || undefined,
      exercises: [],
      runMetrics: runComputed.runMetrics,
    };
    await persistWorkout(session);
  };

  /* ---------------------------- 3. HYROX STATE ----------------------------- */

  const [hyroxDivision, setHyroxDivision] = useState<HyroxDivision>('men_open');
  const [hyroxRows, setHyroxRows] = useState<HyroxRowState[]>(() => buildInitialHyroxRows());

  const hyroxStart = useRef<Started | null>(null);
  const toggleHyroxRow = (key: string) => {
    hyroxStart.current = rememberStart(hyroxStart.current, dateKey);
    playTap();
    setHyroxRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, completed: !row.completed } : row)),
    );
  };

  const updateHyroxSplit = (key: string, splitText: string) => {
    setHyroxRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, splitText } : row)),
    );
  };

  const setAllHyroxCompleted = (completed: boolean) => {
    playTap();
    setHyroxRows((prev) => prev.map((r) => ({ ...r, completed })));
  };

  const hyroxComputed = useMemo(() => {
    const splits: HyroxSplit[] = hyroxRows.map((row) => {
      const stationMeta = HYROX_STATIONS.find((s) => s.order === row.order);
      const target =
        row.kind === 'run'
          ? '1 km run'
          : stationMeta?.standards[hyroxDivision] ?? '';
      return {
        station: row.kind === 'run' ? `Run ${row.order} (1km)` : row.stationName,
        target,
        durationSec: parseSplitToSec(row.splitText),
        completed: row.completed,
      };
    });
    const completedRows = splits.filter((s) => s.completed);
    const totalActiveSec = completedRows.reduce((acc, s) => acc + s.durationSec, 0);
    const totalPlannedSec = splits.reduce((acc, s) => acc + s.durationSec, 0);
    const totalSec = completedRows.length > 0 ? totalActiveSec : totalPlannedSec;
    const durationMin = Math.max(10, Math.round(totalSec / 60));
    const stationsDone = hyroxRows.filter((r) => r.kind === 'station' && r.completed).length;
    const runsDone = hyroxRows.filter((r) => r.kind === 'run' && r.completed).length;
    const stationSplitsForXp = splits.filter((s) => !s.station.startsWith('Run '));
    const caloriesBurned = estimateWorkoutCalories('hyrox', durationMin, burner, 'high');
    const xpEarned = computeWorkoutXp({
      category: 'hyrox',
      durationMin,
      hyroxSplits: stationSplitsForXp,
    });
    return { splits, totalSec, durationMin, stationsDone, runsDone, caloriesBurned, xpEarned };
  }, [hyroxRows, hyroxDivision, burner]);

  const handleLogHyrox = async () => {
    if (!hyroxRows.some((row) => row.completed)) {
      Alert.alert('Nothing ticked yet', 'Tick each run and station you finished, or tick them all now.', [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Tick all', onPress: () => setAllHyroxCompleted(true) },
      ]);
      return;
    }
    const divLabel = HYROX_DIVISION_WEIGHTS[hyroxDivision].label;
    const isFull = hyroxComputed.stationsDone >= 8;
    const session: WorkoutSession = {
      id: makeId('wo_hyrox'),
      loggedAt: new Date().toISOString(),
      dateKey: workoutDay(hyroxStart.current?.at ?? null, dateKey, todayDateKey),
      category: 'hyrox',
      title: isFull ? `HYROX Full Sim · ${divLabel}` : `HYROX Training · ${divLabel}`,
      durationMin: hyroxComputed.durationMin,
      caloriesBurned: hyroxComputed.caloriesBurned,
      xpEarned: hyroxComputed.xpEarned,
      exercises: [],
      hyroxDivision,
      hyroxSplits: hyroxComputed.splits,
    };
    if (await persistWorkout(session)) hyroxStart.current = null;
  };

  /* ----------------------------- 4. BFT STATE ------------------------------ */

  const [bftClass, setBftClass] = useState<BftSessionMetrics['classType']>('Cardio U');
  const [bftMedal, setBftMedal] = useState<'None' | NonNullable<BftSessionMetrics['medal']>>('Silver');
  const [bftHrPct, setBftHrPct] = useState(82);
  const [bftDurationMin, setBftDurationMin] = useState(50);

  const selectedBftDef = useMemo(
    () => BFT_CLASSES.find((c) => c.classType === bftClass) ?? BFT_CLASSES[0],
    [bftClass],
  );

  const bftComputed = useMemo(() => {
    const intensity: WorkoutIntensity =
      bftHrPct >= 85 ? 'high' : bftHrPct <= 72 ? 'low' : 'moderate';
    const caloriesBurned = estimateWorkoutCalories('bft', bftDurationMin, burner, intensity);
    const bftMetrics: BftSessionMetrics = {
      classType: bftClass,
      avgHrPct: bftHrPct,
      medal: bftMedal === 'None' ? undefined : bftMedal,
    };
    const xpEarned = computeWorkoutXp({
      category: 'bft',
      durationMin: bftDurationMin,
      bftMetrics,
    });
    return { caloriesBurned, bftMetrics, xpEarned };
  }, [bftClass, bftMedal, bftHrPct, bftDurationMin, burner]);

  const handleLogBft = async () => {
    const session: WorkoutSession = {
      id: makeId('wo_bft'),
      loggedAt: new Date().toISOString(),
      dateKey,
      category: 'bft',
      title: `BFT ${bftClass}`,
      durationMin: bftDurationMin,
      caloriesBurned: bftComputed.caloriesBurned,
      xpEarned: bftComputed.xpEarned,
      exercises: [],
      bftMetrics: bftComputed.bftMetrics,
    };
    await persistWorkout(session);
  };

  /* ---------------------------- 5. REVEL STATE ----------------------------- */

  const [revelClass, setRevelClass] = useState<RevelSessionMetrics['classType']>('Spin');
  const [revelDurationMin, setRevelDurationMin] = useState(45);
  const [revelOutputText, setRevelOutputText] = useState('185');
  const [revelCadenceText, setRevelCadenceText] = useState('84');
  const [revelRoundsText, setRevelRoundsText] = useState('6');

  const selectedRevelDef = useMemo(
    () => REVEL_CLASSES.find((c) => c.classType === revelClass) ?? REVEL_CLASSES[0],
    [revelClass],
  );

  const revelComputed = useMemo(() => {
    const avgOutputW = Number.parseInt(revelOutputText, 10) || undefined;
    const avgCadenceRpm = Number.parseInt(revelCadenceText, 10) || undefined;
    const rounds = Number.parseInt(revelRoundsText, 10) || undefined;
    const isCycle = revelClass === 'Spin' || revelClass === 'Rhythm Ride';
    const intensity: WorkoutIntensity =
      (isCycle && (avgOutputW ?? 0) >= 210) || revelClass === 'HIIT' ? 'high' : 'moderate';
    const caloriesBurned = estimateWorkoutCalories('revel', revelDurationMin, burner, intensity);
    const revelMetrics: RevelSessionMetrics = {
      classType: revelClass,
      avgOutputW: isCycle ? avgOutputW : undefined,
      avgCadenceRpm: isCycle ? avgCadenceRpm : undefined,
      rounds: !isCycle ? rounds : undefined,
    };
    const xpEarned = computeWorkoutXp({
      category: 'revel',
      durationMin: revelDurationMin,
      revelMetrics,
    });
    return { caloriesBurned, revelMetrics, xpEarned, isCycle };
  }, [revelClass, revelDurationMin, revelOutputText, revelCadenceText, revelRoundsText, burner]);

  const handleLogRevel = async () => {
    const session: WorkoutSession = {
      id: makeId('wo_revel'),
      loggedAt: new Date().toISOString(),
      dateKey,
      category: 'revel',
      title: `Revel ${revelClass}`,
      durationMin: revelDurationMin,
      caloriesBurned: revelComputed.caloriesBurned,
      xpEarned: revelComputed.xpEarned,
      exercises: [],
      revelMetrics: revelComputed.revelMetrics,
    };
    await persistWorkout(session);
  };

  /* ----------------------------- 5b. F45 STATE ----------------------------- */

  const [f45Type, setF45Type] = useState<F45SessionMetrics['classType']>('Hybrid');
  const [f45ClassName, setF45ClassName] = useState('');
  const [f45DurationMin, setF45DurationMin] = useState(45);
  const [f45Effort, setF45Effort] = useState<WorkoutIntensity>('moderate');
  const [f45CustomKcalText, setF45CustomKcalText] = useState('');
  const [f45EditingKcal, setF45EditingKcal] = useState(false);
  const f45StackYRef = useRef(0);
  const f45KcalYRef = useRef(0);

  const selectedF45Def = useMemo(
    () => F45_CLASSES.find((c) => c.classType === f45Type) ?? F45_CLASSES[0],
    [f45Type],
  );

  const f45Computed = useMemo(() => {
    const estimatedKcal = estimateWorkoutCalories(
      'f45',
      f45DurationMin,
      burner,
      f45Effort,
      selectedF45Def.metValue,
    );
    const { caloriesBurned, isCustom } = resolveWorkoutCalories(estimatedKcal, f45CustomKcalText);
    const trimmedName = f45ClassName.trim();
    const f45Metrics: F45SessionMetrics = {
      classType: f45Type,
      ...(trimmedName ? { className: trimmedName } : {}),
      effort: f45Effort,
    };
    const xpEarned = computeWorkoutXp({
      category: 'f45',
      durationMin: f45DurationMin,
      f45Metrics,
    });
    return { estimatedKcal, caloriesBurned, isCustom, f45Metrics, xpEarned };
  }, [
    f45Type,
    f45ClassName,
    f45DurationMin,
    f45Effort,
    f45CustomKcalText,
    burner,
    selectedF45Def.metValue,
  ]);

  const handleLogF45 = async () => {
    const session: WorkoutSession = {
      id: makeId('wo_f45'),
      loggedAt: new Date().toISOString(),
      dateKey,
      category: 'f45',
      title: formatF45Title(f45Type, f45ClassName),
      durationMin: f45DurationMin,
      caloriesBurned: f45Computed.caloriesBurned,
      xpEarned: f45Computed.xpEarned,
      exercises: [],
      f45Metrics: f45Computed.f45Metrics,
    };
    await persistWorkout(session);
  };

  /* ---------------------------- 6. IPPT STATE ------------------------------ */

  const [ipptAge, setIpptAge] = useState(safeAge);
  const [ipptVocation, setIpptVocation] = useState<IpptVocation>('standard');
  const [ipptPushUps, setIpptPushUps] = useState(40);
  const [ipptSitUps, setIpptSitUps] = useState(42);
  const [ipptRunSec, setIpptRunSec] = useState(11 * 60 + 10);

  // Built-in 60s countdown timer for Push-Ups / Sit-Ups
  const [timerStation, setTimerStation] = useState<'Push-Ups' | 'Sit-Ups'>('Push-Ups');
  const [timerSecLeft, setTimerSecLeft] = useState(60);
  const [timerRunning, setTimerRunning] = useState(false);
  const ipptStart = useRef<Started | null>(null);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setTimerSecLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playTimerDone();
          return 0;
        }
        if (prev === 11 || prev <= 4) {
          playTap();
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const ipptAgeInfo = useMemo(() => getIpptAgeGroup(ipptAge), [ipptAge]);
  const ipptResult = useMemo(
    () =>
      calculateIpptScore({
        age: ipptAge,
        pushUps: ipptPushUps,
        sitUps: ipptSitUps,
        runTimeSec: ipptRunSec,
        vocation: ipptVocation,
      }),
    [ipptAge, ipptPushUps, ipptSitUps, ipptRunSec, ipptVocation],
  );
  const ipptSplits = useMemo(() => get2400mSplits(ipptRunSec), [ipptRunSec]);
  const ipptDurationMin = Math.max(15, Math.round(ipptRunSec / 60) + 10);
  const ipptCalories = useMemo(
    () => estimateWorkoutCalories('ippt', ipptDurationMin, burner, 'high'),
    [ipptDurationMin, burner],
  );
  const ipptXp = useMemo(
    () =>
      computeWorkoutXp({
        category: 'ippt',
        durationMin: ipptDurationMin,
        ipptResult,
      }),
    [ipptDurationMin, ipptResult],
  );

  const handleLogIppt = async () => {
    const session: WorkoutSession = {
      id: makeId('wo_ippt'),
      loggedAt: new Date().toISOString(),
      dateKey: workoutDay(ipptStart.current?.at ?? null, dateKey, todayDateKey),
      category: 'ippt',
      title: `IPPT Attempt · ${ipptResult.totalPts} pts`,
      durationMin: ipptDurationMin,
      caloriesBurned: ipptCalories,
      xpEarned: ipptXp,
      exercises: [],
      ipptResult,
    };
    if (await persistWorkout(session)) ipptStart.current = null;
  };

  /* ----------------------------- 7. OTHER SPORTS --------------------------- */

  const [activity, setActivity] = useState(ACTIVITIES[0]);
  const [activityMin, setActivityMin] = useState(30);
  const [effort, setEffort] = useState<WorkoutIntensity>('moderate');
  const activityKcal = estimateWorkoutCalories('other', activityMin, burner, effort, activity.met);

  const handleLogActivity = async () => {
    await persistWorkout({
      id: makeId('wo_other'),
      loggedAt: new Date().toISOString(),
      dateKey,
      category: 'other',
      activity: activity.name,
      title: activity.name,
      durationMin: activityMin,
      caloriesBurned: activityKcal,
      xpEarned: computeWorkoutXp({ category: 'other', durationMin: activityMin }),
      exercises: [],
    });
  };

  const changeWeeklyGoal = () => {
    playTap();
    const next = weeklyGoal >= 7 ? 1 : weeklyGoal + 1;
    setWeeklyGoal(next);
    void updateTrainStore(() => ({ weeklyGoal: next }));
  };

  const changeRest = () => {
    playTap();
    const next = REST_CHOICES[(REST_CHOICES.indexOf(restSec) + 1) % REST_CHOICES.length];
    setRestSec(next);
    if (next === 0) setRestEndsAt(null);
    void updateTrainStore(() => ({ restSec: next }));
  };

  /* --------------------------- Delete Confirmation ------------------------- */

  const confirmDelete = (session: WorkoutSession) => {
    Alert.alert('Delete workout?', `Remove "${session.title}" from your log?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          playTap();
          setOpenSession(null);
          void onDeleteWorkout(session.id);
        },
      },
    ]);
  };

  /* --------------------------------- Render -------------------------------- */

  const awardTone = getAwardTone(ipptResult.award);
  const weeklyFilled = Math.min(weeklyGoal, weeklyWorkoutsCount);

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
      <ScrollView
        ref={pageRef}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* 1. Top Header */}
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>Train</Text>
            <Text style={styles.subtitle}>
              {todayStats.count} {todayStats.count === 1 ? 'session' : 'sessions'}{' '}
              {dateKey === todayDateKey ? 'today' : 'that day'} ·{' '}
              {formatNumberCompact(todayStats.kcal)} kcal burned
            </Text>
          </View>
          <Pressable
              onPress={() => openJourney('journey')}
              hitSlop={10}
              style={[styles.streakPill, unifiedStreakDays > 0 && styles.streakPillActive]}
              accessibilityRole="button"
              accessibilityLabel={`${unifiedStreakDays} day streak`}
              accessibilityHint="Opens your journey"
            >
            <FlameIcon
              size={14}
              color={unifiedStreakDays > 0 ? colors.primary : colors.inkMuted}
            />
            <Text
              style={[
                styles.streakPillText,
                unifiedStreakDays > 0 && styles.streakPillTextActive,
              ]}
            >
              {unifiedStreakDays}d streak
            </Text>
          </Pressable>
        </View>

        {dateKey !== todayDateKey ? (
          <View style={styles.otherDay}>
            <Text style={styles.otherDayText}>Logging to {formatSessionDateShort(dateKey, todayDateKey)}</Text>
            <Pressable
              onPress={() => {
                playTap();
                setSelectedDateKey(todayDateKey);
              }}
              hitSlop={12}
              accessibilityRole="button"
            >
              <Text style={styles.weeklyEdit}>Use today</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.viewSwitch} accessibilityRole="tablist">
          {(['log', 'progress', 'body'] as const).map((key) => (
            <Pressable
              key={key}
              onPress={() => {
                playTap();
                setView(key);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: view === key }}
              style={[styles.viewTab, view === key && styles.viewTabActive]}
            >
              <Text maxFontSizeMultiplier={1.45} style={[styles.viewTabText, view === key && styles.viewTabTextActive]}>
                {key === 'log' ? 'Log' : key === 'progress' ? 'Progress' : 'Body'}
              </Text>
            </Pressable>
          ))}
        </View>

        {view === 'body' || (view === 'log' && gymOpen && discipline === 'gym') ? null : (
        <>
        <Pressable
          onPress={changeWeeklyGoal}
          style={({ pressed }) => [styles.weeklyCard, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel={`${weeklyWorkoutsCount} of ${weeklyGoal} workouts this week. Tap to change your goal.`}
        >
          <View style={styles.weeklyBody}>
            <View style={styles.weeklyTop}>
              <Text style={styles.weeklyTitle}>
                {weeklyWorkoutsCount} of {weeklyGoal} workouts this week
              </Text>
              <Text style={styles.weeklyEdit}>Change goal</Text>
            </View>
            <View style={styles.weeklySegmentsRow}>
              {Array.from({ length: weeklyGoal }).map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.weeklySegment,
                    idx < weeklyFilled && {
                      backgroundColor: weeklyWorkoutsCount >= weeklyGoal ? colors.protein : colors.primary,
                    },
                  ]}
                />
              ))}
            </View>
          </View>
        </Pressable>

        <HealthCard compact />
        </>
        )}

        {view === 'body' ? (
          <BodyView sessions={allSessions} />
        ) : view === 'progress' ? (
          <ProgressView sessions={allSessions} todayKey={todayDateKey} weeklyGoal={weeklyGoal} />
        ) : (
        <>
        {/* 2. Discipline strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.disciplineStrip}
        >
          {DISCIPLINES.map((item) => {
            const active = discipline === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  playTap();
                  setDiscipline(item.key);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[styles.discPill, active && styles.discPillActive]}
              >
                <Text style={[styles.discPillText, active && styles.discPillTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* 3. Active Discipline Builder */}

        {/* ---------------------------- GYM MODE ---------------------------- */}
        {discipline === 'gym' && (
          <View style={styles.sectionStack}>
            {/* Live totals, once a workout is open */}
            {gymOpen ? (
            <View style={styles.obsidianHero}>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>TOTAL LIFTED</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {formatNumberCompact(gymComputed.totalVolumeKg)}
                    <Text style={styles.heroStatUnit}> kg</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>SETS</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {gymComputed.completedSets}
                    <Text style={styles.heroStatUnit}>/{gymComputed.totalSets}</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>EST. KCAL</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {gymExercises.length === 0 ? 0 : gymComputed.caloriesBurned}
                  </Text>
                </View>
              </View>
              <View style={styles.heroSubRow}>
                <TextInput
                  value={gymTitle}
                  onChangeText={setGymTitle}
                  placeholder="Session title (e.g. Upper Body)"
                  placeholderTextColor="rgba(255,255,255,0.45)"
                  style={styles.heroTitleInput}
                />
                <View style={styles.heroDurationControl}>
                  <Pressable
                    onPress={() => setManualMin(Math.max(5, gymDurationMin - 5))}
                    accessibilityLabel="5 minutes less"
                    style={styles.heroStepBtn}
                    hitSlop={{ top: 10, bottom: 10, left: 9, right: 9 }}
                  >
                    <MinusIcon size={12} color={colors.inkInverse} strokeWidth={2.5} />
                  </Pressable>
                  <Text style={styles.heroDurationText}>{gymDurationMin}m</Text>
                  <Pressable
                    onPress={() => setManualMin(Math.min(240, gymDurationMin + 5))}
                    accessibilityLabel="5 minutes more"
                    style={styles.heroStepBtn}
                    hitSlop={{ top: 10, bottom: 10, left: 9, right: 9 }}
                  >
                    <PlusIcon size={12} color={colors.inkInverse} strokeWidth={2.5} />
                  </Pressable>
                </View>
              </View>
            </View>
            ) : null}

            <View style={styles.gymQuickRow}>
              <Pressable
                onPress={() => {
                  playTap();
                  setPickerOpen(true);
                }}
                style={({ pressed }) => [styles.addExBtn, gymExercises.length === 0 && styles.addExBtnWide, pressed && { opacity: 0.85 }]}
              >
                <PlusIcon size={15} color={colors.inkInverse} strokeWidth={2.4} />
                <Text style={styles.addExBtnText}>Add exercise</Text>
              </Pressable>
              {gymExercises.length === 0
                ? quickStarts.map((item) => (
                    <Pressable
                      key={item.label}
                      onPress={() => startGym(item.title, item.exerciseIds)}
                      accessibilityLabel={`Start ${item.title}`}
                      style={({ pressed }) => [styles.tplChip, pressed && styles.pressedSubtle]}
                    >
                      <Text style={styles.tplChipText} numberOfLines={1}>{item.label}</Text>
                    </Pressable>
                  ))
                : null}
              {gymExercises.length > 0 ? (
                <Pressable
                  onPress={changeRest}
                  accessibilityLabel={`Rest timer ${restSec === 0 ? 'off' : `${restSec} seconds`}. Tap to change.`}
                  style={({ pressed }) => [styles.tplChip, pressed && styles.pressedSubtle]}
                >
                  <Text style={styles.tplChipText}>Rest: {restSec === 0 ? 'off' : `${restSec}s`}</Text>
                </Pressable>
              ) : null}
            </View>

            {gymExercises.length === 0 ? (
              <View style={styles.emptyCard}>
                <MyKaki size={112} pose="lift" animated rest={8} />
                <Text style={styles.emptyTitle}>Build your session</Text>
                <Text style={styles.emptyDesc}>
                  Pick a workout above or add exercises one by one. We’ll fill in what you lifted last time.
                </Text>
              </View>
            ) : (
              gymExercises.map((ex) => {
                const histBest = historicalBest1RmByExercise.get(ex.definition.id) ?? 0;
                const last = lastPerformance(allSessions, ex.definition.id);
                const nextStep = last ? suggestNext(ex.definition, last.sets) : null;
                const isWeighted = ex.definition.trackingType === 'weight_reps';
                const isTimed = ex.definition.trackingType === 'time_only';
                let sessionBest1Rm = 0;
                let hasPr = false;
                for (const s of ex.sets) {
                  const w = Number.parseFloat(s.weightText) || 0;
                  const r = Number.parseInt(s.repsText, 10) || 0;
                  const e1 = isWeighted && w > 0 && r > 0 ? calculateEpley1RM(w, r) : 0;
                  if (s.completed && e1 > sessionBest1Rm) sessionBest1Rm = e1;
                  if (s.completed && histBest > 0 && e1 > histBest) hasPr = true;
                }

                return (
                  <View key={ex.key} style={styles.card}>
                    <View style={styles.exHeader}>
                      <Pressable
                        onPress={() =>
                          openGuide(
                            ex.definition.id,
                            ex.definition.muscleGroup,
                            ex.definition.equipment,
                          )
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Open animated form guide for ${ex.definition.name}`}
                        style={({ pressed }) => [styles.exMotionThumb, pressed && { opacity: 0.72 }]}
                      >
                        <ExerciseMotion exerciseId={ex.definition.id} body={body} size={56} />
                      </Pressable>

                      <View style={styles.exHeaderCopy}>
                        <View style={styles.exTitleRow}>
                          <Text style={styles.exName} numberOfLines={2}>
                            {ex.definition.name}
                          </Text>
                          {hasPr ? (
                            <View style={styles.prBadge}>
                              <SparklesIcon size={10} color={colors.primaryDark} strokeWidth={2.2} />
                              <Text style={styles.prBadgeText}>New best</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.exMeta}>
                          {ex.definition.muscleGroup} · {ex.definition.equipment.charAt(0).toUpperCase() + ex.definition.equipment.slice(1)}
                          {sessionBest1Rm > 0
                            ? ` · Est. max ${sessionBest1Rm.toFixed(1)} kg`
                            : ''}
                        </Text>
                        <Pressable
                          onPress={() =>
                            openGuide(
                              ex.definition.id,
                              ex.definition.muscleGroup,
                              ex.definition.equipment,
                            )
                          }
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel={`How to do ${ex.definition.name}`}
                          style={({ pressed }) => [styles.formGuidePill, pressed && styles.pressedSubtle]}
                        >
                          <InfoIcon size={11} color={colors.primaryDark} />
                          <Text style={styles.formGuidePillText}>Form guide</Text>
                        </Pressable>
                      </View>

                      <Pressable
                        onPress={() => removeGymExercise(ex.key)}
                        hitSlop={12}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${ex.definition.name}`}
                        style={styles.exRemoveBtn}
                      >
                        <TrashIcon size={15} color={colors.inkMuted} strokeWidth={1.8} />
                      </Pressable>
                    </View>

                    {nextStep ? <Text style={styles.nextStep}>{nextStep}</Text> : null}

                    {/* Set table header */}
                    <View style={styles.setHeaderRow}>
                      <Text maxFontSizeMultiplier={1.15} style={[styles.setColHead, styles.colSet]}>SET</Text>
                      <Text maxFontSizeMultiplier={1.15} style={[styles.setColHead, styles.colLast]}>LAST TIME</Text>
                      {isWeighted ? <Text maxFontSizeMultiplier={1.15} style={[styles.setColHead, styles.colInput]}>KG</Text> : null}
                      <Text maxFontSizeMultiplier={1.15} style={[styles.setColHead, styles.colInput]}>{isTimed ? 'SEC' : 'REPS'}</Text>
                      <Text maxFontSizeMultiplier={1.15} style={[styles.setColHead, styles.colDone]}>DONE</Text>
                    </View>

                    {ex.sets.map((s, idx) => {
                      const before = last?.sets[idx];

                      return (
                        <View
                          key={s.key}
                          style={[
                            styles.setRow,
                            s.completed && styles.setRowDone,
                          ]}
                        >
                          <Pressable
                            onLongPress={() => removeGymSet(ex.key, s.key)}
                            style={styles.colSet}
                          >
                            <Text style={styles.setNumText}>{idx + 1}</Text>
                          </Pressable>

                          <Text style={[styles.lastText, styles.colLast]} numberOfLines={1}>
                            {before ? describeSet(before) : '–'}
                          </Text>

                          {isWeighted ? (
                            <View style={styles.colInput}>
                              <TextInput
                                value={s.weightText}
                                onChangeText={(val) => updateGymSet(ex.key, s.key, { weightText: val })}
                                keyboardType="decimal-pad"
                                returnKeyType="done"
                                placeholder="0"
                                placeholderTextColor={colors.inkMuted}
                                style={styles.setInput}
                                selectTextOnFocus
                              />
                            </View>
                          ) : null}

                          <View style={styles.colInput}>
                            <TextInput
                              value={isTimed ? s.durationText : s.repsText}
                              onChangeText={(val) =>
                                updateGymSet(
                                  ex.key,
                                  s.key,
                                  isTimed ? { durationText: val } : { repsText: val },
                                )
                              }
                              keyboardType="number-pad"
                              returnKeyType="done"
                              placeholder={isTimed ? '45' : '10'}
                              placeholderTextColor={colors.inkMuted}
                              style={styles.setInput}
                              selectTextOnFocus
                            />
                          </View>

                          <View style={styles.colDone}>
                            <Pressable
                              onPress={() => toggleSet(ex.key, s)}
                              hitSlop={{ top: 7, bottom: 7, left: 10, right: 12 }}
                              accessibilityRole="checkbox"
                              accessibilityLabel={`${ex.definition.name}, set ${idx + 1} done`}
                              accessibilityState={{ checked: s.completed }}
                              style={[
                                styles.doneCheck,
                                s.completed && styles.doneCheckActive,
                              ]}
                            >
                              {s.completed ? (
                                <CheckIcon size={13} color={colors.inkInverse} strokeWidth={2.7} />
                              ) : null}
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}

                    <View style={styles.exFooter}>
                      <Pressable
                        onPress={() => addGymSet(ex.key)}
                        hitSlop={9}
                        style={({ pressed }) => [styles.addSetBtn, pressed && styles.pressedSubtle]}
                      >
                        <PlusIcon size={13} color={colors.inkSecondary} strokeWidth={2.3} />
                        <Text style={styles.addSetText}>Add set</Text>
                      </Pressable>
                      {ex.sets.length > 1 ? (
                        <Pressable
                          onPress={() =>
                            removeGymSet(ex.key, ex.sets[ex.sets.length - 1].key)
                          }
                          hitSlop={14}
                        >
                          <Text style={styles.removeSetText}>Remove last</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })
            )}

            {gymOpen ? (
            <Pressable
              disabled={saving}
              onPress={() => void handleLogGym()}
              style={({ pressed }) => [
                styles.primaryCta,
                pressed && styles.primaryCtaPressed,
              ]}
            >
              <Text style={styles.primaryCtaText}>
                {saving ? 'Saving...' : 'Log workout'}
              </Text>
              {gymExercises.length > 0 ? (
                <View style={styles.ctaMetaPill}>
                  <Text style={styles.ctaMetaText}>{gymComputed.caloriesBurned} kcal</Text>
                </View>
              ) : null}
            </Pressable>
            ) : null}
          </View>
        )}

        {discipline === 'gym' && gymExercises.length > 0 ? (
          <Pressable
            onPress={() =>
              Alert.alert('Discard this workout?', 'Nothing will be saved.', [
                { text: 'Keep going', style: 'cancel' },
                { text: 'Discard', style: 'destructive', onPress: clearGym },
              ])
            }
            style={styles.discard}
            accessibilityRole="button"
          >
            <Text style={styles.discardText}>Discard workout</Text>
          </Pressable>
        ) : null}

        {/* -------------------------- OTHER SPORTS -------------------------- */}
        {discipline === 'other' && (
          <View style={styles.sectionStack}>
            <View style={styles.card}>
              <Text style={styles.otherTitle}>What did you do?</Text>
              <View style={styles.pillWrapRow}>
                {ACTIVITIES.map((item) => {
                  const active = item.name === activity.name;
                  return (
                    <Pressable
                      key={item.name}
                      onPress={() => {
                        playTap();
                        setActivity(item);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[styles.subPill, active && styles.subPillActive]}
                    >
                      <Text style={[styles.subPillText, active && styles.subPillTextActive]}>{item.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <StepperRow
              label="Minutes"
              valueText={String(activityMin)}
              smallStep={5}
              largeStep={15}
              onStep={(delta) => setActivityMin((m) => Math.min(600, Math.max(5, m + delta)))}
            />
            <View style={styles.vocationBar}>
              {EFFORTS.map((item) => {
                const active = effort === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => {
                      playTap();
                      setEffort(item.key);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.vocationSeg, active && styles.vocationSegActive]}
                  >
                    <Text style={[styles.vocationText, active && styles.vocationTextActive]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              disabled={saving}
              onPress={() => void handleLogActivity()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>{saving ? 'Saving...' : `Log ${activity.name}`}</Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{activityKcal} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* ---------------------------- RUN MODE ---------------------------- */}
        {discipline === 'running' && (
          <View style={styles.viewSwitch} accessibilityRole="tablist">
            {(['routes', 'manual'] as const).map((key) => (
              <Pressable
                key={key}
                onPress={() => {
                  playTap();
                  setRunView(key);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: runView === key }}
                style={[styles.viewTab, runView === key && styles.viewTabActive]}
              >
                <Text style={[styles.viewTabText, runView === key && styles.viewTabTextActive]}>
                  {key === 'routes' ? 'Routes' : 'Add a past run'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {discipline === 'running' && runView === 'routes' && (
          <RunningHub
            recentWorkouts={allSessions}
            userWeightKg={safeWeightKg}
            onSaveWorkout={saveLiveRun}
            onRequestManualLog={() => setRunView('manual')}
            autoStartRequest={autoStartRun}
          />
        )}
        {discipline === 'running' && runView === 'manual' && (
          <View style={styles.sectionStack}>
            <View style={styles.pillWrapRow}>
              {RUN_PRESETS.map((p) => {
                const active = runPreset === p.key;
                return (
                  <Pressable
                    key={p.key}
                    onPress={() => selectRunPreset(p)}
                    style={[styles.subPill, active && styles.subPillActive]}
                  >
                    <Text style={[styles.subPillText, active && styles.subPillTextActive]}>
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Live pace hero */}
            <View style={styles.obsidianHero}>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>PACE</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {runComputed.paceSecPerKm > 0
                      ? formatRunTime(runComputed.paceSecPerKm)
                      : '—'}
                    <Text style={styles.heroStatUnit}> /km</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>DISTANCE</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {runComputed.distanceKm.toFixed(runComputed.distanceKm % 1 === 0 ? 0 : 1)}
                    <Text style={styles.heroStatUnit}> km</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>EST. KCAL</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>{runComputed.caloriesBurned}</Text>
                </View>
              </View>
            </View>

            <StepperRow
              label="Day"
              valueText={formatSessionDateShort(dateKey, todayDateKey)}
              onStep={(delta) => {
                const next = addDaysToDateKey(dateKey, delta);
                if (next <= todayDateKey) setSelectedDateKey(next);
              }}
            />

            {/* Distance & Time Inputs */}
            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>RUN DETAILS</Text>
              <View style={styles.runInputGrid}>
                <View style={styles.fieldCol}>
                  <Text style={styles.fieldLabel}>Distance (km)</Text>
                  <TextInput
                    value={runDistanceText}
                    onChangeText={(val) => {
                      setRunDistanceText(val);
                      if (runPreset !== 'custom') setRunPreset('custom');
                    }}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    placeholder="5.0"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.cleanInput}
                  />
                </View>
                <View style={styles.fieldCol}>
                  <Text style={styles.fieldLabel}>Avg HR (opt.)</Text>
                  <TextInput
                    value={runAvgHrText}
                    onChangeText={setRunAvgHrText}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    placeholder="162 bpm"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.cleanInput}
                  />
                </View>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: spacing.xs }]}>
                Duration (hr : min : sec)
              </Text>
              <View style={styles.timeRow}>
                <View style={styles.timeCell}>
                  <TextInput
                    value={runHoursText}
                    onChangeText={setRunHoursText}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    placeholder="0"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.timeInput}
                  />
                  <Text style={styles.timeUnit}>hr</Text>
                </View>
                <Text style={styles.timeColon}>:</Text>
                <View style={styles.timeCell}>
                  <TextInput
                    value={runMinsText}
                    onChangeText={setRunMinsText}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    placeholder="27"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.timeInput}
                  />
                  <Text style={styles.timeUnit}>min</Text>
                </View>
                <Text style={styles.timeColon}>:</Text>
                <View style={styles.timeCell}>
                  <TextInput
                    value={runSecsText}
                    onChangeText={setRunSecsText}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    placeholder="30"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.timeInput}
                  />
                  <Text style={styles.timeUnit}>sec</Text>
                </View>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: spacing.xs }]}>Route / Shoe</Text>
              <TextInput
                value={runNote}
                onChangeText={setRunNote}
                placeholder="e.g. Marina Bay loop · Superblast 2"
                placeholderTextColor={colors.inkMuted}
                style={styles.cleanInput}
              />
            </View>

            {/* Estimated Race Times */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.titleWithInfo}>
                  <Text style={styles.cardEyebrow}>ESTIMATED RACE TIMES</Text>
                  <Pressable
                    onPress={() => {
                      playTap();
                      Alert.alert(
                        'Estimated Race Times',
                        'These estimates use your pace from today and gently adjust for fatigue over longer distances.',
                      );
                    }}
                    hitSlop={15}
                    accessibilityRole="button"
                    accessibilityLabel="How estimated race times are calculated"
                  >
                    <InfoIcon size={13} color={colors.inkMuted} />
                  </Pressable>
                </View>
                <Text style={styles.cardEyebrowSub}>Based on your pace today</Text>
              </View>
              <View style={styles.predictorGrid}>
                {runComputed.predictions.map((pred) => {
                  const isCurrent = runPreset === pred.key;
                  return (
                    <View
                      key={pred.key}
                      style={[styles.predictorCell, isCurrent && styles.predictorCellActive]}
                    >
                      <Text
                        style={[
                          styles.predictorLabel,
                          isCurrent && styles.predictorLabelActive,
                        ]}
                      >
                        {pred.label}
                      </Text>
                      <Text
                        style={[
                          styles.predictorTime,
                          isCurrent && styles.predictorTimeActive,
                        ]}
                      >
                        {formatDuration(pred.predSec)}
                      </Text>
                      <Text
                        style={[
                          styles.predictorPace,
                          isCurrent && styles.predictorPaceActive,
                        ]}
                      >
                        {pred.paceLabel}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            <Pressable
              disabled={saving}
              onPress={() => void handleLogRun()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>{saving ? 'Saving...' : 'Log run'}</Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{runComputed.caloriesBurned} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* --------------------------- HYROX MODE --------------------------- */}
        {discipline === 'hyrox' && (
          <View style={styles.sectionStack}>
            <View style={styles.pillWrapRow}>
              {HYROX_DIVISIONS.map((div) => {
                const active = hyroxDivision === div.key;
                return (
                  <Pressable
                    key={div.key}
                    onPress={() => {
                      playTap();
                      setHyroxDivision(div.key);
                    }}
                    style={[styles.subPill, active && styles.subPillActive]}
                  >
                    <Text style={[styles.subPillText, active && styles.subPillTextActive]}>
                      {div.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.obsidianHero}>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>TOTAL TIME</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {formatDuration(hyroxComputed.totalSec)}
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>STATIONS</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {hyroxComputed.stationsDone}
                    <Text style={styles.heroStatUnit}>/8</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>RUNS</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {hyroxComputed.runsDone}
                    <Text style={styles.heroStatUnit}>/8 km</Text>
                  </Text>
                </View>
              </View>
              <View style={styles.heroSubRow}>
                <Text style={[styles.heroCaptionText, styles.heroCaptionInRow]}>
                  {HYROX_DIVISION_WEIGHTS[hyroxDivision].label} ·{' '}
                  {hyroxComputed.caloriesBurned} est. kcal
                </Text>
                <View style={styles.heroMiniActions}>
                  <Pressable onPress={() => setAllHyroxCompleted(true)} hitSlop={{ top: 14, bottom: 14, left: 8, right: 5 }}>
                    <Text style={styles.heroActionLink}>Check all</Text>
                  </Pressable>
                  <Text style={styles.heroActionDot}>·</Text>
                  <Pressable onPress={() => setAllHyroxCompleted(false)} hitSlop={{ top: 14, bottom: 14, left: 5, right: 8 }}>
                    <Text style={styles.heroActionLinkMuted}>Reset</Text>
                  </Pressable>
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>8×1KM RUNS & OFFICIAL STATIONS</Text>
              {hyroxRows.map((row, idx) => {
                const stationMeta =
                  row.kind === 'station'
                    ? HYROX_STATIONS.find((s) => s.order === row.order)
                    : undefined;
                const standardText = stationMeta
                  ? stationMeta.standards[hyroxDivision]
                  : '1 km run';

                return (
                  <View
                    key={row.key}
                    style={[
                      styles.hyroxRow,
                      idx > 0 && styles.hyroxRowBorder,
                      row.kind === 'run' && styles.hyroxRunRow,
                    ]}
                  >
                    <Pressable
                      onPress={() => toggleHyroxRow(row.key)}
                      style={[
                        styles.hyroxCheck,
                        row.completed && styles.hyroxCheckActive,
                      ]}
                    >
                      {row.completed ? (
                        <CheckIcon size={12} color={colors.inkInverse} strokeWidth={2.7} />
                      ) : null}
                    </Pressable>
                    <View style={styles.hyroxCopy}>
                      <View style={styles.hyroxTitleRow}>
                        <Pressable
                          onPress={() => toggleHyroxRow(row.key)}
                          style={{ flexShrink: 1 }}
                        >
                          <Text
                            style={[
                              row.kind === 'run' ? styles.hyroxRunTitle : styles.hyroxStationTitle,
                              row.completed && styles.hyroxTitleDone,
                            ]}
                            numberOfLines={2}
                          >
                            {row.kind === 'run'
                              ? `Run ${row.order} · 1 km`
                              : `${row.order}. ${row.stationName}`}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            openGuide(
                              row.kind === 'run' ? 'Running' : row.stationName,
                              row.kind === 'run' ? 'Cardio' : 'Full Body',
                            )
                          }
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Form guide for ${row.kind === 'run' ? `Run ${row.order}` : row.stationName}`}
                          style={({ pressed }) => [styles.stationFormBtn, pressed && styles.pressedSubtle]}
                        >
                          <InfoIcon size={11} color={colors.primaryDark} />
                          <Text style={styles.stationFormText}>Form</Text>
                        </Pressable>
                      </View>
                      <Pressable onPress={() => toggleHyroxRow(row.key)}>
                        <Text style={styles.hyroxStandard} numberOfLines={1}>
                          {standardText}
                        </Text>
                      </Pressable>
                    </View>
                    <TextInput
                      value={row.splitText}
                      onChangeText={(txt) => updateHyroxSplit(row.key, txt)}
                      keyboardType="numbers-and-punctuation"
                      placeholder="m:ss"
                      placeholderTextColor={colors.inkMuted}
                      style={styles.splitInput}
                    />
                  </View>
                );
              })}
            </View>

            <Pressable
              disabled={saving}
              onPress={() => void handleLogHyrox()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>{saving ? 'Saving...' : 'Log HYROX'}</Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{hyroxComputed.caloriesBurned} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* ---------------------------- BFT MODE ---------------------------- */}
        {discipline === 'bft' && (
          <View style={styles.sectionStack}>
            <View style={styles.obsidianHero}>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>CLASS</Text>
                  <Text style={styles.heroStatValueSmall} numberOfLines={1}>
                    {bftClass}
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>AVG HR</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>
                    {bftHrPct}
                    <Text style={styles.heroStatUnit}>%</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>EST. KCAL</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>{bftComputed.caloriesBurned}</Text>
                </View>
              </View>
              <Text style={styles.heroCaptionText}>{selectedBftDef.focus}</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>SELECT BFT CLASS</Text>
              <View style={styles.bftGrid}>
                {BFT_CLASSES.map((cls) => {
                  const active = bftClass === cls.classType;
                  return (
                    <Pressable
                      key={cls.id}
                      onPress={() => {
                        playTap();
                        setBftClass(cls.classType);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Select BFT ${cls.classType}`}
                      style={({ pressed }) => [
                        styles.bftTile,
                        styles.bftTileTap,
                        active && styles.bftTileActive,
                        pressed && styles.pressedSubtle,
                      ]}
                    >
                      <Text
                        style={[styles.bftTileTitle, active && styles.bftTileTitleActive]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        {cls.classType}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>MEDAL EARNED</Text>
              <View style={styles.medalRow}>
                {BFT_MEDALS.map((m) => {
                  const active = bftMedal === m;
                  const tone = getMedalTone(m);
                  return (
                    <Pressable
                      key={m}
                      onPress={() => {
                        playTap();
                        setBftMedal(m);
                      }}
                      style={[
                        styles.medalPill,
                        active && {
                          backgroundColor: tone.bg,
                          borderColor: tone.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.medalPillText,
                          active && { color: tone.fg, fontWeight: '700' },
                        ]}
                      >
                        {m}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <StepperRow
              label="Avg Heart Rate"
              subText="BFT target zone % of max HR"
              valueText={`${bftHrPct}%`}
              smallStep={1}
              largeStep={5}
              onStep={(d) => setBftHrPct((v) => Math.max(40, Math.min(100, v + d)))}
            />

            <StepperRow
              label="Duration"
              subText="Standard BFT class is 50 min"
              valueText={`${bftDurationMin}m`}
              smallStep={5}
              onStep={(d) => setBftDurationMin((v) => Math.max(15, Math.min(120, v + d)))}
            />

            <Pressable
              disabled={saving}
              onPress={() => void handleLogBft()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>{saving ? 'Saving...' : 'Log BFT class'}</Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{bftComputed.caloriesBurned} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* --------------------------- REVEL MODE --------------------------- */}
        {discipline === 'revel' && (
          <View style={styles.sectionStack}>
            <View style={styles.obsidianHero}>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>FORMAT</Text>
                  <Text style={styles.heroStatValueSmall} numberOfLines={1}>
                    {revelClass}
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>DURATION</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>{revelDurationMin}m</Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>EST. KCAL</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>{revelComputed.caloriesBurned}</Text>
                </View>
              </View>
              <Text style={styles.heroCaptionText}>{selectedRevelDef.focus}</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>CLASS TYPE</Text>
              <View style={styles.revelGrid}>
                {REVEL_CLASSES.map((cls) => {
                  const active = revelClass === cls.classType;
                  return (
                    <Pressable
                      key={cls.id}
                      onPress={() => {
                        playTap();
                        setRevelClass(cls.classType);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Select Revel ${cls.classType}`}
                      style={({ pressed }) => [
                        styles.revelTile,
                        styles.revelTileTap,
                        active && styles.revelTileActive,
                        pressed && styles.pressedSubtle,
                      ]}
                    >
                      <Text
                        style={[styles.revelTileTitle, active && styles.revelTileTitleActive]}
                      >
                        {cls.classType}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <StepperRow
              label="Duration"
              subText="Standard Revel class is 45 min"
              valueText={`${revelDurationMin}m`}
              smallStep={5}
              onStep={(d) => setRevelDurationMin((v) => Math.max(15, Math.min(120, v + d)))}
            />

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>SESSION METRICS</Text>
              {revelComputed.isCycle ? (
                <View style={styles.runInputGrid}>
                  <View style={styles.fieldCol}>
                    <Text style={styles.fieldLabel}>Avg Output (W)</Text>
                    <TextInput
                      value={revelOutputText}
                      onChangeText={setRevelOutputText}
                      keyboardType="number-pad"
                      returnKeyType="done"
                      placeholder="185"
                      placeholderTextColor={colors.inkMuted}
                      style={styles.cleanInput}
                    />
                  </View>
                  <View style={styles.fieldCol}>
                    <Text style={styles.fieldLabel}>Avg Cadence (RPM)</Text>
                    <TextInput
                      value={revelCadenceText}
                      onChangeText={setRevelCadenceText}
                      keyboardType="number-pad"
                      returnKeyType="done"
                      placeholder="84"
                      placeholderTextColor={colors.inkMuted}
                      style={styles.cleanInput}
                    />
                  </View>
                </View>
              ) : (
                <View style={styles.fieldCol}>
                  <Text style={styles.fieldLabel}>Rounds Completed</Text>
                  <TextInput
                    value={revelRoundsText}
                    onChangeText={setRevelRoundsText}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    placeholder="6"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.cleanInput}
                  />
                </View>
              )}
            </View>

            <Pressable
              disabled={saving}
              onPress={() => void handleLogRevel()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>{saving ? 'Saving...' : 'Log Revel class'}</Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{revelComputed.caloriesBurned} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* ---------------------------- F45 MODE ---------------------------- */}
        {discipline === 'f45' && (
          <View
            style={styles.sectionStack}
            onLayout={(event) => {
              f45StackYRef.current = event.nativeEvent.layout.y;
            }}
          >
            <View style={styles.obsidianHero}>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>TYPE</Text>
                  <Text style={styles.heroStatValueSmall} numberOfLines={1}>
                    {f45Type}
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStatCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>DURATION</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>{f45DurationMin}m</Text>
                </View>
                <View style={styles.heroDivider} />
                <Pressable
                  onPress={() => {
                    playTap();
                    setF45EditingKcal(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Calories, ${f45Computed.caloriesBurned} kilocalories. Tap to enter your own number.`}
                  style={styles.heroStatCell}
                >
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>
                    {f45Computed.isCustom ? 'YOUR KCAL' : 'EST. KCAL'}
                  </Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.heroStatValue}>{f45Computed.caloriesBurned}</Text>
                </Pressable>
              </View>
              <Text style={styles.heroCaptionText}>{selectedF45Def.focus}</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>CLASS TYPE</Text>
              <View style={styles.bftGrid}>
                {F45_CLASSES.map((cls) => {
                  const active = f45Type === cls.classType;
                  return (
                    <Pressable
                      key={cls.id}
                      onPress={() => {
                        playTap();
                        if (cls.classType !== f45Type) {
                          setF45CustomKcalText('');
                          setF45EditingKcal(false);
                        }
                        setF45Type(cls.classType);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Select F45 ${cls.classType}`}
                      style={({ pressed }) => [
                        styles.bftTile,
                        styles.bftTileTap,
                        active && styles.bftTileActive,
                        pressed && styles.pressedSubtle,
                      ]}
                    >
                      <Text
                        style={[styles.bftTileTitle, active && styles.bftTileTitleActive]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        {cls.classType}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>CLASS NAME (OPTIONAL)</Text>
              <TextInput
                value={f45ClassName}
                onChangeText={setF45ClassName}
                returnKeyType="done"
                placeholder="e.g. Athletica, Romans, Hollywood"
                placeholderTextColor={colors.inkMuted}
                accessibilityLabel="F45 class name"
                style={styles.cleanInput}
              />
            </View>

            <StepperRow
              label="Duration"
              subText="Standard F45 class is 45 min"
              valueText={`${f45DurationMin}m`}
              smallStep={5}
              onStep={(d) => setF45DurationMin((v) => Math.max(15, Math.min(120, v + d)))}
            />

            <View style={styles.vocationBar}>
              {EFFORTS.map((item) => {
                const active = f45Effort === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => {
                      playTap();
                      setF45Effort(item.key);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.vocationSeg, active && styles.vocationSegActive]}
                  >
                    <Text style={[styles.vocationText, active && styles.vocationTextActive]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View
              style={styles.card}
              onLayout={(event) => {
                f45KcalYRef.current = event.nativeEvent.layout.y;
              }}
            >
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardEyebrow}>CALORIES (OPTIONAL)</Text>
                {f45Computed.isCustom ? (
                  <Pressable
                    onPress={() => {
                      playTap();
                      setF45CustomKcalText('');
                      setF45EditingKcal(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Use estimate"
                    hitSlop={6}
                  >
                    <Text style={[styles.cardEyebrowSub, { color: colors.primaryDark, fontWeight: '600' }]}>
                      Use estimate
                    </Text>
                  </Pressable>
                ) : (
                  <Text style={styles.cardEyebrowSub}>Est. {f45Computed.estimatedKcal} kcal</Text>
                )}
              </View>
              {f45EditingKcal ? (
                <TextInput
                  value={f45CustomKcalText}
                  onChangeText={(text) => setF45CustomKcalText(text.replace(/[^\d]/g, ''))}
                  onBlur={() => setF45EditingKcal(false)}
                  onSubmitEditing={() => setF45EditingKcal(false)}
                  autoFocus
                  onFocus={
                    Platform.OS === 'android'
                      ? () =>
                          setTimeout(
                            () =>
                              pageRef.current?.scrollTo({
                                y: Math.max(0, f45StackYRef.current + f45KcalYRef.current - 24),
                                animated: true,
                              }),
                            260,
                          )
                      : undefined
                  }
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={4}
                  placeholder={String(f45Computed.estimatedKcal)}
                  placeholderTextColor={colors.inkMuted}
                  accessibilityLabel="Your F45 calories"
                  style={styles.cleanInput}
                />
              ) : (
                <Pressable
                  onPress={() => {
                    playTap();
                    setF45EditingKcal(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Calories, ${f45Computed.caloriesBurned} kilocalories. Tap to enter your own number.`}
                  style={styles.cleanInput}
                >
                  <Text style={{ fontSize: 15, fontWeight: '700', color: f45Computed.isCustom ? colors.primaryDark : colors.ink, ...tabularNums }}>
                    {f45Computed.caloriesBurned} kcal
                  </Text>
                </Pressable>
              )}
            </View>

            <Pressable
              disabled={saving}
              onPress={() => void handleLogF45()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>{saving ? 'Saving...' : 'Log F45 class'}</Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{f45Computed.caloriesBurned} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* ---------------------------- IPPT MODE --------------------------- */}
        {discipline === 'ippt' && (
          <View style={styles.sectionStack}>
            {/* Live Obsidian Score Card */}
            <View style={styles.ipptScoreCard}>
              <View style={styles.ipptScoreTop}>
                <View>
                  <Text maxFontSizeMultiplier={1.15} style={styles.heroStatLabel}>
                    MINDEF GROUP {ipptAgeInfo.group} · AGES {ipptAgeInfo.label}
                  </Text>
                  <View style={styles.ipptPointsRow}>
                    <Text style={styles.ipptPointsHero}>{ipptResult.totalPts}</Text>
                    <Text style={styles.ipptPointsOutOf}>/ {IPPT_MAX_POINTS.total}</Text>
                  </View>
                </View>
                <View style={styles.ipptAwardBlock}>
                  <View
                    style={[
                      styles.ipptAwardPill,
                      { backgroundColor: awardTone.bg, borderColor: awardTone.border },
                    ]}
                  >
                    <Text style={[styles.ipptAwardText, { color: awardTone.fg }]}>
                      {ipptResult.award}
                    </Text>
                  </View>
                  <Text style={styles.ipptCashText}>
                    {ipptResult.cashAwardSgd > 0
                      ? `S$${ipptResult.cashAwardSgd} Award`
                      : 'No Cash Award'}
                  </Text>
                </View>
              </View>

              <View style={styles.ipptBreakRow}>
                <View style={styles.ipptBreakCell}>
                  <Text style={styles.ipptBreakLabel}>PUSH-UPS</Text>
                  <Text style={styles.ipptBreakVal}>
                    {ipptResult.pushUpPts}
                    <Text style={styles.heroStatUnit}>/25</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.ipptBreakCell}>
                  <Text style={styles.ipptBreakLabel}>SIT-UPS</Text>
                  <Text style={styles.ipptBreakVal}>
                    {ipptResult.sitUpPts}
                    <Text style={styles.heroStatUnit}>/25</Text>
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.ipptBreakCell}>
                  <Text style={styles.ipptBreakLabel}>2.4KM RUN</Text>
                  <Text style={styles.ipptBreakVal}>
                    {ipptResult.runPts}
                    <Text style={styles.heroStatUnit}>/50</Text>
                  </Text>
                </View>
              </View>

              <View style={styles.ipptTipBox}>
                <Text style={styles.ipptTipText}>{ipptResult.nextTierTip}</Text>
              </View>
            </View>

            {/* Vocation toggle */}
            <View style={styles.vocationBar}>
              <Pressable
                onPress={() => {
                  playTap();
                  setIpptVocation('standard');
                }}
                style={[
                  styles.vocationSeg,
                  ipptVocation === 'standard' && styles.vocationSegActive,
                ]}
              >
                <Text
                  style={[
                    styles.vocationText,
                    ipptVocation === 'standard' && styles.vocationTextActive,
                  ]}
                >
                  Standard (Gold 85)
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  playTap();
                  setIpptVocation('commando_diver_guards');
                }}
                style={[
                  styles.vocationSeg,
                  ipptVocation === 'commando_diver_guards' && styles.vocationSegActive,
                ]}
              >
                <Text
                  style={[
                    styles.vocationText,
                    ipptVocation === 'commando_diver_guards' && styles.vocationTextActive,
                  ]}
                >
                  CDO / Diver / Guards (90)
                </Text>
              </Pressable>
            </View>

            {/* Steppers */}
            <StepperRow
              label="Age"
              subText={`Group ${ipptAgeInfo.group} (${ipptAgeInfo.label})`}
              valueText={`${ipptAge}`}
              smallStep={1}
              onStep={(d) => setIpptAge((v) => Math.max(16, Math.min(65, v + d)))}
            />
            <StepperRow
              label="Push-Ups (60s)"
              subText={`${ipptResult.pushUpPts} / 25 pts`}
              valueText={`${ipptPushUps}`}
              smallStep={1}
              largeStep={5}
              onStep={(d) => setIpptPushUps((v) => Math.max(0, Math.min(80, v + d)))}
              onPressInfo={() => openGuide('Push-Ups', 'Chest', 'bodyweight')}
            />
            <StepperRow
              label="Sit-Ups (60s)"
              subText={`${ipptResult.sitUpPts} / 25 pts`}
              valueText={`${ipptSitUps}`}
              smallStep={1}
              largeStep={5}
              onStep={(d) => setIpptSitUps((v) => Math.max(0, Math.min(80, v + d)))}
              onPressInfo={() => openGuide('Sit-Ups', 'Core', 'bodyweight')}
            />
            <StepperRow
              label="2.4km Run"
              subText={`${ipptResult.runPts} / 50 pts\n${ipptSplits.paceLabel.replace(" /", "/")}`}
              valueText={formatRunTime(ipptRunSec)}
              smallStep={5}
              largeStep={15}
              onStep={(d) => setIpptRunSec((v) => Math.max(420, Math.min(1200, v + d)))}
              onPressInfo={() => openGuide('2.4km Run', 'Cardio', 'bodyweight')}
            />

            {/* Built-in 60s Countdown Timer */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardEyebrow}>60S STATION TIMER</Text>
                <View style={styles.timerStationToggle}>
                  {(['Push-Ups', 'Sit-Ups'] as const).map((st) => {
                    const active = timerStation === st;
                    return (
                      <Pressable
                        key={st}
                        onPress={() => {
                          playTap();
                          setTimerStation(st);
                          setTimerRunning(false);
                          setTimerSecLeft(60);
                        }}
                        style={[styles.miniTab, active && styles.miniTabActive]}
                      >
                        <Text style={[styles.miniTabText, active && styles.miniTabTextActive]}>
                          {st}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.timerBody}>
                <Text style={styles.timerClock}>{String(timerSecLeft).padStart(2, '0')}s</Text>
                <View style={styles.timerBtns}>
                  <Pressable
                    onPress={() => {
                      playTap();
                      ipptStart.current = rememberStart(ipptStart.current, dateKey);
                      if (timerSecLeft === 0) {
                        setTimerSecLeft(60);
                        setTimerRunning(true);
                      } else {
                        setTimerRunning((r) => !r);
                      }
                    }}
                    style={[styles.timerPrimaryBtn, timerRunning && styles.timerPauseBtn]}
                  >
                    {timerRunning ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
                    <Text style={styles.timerPrimaryText}>
                      {timerRunning ? 'Pause' : timerSecLeft === 0 ? 'Restart' : 'Start'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      playTap();
                      setTimerRunning(false);
                      setTimerSecLeft(60);
                    }}
                    hitSlop={4}
                    style={styles.timerResetBtn}
                    accessibilityLabel="Reset 60 second timer"
                  >
                    <RefreshIcon size={15} color={colors.ink} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.timerTrack}>
                <View
                  style={[
                    styles.timerFill,
                    {
                      width: `${Math.round((timerSecLeft / 60) * 100)}%`,
                      backgroundColor: timerSecLeft <= 10 ? colors.primary : colors.ink,
                    },
                  ]}
                />
              </View>
            </View>

            {/* 2.4km 400m-lap pacing table */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardEyebrow}>2.4KM LAP PACING (6 × 400M)</Text>
                <Text style={styles.cardEyebrowSub}>{ipptSplits.lap400Label} / lap</Text>
              </View>
              <View style={styles.lapHeader}>
                <Text style={[styles.lapHeadText, { flex: 1 }]}>LAP</Text>
                <Text style={[styles.lapHeadText, { flex: 1.2 }]}>DIST</Text>
                <Text style={[styles.lapHeadText, { flex: 1, textAlign: 'right' }]}>400M</Text>
                <Text style={[styles.lapHeadText, { flex: 1.2, textAlign: 'right' }]}>TOTAL</Text>
              </View>
              {ipptSplits.laps.map((lap) => (
                <View key={lap.lap} style={styles.lapRow}>
                  <Text style={[styles.lapCellLabel, { flex: 1 }]}>Lap {lap.lap}</Text>
                  <Text style={[styles.lapCellMuted, { flex: 1.2 }]}>{lap.distanceM} m</Text>
                  <Text style={[styles.lapCellNum, { flex: 1, textAlign: 'right' }]}>
                    {lap.lapLabel}
                  </Text>
                  <Text style={[styles.lapCellNumBold, { flex: 1.2, textAlign: 'right' }]}>
                    {lap.cumulativeLabel}
                  </Text>
                </View>
              ))}
            </View>

            <Pressable
              disabled={saving}
              onPress={() => void handleLogIppt()}
              style={({ pressed }) => [styles.primaryCta, pressed && styles.primaryCtaPressed]}
            >
              <Text style={styles.primaryCtaText}>
                {saving ? 'Saving...' : 'Log IPPT attempt'}
              </Text>
              <View style={styles.ctaMetaPill}>
                <Text style={styles.ctaMetaText}>{ipptCalories} kcal</Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* 4. Recent Sessions List */}
        <View style={styles.recentSection}>
          <View style={styles.recentHeader}>
            <Text style={styles.recentTitle}>Recent sessions</Text>
            <Text style={styles.recentCount}>{allSessions.length}</Text>
          </View>

          {allSessions.length === 0 ? (
            <View style={styles.recentEmpty}>
              <Text style={styles.recentEmptyText}>
                Your workouts will show up here.
              </Text>
            </View>
          ) : (
            <View style={styles.recentList}>
              {allSessions.slice(0, 12).map((session, idx) => {
                const badge = DISCIPLINE_BADGE_META[session.category];
                const detail = getSessionDetail(session);
                const hasPr = session.exercises.some((ex) =>
                  ex.sets.some((st) => st.completed && st.isPr),
                );
                return (
                  <Pressable
                    key={session.id}
                    onPress={() => {
                      playTap();
                      setOpenSession(session);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${session.title}, ${session.durationMin} ${session.durationMin === 1 ? 'minute' : 'minutes'}. Open details.`}
                    style={({ pressed }) => [styles.recentRow, idx > 0 && styles.recentRowBorder, pressed && styles.pressedSubtle]}
                  >
                    <View style={styles.recentRowLeft}>
                      <View style={styles.recentTopLine}>
                        <View
                          style={[
                            styles.catBadge,
                            { backgroundColor: badge.bg, borderColor: badge.border },
                          ]}
                        >
                          <Text style={[styles.catBadgeText, { color: badge.fg }]}>
                            {badge.label}
                          </Text>
                        </View>
                        {hasPr ? (
                          <View style={styles.recentPbBadge}>
                            <Text style={styles.recentPbText}>New PB</Text>
                          </View>
                        ) : null}
                        <Text style={styles.recentDate}>
                          {formatSessionDateShort(session.dateKey, todayDateKey)}
                        </Text>
                      </View>
                      <Text style={styles.recentName} numberOfLines={1}>
                        {session.title}
                      </Text>
                      <Text style={styles.recentMeta} numberOfLines={1}>
                        {session.caloriesBurned} kcal
                        {detail ? ` · ${detail}` : ''}
                        {session.health ? ` · ${session.health.source}` : ''}
                      </Text>
                    </View>

                    <Text style={styles.recentMinutes}>{session.durationMin} min</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
        </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Floats, because the Log buttons sit far below the top of the page. */}
      {toast ? (
        <View style={styles.toastBanner} pointerEvents="none" accessibilityLiveRegion="polite">
          <CheckCircleIcon size={16} color={colors.protein} strokeWidth={2.2} />
          <Text style={styles.toastText} numberOfLines={2}>
            {toast}
          </Text>
        </View>
      ) : null}

      {restEndsAt !== null ? (
        <View style={styles.restWrap}>
          <RestTimer endsAt={restEndsAt} onChange={setRestEndsAt} />
        </View>
      ) : null}

      <SessionSheet
        session={openSession}
        onClose={() => setOpenSession(null)}
        onRepeat={(session) => {
          setOpenSession(null);
          startGym(session.title, session.exercises.map((e) => e.exerciseId));
        }}
        onDelete={confirmDelete}
      />

      <ExercisePickerModal
        visible={pickerOpen}
        existingIds={gymExistingIds}
        onClose={() => setPickerOpen(false)}
        onSelect={handleAddExercise}
      />


      <ExerciseGuideModal
        visible={Boolean(guideExercise)}
        exerciseName={guideExercise?.name ?? ''}
        muscleGroup={guideExercise?.muscleGroup}
        equipment={guideExercise?.equipment}
        onClose={() => {
          playTap();
          setGuideExercise(null);
        }}
      />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 120,
    gap: spacing.md,
  },

  /* Header & Rank */
  headerCopy: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: colors.ink,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.inkSecondary,
    marginTop: 1,
    ...tabularNums,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  streakPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  streakPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  streakPillTextActive: {
    color: colors.primaryDark,
  },

  weeklyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.card,
  },
  weeklyBody: {
    flex: 1,
    gap: 8,
  },
  weeklyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
    flexShrink: 1,
    ...tabularNums,
  },
  weeklySegmentsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  weeklySegment: {
    flex: 1,
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
  },

  weeklyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  weeklyEdit: { fontSize: 13, fontWeight: '600', color: colors.primaryDark },
  otherDay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.warningSoft,
  },
  otherDayText: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.warning },
  viewSwitch: { flexDirection: 'row', padding: 4, borderRadius: radii.md, backgroundColor: colors.surfaceSubtle },
  viewTab: { flex: 1, minHeight: 40, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  viewTabActive: { backgroundColor: colors.surface, ...shadows.soft },
  viewTabText: { fontSize: 15, fontWeight: '600', color: colors.inkSecondary },
  viewTabTextActive: { color: colors.ink },
  restWrap: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: 112 },
  nextStep: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary, ...tabularNums },
  colLast: { flex: 1, textAlign: 'center' },
  lastText: { fontSize: 14, color: colors.inkSecondary, ...tabularNums },
  discard: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  discardText: { fontSize: 15, fontWeight: '600', color: colors.danger },
  otherTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  recentMinutes: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary, ...tabularNums },

  /* Toast */
  toastBanner: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    ...shadows.elevated,
  },
  toastText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.protein,
    ...tabularNums,
  },

  /* 6-Discipline Strip */
  disciplineStrip: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 2,
  },
  discPill: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  discPillActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  discPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
    letterSpacing: -0.1,
  },
  discPillTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },

  /* Shared Layout */
  sectionStack: {
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadows.soft,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.85,
    color: colors.inkMuted,
  },
  cardEyebrowSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },

  /* Obsidian Hero Strip */
  obsidianHero: {
    backgroundColor: colors.ink,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: 12,
  },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroStatCell: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  heroStatLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: 'rgba(255,255,255,0.52)',
  },
  heroStatValue: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.inkInverse,
    letterSpacing: -0.5,
    ...tabularNums,
  },
  heroStatValueSmall: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.inkInverse,
    letterSpacing: -0.3,
  },
  heroStatUnit: {
    fontSize: 12.5,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.55)',
  },
  heroDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  heroSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.10)',
    paddingTop: 10,
  },
  heroTitleInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.inkInverse,
    paddingVertical: 2,
  },
  heroDurationControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  heroStepBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroDurationText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.inkInverse,
    minWidth: 32,
    textAlign: 'center',
    ...tabularNums,
  },
  heroCaptionText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: 'rgba(255,255,255,0.68)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.10)',
    paddingTop: 9,
  },
  heroCaptionInRow: { flexShrink: 1, borderTopWidth: 0, paddingTop: 0 },
  heroMiniActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroActionLink: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  heroActionLinkMuted: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.6)',
  },
  heroActionDot: {
    color: 'rgba(255,255,255,0.35)',
  },

  /* Primary CTA */
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    paddingVertical: 15,
    paddingHorizontal: spacing.lg,
    ...shadows.button,
  },
  primaryCtaPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.99 }],
  },
  primaryCtaText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
    letterSpacing: -0.2,
  },
  ctaMetaPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  ctaMetaText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  titleWithInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  inlineFormPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  inlineFormPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.primaryDark,
  },

  /* Sub-pills */
  pillWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  subPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  subPillActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  subPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  subPillTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },
  pressedSubtle: {
    backgroundColor: colors.surfacePressed,
  },

  /* Gym */
  gymQuickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  addExBtn: {
    flexGrow: 1,
    flexBasis: 190,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.ink,
    borderRadius: radii.pill,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  addExBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  addExBtnWide: { flexBasis: '100%' },
  tplChip: {
    flexGrow: 1,
    alignItems: 'center',
    maxWidth: '100%',
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tplChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    paddingVertical: 28,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    gap: 6,
  },
  emptyBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
  },
  emptyDesc: {
    fontSize: 13,
    color: colors.inkMuted,
    textAlign: 'center',
    lineHeight: 18,
  },

  exHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  exMotionThumb: {
    width: 56,
    height: 50,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
  },
  exHeaderCopy: {
    flex: 1,
    gap: 3,
  },
  formGuidePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    marginTop: 2,
  },
  formGuidePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  exTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  exName: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  exMeta: {
    fontSize: 12,
    color: colors.inkMuted,
    ...tabularNums,
  },
  prBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  prBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primaryDark,
    letterSpacing: 0.4,
  },
  exRemoveBtn: {
    padding: 4,
  },

  setHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 2,
  },
  setColHead: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkMuted,
    textAlign: 'center',
  },
  colSet: {
    width: 30,
    alignItems: 'center',
  },
  colInput: {
    flex: 1,
    paddingHorizontal: 4,
  },
  colDone: {
    width: 44,
    alignItems: 'center',
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    borderRadius: radii.sm,
  },
  setRowDone: {
    backgroundColor: colors.proteinSoft,
  },
  setNumText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  setInput: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 7,
    paddingHorizontal: 8,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  doneCheck: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneCheckActive: {
    backgroundColor: colors.protein,
    borderColor: colors.protein,
  },
  exFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  addSetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
  },
  addSetText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  removeSetText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
  },

  /* Inputs / Run / Revel */
  runInputGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  fieldCol: {
    flex: 1,
    gap: 5,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  cleanInput: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
    ...tabularNums,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
  },
  timeInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
    ...tabularNums,
  },
  timeUnit: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  timeColon: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  predictorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 2,
  },
  predictorCell: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 2,
  },
  predictorCellActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  predictorLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  predictorLabelActive: {
    color: 'rgba(255,255,255,0.68)',
  },
  predictorTime: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.4,
    ...tabularNums,
  },
  predictorTimeActive: {
    color: colors.inkInverse,
  },
  predictorPace: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  predictorPaceActive: {
    color: 'rgba(255,255,255,0.62)',
  },

  /* HYROX */
  hyroxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  hyroxRunRow: {
    backgroundColor: colors.surfaceSubtle,
    marginHorizontal: -spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  hyroxRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  hyroxCheck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hyroxCheckActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  hyroxCopy: {
    flex: 1,
    gap: 2,
  },
  hyroxTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stationFormBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    flexShrink: 0,
  },
  stationFormText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  hyroxRunTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
    flexShrink: 1,
  },
  hyroxStationTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    flexShrink: 1,
  },
  hyroxTitleDone: {
    textDecorationLine: 'line-through',
    color: colors.inkMuted,
  },
  hyroxStandard: {
    fontSize: 11.5,
    color: colors.inkMuted,
  },
  splitInput: {
    width: 62,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
    ...tabularNums,
  },

  /* BFT */
  bftGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  bftTile: {
    width: '31.5%',
    flexGrow: 1,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
    overflow: 'hidden',
  },
  bftTileTap: {
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 2,
  },
  bftTileActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  bftTileTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
  },
  bftTileTitleActive: {
    color: colors.inkInverse,
  },
  medalRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  medalPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
  },
  medalPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },

  /* Revel */
  revelGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  revelTile: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
    overflow: 'hidden',
  },
  revelTileTap: {
    paddingVertical: 14,
    paddingHorizontal: 12,
    gap: 2,
  },
  revelTileActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  revelTileTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
  },
  revelTileTitleActive: {
    color: colors.inkInverse,
  },

  /* Stepper */
  stepperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    gap: spacing.sm,
    ...shadows.soft,
  },
  stepperMeta: {
    flex: 1,
    gap: 2,
  },
  stepperLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  stepperLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  stepperSub: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepPill: {
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderRadius: radii.xs,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  stepCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    minWidth: 44,
    textAlign: 'center',
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.ink,
    ...tabularNums,
  },

  /* IPPT */
  ipptScoreCard: {
    backgroundColor: colors.ink,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: 14,
  },
  ipptScoreTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  ipptPointsRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 2,
  },
  ipptPointsHero: {
    fontSize: 42,
    lineHeight: 46,
    fontWeight: '800',
    color: colors.inkInverse,
    letterSpacing: -1.4,
    ...tabularNums,
  },
  ipptPointsOutOf: {
    fontSize: 16,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.48)',
    ...tabularNums,
  },
  ipptAwardBlock: {
    alignItems: 'flex-end',
    gap: 6,
  },
  ipptAwardPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  ipptAwardText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  ipptCashText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  ipptBreakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.10)',
    paddingTop: 12,
  },
  ipptBreakCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  ipptBreakLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: 'rgba(255,255,255,0.5)',
  },
  ipptBreakVal: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  ipptTipBox: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  ipptTipText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: 'rgba(255,255,255,0.86)',
    fontWeight: '500',
  },

  vocationBar: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 3,
  },
  vocationSeg: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radii.pill,
    alignItems: 'center',
  },
  vocationSegActive: {
    backgroundColor: colors.ink,
  },
  vocationText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  vocationTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },

  timerStationToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    padding: 2,
  },
  miniTab: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  miniTabActive: {
    backgroundColor: colors.ink,
  },
  miniTabText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  miniTabTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },
  timerBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  timerClock: {
    fontSize: 38,
    lineHeight: 42,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -1.2,
    ...tabularNums,
  },
  timerBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timerPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
  },
  timerPauseBtn: {
    backgroundColor: colors.primary,
  },
  timerPrimaryText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  timerResetBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 2,
  },

  lapHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  lapHeadText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkMuted,
  },
  lapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  lapCellLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  lapCellMuted: {
    fontSize: 12.5,
    color: colors.inkMuted,
    ...tabularNums,
  },
  lapCellNum: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  lapCellNumBold: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },

  /* Recent Sessions */
  recentSection: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  recentTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  recentCount: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkMuted,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    overflow: 'hidden',
    ...tabularNums,
  },
  recentEmpty: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: 'center',
  },
  recentEmptyText: {
    fontSize: 13,
    color: colors.inkMuted,
  },
  recentList: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.soft,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
  },
  recentRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  recentRowLeft: {
    flex: 1,
    gap: 3,
  },
  recentTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  catBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.xs,
    borderWidth: 1,
  },
  catBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  recentDate: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  recentName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.15,
  },
  recentMeta: {
    fontSize: 12,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  recentPbBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.xs,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  recentPbText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.primaryDark,
  },

  /* Picker Modal */
  modalRoot: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  modalTitle: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  modalSubtitle: {
    fontSize: 12.5,
    color: colors.inkMuted,
    marginTop: 1,
    ...tabularNums,
  },
  iconCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.lg,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 11 : 6,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: colors.ink,
    paddingVertical: 0,
  },
  filterGroup: {
    gap: 6,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  filterRow: {
    paddingHorizontal: spacing.lg,
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  filterChipTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },
  eqChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  eqChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  eqChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  eqChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  pickerList: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 40,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  pickerThumbBtn: {
    width: 48,
    height: 44,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
  },
  pickerRowMain: {
    flex: 1,
    paddingVertical: 2,
    borderRadius: radii.sm,
  },
  pickerInfoBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerRowPressed: {
    backgroundColor: colors.surfaceSubtle,
  },
  pickerRowCopy: {
    flex: 1,
    gap: 3,
  },
  pickerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  pickerName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    flexShrink: 1,
  },
  pickerCatPill: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: radii.xs,
    backgroundColor: colors.surfaceSubtle,
  },
  pickerCatText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: colors.inkMuted,
  },
  pickerMeta: {
    fontSize: 12,
    color: colors.inkMuted,
    textTransform: 'capitalize',
  },
  pickerAddBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerAddBadgeDone: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
});
