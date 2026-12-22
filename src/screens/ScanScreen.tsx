import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AiEngineError, analyzeMealStream, type AnalyzerConfig } from '../ai/analyzer';
import { swapIdentity } from '../ai/visionScan';
import {
  CheckIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from '../components/AppIcons';
import { AccuracyInfo } from '../components/AccuracyInfo';
import { CaptureView } from '../components/CaptureView';
import { MealReview } from '../components/MealReview';
import { useApp, round1 } from '../context/AppContext';
import { getSgtClock } from '../db/repository';
import { lookupBarcode } from '../services/barcode';
import { commonShare, rescaleWhole, shareOf, wholeOf, withShare } from '../services/sharing';
import { DEFAULT_CONVEX_SITE_URL } from '../services/cloudSession';
import { playTap } from '../services/feedback';
import { lookupChainMenu, searchSgFoodDb } from '../services/foodSearch';
import {
  colors,
  radii,
  shadows,
  sourceBadgeMeta,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type {
  MealDraft,
  MealItem,
  MealLog,
  MealType,
  SgFoodItem,
  StreamEvent,
} from '../types';
import type { ScanInitialMode } from './TodayScreen';

export interface ScanScreenProps {
  visible: boolean;
  initialMode: ScanInitialMode;
  onClose: () => void;
  onSaved?: (meal: MealLog) => void;
}

const PRESET_MEALS = [
  'Roasted chicken rice + kopi o kosong',
  'Cai fan 1 meat 2 veg',
  'McSpicy meal medium',
  'Ya Kun kaya toast set',
];

const CHAIN_FILTERS = [
  'All',
  "McDonald's",
  'Ya Kun',
  'KFC',
  'Subway',
  "Stuff'd",
  'Toast Box',
  'LiHO',
  'Gong Cha',
  'Starbucks',
];

const QUICK_COST_CHIPS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '$4', value: '4.00' },
  { label: '$5', value: '5.00' },
  { label: '$6.50', value: '6.50' },
  { label: '$8', value: '8.00' },
  { label: '$12', value: '12.00' },
];
const SEARCH_DEBOUNCE_MS = 140;
const MAX_SNAP_PHOTOS = 4;
const MAX_DETECTED_DISH_PILLS = 8;

function parsePositiveCost(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[^\d.,]/g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(parsed * 100) / 100;
}

type ExtendedAnalyzeMealInput = Parameters<typeof analyzeMealStream>[0] & {
  imageUris?: string[];
};

type ExtendedMealLog = MealLog & {
  photoUris?: string[];
};

interface AnalysisRequestInput {
  text?: string;
  imageUri?: string;
  imageUris?: string[];
  barcode?: string;
  notes?: string;
}

const RAW_ERROR_PATTERN =
  /(openrouter|gemini|deepseek|stream|sse|network|fetch|http|status\s+\d+|5\d\d|4\d\d|timeout|timed out|abort|json|parse|token|syntax|typeerror|referenceerror|stack|exception|proxy|rate limit|quota|overload|busy|unexpected|failed to)/i;

function formatFriendlyScanError(raw: string): { title: string; message: string; isRetryable: boolean } {
  const cleaned = raw.trim();
  const isValidation =
    cleaned.startsWith('Enter a valid') ||
    cleaned.startsWith('Type a meal description') ||
    cleaned.includes('was not found in Open Food Facts');

  if (isValidation) {
    return {
      title: 'Heads up',
      message: cleaned,
      isRetryable: false,
    };
  }

  if (!cleaned || RAW_ERROR_PATTERN.test(cleaned) || cleaned.length > 140) {
    return {
      title: "Couldn't finish scanning",
      message: 'That took too long. Try again, or search for the dish instead.',
      isRetryable: true,
    };
  }

  return {
    title: "Couldn't finish scanning",
    message: cleaned,
    isRetryable: true,
  };
}

function toDisplayDishName(raw: string): string | null {
  let cleaned = raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/["'`“”‘’]/g, '')
    .replace(/\b(hpb|chain|off|sg)_[a-z0-9_-]+/gi, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return null;
  if (/^(search|lookup|get|log|tool|unknown|item|food|meal)$/i.test(cleaned)) return null;

  // Keep concise dish labels
  if (cleaned.length > 32) {
    cleaned = cleaned.slice(0, 31).trimEnd() + '…';
  }

  return cleaned
    .split(' ')
    .map((word) => {
      if (!word) return word;
      if (word.length <= 2 && word === word.toUpperCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function extractCleanDishName(args?: Record<string, unknown>): string | null {
  if (!args || typeof args !== 'object') return null;
  const candidate = args.query;
  if (typeof candidate !== 'string') return null;
  return toDisplayDishName(candidate);
}

interface HawkerModifier {
  id: string;
  chipLabel: string;
  itemName: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

const SG_HAWKER_MODIFIERS: readonly HawkerModifier[] = [
  {
    id: 'sg-mod-less-rice',
    chipLabel: 'Less rice',
    itemName: 'Less rice',
    calories: -120,
    proteinG: -2,
    carbsG: -28,
    fatG: 0,
  },
  {
    id: 'sg-mod-no-skin',
    chipLabel: 'No skin',
    itemName: 'No skin',
    calories: -90,
    proteinG: -4,
    carbsG: 0,
    fatG: -8,
  },
  {
    id: 'sg-mod-extra-gravy',
    chipLabel: 'Extra gravy',
    itemName: 'Extra gravy / oil',
    calories: 110,
    proteinG: 0,
    carbsG: 5,
    fatG: 10,
  },
  {
    id: 'sg-mod-less-oil',
    chipLabel: 'Less oil',
    itemName: 'Less oil',
    calories: -70,
    proteinG: 0,
    carbsG: 0,
    fatG: -8,
  },
  {
    id: 'sg-mod-siu-dai',
    chipLabel: 'Siu dai',
    itemName: 'Siu dai',
    calories: -35,
    proteinG: 0,
    carbsG: -9,
    fatG: 0,
  },
];

/** Which quick tweaks make sense for the foods on this plate. */
const TWEAK_APPLIES: Record<string, RegExp> = {
  'sg-mod-less-rice': /rice|nasi|biryani|briyani/i,
  'sg-mod-no-skin': /chicken|duck|ayam|goose/i,
  'sg-mod-extra-gravy': /rice|noodle|mee|nasi|curry|hor fun|prata/i,
  'sg-mod-less-oil': /fried|stir|kway teow|mee|noodle|carrot cake|prata/i,
  'sg-mod-siu-dai': /kopi|teh|coffee|tea|milo|bandung|yuan ?yang/i,
};

function tweaksFor(items: MealItem[]): Array<{ id: string; label: string; active: boolean }> {
  const names = items.filter((item) => !isHawkerModifierItem(item)).map((item) => item.name).join(' ');
  const alreadyUnsweetened = /kosong|unsweetened|zero|siu dai|no sugar/i.test(names);
  return SG_HAWKER_MODIFIERS.filter(
    (mod) => TWEAK_APPLIES[mod.id]?.test(names) && !(mod.id === 'sg-mod-siu-dai' && alreadyUnsweetened),
  ).map((mod) => ({
    id: mod.id,
    label: mod.chipLabel,
    active: items.some((item) => item.matchedFoodId === mod.id),
  }));
}

function isHawkerModifierItem(item: MealItem): boolean {
  return Boolean(item.matchedFoodId && item.matchedFoodId.startsWith('sg-mod-'));
}

function modifierToMealItem(mod: HawkerModifier): MealItem {
  return {
    id: `${mod.id}-${Date.now()}`,
    name: mod.itemName,
    matchedFoodId: mod.id,
    portionLabel: 'SG hawker modifier',
    portionMultiplier: 1,
    grams: 0,
    calories: mod.calories,
    proteinG: mod.proteinG,
    carbsG: mod.carbsG,
    fatG: mod.fatG,
    source: 'user_custom',
    sourceLabel: 'Modifier',
    confidence: 0.9,
    uncertaintyPct: 10,
  };
}

function parseMacroInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function inferDefaultMealType(): MealType {
  const { hour } = getSgtClock();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

function sgFoodToDraftItem(food: SgFoodItem): MealItem {
  const uncertaintyPct =
    food.source === 'sg_chain' || food.source === 'open_food_facts'
      ? 5
      : food.source === 'hpb_sg_foodid'
        ? 6
        : food.source === 'recipe_estimate'
          ? 30
          : 10;
  const sourceLabel = food.chainName
    ? `${food.chainName} SG`
    : sourceBadgeMeta[food.source]?.label ?? 'SG Food';
  return {
    id: `${food.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: food.name,
    matchedFoodId: food.id,
    portionLabel: food.servingDesc || '1 serving',
    portionMultiplier: 1,
    grams: Math.round(food.servingGrams || 0),
    calories: Math.round(food.calories || 0),
    proteinG: round1(food.proteinG || 0),
    carbsG: round1(food.carbsG || 0),
    fatG: round1(food.fatG || 0),
    fiberG: food.fiberG,
    sodiumMg: food.sodiumMg,
    source: food.source,
    sourceLabel,
    confidence: Math.max(0.5, Math.min(0.98, 1 - uncertaintyPct / 100)),
    uncertaintyPct,
  };
}

function recalcDraft(draft: MealDraft): MealDraft {
  const totalCalories = Math.max(0, Math.round(draft.items.reduce((s, i) => s + i.calories, 0)));
  const totalProteinG = Math.max(0, round1(draft.items.reduce((s, i) => s + i.proteinG, 0)));
  const totalCarbsG = Math.max(0, round1(draft.items.reduce((s, i) => s + i.carbsG, 0)));
  const totalFatG = Math.max(0, round1(draft.items.reduce((s, i) => s + i.fatG, 0)));
  const nonModItems = draft.items.filter((i) => !isHawkerModifierItem(i));
  const weightItems = nonModItems.length > 0 ? nonModItems : draft.items;
  const weightSum = weightItems.reduce((s, i) => s + Math.max(1, i.calories), 0);
  const uncertaintyPct =
    weightSum > 0
      ? Math.round(
          weightItems.reduce((s, i) => s + i.uncertaintyPct * Math.max(1, i.calories), 0) /
            weightSum,
        )
      : draft.uncertaintyPct;
  return {
    ...draft,
    totalCalories,
    totalProteinG,
    totalCarbsG,
    totalFatG,
    uncertaintyPct,
  };
}

function rescaleFromBase(base: MealItem, nextMult: number, nextGrams?: number): MealItem {
  const baseMult = base.portionMultiplier > 0 ? base.portionMultiplier : 1;
  const factor =
    nextGrams !== undefined && base.grams > 0 ? nextGrams / base.grams : nextMult / baseMult;
  const clampedMult = Math.max(0.05, Math.round(baseMult * factor * 100) / 100);
  return {
    ...rescaleWhole(base, factor),
    portionMultiplier: clampedMult,
    // The original label ("2 eggs") no longer describes a resized portion.
    portionLabel: Math.abs(factor - 1) < 0.02 ? base.portionLabel : 'Adjusted portion',
    grams: nextGrams !== undefined ? nextGrams : Math.round(base.grams * factor),
    calories: Math.max(0, Math.round(base.calories * factor)),
    proteinG: Math.max(0, round1(base.proteinG * factor)),
    carbsG: Math.max(0, round1(base.carbsG * factor)),
    fatG: Math.max(0, round1(base.fatG * factor)),
    fiberG: base.fiberG !== undefined ? Math.max(0, round1(base.fiberG * factor)) : undefined,
    sodiumMg:
      base.sodiumMg !== undefined ? Math.max(0, Math.round(base.sodiumMg * factor)) : undefined,
  };
}

/** Photo scanning was asked for before the free trial was started. */
class NeedsTrialError extends Error {}

export function ScanScreen({ visible, initialMode, onClose, onSaved }: ScanScreenProps) {
  const {
    providerConfig,
    toolDeps,
    selectedDateKey,
    expenseTrackingEnabled,
    saveMeal,
    recordProScanUsed,
    refreshCloudUsage,
    ensureAndSyncCloudSession,
    subscriptionPlan,
    saveSubscriptionPlan,
    frequentMeals,
  } = useApp();

  const [mode, setMode] = useState<ScanInitialMode>(initialMode);
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [mealText, setMealText] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [manualBarcode, setManualBarcode] = useState(false);
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [needsTrial, setNeedsTrial] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [chainFilter, setChainFilter] = useState('All');

  // Inline custom food form inside SG DB tab
  const [showCustomFoodForm, setShowCustomFoodForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCalories, setCustomCalories] = useState('');
  const [customProtein, setCustomProtein] = useState('');
  const [customCarbs, setCustomCarbs] = useState('');
  const [customFat, setCustomFat] = useState('');
  const [customGrams, setCustomGrams] = useState('');
  const [customFormError, setCustomFormError] = useState<string | null>(null);

  const [costInput, setCostInput] = useState('');
  const itemBaseRef = useRef<Record<string, MealItem>>({});
  const lastAnalysisInputRef = useRef<AnalysisRequestInput | null>(null);
  /** Bumped to discard results of a scan the person has moved on from. */
  const runIdRef = useRef(0);

  // Clean progress state (zero raw developer logs shown to users)
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detectedDishNames, setDetectedDishNames] = useState<string[]>([]);
  const [finalDraft, setFinalDraft] = useState<MealDraft | null>(null);
  const [analysisError, setAnalysisError] = useState<{
    title: string;
    message: string;
    isRetryable: boolean;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [scanThumbHeight, setScanThumbHeight] = useState(140);

  // Adding extra item from search while keeping review open
  const [addingToReview, setAddingToReview] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const sweepAnim = useRef(new Animated.Value(0)).current;

  const setFriendlyError = useCallback((raw: string) => {
    setAnalysisError(formatFriendlyScanError(raw));
  }, []);

  const registerDetectedDish = useCallback((rawDish: string | null) => {
    if (!rawDish) return;
    setDetectedDishNames((prev) => {
      if (prev.length >= MAX_DETECTED_DISH_PILLS) return prev;
      const key = rawDish.toLowerCase();
      if (prev.some((existing) => existing.toLowerCase() === key)) return prev;
      return [...prev, rawDish];
    });
  }, []);

  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setManualBarcode(false);
      setAddingPhoto(false);
      setNeedsTrial(false);
      setInfoOpen(false);
      setAnalysisError(null);
      setAddingToReview(false);
    } else {
      // Reset ephemeral draft on dismiss
      runIdRef.current += 1;
      setIsAnalyzing(false);
      setDetectedDishNames([]);
      setFinalDraft(null);
      setPhotoUris([]);
      setMealText('');
      setBarcodeInput('');
      setAnalysisError(null);
      setAddingToReview(false);
      setShowCustomFoodForm(false);
      setCustomName('');
      setCustomCalories('');
      setCustomProtein('');
      setCustomCarbs('');
      setCustomFat('');
      setCustomGrams('');
      setCustomFormError(null);
      setCostInput('');
      itemBaseRef.current = {};
      lastAnalysisInputRef.current = null;
      progressAnim.setValue(0);
    }
  }, [visible, initialMode, progressAnim]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const active = isAnalyzing || barcodeBusy;
    if (!active) {
      pulseAnim.setValue(1);
      sweepAnim.setValue(0);
      return;
    }
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.45, duration: 600, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    const sweepLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweepAnim, { toValue: 1, duration: 1550, useNativeDriver: true }),
        Animated.timing(sweepAnim, { toValue: 0, duration: 1550, useNativeDriver: true }),
      ]),
    );
    pulseLoop.start();
    sweepLoop.start();
    return () => {
      pulseLoop.stop();
      sweepLoop.stop();
    };
  }, [isAnalyzing, barcodeBusy, pulseAnim, sweepAnim]);

  // Eases toward the end over a typical scan; the result itself completes it.
  useEffect(() => {
    if (!isAnalyzing && !barcodeBusy) return;
    progressAnim.setValue(0.04);
    const animation = Animated.timing(progressAnim, {
      toValue: 0.94,
      duration: 5200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [isAnalyzing, barcodeBusy, progressAnim]);

  const searchResults = useMemo(() => {
    const q = debouncedSearchQuery.trim();
    if (chainFilter !== 'All') {
      return lookupChainMenu(chainFilter, q).slice(0, 25);
    }
    if (!q) {
      return searchSgFoodDb('chicken rice', 12);
    }
    return searchSgFoodDb(q, 25);
  }, [debouncedSearchQuery, chainFilter]);

  /** Photos need the cloud model, so make sure there is a session before scanning. */
  const resolveConfig = useCallback(
    async (hasPhotos: boolean, trialAccepted: boolean): Promise<AnalyzerConfig> => {
      if (!hasPhotos || providerConfig.mode !== 'local_heuristic') return providerConfig;
      if (!trialAccepted && (subscriptionPlan === 'none' || subscriptionPlan === 'byok_dev')) {
        throw new NeedsTrialError();
      }
      const token = await ensureAndSyncCloudSession();
      if (!token) throw new Error('You seem to be offline. Type what you ate for now, or try the photo again later.');
      return {
        mode: 'openrouter_paid',
        proxyUrl: `${DEFAULT_CONVEX_SITE_URL}/ai/analyze`,
        authToken: token,
        fastVisionMode: true,
      };
    },
    [ensureAndSyncCloudSession, providerConfig, subscriptionPlan],
  );

  const runAnalysis = useCallback(
    async (
      input: AnalysisRequestInput,
      {
        appendTo,
        trialAccepted = false,
        fallback,
        share = 1,
      }: {
        appendTo?: MealDraft;
        trialAccepted?: boolean;
        /** Put back on screen if the scan fails, so a correction never loses a meal. */
        fallback?: MealDraft;
        /** The split already chosen for this meal. */
        share?: number;
      } = {},
    ) => {
      const runId = (runIdRef.current += 1);
      const isCurrent = () => runIdRef.current === runId;
      if (!appendTo) {
        lastAnalysisInputRef.current = input;
        setFinalDraft(null);
        setCostInput('');
        itemBaseRef.current = {};
      }
      setIsAnalyzing(true);
      setAddingPhoto(false);
      setNeedsTrial(false);
      setAnalysisError(null);
      setDetectedDishNames([]);

      const uris = (input.imageUris ?? (input.imageUri ? [input.imageUri] : [])).slice(0, MAX_SNAP_PHOTOS);
      try {
        const config = await resolveConfig(uris.length > 0, trialAccepted);
        const payload: ExtendedAnalyzeMealInput = {
          text: input.text,
          barcode: input.barcode,
          notes: input.notes,
          mealType: inferDefaultMealType(),
          ...(uris.length > 0 ? { imageUri: uris[0], imageUris: uris } : {}),
        };
        const draft = await analyzeMealStream(
          payload,
          { requestTimeoutMs: 30_000, ...config },
          toolDeps,
          (event: StreamEvent) => {
            if (!isCurrent()) return;
            if (event.type === 'status' && event.detectedItem?.trim()) {
              registerDetectedDish(toDisplayDishName(event.detectedItem));
            } else if (event.type === 'tool_call') {
              registerDetectedDish(extractCleanDishName(event.args));
            } else if (event.type === 'partial_meal') {
              for (const item of event.draft.items ?? []) registerDetectedDish(toDisplayDishName(item.name));
            }
          },
        );
        if (!isCurrent()) return;
        setFinalDraft(
          recalcDraft(
            appendTo
              ? {
                  ...appendTo,
                  items: [
                    ...appendTo.items,
                    ...draft.items.map((item) => withShare({ ...item, id: `${item.id}_${runId}` }, share)),
                  ],
                }
              : { ...draft, items: draft.items.map((item) => withShare(item, share)) },
          ),
        );
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        if (config.mode === 'openrouter_paid') {
          void recordProScanUsed();
          void refreshCloudUsage();
        }
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof NeedsTrialError) {
          setNeedsTrial(true);
          return;
        }
        if (fallback) setFinalDraft(fallback);
        if (err instanceof AiEngineError && err.code?.startsWith('plan_')) {
          setAnalysisError({ title: 'Your AI plan needs a look', message: err.message, isRetryable: true });
          return;
        }
        const quota = err instanceof AiEngineError && err.quotaExceeded;
        setFriendlyError(
          !quota
            ? err instanceof Error
              ? err.message
              : ''
            : /trial|spend|cap|expired/i.test(err.message + (err.code ?? ''))
              ? 'Your free photo scans have ended. Searching and logging by hand still work, no limits.'
              : 'You’re scanning faster than Kaki can count! Give it a minute, then try again.',
        );
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        if (isCurrent()) setIsAnalyzing(false);
      }
    },
    [recordProScanUsed, refreshCloudUsage, registerDetectedDish, resolveConfig, setFriendlyError, toolDeps],
  );

  /** A new photo either starts a meal or adds a dish to the one under review. */
  const scanPhotos = useCallback(
    (uris: string[]) => {
      if (uris.length === 0) return;
      if (finalDraft) {
        setPhotoUris((prev) => [...prev, ...uris].slice(0, MAX_SNAP_PHOTOS));
        lastAnalysisInputRef.current = {
          ...lastAnalysisInputRef.current,
          imageUris: [...photoUris, ...uris].slice(0, MAX_SNAP_PHOTOS),
        };
        void runAnalysis(
          { imageUris: uris },
          { appendTo: finalDraft, share: commonShare(finalDraft.items.filter((item) => !isHawkerModifierItem(item))) ?? 1 },
        );
      } else {
        setPhotoUris(uris);
        void runAnalysis({ imageUris: uris });
      }
    },
    [finalDraft, photoUris, runAnalysis],
  );

  const handleStartTrial = async () => {
    const last = lastAnalysisInputRef.current;
    if (!last) return;
    await saveSubscriptionPlan('trial');
    await runAnalysis(last, { trialAccepted: true });
  };

  /** From the accuracy sheet: start this meal again a more reliable way. */
  const switchMethod = (next: 'barcode' | 'search') => {
    setInfoOpen(false);
    runIdRef.current += 1;
    if (next === 'search' && finalDraft) setSearchQuery(finalDraft.items[0]?.name ?? '');
    setFinalDraft(null);
    setAddingPhoto(false);
    setAddingToReview(false);
    setAnalysisError(null);
    setPhotoUris([]);
    setManualBarcode(false);
    setMode(next);
  };

  const handleCorrect = (words: string) => {
    const last = lastAnalysisInputRef.current;
    if (!last) return;
    // Send what is on screen so only the corrected part moves.
    const current = (finalDraft?.items ?? [])
      .filter((item) => !isHawkerModifierItem(item))
      .map((item) => `${item.name} ${Math.round(wholeOf(item).grams)}g`)
      .join('; ');
    void runAnalysis(
      {
      ...last,
      text: [last.text, words].filter(Boolean).join('. '),
      notes: current
        ? `This is a correction to an earlier estimate: ${current}. Change only what the user mentions. Keep every other item with the same name and grams.`
        : undefined,
      },
      {
        fallback: finalDraft ?? undefined,
        share: commonShare((finalDraft?.items ?? []).filter((item) => !isHawkerModifierItem(item))) ?? 1,
      },
    );
  };

  const handleSwap = async (itemId: string, name: string) => {
    const current = finalDraft?.items.find((item) => item.id === itemId);
    if (!current) return;
    const share = shareOf(current);
    const whole = await swapIdentity(withShare(current, 1), name, toolDeps);
    if (!whole) return;
    const swapped = withShare(whole, share);
    void Haptics.selectionAsync().catch(() => {});
    delete itemBaseRef.current[itemId];
    setFinalDraft((prev) =>
      prev
        ? recalcDraft({
            ...prev,
            title: prev.title === current.name ? name : prev.title,
            items: prev.items.map((item) => (item.id === itemId ? swapped : item)),
          })
        : null,
    );
  };

  const handleShares = (shares: Record<string, number>) => {
    void Haptics.selectionAsync().catch(() => {});
    itemBaseRef.current = {};
    setFinalDraft((prev) => {
      if (!prev) return null;
      // Tweaks like "less rice" follow the overall split.
      const overall = commonShare(
        prev.items.filter((item) => item.id in shares).map((item) => withShare(item, shares[item.id])),
      );
      return recalcDraft({
        ...prev,
        items: prev.items.map((item) => withShare(item, shares[item.id] ?? overall ?? shareOf(item))),
      });
    });
  };

  const handleRemoveItem = (itemId: string) => {
    void Haptics.selectionAsync().catch(() => {});
    delete itemBaseRef.current[itemId];
    setFinalDraft((prev) =>
      prev ? recalcDraft({ ...prev, items: prev.items.filter((item) => item.id !== itemId) }) : null,
    );
  };

  const handlePickGallery = async () => {
    try {
      // The system picker only shares what is chosen, so no permission prompt is needed.
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: true,
        selectionLimit: Math.max(1, MAX_SNAP_PHOTOS - photoUris.length),
      });
      if (!res.canceled) scanPhotos(res.assets.map((asset) => asset.uri).filter(Boolean));
    } catch {
      Alert.alert('Could not open your photos', 'Please try again.');
    }
  };

  const handleBarcodeLookup = async (rawCode: string) => {
    const code = rawCode.replace(/[\s-]/g, '');
    if (!/^\d{8,14}$/.test(code)) {
      setFriendlyError('Enter a valid 8–14 digit barcode (e.g. 8888021200010).');
      return;
    }
    lastAnalysisInputRef.current = null;
    setBarcodeBusy(true);
    setAnalysisError(null);
    setDetectedDishNames([]);
    try {
      const item = await lookupBarcode(code);
      if (!item) {
        setFriendlyError(`Barcode ${code} was not found in Open Food Facts. Try SG Search instead.`);
        return;
      }
      const mealItem = sgFoodToDraftItem(item);
      const draft: MealDraft = recalcDraft({
        title: item.name,
        mealType: inferDefaultMealType(),
        items: [mealItem],
        totalCalories: mealItem.calories,
        totalProteinG: mealItem.proteinG,
        totalCarbsG: mealItem.carbsG,
        totalFatG: mealItem.fatG,
        uncertaintyPct: mealItem.uncertaintyPct,
        reasoning: 'From the product label, via Open Food Facts.',
        aiProvider: 'local_heuristic',
        aiModel: 'open-food-facts-v2',
      });
      itemBaseRef.current = {};
      setFinalDraft(draft);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      setFriendlyError('That took too long. Try again, or search for the dish instead.');
    } finally {
      setBarcodeBusy(false);
    }
  };

  const handleAddFoodItemFromSearch = (food: SgFoodItem) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const newItem = sgFoodToDraftItem(food);
    if (finalDraft) {
      const next = recalcDraft({
        ...finalDraft,
        items: [...finalDraft.items, newItem],
      });
      setFinalDraft(next);
      setAddingToReview(false);
    } else {
      itemBaseRef.current = {};
      lastAnalysisInputRef.current = null;
      setFinalDraft(
        recalcDraft({
          title: food.name,
          mealType: inferDefaultMealType(),
          items: [newItem],
          totalCalories: newItem.calories,
          totalProteinG: newItem.proteinG,
          totalCarbsG: newItem.carbsG,
          totalFatG: newItem.fatG,
          uncertaintyPct: newItem.uncertaintyPct,
          reasoning: food.source === 'recipe_estimate' ? 'No published figure exists, so this is worked out from typical ingredients.' : food.chainName ? `Published by ${food.chainName}.` : 'From the HPB Singapore food database.',
          aiProvider: 'local_heuristic',
          aiModel: 'sg-food-db',
        }),
      );
    }
  };

  const handlePickUsual = (meal: (typeof frequentMeals)[number]) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const items = meal.items.map((item, index) => ({ ...item, id: `usual_${Date.now()}_${index}` }));
    itemBaseRef.current = {};
    if (finalDraft) {
      setFinalDraft(recalcDraft({ ...finalDraft, items: [...finalDraft.items, ...items] }));
      setAddingToReview(false);
      return;
    }
    lastAnalysisInputRef.current = null;
    setFinalDraft(
      recalcDraft({
        title: meal.title,
        mealType: inferDefaultMealType(),
        items,
        totalCalories: meal.totalCalories,
        totalProteinG: meal.proteinG,
        totalCarbsG: meal.carbsG,
        totalFatG: meal.fatG,
        uncertaintyPct: 0,
        reasoning: 'Same as the last time you logged it.',
        aiProvider: 'local_heuristic',
        aiModel: 'usual',
      }),
    );
  };

  const handleRescaleItemMultiplier = (itemId: string, nextMult: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setFinalDraft((prev) => {
      if (!prev) return null;
      return recalcDraft({
        ...prev,
        items: prev.items.map((i) => {
          if (i.id !== itemId) return i;
          if (!itemBaseRef.current[itemId]) {
            itemBaseRef.current[itemId] = i;
          }
          return rescaleFromBase(itemBaseRef.current[itemId], nextMult);
        }),
      });
    });
  };

  const handleSetItemGrams = (itemId: string, nextGrams: number) => {
    const clampedGrams = Math.max(1, Math.min(5000, Math.round(nextGrams)));
    void Haptics.selectionAsync().catch(() => {});
    setFinalDraft((prev) => {
      if (!prev) return null;
      return recalcDraft({
        ...prev,
        items: prev.items.map((i) => {
          if (i.id !== itemId) return i;
          if (!itemBaseRef.current[itemId]) {
            itemBaseRef.current[itemId] = i;
          }
          const base = itemBaseRef.current[itemId];
          if (base.grams <= 0) {
            return { ...i, grams: clampedGrams };
          }
          const baseMult = base.portionMultiplier > 0 ? base.portionMultiplier : 1;
          const nextMult = baseMult * (clampedGrams / base.grams);
          return rescaleFromBase(base, nextMult, clampedGrams);
        }),
      });
    });
  };

  const handleToggleHawkerModifier = (mod: HawkerModifier) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setFinalDraft((prev) => {
      if (!prev) return null;
      const exists = prev.items.some((i) => i.matchedFoodId === mod.id);
      const nextItems = exists
        ? prev.items.filter((i) => i.matchedFoodId !== mod.id)
        : [...prev.items, modifierToMealItem(mod)];
      return recalcDraft({
        ...prev,
        items: nextItems,
      });
    });
  };

  const resetCustomFoodForm = () => {
    setCustomName('');
    setCustomCalories('');
    setCustomProtein('');
    setCustomCarbs('');
    setCustomFat('');
    setCustomGrams('');
    setCustomFormError(null);
  };

  const handleAddCustomFood = () => {
    const name = customName.trim();
    if (!name) {
      setCustomFormError('Enter a food name.');
      return;
    }
    if (!customCalories.trim()) {
      setCustomFormError('Enter calories (kcal).');
      return;
    }
    const calories = parseMacroInput(customCalories);
    const proteinG = parseMacroInput(customProtein);
    const carbsG = parseMacroInput(customCarbs);
    const fatG = parseMacroInput(customFat);
    const grams = parseMacroInput(customGrams);

    if (
      calories === null ||
      proteinG === null ||
      carbsG === null ||
      fatG === null ||
      grams === null
    ) {
      setCustomFormError('Use valid non-negative numbers for calories, macros, and grams.');
      return;
    }

    const roundedGrams = Math.round(grams);
    const newItem: MealItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      portionLabel: roundedGrams > 0 ? `${roundedGrams}g custom serving` : '1 custom serving',
      portionMultiplier: 1,
      grams: roundedGrams,
      calories: Math.round(calories),
      proteinG: round1(proteinG),
      carbsG: round1(carbsG),
      fatG: round1(fatG),
      source: 'user_custom',
      sourceLabel: sourceBadgeMeta.user_custom?.label ?? 'Custom',
      confidence: 1,
      uncertaintyPct: 0,
    };

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (finalDraft) {
      setFinalDraft(
        recalcDraft({
          ...finalDraft,
          items: [...finalDraft.items, newItem],
        }),
      );
      setAddingToReview(false);
    } else {
      itemBaseRef.current = {};
      setFinalDraft(
        recalcDraft({
          title: name,
          mealType: inferDefaultMealType(),
          items: [newItem],
          totalCalories: newItem.calories,
          totalProteinG: newItem.proteinG,
          totalCarbsG: newItem.carbsG,
          totalFatG: newItem.fatG,
          uncertaintyPct: 0,
          reasoning: 'Entered by you.',
          aiProvider: 'local_heuristic',
          aiModel: 'user-custom',
        }),
      );
    }
    resetCustomFoodForm();
    setShowCustomFoodForm(false);
  };

  const handleSaveDraftToLog = async () => {
    if (!finalDraft || finalDraft.items.length === 0) return;
    setIsSaving(true);
    try {
      const parsedCost = expenseTrackingEnabled ? parsePositiveCost(costInput) : undefined;
      const meal: ExtendedMealLog = {
        id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        loggedAt: new Date().toISOString(),
        dateKey: selectedDateKey,
        mealType: finalDraft.mealType,
        title: finalDraft.title.trim() || finalDraft.items[0].name,
        photoUri: photoUris[0] ?? undefined,
        ...(photoUris.length > 1 ? { photoUris } : {}),
        notes: finalDraft.reasoning || undefined,
        totalCalories: finalDraft.totalCalories,
        totalProteinG: finalDraft.totalProteinG,
        totalCarbsG: finalDraft.totalCarbsG,
        totalFatG: finalDraft.totalFatG,
        uncertaintyPct: finalDraft.uncertaintyPct,
        aiProvider: finalDraft.aiProvider,
        aiModel: finalDraft.aiModel,
        items: finalDraft.items.filter((item) => shareOf(item) > 0),
        ...(parsedCost !== undefined ? { costSgd: parsedCost } : {}),
      };
      await saveMeal(meal);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSaved?.(meal);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const busy = isAnalyzing || barcodeBusy;
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const showReview = Boolean(finalDraft) && !addingToReview && !busy;
  const showCapture =
    addingPhoto ||
    (!busy && !finalDraft && !analysisError && !needsTrial && (mode === 'snap' || (mode === 'barcode' && !manualBarcode)));

  const modeTabs: Array<{ id: ScanInitialMode; label: string }> = [
    { id: 'snap', label: 'Photo' },
    { id: 'type', label: 'Type' },
    { id: 'search', label: 'Search' },
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      {showCapture ? (
        <>
          <StatusBar style="light" />
          <CaptureView
            adding={addingPhoto}
            barcodeHint={mode === 'barcode' && !addingPhoto}
            onPhoto={(uri) => scanPhotos([uri])}
            onBarcode={(code) => void handleBarcodeLookup(code)}
            onPickLibrary={() => void handlePickGallery()}
            onType={() => {
              setAddingPhoto(false);
              if (finalDraft) setAddingToReview(true);
              setMode(finalDraft ? 'search' : 'type');
            }}
            onSearch={() => {
              setAddingPhoto(false);
              if (finalDraft) setAddingToReview(true);
              setMode('search');
            }}
            onEnterBarcode={() => setManualBarcode(true)}
            onInfo={() => setInfoOpen(true)}
            onClose={addingPhoto ? () => setAddingPhoto(false) : onClose}
          />
        </>
      ) : (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Header */}
          <View style={styles.header}>
            <Pressable
              onPress={addingToReview ? () => setAddingToReview(false) : onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
            >
              <XIcon size={20} color={colors.ink} />
            </Pressable>

            <View style={styles.headerCenter}>
              <Text maxFontSizeMultiplier={1.3} style={styles.headerTitle}>
                {addingToReview ? 'Add a food' : showReview ? 'Check your meal' : 'Log a meal'}
              </Text>
            </View>

            {showReview ? (
              <Pressable
                onPress={() => {
                  setFinalDraft(null);
                  setPhotoUris([]);
                  setCostInput('');
                  itemBaseRef.current = {};
                }}
                hitSlop={10}
                style={styles.redo}
                accessibilityRole="button"
              >
                <Text maxFontSizeMultiplier={1.2} style={styles.redoText}>Redo</Text>
              </Pressable>
            ) : (
              <View style={styles.headerSpacer} />
            )}
          </View>

          {/* Segmented Mode Bar (hidden while reviewing final meal) */}
          {!showReview && !addingToReview && !busy && (
            <View style={styles.segmentWrap}>
              {modeTabs.map((tab) => {
                const active = mode === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setMode(tab.id);
                      setPhotoUris([]);
                      setAnalysisError(null);
                    }}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <ScrollView
            contentContainerStyle={styles.scrollBody}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {needsTrial && !busy && mode === 'snap' && (
              <View style={styles.trialCard}>
                <Text style={styles.trialTitle}>Let Kaki count this for you</Text>
                <Text style={styles.trialText}>
                  Photo scans are free for 3 days. No card needed, and nothing is charged when it ends. Your photo is
                  sent securely to our AI provider to be read.
                </Text>
                <Pressable
                  onPress={() => void handleStartTrial()}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>Start free and scan</Text>
                </Pressable>
              </View>
            )}

            {/* Friendly Error Banner */}
            {analysisError && !isAnalyzing && !barcodeBusy && (
              <View style={styles.errorBox}>
                <View style={styles.errorCopy}>
                  <Text style={styles.errorTitle}>{analysisError.title}</Text>
                  <Text style={styles.errorText}>{analysisError.message}</Text>
                </View>
                {analysisError.isRetryable && (
                  <View style={styles.errorActionsRow}>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        const last = lastAnalysisInputRef.current;
                        if (last) {
                          void runAnalysis(last);
                        } else if (photoUris.length > 0) {
                          void runAnalysis({
                            imageUri: photoUris[0],
                            imageUris: photoUris,
                          });
                        } else {
                          setAnalysisError(null);
                        }
                      }}
                      style={({ pressed }) => [
                        styles.errorRetryBtn,
                        pressed && styles.pressedSubtle,
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={styles.errorRetryBtnText}>Try Again</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setAnalysisError(null);
                        setMode('search');
                      }}
                      style={({ pressed }) => [
                        styles.errorSearchBtn,
                        pressed && styles.pressedSubtle,
                      ]}
                      accessibilityRole="button"
                    >
                      <SearchIcon size={13} color={colors.ink} />
                      <Text style={styles.errorSearchBtnText}>Search instead</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Cal AI-style Scanning Progress Card */}
            {(isAnalyzing || barcodeBusy) && (
              <View style={styles.scanProgressCard}>
                {/* Thumbnail preview(s) with animated terracotta scan sweep */}
                {photoUris.length > 0 ? (
                  <View
                    style={styles.scanPhotoFrame}
                    onLayout={(e) => {
                      const h = e.nativeEvent.layout.height;
                      if (h > 20 && Math.abs(h - scanThumbHeight) > 2) {
                        setScanThumbHeight(h);
                      }
                    }}
                  >
                    {photoUris.length === 1 ? (
                      <Image
                        source={{ uri: photoUris[0] }}
                        style={styles.scanSinglePhoto}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.scanMultiPhotoRow}>
                        {photoUris.map((uri, idx) => (
                          <View key={`${uri}-${idx}`} style={styles.scanMultiPhotoCell}>
                            <Image
                              source={{ uri }}
                              style={styles.scanMultiPhotoImg}
                              resizeMode="cover"
                            />
                            <View style={styles.scanMiniBadge}>
                              <Text style={styles.scanMiniBadgeText}>{idx + 1}</Text>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Subtle translucent terracotta scanning sweep */}
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.scanSweepOverlay,
                        {
                          opacity: pulseAnim.interpolate({
                            inputRange: [0.45, 1],
                            outputRange: [0.08, 0.2],
                          }),
                        },
                      ]}
                    />
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.scanSweepLine,
                        {
                          transform: [
                            {
                              translateY: sweepAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [6, Math.max(12, scanThumbHeight - 10)],
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                  </View>
                ) : (
                  <View style={styles.scanNoPhotoHeader}>
                    <Animated.View
                      style={[
                        styles.scanIconHalo,
                        {
                          transform: [
                            {
                              scale: pulseAnim.interpolate({
                                inputRange: [0.45, 1],
                                outputRange: [0.94, 1.04],
                              }),
                            },
                          ],
                        },
                      ]}
                    >
                      <SparklesIcon size={22} color={colors.primary} />
                    </Animated.View>
                    <View style={styles.scanNoPhotoCopy}>
                      <Text style={styles.scanNoPhotoTitle}>
                        {barcodeBusy ? 'Looking up your barcode' : 'Analysing your meal'}
                      </Text>
                      <Text style={styles.scanNoPhotoSub}>
                        {barcodeBusy
                          ? 'Matching verified nutrition details…'
                          : 'Finding exact Singapore food matches…'}
                      </Text>
                    </View>
                  </View>
                )}

                {photoUris.length > 0 ? (
                  <Text style={styles.scanProgressTitle}>
                    {detectedDishNames.length > 0 ? 'Working out the calories…' : 'Seeing what’s on your plate…'}
                  </Text>
                ) : null}
                <View style={styles.progressTrack}>
                  <Animated.View
                    style={[
                      styles.progressFill,
                      { width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
                    ]}
                  />
                </View>

                {/* Clean detected dish pills (only clean capitalized names, max 8) */}
                {detectedDishNames.length > 0 && (
                  <View style={styles.detectedPillsWrap}>
                    {detectedDishNames.map((dish) => (
                      <View key={dish} style={styles.detectedPill}>
                        <CheckIcon size={11} color={colors.protein} strokeWidth={2.8} />
                        <Text style={styles.detectedPillText}>{dish}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Editable Review Sheet */}
            {showReview && finalDraft ? (
              <View style={styles.reviewWrap}>
                <MealReview
                  draft={finalDraft}
                  photoUris={photoUris}
                  tweaks={tweaksFor(finalDraft.items)}
                  canAddPhoto={photoUris.length < MAX_SNAP_PHOTOS}
                  canCorrect={Boolean(lastAnalysisInputRef.current)}
                  isTweak={isHawkerModifierItem}
                  onTitle={(title) => setFinalDraft((prev) => (prev ? { ...prev, title } : null))}
                  onMealType={(mealType) => {
                    void Haptics.selectionAsync().catch(() => {});
                    setFinalDraft((prev) => (prev ? { ...prev, mealType } : null));
                  }}
                  onGrams={handleSetItemGrams}
                  onScale={(itemId, factor) => {
                    const current = finalDraft.items.find((item) => item.id === itemId);
                    if (current) handleRescaleItemMultiplier(itemId, current.portionMultiplier * factor);
                  }}
                  onSwap={(itemId, name) => void handleSwap(itemId, name)}
                  onRemove={handleRemoveItem}
                  onTweak={(id) => {
                    const mod = SG_HAWKER_MODIFIERS.find((entry) => entry.id === id);
                    if (mod) handleToggleHawkerModifier(mod);
                  }}
                  onAddPhoto={() => setAddingPhoto(true)}
                  onAddSearch={() => {
                    setMode('search');
                    setAddingToReview(true);
                  }}
                  onCorrect={handleCorrect}
                  onInfo={() => setInfoOpen(true)}
                  onShares={handleShares}
                />

                {/* Optional Meal Cost (only when expense tracking is enabled) */}
                {expenseTrackingEnabled && (
                  <View style={styles.costSection}>
                    <Text style={styles.fieldLabel}>MEAL COST (OPTIONAL)</Text>
                    <View style={styles.costInputRow}>
                      <Text style={styles.costCurrencyPrefix}>S$</Text>
                      <TextInput
                        value={costInput}
                        onChangeText={setCostInput}
                        placeholder="0.00"
                        placeholderTextColor={colors.inkMuted}
                        keyboardType="decimal-pad"
                        style={styles.costInput}
                        accessibilityLabel="Optional meal cost in Singapore dollars"
                      />
                      {costInput.trim().length > 0 && (
                        <Pressable
                          onPress={() => {
                            playTap();
                            setCostInput('');
                          }}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel="Clear meal cost"
                        >
                          <XIcon size={15} color={colors.inkMuted} />
                        </Pressable>
                      )}
                    </View>
                    <View style={styles.costChipsRow}>
                      {QUICK_COST_CHIPS.map((chip) => {
                        const active =
                          parsePositiveCost(costInput) === Number(chip.value);
                        return (
                          <Pressable
                            key={chip.value}
                            onPress={() => {
                              playTap();
                              setCostInput(chip.value);
                            }}
                            style={({ pressed }) => [
                              styles.costChip,
                              active && styles.costChipActive,
                              pressed && styles.pressedSubtle,
                            ]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                          >
                            <Text
                              style={[
                                styles.costChipText,
                                active && styles.costChipTextActive,
                              ]}
                            >
                              {chip.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

              </View>
            ) : busy ? null : (
              <>
                {!addingToReview && mode === 'snap' && photoUris.length > 0 && !busy && (
                  <Image source={{ uri: photoUris[0] }} style={styles.failedPhoto} resizeMode="cover" />
                )}

                {/* QUICK TYPE */}
                {!addingToReview && mode === 'type' && (
                  <View style={styles.modeCard}>
                    <TextInput
                      value={mealText}
                      onChangeText={setMealText}
                      placeholder={'What did you eat?\n“chicken rice less rice, kopi o kosong”'}
                      placeholderTextColor={colors.inkMuted}
                      multiline
                      autoFocus
                      textAlignVertical="top"
                      style={[styles.input, styles.multilineInput]}
                      accessibilityLabel="What did you eat?"
                    />
                    <Pressable
                      onPress={() => {
                        Keyboard.dismiss();
                        void runAnalysis({ text: mealText.trim() });
                      }}
                      disabled={isAnalyzing || !mealText.trim()}
                      style={({ pressed }) => [
                        styles.primaryBtn,
                        !mealText.trim() && styles.btnDisabled,
                        pressed && styles.primaryBtnPressed,
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={styles.primaryBtnText}>Count it</Text>
                    </Pressable>
                    <View style={styles.presetsWrap}>
                      {PRESET_MEALS.map((preset) => (
                        <Pressable
                          key={preset}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => {});
                            Keyboard.dismiss();
                            setMealText(preset);
                            void runAnalysis({ text: preset });
                          }}
                          style={({ pressed }) => [styles.presetChip, pressed && styles.pressedSubtle]}
                          accessibilityRole="button"
                        >
                          <Text style={styles.presetText}>{preset}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                {/* BARCODE */}
                {!addingToReview && mode === 'barcode' && (
                  <View style={styles.modeCard}>
                    <Text style={styles.fieldLabel}>NUMBER UNDER THE BARCODE</Text>
                    <View style={styles.barcodeRow}>
                      <TextInput
                        value={barcodeInput}
                        onChangeText={(t) => {
                          setBarcodeInput(t);
                        }}
                        keyboardType="number-pad"
                        placeholder="e.g. 8888021200010"
                        placeholderTextColor={colors.inkMuted}
                        style={[styles.input, styles.flex]}
                      />
                      <Pressable
                        onPress={() => void handleBarcodeLookup(barcodeInput)}
                        disabled={barcodeBusy}
                        style={({ pressed }) => [styles.lookupBtn, pressed && styles.primaryBtnPressed]}
                      >
                        <Text style={styles.lookupBtnText}>
                          {barcodeBusy ? '…' : 'Lookup'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* SG FOOD DB SEARCH */}
                {(addingToReview || mode === 'search') && (
                  <View style={styles.searchWrap}>
                    <View style={styles.searchBar}>
                      <SearchIcon size={17} color={colors.inkMuted} />
                      <TextInput
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        placeholder="Search a dish, drink or brand"
                        placeholderTextColor={colors.inkMuted}
                        style={styles.searchInput}
                        autoCorrect={false}
                      />
                      {searchQuery.length > 0 && (
                        <Pressable
                          onPress={() => {
                            setSearchQuery('');
                            setDebouncedSearchQuery('');
                          }}
                          hitSlop={8}
                        >
                          <XIcon size={16} color={colors.inkMuted} />
                        </Pressable>
                      )}
                    </View>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chainScroll}
                    >
                      {CHAIN_FILTERS.map((chain) => {
                        const active = chainFilter === chain;
                        return (
                          <Pressable
                            key={chain}
                            onPress={() => {
                              void Haptics.selectionAsync().catch(() => {});
                              setChainFilter(chain);
                            }}
                            style={[styles.chainPill, active && styles.chainPillActive]}
                          >
                            <Text style={[styles.chainPillText, active && styles.chainPillTextActive]}>
                              {chain}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <View style={styles.searchMetaRow}>
                      <Text style={styles.fieldLabel}>
                        {searchQuery !== debouncedSearchQuery
                          ? `${searchResults.length} matches…`
                          : `${searchResults.length} ${searchResults.length === 1 ? 'match' : 'matches'}`}
                      </Text>
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setCustomFormError(null);
                          setShowCustomFoodForm((prev) => !prev);
                        }}
                        style={({ pressed }) => [
                          styles.customFoodToggleBtn,
                          showCustomFoodForm && styles.customFoodToggleBtnActive,
                          pressed && styles.pressedSubtle,
                        ]}
                        accessibilityRole="button"
                      >
                        {showCustomFoodForm ? (
                          <XIcon size={13} color={colors.inkSecondary} />
                        ) : (
                          <PlusIcon size={13} color={colors.primaryDark} />
                        )}
                        <Text
                          style={[
                            styles.customFoodToggleText,
                            showCustomFoodForm && styles.customFoodToggleTextActive,
                          ]}
                        >
                          {showCustomFoodForm ? 'Close' : 'Add my own'}
                        </Text>
                      </Pressable>
                    </View>

                    {showCustomFoodForm && (
                      <View style={styles.customFoodCard}>
                        <View style={styles.customFoodHead}>
                          <Text style={styles.fieldLabel}>CUSTOM FOOD / LABEL QUICK-ADD</Text>
                          <Text style={styles.customFoodHint}>Home-cooked or shakes</Text>
                        </View>

                        {customFormError && (
                          <Text style={styles.customFoodError}>{customFormError}</Text>
                        )}

                        <View style={styles.customFieldGroup}>
                          <Text style={styles.customFieldLabel}>Food name</Text>
                          <TextInput
                            value={customName}
                            onChangeText={(t) => {
                              setCustomName(t);
                              if (customFormError) setCustomFormError(null);
                            }}
                            placeholder="e.g. Whey protein shake or salmon bowl"
                            placeholderTextColor={colors.inkMuted}
                            style={styles.customInput}
                          />
                        </View>

                        <View style={styles.customRowTwo}>
                          <View style={[styles.customFieldGroup, styles.flex]}>
                            <Text style={styles.customFieldLabel}>Calories (kcal) *</Text>
                            <TextInput
                              value={customCalories}
                              onChangeText={(t) => {
                                setCustomCalories(t);
                                if (customFormError) setCustomFormError(null);
                              }}
                              keyboardType="decimal-pad"
                              placeholder="e.g. 240"
                              placeholderTextColor={colors.inkMuted}
                              style={styles.customInput}
                            />
                          </View>
                          <View style={[styles.customFieldGroup, styles.flex]}>
                            <Text style={styles.customFieldLabel}>Grams (optional)</Text>
                            <TextInput
                              value={customGrams}
                              onChangeText={setCustomGrams}
                              keyboardType="decimal-pad"
                              placeholder="e.g. 300"
                              placeholderTextColor={colors.inkMuted}
                              style={styles.customInput}
                            />
                          </View>
                        </View>

                        <View style={styles.customRowThree}>
                          <View style={[styles.customFieldGroup, styles.flex]}>
                            <Text style={[styles.customFieldLabel, { color: colors.protein }]}>
                              Protein (g)
                            </Text>
                            <TextInput
                              value={customProtein}
                              onChangeText={setCustomProtein}
                              keyboardType="decimal-pad"
                              placeholder="0"
                              placeholderTextColor={colors.inkMuted}
                              style={styles.customInput}
                            />
                          </View>
                          <View style={[styles.customFieldGroup, styles.flex]}>
                            <Text style={[styles.customFieldLabel, { color: colors.carbsDark }]}>
                              Carbs (g)
                            </Text>
                            <TextInput
                              value={customCarbs}
                              onChangeText={setCustomCarbs}
                              keyboardType="decimal-pad"
                              placeholder="0"
                              placeholderTextColor={colors.inkMuted}
                              style={styles.customInput}
                            />
                          </View>
                          <View style={[styles.customFieldGroup, styles.flex]}>
                            <Text style={[styles.customFieldLabel, { color: colors.fatDark }]}>
                              Fat (g)
                            </Text>
                            <TextInput
                              value={customFat}
                              onChangeText={setCustomFat}
                              keyboardType="decimal-pad"
                              placeholder="0"
                              placeholderTextColor={colors.inkMuted}
                              style={styles.customInput}
                            />
                          </View>
                        </View>

                        <Pressable
                          onPress={handleAddCustomFood}
                          style={({ pressed }) => [
                            styles.primaryBtn,
                            pressed && styles.primaryBtnPressed,
                          ]}
                        >
                          <PlusIcon size={16} color={colors.inkInverse} />
                          <Text style={styles.primaryBtnText}>Add to meal</Text>
                        </Pressable>
                      </View>
                    )}

                    {!searchQuery.trim() && chainFilter === 'All' && frequentMeals.length > 0 ? (
                      <View style={styles.usuals}>
                        <Text style={styles.usualsTitle}>Your usuals</Text>
                        {frequentMeals.slice(0, 5).map((meal) => (
                          <Pressable
                            key={meal.key}
                            onPress={() => handlePickUsual(meal)}
                            style={({ pressed }) => [styles.usual, pressed && styles.pressedSubtle]}
                            accessibilityRole="button"
                            accessibilityLabel={`Add ${meal.title}, ${Math.round(meal.totalCalories)} kcal`}
                          >
                            <Text style={styles.usualName} numberOfLines={2}>{meal.title}</Text>
                            <Text style={styles.usualKcal}>{Math.round(meal.totalCalories)} kcal</Text>
                            <PlusIcon size={16} color={colors.primaryDark} strokeWidth={2.4} />
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                    {searchResults.length === 0 ? (
                      <View style={styles.emptySearch}>
                        <Text style={styles.emptySearchText}>
                          No exact match found. Try another keyword or switch to Quick Type AI.
                        </Text>
                      </View>
                    ) : (
                      searchResults.map((item) => (
                        <Pressable
                          key={item.id}
                          onPress={() => handleAddFoodItemFromSearch(item)}
                          style={({ pressed }) => [styles.resultCard, pressed && styles.pressedSubtle]}
                        >
                          <View style={styles.resultTop}>
                            <Text style={styles.resultName} numberOfLines={2}>
                              {item.name}
                            </Text>
                            <View style={styles.resultKcalWrap}>
                              <Text style={styles.resultKcal}>{Math.round(item.calories)}</Text>
                              <Text style={styles.resultKcalUnit}>kcal</Text>
                            </View>
                          </View>
                          <Text style={styles.resultMacros}>
                            {[item.chainName, item.source === 'recipe_estimate' ? 'Estimate' : '', item.servingDesc, `${Math.round(item.proteinG)}g protein`]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </Pressable>
                      ))
                    )}
                  </View>
                )}
              </>
            )}
          </ScrollView>

          {/* Sticky Footer CTA when reviewing draft */}
          {showReview && finalDraft && !keyboardOpen && (
            <View style={styles.stickyFooter}>
              <Pressable
                onPress={() => void handleSaveDraftToLog()}
                disabled={isSaving}
                style={({ pressed }) => [styles.saveBtn, pressed && styles.primaryBtnPressed]}
              >
                <CheckIcon size={18} color={colors.inkInverse} />
                <Text style={styles.saveBtnText}>
                  {isSaving
                    ? 'Saving…'
                    : `Log ${Math.round(finalDraft.totalCalories).toLocaleString('en-SG')} kcal`}
                </Text>
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
      )}
      <AccuracyInfo
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
        onBarcode={() => switchMethod('barcode')}
        onSearch={() => switchMethod('search')}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  usuals: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  usualsTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  usual: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.sm },
  usualName: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.ink },
  usualKcal: { fontSize: 14, color: colors.inkSecondary, ...tabularNums },
  trialCard: { gap: spacing.md, paddingVertical: spacing.sm },
  trialTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  trialText: { fontSize: 15, lineHeight: 22, color: colors.inkSecondary },
  btnDisabled: { opacity: 0.4 },
  redo: { width: 52, height: 36, alignItems: 'flex-end', justifyContent: 'center' },
  redoText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
  failedPhoto: { width: '100%', height: 260, borderRadius: radii.lg },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    alignItems: 'center',
    gap: 3,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  headerSpacer: {
    width: 36,
  },
  segmentWrap: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: 4,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  segmentBtnActive: {
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  segmentLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  segmentLabelActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  scrollBody: {
    padding: spacing.lg,
    paddingBottom: 40,
    gap: spacing.md,
  },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  errorCopy: {
    gap: 2,
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.danger,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.ink,
  },
  errorActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 2,
  },
  errorRetryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  errorRetryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  errorSearchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  errorSearchBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.ink,
  },
  scanProgressCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.xl,
    padding: spacing.md,
    gap: spacing.md,
    ...shadows.card,
  },
  scanPhotoFrame: {
    position: 'relative',
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceSubtle,
  },
  scanSinglePhoto: {
    width: '100%',
    height: 320,
    backgroundColor: colors.surfaceSubtle,
  },
  scanMultiPhotoRow: {
    flexDirection: 'row',
    gap: 6,
    padding: 6,
    backgroundColor: colors.surfaceWarm,
  },
  scanMultiPhotoCell: {
    flex: 1,
    height: 112,
    borderRadius: radii.md,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surfaceSubtle,
  },
  scanMultiPhotoImg: {
    width: '100%',
    height: '100%',
  },
  scanMiniBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.scrimDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanMiniBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  scanSweepOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.primary,
  },
  scanSweepLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
    elevation: 4,
  },
  scanNoPhotoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  scanIconHalo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanNoPhotoCopy: {
    flex: 1,
    gap: 2,
  },
  scanNoPhotoTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  scanNoPhotoSub: {
    fontSize: 12.5,
    color: colors.inkSecondary,
  },
  scanProgressTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
  },
  progressTrack: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  detectedPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  detectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  detectedPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.protein,
  },
  modeCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    paddingHorizontal: spacing.md,
    ...shadows.button,
  },
  primaryBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.985 }],
  },
  primaryBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  pressedSubtle: {
    opacity: 0.75,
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
    paddingVertical: 11,
    fontSize: 15,
    color: colors.ink,
  },
  multilineInput: {
    minHeight: 84,
    paddingTop: 12,
  },
  presetsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  presetChip: {
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  presetText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  barcodeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  lookupBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lookupBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  searchWrap: {
    gap: spacing.sm,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    ...shadows.soft,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.ink,
  },
  chainScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  chainPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chainPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chainPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  chainPillTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  emptySearch: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  emptySearchText: {
    fontSize: 13.5,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  resultCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    ...shadows.soft,
  },
  resultTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  resultName: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  resultKcalWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
  },
  resultKcal: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  resultKcalUnit: {
    fontSize: 11,
    color: colors.inkMuted,
    fontWeight: '600',
  },
  resultMacros: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  reviewWrap: {
    gap: spacing.md,
  },
  costSection: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
  },
  costInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  costCurrencyPrefix: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  costInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
    paddingVertical: 0,
    ...tabularNums,
  },
  costChipsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  costChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  costChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  costChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  costChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  searchMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  customFoodToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  customFoodToggleBtnActive: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderStrong,
  },
  customFoodToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  customFoodToggleTextActive: {
    color: colors.inkSecondary,
  },
  customFoodCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.md,
    gap: spacing.sm,
    ...shadows.card,
  },
  customFoodHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  customFoodHint: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  customFoodError: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.danger,
  },
  customFieldGroup: {
    gap: 4,
  },
  customFieldLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  customRowTwo: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  customRowThree: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  customInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: colors.ink,
    ...tabularNums,
  },
  stickyFooter: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    ...shadows.button,
  },
  saveBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
});
