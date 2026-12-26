import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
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
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BrainIcon,
  CameraIcon,
  CheckIcon,
  MicIcon,
  PlusIcon,
  SendIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from '../components/AppIcons';
import { applyMealChanges } from '../services/mealEdits';
import { addDaysToDateKey } from '../db/repository';
import { MyKaki, useHoldCelebrations } from '../features/journey';
import { resolveCurrentEnergy } from '../services/energy';
import { whileOpen } from '../features/journey/hold';
import { orderedPlanKeys, useApp, round1 } from '../context/AppContext';
import { UpgradeSheet } from '../components/UpgradeSheet';
import { findActivity } from '../data/activities';
import {
  sendCoachMessage,
  type CoachLogMealInput,
  type CoachLogWorkoutInput,
  type CoachMode,
  type SendCoachMessageParams,
} from '../ai/coachChat';
import { workoutsForCoach } from '../ai/coachWorkouts';
import { prepareMealImage } from '../ai/imagePrep';
import {
  clearCoachHistory,
  newChatReason,
  startNewChat,
  createEmptyCoachMemory,
  deleteCoachFact,
  loadCoachMemory,
  saveCoachFact,
  saveCoachMemoryState,
  type CoachMemoryCategory,
  type CoachMemoryFact,
  type CoachMemoryState,
  type CoachMessage,
  type CoachToolAction,
} from '../services/coachMemory';
import { DEFAULT_CONVEX_SITE_URL } from '../services/cloudSession';
import { lookupChainMenu, searchSgFoodDb } from '../services/foodSearch';
import {
  playGoalComplete,
  playLogSuccess,
  playTap,
} from '../services/feedback';
import {
  computeWorkoutXp,
  estimateWorkoutCalories,
} from '../services/workoutEngine';
import { pageSheetTopInset } from '../theme/platform';
import {
  colors,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type {
  DailyGoals,
  MealItem,
  MealLog,
  TrainingStyle,
  WorkoutSession,
} from '../types';

/* -------------------------------------------------------------------------- */
/*  Constants & Helpers                                                       */
/* -------------------------------------------------------------------------- */

function quickPrompts(hour: number): string[] {
  const next = hour < 10 ? 'breakfast' : hour < 14 ? 'lunch' : hour < 21 ? 'dinner' : 'a light supper';
  return [
    `What should I eat for ${next}?`,
    'How am I doing today?',
    'High-protein hawker ideas',
    'Quick 20-min workout for today',
  ];
}

const MAX_COACH_PHOTOS = 3;

/** Lookups are plumbing; only show what changed. */
const LOOKUP_TOOLS = new Set(['search_sg_food_db', 'lookup_chain_menu', 'get_daily_summary']);
function visibleActions<T extends { tool: string; ok: boolean }>(actions: T[]): T[] {
  return actions.filter((action) => action.ok && !LOOKUP_TOOLS.has(action.tool));
}


interface StagedCoachPhoto {
  id: string;
  uri: string;
  base64: string;
  mimeType: string;
}

type ExtendedCoachMessage = CoachMessage & {
  photoUris?: string[];
};

type ExtendedSendCoachMessageParams = SendCoachMessageParams & {
  imagesBase64?: Array<{ base64: string; mimeType: string }>;
};

function guessImageMimeType(uri: string, explicit?: string | null): string {
  if (explicit && explicit.startsWith('image/')) return explicit;
  const lower = uri.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  return 'image/jpeg';
}

const MEMORY_CATEGORIES: ReadonlyArray<{
  key: CoachMemoryCategory;
  label: string;
  bg: string;
  text: string;
  border: string;
}> = [
  {
    key: 'allergy',
    label: 'Allergy',
    bg: colors.dangerSoft,
    text: colors.danger,
    border: colors.dangerBorder,
  },
  {
    key: 'preference',
    label: 'Preference',
    bg: colors.proteinSoft,
    text: colors.protein,
    border: colors.proteinBorder,
  },
  {
    key: 'schedule',
    label: 'Schedule',
    bg: colors.fatSoft,
    text: colors.fatDark,
    border: colors.fatBorder,
  },
  {
    key: 'goal',
    label: 'Goal',
    bg: colors.carbsSoft,
    text: colors.carbsDark,
    border: colors.carbsBorder,
  },
  {
    key: 'note',
    label: 'Note',
    bg: colors.surfaceSubtle,
    text: colors.inkSecondary,
    border: colors.borderStrong,
  },
];

function getCategoryMeta(category: CoachMemoryCategory) {
  return (
    MEMORY_CATEGORIES.find((entry) => entry.key === category) ??
    MEMORY_CATEGORIES[MEMORY_CATEGORIES.length - 1]
  );
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function formatFriendlyWarning(rawWarning: string): string {
  if (/^(You’ve reached your|Your (Token Pass|OpenCode Go)|Vercel refused|OpenCode refused|Token Pass isn’t|OpenCode Go isn’t)/.test(rawWarning)) return rawWarning;
  const lower = rawWarning.toLowerCase();
  if (lower.includes('trial') || lower.includes('spend cap') || lower.includes('allowance')) {
    return 'Your free trial has ended, so I answered offline. I can still log food and answer simple questions.';
  }
  if (lower.includes('today’s limit') || lower.includes('photo scans for today')) return rawWarning;
  if (lower.includes('rate') || lower.includes('fast') || lower.includes('quota')) {
    return "Kaki's catching a quick breath — I answered offline for now. Try again in a moment!";
  }
  if (lower.includes('cap reached')) {
    return "You've reached this month's chat allowance. I answered offline for now!";
  }
  return 'Kaki’s AI didn’t answer, so this is offline help right now.';
}

function formatToolPillLabel(action: CoachToolAction): string {
  const summary = action.summary
    .trim()
    .replace(/\.$/, '')
    .replace(/\b\d{4,}(?= kcal)/g, (value) => Number(value).toLocaleString('en-SG'));
  if (!action.ok) return summary || 'Action skipped';

  switch (action.tool) {
    case 'log_meal': {
      // e.g. "Logged Roasted Chicken Rice (lunch): 607 kcal ..."
      const kcalMatch = summary.match(/([\d,]+)\s*kcal/i);
      const titleMatch = summary.match(/^Logged\s+([^(:\n]+?)(?:\s*\([^)]*\))?(?::|$)/i);
      if (titleMatch && kcalMatch) {
        return `Logged ${titleMatch[1].trim()} · ${kcalMatch[1]} kcal`;
      }
      return summary.length > 52 ? `${summary.slice(0, 49)}…` : summary;
    }
    case 'log_habit': {
      const deltaMatch = summary.match(/\+([\d.]+)/);
      if (summary.toLowerCase().includes('water') && deltaMatch) {
        return `Updated Water (+${deltaMatch[1]})`;
      }
      return summary.length > 46 ? `${summary.slice(0, 43)}…` : summary;
    }
    case 'update_meal':
    case 'delete_meal':
    case 'delete_workout':
      return summary;
    case 'save_memory':
      return 'Saved to Memory';
    case 'forget_memory':
      return 'Removed from Memory';
    case 'log_workout': {
      const clean = summary.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
      return clean.length > 46 ? `${clean.slice(0, 43)}…` : clean;
    }
    case 'update_goals':
      return 'Updated Daily Targets';
    case 'search_sg_food_db':
      return 'Checked SG Food Database';
    case 'get_daily_summary':
      return 'Checked Today’s Progress';
    default:
      return summary.length > 46 ? `${summary.slice(0, 43)}…` : summary || 'Done';
  }
}

function mapActivityToTrainingStyle(activityType: string): TrainingStyle {
  const lowered = activityType.trim().toLowerCase();
  if (lowered === 'run' || lowered === 'running') return 'running';
  if (lowered === 'other' || findActivity(lowered)) return 'other';
  if (lowered === 'hyrox') return 'hyrox';
  if (lowered === 'bft') return 'bft';
  if (lowered === 'revel') return 'revel';
  if (lowered === 'f45') return 'f45';
  if (lowered === 'ippt') return 'ippt';
  return 'gym';
}

/* -------------------------------------------------------------------------- */
/*  Lazy native audio recording helpers (safe in Jest / Simulator / Web)      */
/* -------------------------------------------------------------------------- */

interface RecorderInstanceLike {
  uri: string | null;
  isRecording?: boolean;
  prepareToRecordAsync?: (options?: Record<string, unknown>) => Promise<void>;
  record?: () => void;
  stop?: () => Promise<void>;
}

interface ExpoAudioRuntimeLike {
  requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean; status?: string }>;
  setAudioModeAsync?: (mode: Record<string, unknown>) => Promise<void>;
  RecordingPresets?: {
    LOW_QUALITY?: Record<string, unknown>;
    HIGH_QUALITY?: Record<string, unknown>;
  };
  AudioModule?: {
    AudioRecorder?: new (options: Record<string, unknown>) => RecorderInstanceLike;
    requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean; status?: string }>;
    setAudioModeAsync?: (mode: Record<string, unknown>) => Promise<void>;
  };
  default?: {
    AudioRecorder?: new (options: Record<string, unknown>) => RecorderInstanceLike;
    requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean; status?: string }>;
    setAudioModeAsync?: (mode: Record<string, unknown>) => Promise<void>;
  };
}

function loadExpoAudioRuntime(): ExpoAudioRuntimeLike | null {
  try {
    const mod = require('expo-audio') as ExpoAudioRuntimeLike;
    if (mod && typeof mod === 'object') return mod;
  } catch {
    // Gracefully unavailable in Jest/Node/unsupported runtimes.
  }
  return null;
}

async function readAudioUriAsBase64(uri: string): Promise<string | null> {
  // Try expo-file-system/legacy first (classic readAsStringAsync API)
  try {
    const legacy = (await import('expo-file-system/legacy')) as {
      readAsStringAsync?: (
        fileUri: string,
        options?: { encoding?: string },
      ) => Promise<string>;
      EncodingType?: { Base64?: string };
    };
    if (typeof legacy.readAsStringAsync === 'function') {
      const encoding = legacy.EncodingType?.Base64 ?? 'base64';
      const data = await legacy.readAsStringAsync(uri, { encoding });
      if (typeof data === 'string' && data.length > 0) return data;
    }
  } catch {
    // Fall through to modern File class API.
  }

  try {
    const fs = (await import('expo-file-system')) as {
      File?: new (fileUri: string) => {
        base64?: () => Promise<string>;
        arrayBuffer?: () => Promise<ArrayBuffer>;
      };
    };
    if (fs.File) {
      const file = new fs.File(uri);
      if (typeof file.base64 === 'function') {
        const data = await file.base64();
        if (typeof data === 'string' && data.length > 0) return data;
      }
    }
  } catch {
    // Ignore when FileSystem is unavailable.
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Animated Thinking Dots                                                    */
/* -------------------------------------------------------------------------- */

function ThinkingDots() {
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const makePulse = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 360,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0.3,
            duration: 360,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, 360 - delay)),
        ]),
      );

    const a1 = makePulse(dot1, 0);
    const a2 = makePulse(dot2, 160);
    const a3 = makePulse(dot3, 320);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [dot1, dot2, dot3]);

  return (
    <View style={styles.thinkingRow}>
      {[dot1, dot2, dot3].map((anim, index) => (
        <Animated.View
          key={index}
          style={[
            styles.thinkingDot,
            {
              opacity: anim,
              transform: [
                {
                  scale: anim.interpolate({
                    inputRange: [0.3, 1],
                    outputRange: [0.85, 1.15],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  What Kaki remembers Sheet                                                 */
/* -------------------------------------------------------------------------- */

function MemorySheetModal({
  visible,
  facts,
  hasMessages,
  cloudUsageSummary,
  onClose,
  onAddFact,
  onDeleteFact,
  onClearHistory,
}: {
  visible: boolean;
  facts: CoachMemoryFact[];
  hasMessages: boolean;
  cloudUsageSummary: string | null;
  onClose: () => void;
  onAddFact: (category: CoachMemoryCategory, content: string) => Promise<void>;
  onDeleteFact: (id: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const [category, setCategory] = useState<CoachMemoryCategory>('preference');
  const [factText, setFactText] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const trimmed = factText.trim();
    if (!trimmed || saving) return;
    playTap();
    setSaving(true);
    try {
      await onAddFact(category, trimmed);
      setFactText('');
      playLogSuccess();
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmClear = () => {
    playTap();
    Alert.alert(
      'Clear chat history?',
      'Your messages will be cleared, but Kaki will keep all your saved facts and preferences.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear chat',
          style: 'destructive',
          onPress: () => {
            void onClearHistory();
          },
        },
      ],
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[styles.sheetRoot, { paddingTop: pageSheetTopInset(insets.top) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheetHeader}>
          <View style={styles.sheetHeaderText}>
            <Text style={styles.sheetTitle}>What Kaki remembers</Text>
            <Text style={styles.sheetSubtitle}>
              Allergies, training days, and usual hawker orders Kaki keeps in mind.
            </Text>
          </View>
          <Pressable
            onPress={() => {
              playTap();
              onClose();
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close memory sheet"
            style={({ pressed }) => [styles.sheetCloseBtn, pressed && { opacity: 0.7 }]}
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetContent}
          keyboardShouldPersistTaps="handled"
        >
          {cloudUsageSummary ? (
            <View style={styles.allowanceCard}>
              <SparklesIcon size={16} color={colors.primary} />
              <Text style={styles.allowanceCardText}>{cloudUsageSummary}</Text>
            </View>
          ) : null}

          <View style={styles.addFactCard}>
            <Text style={styles.sectionLabel}>Teach Kaki something new</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.categoryRow}
            >
              {MEMORY_CATEGORIES.map((item) => {
                const active = item.key === category;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => {
                      playTap();
                      setCategory(item.key);
                    }}
                    style={[
                      styles.categoryChip,
                      active && {
                        backgroundColor: item.bg,
                        borderColor: item.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        active && { color: item.text, fontWeight: '700' },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.addFactInputRow}>
              <TextInput
                value={factText}
                onChangeText={setFactText}
                placeholder="e.g. No peanuts, trains BFT Tue/Thu"
                placeholderTextColor={colors.inkMuted}
                style={styles.addFactInput}
                returnKeyType="done"
                onSubmitEditing={() => {
                  void handleSave();
                }}
              />
              <Pressable
                onPress={() => {
                  void handleSave();
                }}
                disabled={!factText.trim() || saving}
                accessibilityRole="button"
                accessibilityLabel="Save memory fact"
                style={({ pressed }) => [
                  styles.addFactBtn,
                  (!factText.trim() || saving) && styles.addFactBtnDisabled,
                  pressed && styles.btnPressed,
                ]}
              >
                <PlusIcon size={18} color="#FFFFFF" strokeWidth={2.4} />
              </Pressable>
            </View>
          </View>

          <View style={styles.factsSection}>
            <Text style={styles.sectionLabel}>
              Saved facts ({facts.length})
            </Text>

            {facts.length === 0 ? (
              <View style={styles.emptyFactsCard}>
                <BrainIcon size={22} color={colors.inkMuted} />
                <Text style={styles.emptyFactsTitle}>Nothing saved yet</Text>
                <Text style={styles.emptyFactsText}>
                  Tell Kaki in chat like "Remember I'm lactose intolerant" or add a note above.
                </Text>
              </View>
            ) : (
              facts.map((fact) => {
                const meta = getCategoryMeta(fact.category);
                return (
                  <View key={fact.id} style={styles.factRow}>
                    <View style={styles.factBody}>
                      <View
                        style={[
                          styles.factBadge,
                          {
                            backgroundColor: meta.bg,
                            borderColor: meta.border,
                          },
                        ]}
                      >
                        <Text style={[styles.factBadgeText, { color: meta.text }]}>
                          {meta.label}
                        </Text>
                      </View>
                      <Text style={styles.factContent}>{fact.content}</Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        playTap();
                        void onDeleteFact(fact.id);
                      }}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${fact.content}`}
                      style={({ pressed }) => [styles.factDeleteBtn, pressed && { opacity: 0.65 }]}
                    >
                      <TrashIcon size={16} color={colors.inkMuted} />
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>

          <Pressable
            onPress={handleConfirmClear}
            disabled={!hasMessages}
            accessibilityRole="button"
            accessibilityLabel="Clear chat history"
            style={({ pressed }) => [
              styles.clearHistoryBtn,
              !hasMessages && styles.clearHistoryBtnDisabled,
              pressed && { opacity: 0.78 },
            ]}
          >
            <TrashIcon
              size={16}
              color={hasMessages ? colors.danger : colors.inkMuted}
            />
            <Text
              style={[
                styles.clearHistoryText,
                !hasMessages && { color: colors.inkMuted },
              ]}
            >
              Clear chat history
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Main CoachChatScreen                                                      */
/* -------------------------------------------------------------------------- */

export interface CoachChatScreenProps {
  /** Optional handler if a user taps Upgrade inside a spend warning banner. */
  onOpenProfile?: () => void;
}

export function CoachChatScreen({ onOpenProfile }: CoachChatScreenProps = {}) {
  const insets = useSafeAreaInsets();
  const {
    repo,
    selectedDateKey,
    todaySummary,
    goals,
    habits,
    biometrics,
    providerState,
    subscriptionPlan,
    pro,
    developerModeEnabled,
    openRouterKey,
    openRouterMonthlyCap,
    openRouterScansUsed,
    cloudSessionToken,
    cloudUsage,
    refreshCloudUsage,
    saveMeal,
    updateMeal,
    deleteMeal,
    saveWorkout,
    deleteWorkout,
    workoutsToday,
    recentWorkouts,
    todayDateKey,
    saveGoals,
    toggleHabit,
    aiPlans,
  } = useApp();

  /** Reverses everything Kaki changed in its latest reply. */
  const [undo, setUndo] = useState<{
    messageId: string;
    steps: Array<() => Promise<void>>;
    state: 'ready' | 'done';
  } | null>(null);

  /** An offline guess waiting for one tap before it is saved. */
  const [guess, setGuess] = useState<{ messageId: string; save: () => Promise<void> } | null>(null);

  const [memory, setMemory] = useState<CoachMemoryState>(() =>
    createEmptyCoachMemory(),
  );
  const [memoryLoaded, setMemoryLoaded] = useState(false);
  const [memorySheetOpen, setMemorySheetOpen] = useState(false);

  const [inputText, setInputText] = useState('');
  const [stagedPhotos, setStagedPhotos] = useState<StagedCoachPhoto[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [spendWarning, setSpendWarning] = useState<string | null>(null);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const recorderRef = useRef<RecorderInstanceLike | null>(null);
  const startingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pulseAnim = useRef(new Animated.Value(0)).current;

  const resetAudioMode = useCallback(async (runtimeOverride?: ExpoAudioRuntimeLike | null) => {
    try {
      const runtime = runtimeOverride ?? loadExpoAudioRuntime();
      const setAudioMode =
        runtime?.setAudioModeAsync ??
        runtime?.AudioModule?.setAudioModeAsync ??
        runtime?.default?.setAudioModeAsync;
      if (setAudioMode) {
        await setAudioMode({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      }
    } catch {
      // Best-effort audio session reset.
    }
  }, []);

  // Hydrate persistent memory on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await loadCoachMemory();
        const loaded = newChatReason(stored) === 'idle' ? await startNewChat() : stored;
        if (active) {
          setMemory(loaded);
          setMemoryLoaded(true);
        }
      } catch {
        // Keychain unavailable while locked; keep current state and retry on next open.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Track keyboard state so composer sits flush above keyboard or above tab bar
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardOpen(true);
      // Again once the keyboard has settled: the first can run before the list has shrunk.
      for (const wait of [80, 400]) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), wait);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardOpen(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Pulsing animation while listening
  useEffect(() => {
    if (!isRecording) {
      pulseAnim.setValue(0);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecordSeconds(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 620,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 620,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();

    setRecordSeconds(0);
    timerRef.current = setInterval(() => {
      setRecordSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      loop.stop();
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRecording, pulseAnim]);

  // Cleanup active recorder if screen unmounts
  useEffect(() => {
    return () => {
      const rec = recorderRef.current;
      recorderRef.current = null;
      startingRef.current = false;
      if (rec && rec.isRecording && typeof rec.stop === 'function') {
        void rec
          .stop()
          .catch(() => {})
          .finally(() => {
            void resetAudioMode();
          });
      } else {
        void resetAudioMode();
      }
    };
  }, [resetAudioMode]);

  const scrollToBottom = useCallback((animated = true) => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated });
    });
  }, []);

  useEffect(() => {
    if (memoryLoaded && (memory.messages.length > 0 || isSending)) {
      const id = setTimeout(() => scrollToBottom(true), 60);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [memory.messages.length, memoryLoaded, isSending, scrollToBottom]);

  const cloudUsageSummary = useMemo(() => {
    if (!cloudUsage) return null;
    if (cloudUsage.trialActive) {
      return 'Free trial active';
    }
    if (cloudUsage.tier === 'paid_pro') {
      return 'Pro Coach active';
    }
    return null;
  }, [cloudUsage]);

  const resolveCoachMode = useCallback(
    (isVoice: boolean): CoachMode => {
      // Neither plan takes voice notes, so those keep their usual route.
      if (aiPlans.active && !isVoice) return 'own_plan';
      if (developerModeEnabled && openRouterKey.trim() && !isVoice) {
        return 'openrouter_byok';
      }
      if (providerState.preferredMode === 'gemini_byok' && providerState.geminiKey.trim()) {
        return 'gemini_byok';
      }
      if (isVoice && providerState.geminiKey.trim()) {
        return 'gemini_byok';
      }
      if (
        cloudSessionToken ||
        subscriptionPlan === 'trial' ||
        subscriptionPlan === 'pro_monthly' ||
        subscriptionPlan === 'pro_annual'
      ) {
        return 'cloud_proxy';
      }
      return 'cloud_proxy';
    },
    [
      aiPlans,
      cloudSessionToken,
      developerModeEnabled,
      openRouterKey,
      providerState.geminiKey,
      providerState.preferredMode,
      subscriptionPlan,
    ],
  );

  /** Looks through the last month so older entries can be fixed too. */
  const findMeal = useCallback(
    async (mealId: string): Promise<MealLog | null> => {
      const meals = await repo.getMealsRange(addDaysToDateKey(todayDateKey, -31), addDaysToDateKey(todayDateKey, 1));
      return meals.find((meal) => meal.id === mealId) ?? null;
    },
    [repo, todayDateKey],
  );

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  useHoldCelebrations(upgradeOpen || memorySheetOpen);
  const [showPrevious, setShowPrevious] = useState(false);

  const handleUndo = useCallback(async () => {
    if (!undo || undo.state !== 'ready') return;
    playTap();
    setUndo({ ...undo, state: 'done' });
    for (const step of undo.steps) await step();
  }, [undo]);

  const handleSend = useCallback(
    async (options: {
      text?: string;
      audioBase64?: string;
      audioMimeType?: string;
      isVoice?: boolean;
      photos?: StagedCoachPhoto[];
    }) => {
      const trimmedText = (options.text ?? '').trim();
      const photosToSend = options.photos ?? stagedPhotos;
      const hasAudio = Boolean(options.audioBase64);
      const hasPhotos = photosToSend.length > 0;
      if ((!trimmedText && !hasAudio && !hasPhotos) || isSending) return;

      playTap();
      setVoiceHint(null);
      setIsSending(true);
      setGuess(null);

      const now = new Date();
      const attachedPhotoUris = photosToSend.map((p) => p.uri);
      const displayText =
        trimmedText ||
        (options.isVoice
          ? 'Voice note'
          : photosToSend.length > 1
            ? 'Log these meals'
            : 'Log this meal');
      const optimisticUserMessage: ExtendedCoachMessage = {
        id: `temp_u_${Date.now().toString(36)}`,
        role: 'user',
        content: displayText,
        createdAt: now.toISOString(),
        ...(options.isVoice ? { isVoice: true } : {}),
        ...(hasPhotos ? { photoUris: attachedPhotoUris } : {}),
      };

      const reason = newChatReason(memory);
      const baseMemory = reason ? await startNewChat({ keepContext: reason === 'long' }) : memory;
      if (reason) setShowPrevious(false);
      setMemory({ ...baseMemory, messages: [...baseMemory.messages, optimisticUserMessage] });
      setInputText('');
      if (hasPhotos) {
        setStagedPhotos([]);
      }
      scrollToBottom(true);

      const prevCalories = todaySummary.totalCalories;
      const prevProtein = todaySummary.totalProteinG;
      let goalJustCompleted = false;
      let savingGuess = false;
      const undoSteps: Array<() => Promise<void>> = [];

      const mode = resolveCoachMode(Boolean(options.isVoice));

      try {
        const sendParams: ExtendedSendCoachMessageParams = {
          text: trimmedText || (hasPhotos ? displayText : undefined),
          audioBase64: options.audioBase64,
          audioMimeType: options.audioMimeType,
          isVoice: options.isVoice,
          ...(hasPhotos
            ? {
                imagesBase64: photosToSend.map((p) => ({
                  base64: p.base64,
                  mimeType: p.mimeType,
                })),
              }
            : {}),
          mode,
          siteUrl: DEFAULT_CONVEX_SITE_URL,
          cloudSessionToken: cloudSessionToken || undefined,
          autoCreateSession: true,
          geminiApiKey: providerState.geminiKey.trim() || undefined,
          openRouterByokKey:
            developerModeEnabled && openRouterKey.trim()
              ? openRouterKey.trim()
              : undefined,
          openRouterMonthlyCap,
          openRouterScansUsed,
          aiPlans: orderedPlanKeys(aiPlans),
          memory: baseMemory,
          syncToMcp: false,
          toolDeps: {
            searchSgFoodDb: (query, limit = 6) => searchSgFoodDb(query, limit),
            lookupChainMenu: (chain, itemQuery) => lookupChainMenu(chain, itemQuery),
            getDailySummary: async (dateKey?: string) => {
              const day = dateKey || selectedDateKey;
              return {
                ...(await repo.getDailySummary(day)),
                workouts: workoutsForCoach(recentWorkouts, day),
              };
            },
            logMeal: async (input: CoachLogMealInput) => {
              const mealId = `coach-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
              const dateKey = input.dateKey || selectedDateKey;
              const items: MealItem[] = input.items.map((raw, idx) => {
                const calories = Math.max(0, Math.round(Number(raw.calories) || 0));
                const proteinG = Math.max(0, round1(Number(raw.proteinG) || 0));
                const carbsG = Math.max(0, round1(Number(raw.carbsG) || 0));
                const fatG = Math.max(0, round1(Number(raw.fatG) || 0));
                const rawSource = typeof raw.source === 'string' ? raw.source : 'ai_estimate';
                const source: MealItem['source'] =
                  rawSource === 'hpb_sg_foodid' ||
                  rawSource === 'sg_chain' ||
                  rawSource === 'open_food_facts' ||
                  rawSource === 'recipe_estimate' ||
                  rawSource === 'user_custom'
                    ? rawSource
                    : 'ai_estimate';
                return {
                  id: `${mealId}-item-${idx}`,
                  name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Food item',
                  matchedFoodId:
                    typeof raw.matchedFoodId === 'string' ? raw.matchedFoodId : undefined,
                  portionLabel:
                    typeof raw.portionLabel === 'string' && raw.portionLabel.trim()
                      ? raw.portionLabel.trim()
                      : '1 serving',
                  portionMultiplier: 1,
                  grams: Math.max(0, Math.round(Number(raw.grams) || 0)),
                  calories,
                  proteinG,
                  carbsG,
                  fatG,
                  source,
                  sourceLabel:
                    source === 'hpb_sg_foodid'
                      ? 'HPB SG'
                      : source === 'sg_chain'
                        ? 'SG Chain'
                        : 'Kaki Coach',
                  confidence: 0.88,
                  uncertaintyPct:
                    typeof raw.uncertaintyPct === 'number' && Number.isFinite(raw.uncertaintyPct)
                      ? Math.round(raw.uncertaintyPct)
                      : 8,
                };
              });

              const totalCalories = Math.round(items.reduce((s, item) => s + item.calories, 0));
              const totalProteinG = round1(items.reduce((s, item) => s + item.proteinG, 0));
              const totalCarbsG = round1(items.reduce((s, item) => s + item.carbsG, 0));
              const totalFatG = round1(items.reduce((s, item) => s + item.fatG, 0));
              const weightSum = items.reduce((s, item) => s + Math.max(1, item.calories), 0);
              const uncertaintyPct =
                weightSum > 0
                  ? Math.round(
                      items.reduce(
                        (s, item) => s + item.uncertaintyPct * Math.max(1, item.calories),
                        0,
                      ) / weightSum,
                    )
                  : 8;

              const costSgd =
                typeof input.costSgd === 'number' &&
                Number.isFinite(input.costSgd) &&
                input.costSgd > 0
                  ? Math.round(input.costSgd * 100) / 100
                  : undefined;

              const meal: MealLog = {
                id: mealId,
                loggedAt: new Date().toISOString(),
                dateKey,
                mealType: input.mealType,
                title: input.title,
                photoUri: attachedPhotoUris[0],
                notes: input.notes,
                totalCalories,
                totalProteinG,
                totalCarbsG,
                totalFatG,
                uncertaintyPct,
                aiProvider: savingGuess
                  ? 'local_heuristic'
                  : mode === 'gemini_byok'
                    ? 'gemini_byok'
                    : mode === 'local_fallback'
                      ? 'local_heuristic'
                      : 'openrouter_paid',
                aiModel: savingGuess ? 'kaki-offline-guess' : 'kaki-coach',
                items,
                ...(costSgd !== undefined ? { costSgd } : {}),
              };

              await saveMeal(meal);
              undoSteps.push(() => deleteMeal(meal.id));

              if (
                dateKey === selectedDateKey &&
                ((prevCalories < goals.caloriesKcal &&
                  prevCalories + totalCalories >= goals.caloriesKcal) ||
                  (prevProtein < goals.proteinG &&
                    prevProtein + totalProteinG >= goals.proteinG))
              ) {
                goalJustCompleted = true;
              }

              return meal;
            },
            logHabit: async (habitQuery: string, delta = 1) => {
              const needle = habitQuery.trim().toLowerCase();
              const matched =
                habits.find((h) => h.id.toLowerCase() === needle) ??
                habits.find((h) => h.name.toLowerCase().includes(needle)) ??
                habits.find((h) => {
                  const lowerName = h.name.toLowerCase();
                  if (needle.includes('water') || needle.includes('drink')) {
                    return lowerName.includes('water');
                  }
                  if (needle.includes('protein')) return lowerName.includes('protein');
                  if (needle.includes('kosong')) return lowerName.includes('kosong');
                  if (needle.includes('meal') || needle.includes('log')) {
                    return lowerName.includes('meal');
                  }
                  return false;
                });
              if (!matched) return { ok: false };
              await toggleHabit(matched.id, delta);
              undoSteps.push(() => toggleHabit(matched.id, -delta));
              return { habit: matched.name, delta };
            },
            logWorkout: async (input: CoachLogWorkoutInput) => {
              const category = mapActivityToTrainingStyle(input.activityType);
              const activity = category === 'other' ? findActivity(input.activityType) ?? findActivity(input.title) : undefined;
              const durationMin = Math.max(1, Math.round(input.durationMin || 30));
              // The typed plan only: a newer weight may have come from the phone's body data, which AI never gets.
              const energyNow = resolveCurrentEnergy(biometrics, null);
              const burner = { weightKg: energyNow?.weightKg ?? biometrics?.currentWeightKg ?? 70, restingKcal: energyNow?.bmrKcal };
              const caloriesBurned =
                typeof input.caloriesBurned === 'number' && input.caloriesBurned > 0
                  ? Math.round(input.caloriesBurned)
                  : estimateWorkoutCalories(category, durationMin, burner, 'moderate', activity?.met);
              const session: WorkoutSession = {
                id: `coach-wo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                loggedAt: new Date().toISOString(),
                dateKey: input.dateKey || selectedDateKey,
                category,
                title: input.title,
                durationMin,
                caloriesBurned,
                xpEarned: computeWorkoutXp({
                  category,
                  durationMin,
                  exercises: [],
                }),
                notes: input.notes,
                ...(activity ? { activity: activity.name } : {}),
                exercises: [],
              };
              await saveWorkout(session);
              undoSteps.push(() => deleteWorkout(session.id));
              return session;
            },
            updateGoals: async (updates: Record<string, unknown>) => {
              const nextGoals: DailyGoals = {
                ...goals,
                ...(typeof updates.caloriesKcal === 'number'
                  ? { caloriesKcal: Math.round(updates.caloriesKcal) }
                  : {}),
                ...(typeof updates.proteinG === 'number'
                  ? { proteinG: Math.round(updates.proteinG) }
                  : {}),
                ...(typeof updates.carbsG === 'number'
                  ? { carbsG: Math.round(updates.carbsG) }
                  : {}),
                ...(typeof updates.fatG === 'number'
                  ? { fatG: Math.round(updates.fatG) }
                  : {}),
                ...(typeof updates.waterMl === 'number'
                  ? { waterMl: Math.round(updates.waterMl) }
                  : {}),
                ...(updates.goalMode === 'cut' ||
                updates.goalMode === 'maintain' ||
                updates.goalMode === 'bulk'
                  ? { goalMode: updates.goalMode }
                  : {}),
              };
              await saveGoals(nextGoals);
              undoSteps.push(() => saveGoals(goals));
              return nextGoals;
            },
            updateMeal: async (mealId, changes) => {
              const original = await findMeal(mealId);
              if (!original) return null;
              const next = applyMealChanges(original, changes);
              await updateMeal(next);
              undoSteps.push(() => updateMeal(original));
              return { ...next };
            },
            deleteMeal: async (mealId) => {
              const original = await findMeal(mealId);
              if (!original) return null;
              await deleteMeal(mealId);
              undoSteps.push(() => saveMeal(original));
              return { ...original };
            },
            deleteWorkout: async (workoutId) => {
              const original = [...workoutsToday, ...recentWorkouts].find((entry) => entry.id === workoutId);
              if (!original) return null;
              await deleteWorkout(workoutId);
              undoSteps.push(() => saveWorkout(original));
              return { ...original };
            },
          },
        };

        const result = await sendCoachMessage(sendParams);

        // Preserve photo thumbnails on the just-sent user message even if coachMemory strips unknown fields
        const mergedMessages = result.updatedMemory.messages.map((msg, idx, arr) => {
          const prevEntry = baseMemory.messages.find((p) => p.id === msg.id) as
            | ExtendedCoachMessage
            | undefined;
          if (prevEntry?.photoUris && !(msg as ExtendedCoachMessage).photoUris) {
            return { ...msg, photoUris: prevEntry.photoUris } as ExtendedCoachMessage;
          }
          if (
            hasPhotos &&
            msg.role === 'user' &&
            idx >= arr.length - 2 &&
            !(msg as ExtendedCoachMessage).photoUris
          ) {
            return { ...msg, photoUris: attachedPhotoUris } as ExtendedCoachMessage;
          }
          return msg;
        });

        setMemory({
          ...result.updatedMemory,
          messages: mergedMessages,
        });

        const lastMessage = mergedMessages[mergedMessages.length - 1];
        if (undoSteps.length > 0 && lastMessage) {
          setUndo({ messageId: lastMessage.id, steps: undoSteps.reverse(), state: 'ready' });
        }

        const { pendingGuess } = result;
        if (pendingGuess && lastMessage) {
          const messageId = lastMessage.id;
          setGuess({
            messageId,
            save: async () => {
              savingGuess = true;
              const { reply, action } = await pendingGuess.log();
              const answered = {
                ...result.updatedMemory,
                messages: mergedMessages.map((msg) =>
                  msg.id === messageId ? { ...msg, content: reply, toolActions: [action] } : msg,
                ),
              };
              setMemory(answered);
              if (undoSteps.length > 0) setUndo({ messageId, steps: undoSteps.reverse(), state: 'ready' });
              if (action.ok) playLogSuccess();
              await saveCoachMemoryState(answered).catch(() => undefined);
            },
          });
        }

        if (result.spendWarning) {
          setSpendWarning(formatFriendlyWarning(result.spendWarning));
        } else {
          setSpendWarning(null);
        }

        const didAction = result.toolActions.some((action) => action.ok);
        if (goalJustCompleted) {
          playGoalComplete();
        } else if (didAction) {
          playLogSuccess();
        }

        if (result.providerUsed === 'cloud_proxy') {
          void refreshCloudUsage();
        }
      } catch {
        setMemory((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: `err_${Date.now().toString(36)}`,
              role: 'assistant',
              content:
                "Oops, I hit a little snag there! Try sending that again — I'm right here.",
              createdAt: new Date().toISOString(),
            },
          ],
        }));
      } finally {
        setIsSending(false);
        scrollToBottom(true);
      }
    },
    [
      biometrics,
      cloudSessionToken,
      developerModeEnabled,
      aiPlans,
      deleteMeal,
      deleteWorkout,
      findMeal,
      goals,
      habits,
      isSending,
      recentWorkouts,
      updateMeal,
      workoutsToday,
      memory,
      openRouterKey,
      openRouterMonthlyCap,
      openRouterScansUsed,
      providerState.geminiKey,
      refreshCloudUsage,
      repo,
      resolveCoachMode,
      saveGoals,
      saveMeal,
      saveWorkout,
      scrollToBottom,
      selectedDateKey,
      stagedPhotos,
      todaySummary.totalCalories,
      todaySummary.totalProteinG,
      toggleHabit,
    ],
  );

  const handleCancelVoice = useCallback(async () => {
    playTap();
    setVoiceHint(null);
    const rec = recorderRef.current;
    recorderRef.current = null;
    startingRef.current = false;
    setIsRecording(false);
    try {
      if (rec && typeof rec.stop === 'function') {
        await rec.stop();
      }
    } catch {
      // Ignore stop errors when discarding a voice note.
    } finally {
      await resetAudioMode();
    }
  }, [resetAudioMode]);

  const handleToggleVoice = useCallback(async () => {
    if (isSending) return;
    playTap();
    setVoiceHint(null);

    // Stop active recording and send
    if (isRecording) {
      const rec = recorderRef.current;
      recorderRef.current = null;
      startingRef.current = false;
      setIsRecording(false);
      if (!rec) {
        await resetAudioMode();
        return;
      }
      try {
        if (typeof rec.stop === 'function') {
          await rec.stop();
        }
        const uri = rec.uri;
        if (!uri) {
          setVoiceHint(
            "Couldn't access microphone — you can type or use keyboard dictation instead.",
          );
          return;
        }
        const base64 = await readAudioUriAsBase64(uri);
        if (!base64) {
          setVoiceHint(
            "Couldn't read the voice note — you can type or use keyboard dictation instead.",
          );
          return;
        }
        const mimeType = uri.endsWith('.webm')
          ? 'audio/webm'
          : uri.endsWith('.wav')
            ? 'audio/wav'
            : uri.endsWith('.caf')
              ? 'audio/x-caf'
              : 'audio/mp4';
        await handleSend({
          text: inputText.trim() || undefined,
          audioBase64: base64,
          audioMimeType: mimeType,
          isVoice: true,
        });
      } catch {
        setVoiceHint(
          "Couldn't access microphone — you can type or use keyboard dictation instead.",
        );
      } finally {
        await resetAudioMode();
      }
      return;
    }

    // Guard against double-tap while permission/prepare is in flight
    if (startingRef.current) return;
    startingRef.current = true;

    // Start recording via lazily loaded expo-audio
    const runtime = loadExpoAudioRuntime();
    const requestPerm =
      runtime?.requestRecordingPermissionsAsync ??
      runtime?.AudioModule?.requestRecordingPermissionsAsync ??
      runtime?.default?.requestRecordingPermissionsAsync;
    const setAudioMode =
      runtime?.setAudioModeAsync ??
      runtime?.AudioModule?.setAudioModeAsync ??
      runtime?.default?.setAudioModeAsync;
    const RecorderCtor =
      runtime?.AudioModule?.AudioRecorder ?? runtime?.default?.AudioRecorder;

    if (!requestPerm || !RecorderCtor) {
      startingRef.current = false;
      setVoiceHint(
        "Couldn't access microphone — you can type or use keyboard dictation instead.",
      );
      return;
    }

    setVoiceHint('Starting the microphone…');
    // iOS can hang in any of these steps without an error, which left the button dead and silent.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const inTime = <T,>(work: Promise<T> | T, limit = 5000): Promise<T> =>
      Promise.race([
        Promise.resolve(work),
        new Promise<never>((_, reject) => {
          clearTimeout(timer);
          timer = setTimeout(() => reject(new Error('Microphone did not start')), limit);
        }),
      ]);
    try {
      // Long enough to read and answer the permission question.
      const perm = await inTime(requestPerm(), 30_000);
      if (!perm?.granted) {
        setVoiceHint(
          'Allow microphone access in Settings to talk to Kaki, or use keyboard dictation instead.',
        );
        return;
      }

      // expo-audio's LOW_QUALITY preset records .3gp/amr_nb on Android, which wouldn't match audio/mp4.
      const preset =
        Platform.OS === 'android'
          ? {
              extension: '.m4a',
              sampleRate: 44100,
              numberOfChannels: 1,
              bitRate: 64000,
              android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
            }
          : (runtime?.RecordingPresets?.LOW_QUALITY ?? {
              extension: '.m4a',
              sampleRate: 22050,
              numberOfChannels: 1,
              bitRate: 48000,
            });
      if (setAudioMode) {
        await inTime(setAudioMode({ allowsRecording: true, playsInSilentMode: true }));
      }
      const recorder = new RecorderCtor(preset);
      if (typeof recorder.prepareToRecordAsync === 'function') {
        await inTime(recorder.prepareToRecordAsync(preset));
      }
      if (typeof recorder.record !== 'function') {
        throw new Error('Recorder unavailable');
      }
      recorder.record();
      recorderRef.current = recorder;
      setIsRecording(true);
      setVoiceHint(null);
    } catch {
      recorderRef.current = null;
      setIsRecording(false);
      setVoiceHint(
        "Couldn't access microphone — you can type or use keyboard dictation instead.",
      );
      void resetAudioMode(runtime);
    } finally {
      clearTimeout(timer);
      startingRef.current = false;
    }
  }, [handleSend, inputText, isRecording, isSending, resetAudioMode]);

  const handleAddMemoryFact = useCallback(
    async (cat: CoachMemoryCategory, content: string) => {
      const saved = await saveCoachFact(cat, content);
      setMemory((prev) => {
        const exists = prev.facts.some((f) => f.id === saved.id);
        return {
          ...prev,
          facts: exists
            ? prev.facts.map((f) => (f.id === saved.id ? saved : f))
            : [...prev.facts, saved],
        };
      });
    },
    [],
  );

  const handleDeleteMemoryFact = useCallback(async (id: string) => {
    await deleteCoachFact(id);
    setMemory((prev) => ({
      ...prev,
      facts: prev.facts.filter((f) => f.id !== id),
    }));
  }, []);

  const handleNewChat = useCallback(async () => {
    playTap();
    setMemory(await startNewChat());
    setShowPrevious(false);
    setSpendWarning(null);
    setUndo(null);
    setGuess(null);
  }, []);

  const handleClearHistory = useCallback(async () => {
    const next = await clearCoachHistory();
    setMemory(next);
    setGuess(null);
    setSpendWarning(null);
  }, []);

  const handleRemoveStagedPhoto = useCallback((id: string) => {
    playTap();
    setStagedPhotos((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleAttachFromCamera = useCallback(async () => {
    if (stagedPhotos.length >= MAX_COACH_PHOTOS) {
      Alert.alert(
        'Maximum 3 photos',
        'Remove a photo first to attach another one.',
      );
      return;
    }
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setVoiceHint('Allow camera access in Settings to snap a meal photo.');
        return;
      }
      const res = await whileOpen(ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        base64: true,
        allowsEditing: false,
      }));
      if (!res.canceled && res.assets[0]?.uri) {
        const asset = res.assets[0];
        let finalBase64 = asset.base64 ?? '';
        let finalMime = guessImageMimeType(asset.uri, asset.mimeType);
        try {
          const prepped = await prepareMealImage(asset.uri);
          if (prepped?.base64) {
            finalBase64 = prepped.base64;
            finalMime = prepped.mimeType || 'image/jpeg';
          }
        } catch {
          // Fall back to picker base64 if image manipulation is unavailable.
        }
        if (!finalBase64) {
          setVoiceHint("Couldn't read that photo — please try again.");
          return;
        }
        const entry: StagedCoachPhoto = {
          id: `cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          uri: asset.uri,
          base64: finalBase64,
          mimeType: finalMime,
        };
        setVoiceHint(null);
        setStagedPhotos((prev) => [...prev, entry].slice(0, MAX_COACH_PHOTOS));
      }
    } catch {
      setVoiceHint(
        'Camera is unavailable on this device — pick a photo from your library instead.',
      );
    }
  }, [stagedPhotos.length]);

  const handleAttachFromLibrary = useCallback(async () => {
    const remaining = Math.max(1, MAX_COACH_PHOTOS - stagedPhotos.length);
    if (stagedPhotos.length >= MAX_COACH_PHOTOS) {
      Alert.alert(
        'Maximum 3 photos',
        'Remove a photo first to attach another one.',
      );
      return;
    }
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setVoiceHint('Allow photo library access in Settings to attach meal photos.');
        return;
      }
      const res = await whileOpen(ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        base64: true,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        allowsEditing: false,
      }));
      if (!res.canceled && res.assets.length > 0) {
        const additions: StagedCoachPhoto[] = [];
        for (const asset of res.assets) {
          if (!asset.uri) continue;
          let finalBase64 = asset.base64 ?? '';
          let finalMime = guessImageMimeType(asset.uri, asset.mimeType);
          try {
            const prepped = await prepareMealImage(asset.uri);
            if (prepped?.base64) {
              finalBase64 = prepped.base64;
              finalMime = prepped.mimeType || 'image/jpeg';
            }
          } catch {
            // Fall back to picker base64.
          }
          if (finalBase64) {
            additions.push({
              id: `cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              uri: asset.uri,
              base64: finalBase64,
              mimeType: finalMime,
            });
          }
        }
        if (additions.length === 0) {
          setVoiceHint("Couldn't read the selected photo — please try again.");
          return;
        }
        setVoiceHint(null);
        setStagedPhotos((prev) => {
          const existing = new Set(prev.map((p) => p.uri));
          const deduped = additions.filter((a) => !existing.has(a.uri));
          return [...prev, ...deduped].slice(0, MAX_COACH_PHOTOS);
        });
      }
    } catch {
      setVoiceHint("Couldn't open your photo library — please try again.");
    }
  }, [stagedPhotos.length]);

  const handlePressAttachPhoto = useCallback(() => {
    if (isSending) return;
    playTap();
    if (stagedPhotos.length >= MAX_COACH_PHOTOS) {
      Alert.alert(
        'Maximum 3 photos',
        'Remove a photo above to attach another meal photo.',
      );
      return;
    }
    Alert.alert(
      'Add a meal photo',
      'Snap your meal or pick up to 3 photos for Kaki to log directly.',
      [
        { text: 'Take Photo', onPress: () => void handleAttachFromCamera() },
        { text: 'Photo Library', onPress: () => void handleAttachFromLibrary() },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }, [handleAttachFromCamera, handleAttachFromLibrary, isSending, stagedPhotos.length]);

  const canSend = (inputText.trim().length > 0 || stagedPhotos.length > 0) && !isSending;
  const bottomBarPadding = keyboardOpen ? 8 : Math.max(insets.bottom, 10) + 76;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.mascotWrap}>
            <MyKaki size={42} face pose={isSending ? 'think' : 'idle'} animated={isSending} />
          </View>
          <View style={styles.headerTitleCol}>
            <Text maxFontSizeMultiplier={1.3} style={styles.headerTitle}>Kaki Coach</Text>
            <View
              style={[
                styles.statusPill,
                isSending && styles.statusPillThinking,
                isRecording && styles.statusPillListening,
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  isSending && styles.statusDotThinking,
                  isRecording && styles.statusDotListening,
                ]}
              />
              <Text
                maxFontSizeMultiplier={1.3}
                style={[
                  styles.statusText,
                  isSending && styles.statusTextThinking,
                  isRecording && styles.statusTextListening,
                ]}
              >
                {isSending
                  ? 'Thinking...'
                  : isRecording
                    ? `Listening · ${formatTimer(recordSeconds)}`
                    : 'Ready to help'}
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          onPress={() => {
            playTap();
            setMemorySheetOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Memory, ${memory.facts.length} facts saved`}
          style={({ pressed }) => [styles.memoryPill, pressed && styles.btnPressed]}
        >
          <BrainIcon size={15} color={colors.primaryDark} />
          <Text maxFontSizeMultiplier={1.3} style={styles.memoryPillText}>Memory ({memory.facts.length})</Text>
        </Pressable>
        {memory.messages.length > 0 ? (
          <Pressable
            onPress={() => void handleNewChat()}
            disabled={isSending}
            accessibilityRole="button"
            accessibilityLabel="Start a new chat"
            style={({ pressed }) => [styles.newChatBtn, pressed && styles.btnPressed]}
          >
            <PlusIcon size={18} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>

      {/* Spend cap / allowance banner */}
      {spendWarning ? (
        <View style={styles.warningBanner}>
          <View style={styles.warningTextCol}>
            <Text style={styles.warningText}>{spendWarning}</Text>
            {onOpenProfile && pro.offers.length > 0 && !/AI didn’t answer|catching a quick breath/.test(spendWarning) ? (
              <Pressable
                onPress={() => {
                  playTap();
                  setUpgradeOpen(true);
                }}
                hitSlop={6}
              >
                <Text style={styles.warningCta}>See Pro plans</Text>
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setSpendWarning(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Dismiss allowance notice"
          >
            <XIcon size={15} color={colors.primaryDark} />
          </Pressable>
        </View>
      ) : null}

      <UpgradeSheet visible={upgradeOpen} onClose={() => setUpgradeOpen(false)} onBought={() => setSpendWarning(null)} />

      {/* Chat Thread */}
      <ScrollView
        ref={scrollRef}
        style={styles.thread}
        contentContainerStyle={styles.threadContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {memoryLoaded && memory.previous?.length ? (
          <View style={styles.previous}>
            <Pressable
              onPress={() => {
                playTap();
                setShowPrevious((open) => !open);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: showPrevious }}
              style={styles.previousToggle}
            >
              <Text style={styles.previousToggleText}>{showPrevious ? 'Hide last chat' : 'See last chat'}</Text>
            </Pressable>
            {showPrevious ? (
              <>
                {memory.previous.map((message) => (
                  <Text key={message.id} style={styles.previousText}>
                    <Text style={styles.previousWho}>{message.role === 'user' ? 'You: ' : 'Kaki: '}</Text>
                    {message.content}
                  </Text>
                ))}
                <View style={styles.previousEnd} />
              </>
            ) : null}
          </View>
        ) : null}
        {!memoryLoaded ? (
          <View style={styles.loadingState}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : memory.messages.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyMascotHalo}>
              <MyKaki size={122} pose="wave" animated />
            </View>
            <Text style={styles.emptyTitle}>I’m Kaki, your coach</Text>
            <Text style={styles.emptySubtitle}>
              Tell me what you ate, ask me anything, or get me to fix a log. I can add, edit and remove meals.
            </Text>

            <View style={styles.promptGrid}>
              {quickPrompts(new Date().getHours()).map((prompt) => (
                <Pressable
                  key={prompt}
                  onPress={() => {
                    playTap();
                    void handleSend({ text: prompt });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={prompt}
                  style={({ pressed }) => [
                    styles.promptChip,
                    pressed && styles.promptChipPressed,
                  ]}
                >
                  <SparklesIcon size={14} color={colors.primary} />
                  <Text style={styles.promptChipText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          memory.messages.map((msg) => {
            const isUser = msg.role === 'user';
            if (isUser) {
              const msgPhotos = (msg as ExtendedCoachMessage).photoUris;
              const hasMsgPhotos = Boolean(msgPhotos && msgPhotos.length > 0);
              return (
                <View key={msg.id} style={styles.userRow}>
                  <View style={[styles.userBubble, hasMsgPhotos && styles.userBubbleWithPhotos]}>
                    {hasMsgPhotos && msgPhotos ? (
                      <View style={styles.userPhotosWrap}>
                        {msgPhotos.length === 1 ? (
                          <Image
                            source={{ uri: msgPhotos[0] }}
                            style={styles.userPhotoSingle}
                            resizeMode="cover"
                          />
                        ) : (
                          msgPhotos.map((uri, idx) => (
                            <Image
                              key={`${msg.id}-photo-${idx}`}
                              source={{ uri }}
                              style={styles.userPhotoThumb}
                              resizeMode="cover"
                            />
                          ))
                        )}
                      </View>
                    ) : null}
                    {msg.isVoice ? (
                      <View style={styles.voiceBadgeRow}>
                        <MicIcon size={12} color="#FDE6DC" strokeWidth={2} />
                        <Text style={styles.voiceBadgeText}>Voice</Text>
                      </View>
                    ) : null}
                    {msg.content ? (
                      <Text style={styles.userText}>{msg.content}</Text>
                    ) : null}
                  </View>
                </View>
              );
            }

            return (
              <View key={msg.id} style={styles.assistantGroup}>
                <View style={styles.assistantRow}>
                  <View style={styles.assistantAvatar}>
                    <MyKaki size={28} face />
                  </View>
                  <View style={styles.assistantCol}>
                    <View style={styles.assistantBubble}>
                      <Text style={styles.assistantText}>{msg.content}</Text>
                    </View>
                    {guess?.messageId === msg.id ? (
                      <Pressable
                        onPress={() => {
                          playTap();
                          setGuess(null);
                          void guess.save();
                        }}
                        style={({ pressed }) => [styles.guessBtn, pressed && styles.promptChipPressed]}
                        accessibilityRole="button"
                      >
                        <Text style={styles.undoText}>Save this guess</Text>
                      </Pressable>
                    ) : null}
                    {msg.toolActions && msg.toolActions.length > 0 ? (
                      <View style={styles.toolPillsWrap}>
                        {visibleActions(msg.toolActions).map((action, idx) => (
                          <View
                            key={`${msg.id}-tool-${idx}`}
                            style={[
                              styles.toolPill,
                              action.ok ? styles.toolPillOk : styles.toolPillMuted,
                            ]}
                          >
                            {action.ok ? (
                              <CheckIcon
                                size={12}
                                color={colors.protein}
                                strokeWidth={2.5}
                              />
                            ) : null}
                            <Text
                              style={[
                                styles.toolPillText,
                                action.ok
                                  ? styles.toolPillTextOk
                                  : styles.toolPillTextMuted,
                              ]}
                            >
                              {formatToolPillLabel(action)}
                            </Text>
                          </View>
                        ))}
                        {undo?.messageId === msg.id ? (
                          <Pressable
                            onPress={() => void handleUndo()}
                            disabled={undo.state === 'done'}
                            hitSlop={6}
                            style={({ pressed }) => [styles.undoBtn, pressed && styles.promptChipPressed]}
                            accessibilityRole="button"
                          >
                            <Text style={[styles.undoText, undo.state === 'done' && styles.undoTextDone]}>
                              {undo.state === 'done' ? 'Undone' : 'Undo'}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>
            );
          })
        )}

        {isSending ? (
          <View style={styles.assistantRow}>
            <View style={styles.assistantAvatar}>
              <MyKaki size={28} face pose="think" animated />
            </View>
            <View style={styles.thinkingBubble}>
              <ThinkingDots />
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Voice hint */}
      {voiceHint ? (
        <View style={styles.voiceHintRow}>
          <Text style={styles.voiceHintText}>{voiceHint}</Text>
          <Pressable onPress={() => setVoiceHint(null)} hitSlop={8}>
            <XIcon size={14} color={colors.inkMuted} />
          </Pressable>
        </View>
      ) : null}

      {/* Composer */}
      <View style={[styles.composerWrap, { paddingBottom: bottomBarPadding }]}>
        {isRecording ? (
          <View style={styles.listeningRow}>
            <Pressable
              onPress={() => {
                void handleCancelVoice();
              }}
              accessibilityRole="button"
              accessibilityLabel="Cancel voice recording"
              style={({ pressed }) => [
                styles.listeningCancelBtn,
                pressed && styles.btnPressed,
              ]}
            >
              <XIcon size={15} color={colors.inkSecondary} strokeWidth={2.2} />
              <Text style={styles.listeningCancelText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                void handleToggleVoice();
              }}
              accessibilityRole="button"
              accessibilityLabel="Stop recording and send voice note"
              style={({ pressed }) => [
                styles.listeningBar,
                styles.listeningBarFlex,
                pressed && { opacity: 0.92 },
              ]}
            >
              <Animated.View
                style={[
                  styles.listeningPulseDot,
                  {
                    opacity: pulseAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.45, 1],
                    }),
                    transform: [
                      {
                        scale: pulseAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.9, 1.25],
                        }),
                      },
                    ],
                  },
                ]}
              />
              <Text style={styles.listeningText} numberOfLines={1}>
                Tap to send
              </Text>
              <Text style={[styles.listeningTimer, tabularNums]}>
                {formatTimer(recordSeconds)}
              </Text>
              <View style={styles.listeningSendIcon}>
                <SendIcon size={15} color={colors.primary} strokeWidth={2.2} />
              </View>
            </Pressable>
          </View>
        ) : (
          <View style={styles.composerInner}>
            {stagedPhotos.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.stagedPhotosWrap}
                keyboardShouldPersistTaps="handled"
              >
                {stagedPhotos.map((photo, idx) => (
                  <View key={photo.id} style={styles.stagedPhotoCard}>
                    <Image
                      source={{ uri: photo.uri }}
                      style={styles.stagedPhotoImg}
                      resizeMode="cover"
                    />
                    <Pressable
                      onPress={() => handleRemoveStagedPhoto(photo.id)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove attached photo ${idx + 1}`}
                      style={({ pressed }) => [
                        styles.stagedPhotoRemoveBtn,
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <XIcon size={11} color="#FFFFFF" strokeWidth={2.8} />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            <View style={styles.composerBar}>
              <Pressable
                onPress={handlePressAttachPhoto}
                disabled={isSending}
                accessibilityRole="button"
                accessibilityLabel="Attach meal photo"
                style={({ pressed }) => [
                  styles.photoBtn,
                  stagedPhotos.length >= MAX_COACH_PHOTOS && styles.photoBtnFull,
                  isSending && { opacity: 0.5 },
                  pressed && styles.btnPressed,
                ]}
              >
                <CameraIcon
                  size={19}
                  color={stagedPhotos.length > 0 ? colors.primaryDark : colors.inkSecondary}
                  strokeWidth={2}
                />
                {stagedPhotos.length > 0 ? (
                  <View style={styles.photoBtnBadge}>
                    <Text style={styles.photoBtnBadgeText}>{stagedPhotos.length}</Text>
                  </View>
                ) : null}
              </Pressable>

              <Pressable
                onPress={() => {
                  void handleToggleVoice();
                }}
                disabled={isSending}
                accessibilityRole="button"
                accessibilityLabel="Record a voice note for Kaki"
                style={({ pressed }) => [
                  styles.micBtn,
                  isSending && { opacity: 0.5 },
                  pressed && styles.btnPressed,
                ]}
              >
                <MicIcon size={19} color={colors.primaryDark} strokeWidth={2} />
              </Pressable>

              <TextInput
                value={inputText}
                onChangeText={setInputText}
                placeholder={
                  stagedPhotos.length > 0
                    ? 'Add a note (optional)...'
                    : 'Tell Kaki anything...'
                }
                placeholderTextColor={colors.inkMuted}
                multiline
                maxLength={1000}
                style={styles.textInput}
                returnKeyType="send"
                blurOnSubmit
                onSubmitEditing={() => {
                  if (canSend) {
                    void handleSend({ text: inputText, photos: stagedPhotos });
                  }
                }}
              />

              <Pressable
                onPress={() => {
                  void handleSend({ text: inputText, photos: stagedPhotos });
                }}
                disabled={!canSend}
                accessibilityRole="button"
                accessibilityLabel="Send message to Kaki"
                style={({ pressed }) => [
                  styles.sendBtn,
                  !canSend && styles.sendBtnDisabled,
                  pressed && canSend && styles.sendBtnPressed,
                ]}
              >
                <SendIcon size={17} color="#FFFFFF" strokeWidth={2.2} />
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Memory Sheet */}
      <MemorySheetModal
        visible={memorySheetOpen}
        facts={memory.facts}
        hasMessages={memory.messages.length > 0 || Boolean(memory.previous?.length)}
        cloudUsageSummary={cloudUsageSummary}
        onClose={() => setMemorySheetOpen(false)}
        onAddFact={handleAddMemoryFact}
        onDeleteFact={handleDeleteMemoryFact}
        onClearHistory={handleClearHistory}
      />
    </KeyboardAvoidingView>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  newChatBtn: { width: 40, height: 40, borderRadius: 20, marginLeft: spacing.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  previous: { gap: spacing.sm },
  previousToggle: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  previousToggleText: { fontSize: 14, fontWeight: '600', color: colors.primaryDark },
  previousText: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  previousWho: { fontWeight: '700' },
  previousEnd: { height: 1, marginVertical: spacing.sm, backgroundColor: colors.border },
  undoBtn: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12 },
  guessBtn: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    marginTop: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  undoText: { fontSize: 14, fontWeight: '700', color: colors.primaryDark },
  undoTextDone: { color: colors.inkMuted },
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    flex: 1,
  },
  mascotWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  headerTitleCol: {
    gap: 2,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.ink,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
  },
  statusPillThinking: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  statusPillListening: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.protein,
  },
  statusDotThinking: {
    backgroundColor: colors.primary,
  },
  statusDotListening: {
    backgroundColor: '#FFFFFF',
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.protein,
  },
  statusTextThinking: {
    color: colors.primaryDark,
  },
  statusTextListening: {
    color: '#FFFFFF',
  },
  memoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  memoryPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  warningTextCol: {
    flex: 1,
    gap: 2,
  },
  warningText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: colors.primaryDark,
  },
  warningCta: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primary,
  },
  thread: {
    flex: 1,
  },
  threadContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.md,
    flexGrow: 1,
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.sm,
  },
  emptyMascotHalo: {
    width: 136,
    height: 136,
    borderRadius: 68,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 22,
    textAlign: 'center',
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
    marginBottom: spacing.xs,
  },
  emptySubtitle: {
    fontSize: 14.5,
    lineHeight: 21,
    textAlign: 'center',
    color: colors.inkSecondary,
    maxWidth: 310,
    marginBottom: spacing.xl,
  },
  promptGrid: {
    width: '100%',
    gap: spacing.sm,
  },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  promptChipPressed: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.primaryBorder,
    transform: [{ scale: 0.99 }],
  },
  promptChipText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.1,
  },
  userRow: {
    alignItems: 'flex-end',
  },
  userBubble: {
    maxWidth: '82%',
    backgroundColor: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.lg,
    borderBottomRightRadius: 6,
    gap: 3,
  },
  userBubbleWithPhotos: {
    padding: 8,
    gap: 6,
  },
  userPhotosWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  userPhotoSingle: {
    width: 196,
    height: 142,
    borderRadius: radii.md,
    backgroundColor: '#2A2825',
  },
  userPhotoThumb: {
    width: 78,
    height: 78,
    borderRadius: radii.sm,
    backgroundColor: '#2A2825',
  },
  voiceBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    opacity: 0.85,
  },
  voiceBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#FDE6DC',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  userText: {
    fontSize: 15,
    lineHeight: 21,
    color: '#FFFFFF',
  },
  assistantGroup: {
    alignItems: 'flex-start',
  },
  assistantRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    maxWidth: '92%',
  },
  assistantAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    overflow: 'hidden',
  },
  assistantCol: {
    flexShrink: 1,
    gap: 6,
  },
  assistantBubble: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: radii.lg,
    borderBottomLeftRadius: 6,
    ...shadows.soft,
  },
  assistantText: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink,
  },
  toolPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  toolPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  toolPillOk: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  toolPillMuted: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderStrong,
  },
  toolPillText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  toolPillTextOk: {
    color: colors.protein,
  },
  toolPillTextMuted: {
    color: colors.inkSecondary,
  },
  thinkingBubble: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radii.lg,
    borderBottomLeftRadius: 6,
    ...shadows.soft,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  thinkingDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: colors.primary,
  },
  voiceHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  voiceHintText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSecondary,
  },
  composerWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    backgroundColor: colors.background,
  },
  composerInner: {
    gap: spacing.xs + 2,
  },
  stagedPhotosWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 4,
    paddingTop: 2,
  },
  stagedPhotoCard: {
    width: 56,
    height: 56,
    borderRadius: radii.md,
    position: 'relative',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  stagedPhotoImg: {
    width: '100%',
    height: '100%',
    borderRadius: radii.md - 1,
  },
  stagedPhotoRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.ink,
    borderWidth: 1.5,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs + 2,
    backgroundColor: colors.surface,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 6,
    ...shadows.card,
  },
  photoBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  photoBtnFull: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  photoBtnBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  photoBtnBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.inkInverse,
    ...tabularNums,
  },
  micBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
    maxHeight: 108,
    minHeight: 38,
    paddingHorizontal: spacing.xs + 2,
    paddingTop: Platform.OS === 'ios' ? 9 : 7,
    paddingBottom: Platform.OS === 'ios' ? 9 : 7,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.button,
  },
  sendBtnDisabled: {
    backgroundColor: colors.borderStrong,
    shadowOpacity: 0,
    elevation: 0,
  },
  sendBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.94 }],
  },
  listeningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  listeningCancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    borderRadius: radii.xxl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  listeningCancelText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  listeningBarFlex: {
    flex: 1,
  },
  listeningBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.xxl,
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    ...shadows.button,
  },
  listeningPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
  },
  listeningText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  listeningTimer: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFF1EB',
  },
  listeningSendIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.97 }],
  },

  /* Memory Sheet */
  sheetRoot: {
    flex: 1,
    backgroundColor: colors.background,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sheetHeaderText: {
    flex: 1,
    gap: 3,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  sheetSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    flex: 1,
  },
  sheetContent: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  allowanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  allowanceCardText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  addFactCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm + 2,
    ...shadows.soft,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.inkMuted,
  },
  categoryRow: {
    gap: 6,
    paddingVertical: 2,
  },
  categoryChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  addFactInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  addFactInput: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14.5,
    color: colors.ink,
  },
  addFactBtn: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.button,
  },
  addFactBtnDisabled: {
    backgroundColor: colors.borderStrong,
    shadowOpacity: 0,
    elevation: 0,
  },
  factsSection: {
    gap: spacing.sm,
  },
  emptyFactsCard: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyFactsTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    marginTop: 4,
  },
  emptyFactsText: {
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.inkSecondary,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.soft,
  },
  factBody: {
    flex: 1,
    gap: 6,
  },
  factBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  factBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  factContent: {
    fontSize: 14.5,
    lineHeight: 20,
    color: colors.ink,
  },
  factDeleteBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearHistoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: 13,
    borderRadius: radii.lg,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginTop: spacing.xs,
  },
  clearHistoryBtnDisabled: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.border,
  },
  clearHistoryText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.danger,
  },
});
