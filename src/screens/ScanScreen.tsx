import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rememberStart, startedEarlier, type Started } from '../services/startDay';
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
import { SafeAreaView } from 'react-native-safe-area-context';
import { analyzeMealStream } from '../ai/analyzer';
import { swapIdentity } from '../ai/visionScan';
import {
  CheckIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from '../components/AppIcons';
import { AccuracyInfo } from '../components/AccuracyInfo';
import { ByHandTab } from '../components/ByHandTab';
import { CaptureView } from '../components/CaptureView';
import { PhotosOnTheWay } from '../components/PhotoTray';
import { MealReview } from '../components/MealReview';
import { OwnFoodSheet } from '../components/OwnFoodSheet';
import { PortionSheet } from '../components/PortionSheet';
import { UpgradeSheet } from '../components/UpgradeSheet';
import { useApp } from '../context/AppContext';
import { lookupBarcode } from '../services/barcode';
import { scanModeTabs } from '../services/manualMode';
import { searchMyFoods } from '../services/myFoods';
import {
  applyExactNutrition,
  buildPortionMealItem,
  cleanDecimal,
  isExactMeal,
  mealTitleFor,
  per100gToServing,
  preserveManualItems,
  rescaleMealItem,
  type NutritionValues,
  type PortionChoice,
  type ValidatedOwnFood,
} from '../services/portionMath';
import { applyLeftovers, type Leftovers } from '../ai/leftovers';
import { commonShare, shareOf, wholeOf, withShare } from '../services/sharing';
import { usePhotoPicks, useScanJobs, useScanQueue } from '../context/ScanQueueContext';
import { explainScanError, friendlyScanError, NeedsTrialError, type ScanProblem } from '../services/scanErrors';
import { deleteMealPhoto } from '../services/mealPhotos';
import { leftoverOnClose, MAX_MEAL_PHOTOS, pickLimit, splitForThem, type PickPlace } from '../services/photoPicks';
import { newScanId, type ScanJob } from '../services/scanQueue';
import { photoPicks } from '../services/scanQueueStore';
import {
  draftToMeal,
  inferDefaultMealType,
  isHawkerModifierItem,
  parsePositiveCost,
  recalcDraft,
  SG_HAWKER_MODIFIERS,
  type HawkerModifier,
} from '../services/mealDraft';
import { playTap } from '../services/feedback';
import { lookupChainMenu, searchSgFoodDb } from '../services/foodSearch';
import {
  colors,
  radii,
  shadows,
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
import { formatFriendlyDate, type ScanInitialMode } from './TodayScreen';

export interface ScanScreenProps {
  visible: boolean;
  initialMode: ScanInitialMode;
  onClose: () => void;
  /** Leaves for Today, where snapped meals wait to be checked. */
  onCheckQueue?: () => void;
  onSaved?: (meal: MealLog) => void;
  /** Opens the exercise sheet after closing the scanner. */
  onOpenExercise?: () => void;
  /** A background scan to check, instead of starting a new one. */
  job?: ScanJob | null;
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

const SEARCH_DEBOUNCE_MS = 140;
const MAX_DETECTED_DISH_PILLS = 8;

type ExtendedAnalyzeMealInput = Parameters<typeof analyzeMealStream>[0] & {
  imageUris?: string[];
};

interface AnalysisRequestInput {
  scanId?: string;
  text?: string;
  imageUri?: string;
  imageUris?: string[];
  barcode?: string;
  notes?: string;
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

/** Which quick tweaks make sense for the foods on this plate. */
const TWEAK_APPLIES: Record<string, RegExp> = {
  'sg-mod-less-rice': /rice|nasi|biryani|briyani/i,
  'sg-mod-no-skin': /chicken|duck|ayam|goose/i,
  'sg-mod-extra-gravy': /rice|noodle|mee|nasi|curry|hor fun|prata/i,
  'sg-mod-less-oil': /fried|stir|kway teow|mee|noodle|carrot cake|prata/i,
  'sg-mod-siu-dai': /\b(kopi|teh|coffee|tea|milo|bandung|yuan ?yang)\b/i,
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

function rescaleFromBase(base: MealItem, nextMult: number, nextGrams?: number): MealItem {
  return rescaleMealItem(base, nextMult, nextGrams);
}

export function ScanScreen({ visible, initialMode, onClose, onCheckQueue, onSaved, onOpenExercise, job = null }: ScanScreenProps) {
  const {
    toolDeps,
    selectedDateKey,
    todayDateKey,
    expenseTrackingEnabled,
    trackByHandEnabled,
    myFoods,
    saveMyFood,
    updateMyFood,
    deleteMyFood,
    lastAmounts,
    recordFoodAmount,
    pro,
    saveMeal,
    recordProScanUsed,
    cloudUsage,
    refreshCloudUsage,
    saveSubscriptionPlan,
    subscriptionPlan,
    frequentMeals,
  } = useApp();
  const {
    keepSnapping,
    setKeepSnapping,
    queueScan,
    removeScan,
    discardScan,
    resolveScanConfig,
    pickPhotos,
    setPhotoTaker,
    letGoOfAlbum,
    answerSameMeal,
    takePhotos,
    updateScan,
  } = useScanQueue();
  const picks = usePhotoPicks();
  /** Photos queued since the camera opened. */
  const [snapped, setSnapped] = useState<string[]>([]);
  /** The scan on screen, so it can be handed to the background queue. */
  const runningRef = useRef<{ input: AnalysisRequestInput; result: Promise<MealDraft> } | null>(null);
  const jobRef = useRef<ScanJob | null>(null);
  /** The same scan with everything around it, including fixes and extra dishes, for when the sheet is closed. */
  const closingRef = useRef<Promise<MealDraft> | null>(null);
  /** The meal on screen was logged or thrown away, so closing leaves nothing behind. */
  const settledRef = useRef(false);
  /** Photos picked together this session that still need "same meal?" answered. */
  const [askingIds, setAskingIds] = useState<string[]>([]);
  const asking = useScanJobs((jobs) => jobs.find((entry) => entry.status === 'asking' && askingIds.includes(entry.id)) ?? null);
  /** Album picks made since the sheet opened. Older ones belong to Today. */
  const [myPicks, setMyPicks] = useState<string[]>([]);
  const sentToTodayRef = useRef(false);
  /** How many photos were just made separate meals, shown for a moment before Today. */
  const [splitCount, setSplitCount] = useState(0);
  /** The photo was read and has no food in it. */
  const noFoodRef = useRef(false);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  /** Extra photos for this meal that arrived while it was still being counted. */
  const [heldPhotos, setHeldPhotos] = useState<string[]>([]);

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

  // Portion picker and own-food sheets for the By hand tab
  const [pickingFood, setPickingFood] = useState<SgFoodItem | null>(null);
  const [ownFoodOpen, setOwnFoodOpen] = useState(false);
  const [editingMyFood, setEditingMyFood] = useState<SgFoodItem | null>(null);

  const [costInput, setCostInput] = useState('');
  const itemBaseRef = useRef<Record<string, MealItem>>({});
  const lastAnalysisInputRef = useRef<AnalysisRequestInput | null>(null);
  /** Bumped to discard results of a scan the person has moved on from. */
  const runIdRef = useRef(0);

  // Clean progress state (zero raw developer logs shown to users)
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detectedDishNames, setDetectedDishNames] = useState<string[]>([]);
  const [finalDraft, setFinalDraft] = useState<MealDraft | null>(null);
  const [analysisError, setAnalysisError] = useState<ScanProblem | null>(null);
  /** The day this meal was started, so one open across midnight stays on it. */
  const startedRef = useRef<Started | null>(null);
  const begun = visible && (isAnalyzing || finalDraft !== null);
  useEffect(() => {
    if (visible) startedRef.current = rememberStart(startedRef.current, selectedDateKey);
    // Only opening the sheet or beginning a meal starts the clock, not the date moving on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, begun]);
  const [isSaving, setIsSaving] = useState(false);
  const [scanThumbHeight, setScanThumbHeight] = useState(140);

  // Adding extra item from search while keeping review open
  const [addingToReview, setAddingToReview] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const sweepAnim = useRef(new Animated.Value(0)).current;

  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const setFriendlyError = useCallback((raw: string) => {
    setAnalysisError(friendlyScanError(raw));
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
      jobRef.current = job;
      settledRef.current = false;
      if (job?.draft) {
        itemBaseRef.current = {};
        lastAnalysisInputRef.current = {
          text: job.text,
          ...(job.photoUris.length > 0 ? { imageUris: job.photoUris, scanId: job.scanId } : {}),
        };
        setPhotoUris(job.photoUris);
        setFinalDraft(job.draft);
      }
    } else {
      // However the sheet was closed, a photo that isn't logged yet moves to Today.
      keepUnfinished();
      letGoOfAlbum();
      startedRef.current = null;
      sentToTodayRef.current = false;
      // Reset ephemeral draft on dismiss
      runIdRef.current += 1;
      runningRef.current = null;
      closingRef.current = null;
      jobRef.current = null;
      setSnapped([]);
      setAskingIds([]);
      setMyPicks([]);
      setSplitCount(0);
      setHeldPhotos([]);
      setNeedsTrial(false);
      setAddingPhoto(false);
      setIsAnalyzing(false);
      setDetectedDishNames([]);
      setFinalDraft(null);
      setPhotoUris([]);
      setMealText('');
      setBarcodeInput('');
      setAnalysisError(null);
      setAddingToReview(false);
      setPickingFood(null);
      setOwnFoodOpen(false);
      setEditingMyFood(null);
      setCostInput('');
      setSearchQuery('');
      setDebouncedSearchQuery('');
      setChainFilter('All');
      itemBaseRef.current = {};
      lastAnalysisInputRef.current = null;
      progressAnim.setValue(0);
    }
    // The job is read once, when the sheet opens, and the leftovers once, when it closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const logDay = job?.dateKey ?? selectedDateKey;
  const myFoodsMatches = useMemo(() => {
    if (chainFilter !== 'All') return [];
    return searchMyFoods(myFoods, debouncedSearchQuery);
  }, [myFoods, debouncedSearchQuery, chainFilter]);

  const searchResults = useMemo(() => {
    const q = debouncedSearchQuery.trim();
    if (chainFilter !== 'All') {
      return lookupChainMenu(chainFilter, q).slice(0, 25);
    }
    if (!q) {
      return searchSgFoodDb('chicken rice', 12);
    }
    // Some drinks are listed by both HPB and the kopitiam menu; the same row twice only confuses.
    const seen = new Set<string>();
    return searchSgFoodDb(q, 25).filter((food) => {
      const key = `${food.name.toLowerCase()}|${Math.round(food.calories)}|${food.servingDesc}`;
      return !seen.has(key) && Boolean(seen.add(key));
    });
  }, [debouncedSearchQuery, chainFilter]);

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
      noFoodRef.current = false;
      setDetectedDishNames([]);

      const uris = (input.imageUris ?? (input.imageUri ? [input.imageUri] : [])).slice(0, MAX_MEAL_PHOTOS);
      const scan = async () => {
        const config = await resolveScanConfig(uris.length > 0, trialAccepted);
        const payload: ExtendedAnalyzeMealInput = {
          text: input.text,
          barcode: input.barcode,
          notes: input.notes,
          mealType: inferDefaultMealType(),
          ...(uris.length > 0 && input.scanId ? { scanId: input.scanId } : {}),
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
        if (config.mode === 'openrouter_paid') {
          void recordProScanUsed();
          void refreshCloudUsage();
        }
        return recalcDraft({ ...draft, items: draft.items.map((item) => withShare(item, share)) });
      };
      const together = (draft: MealDraft): MealDraft =>
        appendTo
          ? recalcDraft({
              ...appendTo,
              items: [...appendTo.items, ...draft.items.map((item) => ({ ...item, id: `${item.id}_${runId}` }))],
            })
          : fallback
            ? recalcDraft({
                ...draft,
                items: preserveManualItems(fallback.items, draft.items),
              })
            : draft;
      try {
        const result = scan();
        // Only a fresh meal can finish in the background. Fixes and extra dishes belong to what's on screen.
        runningRef.current = appendTo || fallback ? null : { input: { ...input, imageUris: uris }, result };
        const before = appendTo ?? fallback;
        closingRef.current = before ? result.then(together, () => before) : result;
        const draft = await result;
        if (!isCurrent()) return;
        setFinalDraft(together(draft));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof NeedsTrialError) {
          setNeedsTrial(true);
          return;
        }
        if (fallback) setFinalDraft(fallback);
        const problem = explainScanError(err, { hasPhotos: uris.length > 0, paid: cloudUsage?.tier === 'paid_pro' });
        noFoodRef.current = uris.length > 0 && problem.noFood === true;
        setAnalysisError(problem);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        if (isCurrent()) setIsAnalyzing(false);
      }
    },
    [cloudUsage?.tier, recordProScanUsed, refreshCloudUsage, registerDetectedDish, resolveScanConfig, toolDeps],
  );

  /** A new photo either starts a meal or adds a dish to the one under review. */
  const scanPhotos = useCallback(
    (uris: string[]) => {
      if (uris.length === 0) return;
      if (finalDraft) {
        setPhotoUris((prev) => [...prev, ...uris].slice(0, MAX_MEAL_PHOTOS));
        lastAnalysisInputRef.current = {
          ...lastAnalysisInputRef.current,
          imageUris: [...photoUris, ...uris].slice(0, MAX_MEAL_PHOTOS),
        };
        void runAnalysis(
          // A side or drink belongs to the same meal, so it isn't a new scan.
          { imageUris: uris, scanId: lastAnalysisInputRef.current?.scanId },
          { appendTo: finalDraft, share: commonShare(finalDraft.items.filter((item) => !isHawkerModifierItem(item))) ?? 1 },
        );
      } else {
        // A photo picked from the barcode camera is still a photo.
        setMode('snap');
        setPhotoUris(uris);
        // Retries, fixes and extra dishes keep this id, so one meal is one scan.
        void runAnalysis({ imageUris: uris, scanId: newScanId() });
      }
    },
    [finalDraft, photoUris, runAnalysis],
  );

  /** Camera stays open: each photo is its own meal, counted in the background. */
  const queuePhotos = (uris: string[]) => {
    for (const uri of uris) queueScan({ photoUris: [uri], dateKey: selectedDateKey, mealType: inferDefaultMealType() });
    if (!visibleRef.current) return;
    setSnapped((prev) => [...prev, ...uris]);
    sentToTodayRef.current = true;
  };

  /** Closes onto Today, where anything unfinished is waiting. */
  const goToToday = onCheckQueue ?? onClose;

  /** What closing right now would leave unfinished. */
  const leftover = () =>
    leftoverOnClose({
      settled: settledRef.current,
      photos: photoUris.length,
      queuedPhotos: jobRef.current ? jobRef.current.photoUris.length : null,
      analysing: isAnalyzing,
      running: closingRef.current !== null,
      hasDraft: Boolean(finalDraft && finalDraft.items.length > 0),
      uncounted: finalDraft === null && !noFoodRef.current,
    });

  const keepUnfinished = () => {
    const left = leftover();
    const about = {
      photoUris,
      text: lastAnalysisInputRef.current?.text,
      scanId: lastAnalysisInputRef.current?.scanId,
      dateKey: startedRef.current?.dateKey ?? selectedDateKey,
      createdAt: startedRef.current ? startedEarlier(startedRef.current) : undefined,
      mealType: finalDraft?.mealType ?? inferDefaultMealType(),
    };
    if (left === 'running') queueScan(about, closingRef.current!);
    else if (left === 'draft') queueScan(about, Promise.resolve(finalDraft!));
    else if (left === 'again') queueScan(about);
    else if (left === 'update') updateScan(jobRef.current!.id, { photoUris, draft: finalDraft! });
    // An extra photo that never got counted becomes a meal of its own.
    for (const uri of heldPhotos) queueScan({ ...about, photoUris: [uri], text: undefined, scanId: undefined });
  };

  /** Closes, showing Today when something from here is waiting there. */
  const leave = () => {
    const waiting =
      sentToTodayRef.current ||
      asking !== null ||
      picks.some((pick) => myPicks.includes(pick.id)) ||
      heldPhotos.length > 0 ||
      leftover() !== 'none';
    if (waiting && !jobRef.current) goToToday();
    else onClose();
  };

  /** Throws the meal on screen away, with any photos already kept for it. */
  const dropMeal = () => {
    settledRef.current = true;
    if (!jobRef.current) for (const uri of photoUris) void deleteMealPhoto(uri);
  };

  /** Stop waiting: the scan carries on and lands on Today. */
  const finishLater = () => {
    const running = runningRef.current;
    if (!running) return;
    runIdRef.current += 1;
    queueScan(
      {
        photoUris: running.input.imageUris ?? [],
        text: running.input.text,
        scanId: running.input.scanId,
        dateKey: startedRef.current?.dateKey ?? selectedDateKey,
        createdAt: startedRef.current ? startedEarlier(startedRef.current) : undefined,
        mealType: inferDefaultMealType(),
      },
      running.result,
    );
    runningRef.current = null;
    settledRef.current = true;
    void Haptics.selectionAsync().catch(() => {});
    goToToday();
  };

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
    const foods = (finalDraft?.items ?? []).filter((item) => !isHawkerModifierItem(item));
    // Send what is on screen so only the corrected part moves.
    const current = foods
      .map((item) => `${item.name} ${Math.round(wholeOf(item).grams)}g${item.manualOverride ? ' (entered by hand, do not change)' : ''}`)
      .join('; ');
    void runAnalysis(
      {
      ...last,
      text: [last.text, words].filter(Boolean).join('. '),
      notes: current
        ? `This is a correction to an earlier estimate: ${current}. Change only what the user mentions. Keep every other item with the same name and grams. Never change items entered by hand.`
        : undefined,
      },
      {
        fallback: finalDraft ?? undefined,
        share: commonShare(foods) ?? 1,
      },
    );
  };

  const handleSwap = async (itemId: string, name: string) => {
    const current = finalDraft?.items.find((item) => item.id === itemId);
    if (!current) return;
    const share = shareOf(current);
    const whole = await swapIdentity(withShare(current, 1), name, toolDeps);
    if (!whole) return;
    const swapped = { ...withShare(whole, share), ...(current.shareBeforeLeftovers !== undefined ? { shareBeforeLeftovers: current.shareBeforeLeftovers } : {}) };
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

  const handleLeftovers = (left: Leftovers) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    itemBaseRef.current = {};
    setFinalDraft((prev) => (prev ? recalcDraft({ ...prev, items: applyLeftovers(prev.items, left) }) : null));
  };

  const handleRemoveItem = (itemId: string) => {
    void Haptics.selectionAsync().catch(() => {});
    delete itemBaseRef.current[itemId];
    setFinalDraft((prev) =>
      prev ? recalcDraft({ ...prev, items: prev.items.filter((item) => item.id !== itemId) }) : null,
    );
  };

  const batching = keepSnapping && !finalDraft && mode === 'snap';

  const handlePickGallery = () => {
    const place: PickPlace = finalDraft ? 'add' : batching ? 'later' : 'now';
    // The system picker only shares what is chosen, so no permission prompt is needed.
    const id = pickPhotos({
      place,
      limit: pickLimit(place, photoUris.length),
      dateKey: selectedDateKey,
      mealType: inferDefaultMealType(),
    });
    setMyPicks((prev) => [...prev, id]);
  };

  /** The camera is open and doing nothing else. */
  const cameraFree =
    visible &&
    !isAnalyzing &&
    !barcodeBusy &&
    !finalDraft &&
    !analysisError &&
    !needsTrial &&
    (mode === 'snap' || (mode === 'barcode' && !manualBarcode));

  // Set again on every render, so it always answers for what is on screen now.
  useEffect(() => {
    if (!visible) return;
    let used = false;
    setPhotoTaker({
      live: (pick) => {
        if (used || !myPicks.includes(pick.id)) return false;
        return pick.place === 'add' ? finalDraft !== null || isAnalyzing : cameraFree && !asking;
      },
      take: (uris) => {
        used = true;
        if (cameraFree || (finalDraft && !isAnalyzing)) scanPhotos(uris);
        else setHeldPhotos((prev) => [...prev, ...uris]);
      },
      asked: (id, pick) => {
        if (!myPicks.includes(pick.id)) return;
        used = true;
        setAskingIds((prev) => [...prev, id]);
      },
      queued: (uris, pick) => {
        if (!myPicks.includes(pick.id)) return;
        sentToTodayRef.current = true;
        setSnapped((prev) => [...prev, ...uris]);
        // Too many for one meal: say so, then show where they are being counted.
        if (splitForThem(uris.length, pick.place) && cameraFree && !asking && !used) setSplitCount(uris.length);
      },
    });
    return () => setPhotoTaker(null);
  });

  useEffect(() => {
    if (heldPhotos.length === 0 || !finalDraft || isAnalyzing) return;
    setHeldPhotos([]);
    scanPhotos(heldPhotos);
  }, [heldPhotos, finalDraft, isAnalyzing, scanPhotos]);

  // Also gives the album time to finish closing: iOS can't close the page under one that is still moving.
  useEffect(() => {
    if (splitCount === 0) return;
    const timer = setTimeout(goToToday, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitCount]);

  const answerOneMeal = () => {
    if (!asking) return;
    void Haptics.selectionAsync().catch(() => {});
    scanPhotos(takePhotos(asking.id));
  };

  const answerSeparate = () => {
    if (!asking) return;
    void Haptics.selectionAsync().catch(() => {});
    answerSameMeal(asking.id, 'separate');
    goToToday();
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
        setFriendlyError(`Barcode ${code} isn’t in Open Food Facts. Try By hand instead.`);
        return;
      }
      const mealItem = buildPortionMealItem(item, { mode: 'servings', amount: 1 }, { exact: true, sourceLabel: 'Label' });
      const draft: MealDraft = recalcDraft({
        title: item.name,
        mealType: inferDefaultMealType(),
        items: [mealItem],
        totalCalories: mealItem.calories,
        totalProteinG: mealItem.proteinG,
        totalCarbsG: mealItem.carbsG,
        totalFatG: mealItem.fatG,
        uncertaintyPct: mealItem.uncertaintyPct,
        reasoning: 'From the product label.',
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

  const appendOrStartDraft = (newItem: MealItem, title: string, reasoning: string, aiModel: string) => {
    if (finalDraft) {
      setFinalDraft(
        recalcDraft({
          ...finalDraft,
          // Keep up with the foods until the person names the meal themselves.
          title:
            finalDraft.title === mealTitleFor(finalDraft.items)
              ? mealTitleFor([...finalDraft.items, newItem])
              : finalDraft.title,
          items: [...finalDraft.items, newItem],
        }),
      );
      setAddingToReview(false);
    } else {
      itemBaseRef.current = {};
      lastAnalysisInputRef.current = null;
      setFinalDraft(
        recalcDraft({
          title,
          mealType: inferDefaultMealType(),
          items: [newItem],
          totalCalories: newItem.calories,
          totalProteinG: newItem.proteinG,
          totalCarbsG: newItem.carbsG,
          totalFatG: newItem.fatG,
          uncertaintyPct: newItem.uncertaintyPct,
          reasoning,
          aiProvider: 'local_heuristic',
          aiModel,
        }),
      );
    }
  };

  const handleConfirmPortion = (food: SgFoodItem, choice: PortionChoice) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setPickingFood(null);
    void recordFoodAmount(food.id, choice);
    const newItem = buildPortionMealItem(food, choice, {
      exact: food.source !== 'recipe_estimate',
    });
    const reasoning =
      food.source === 'recipe_estimate'
        ? 'No published figure exists, so this is worked out from typical ingredients.'
        : food.source === 'user_custom'
          ? 'From My foods.'
          : food.chainName
            ? `Published by ${food.chainName}.`
            : 'From the HPB Singapore food database.';
    appendOrStartDraft(newItem, food.name, reasoning, food.source === 'user_custom' ? 'user-custom' : 'sg-food-db');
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

  const handleSetItemGrams = (itemId: string, nextGrams: number, from?: MealItem) => {
    const clampedGrams = cleanDecimal(Math.max(0.1, Math.min(5000, nextGrams)));
    if (!from) void Haptics.selectionAsync().catch(() => {});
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

  const handleExactItem = (itemId: string, values: NutritionValues) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    delete itemBaseRef.current[itemId];
    setFinalDraft((prev) => {
      if (!prev) return null;
      return recalcDraft({
        ...prev,
        items: prev.items.map((item) => (item.id === itemId ? applyExactNutrition(item, values) : item)),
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

  const handleOwnFoodSubmit = async (
    validated: ValidatedOwnFood,
    options: { saveToMyFoods: boolean; editingId?: string },
  ) => {
    if (options.editingId) {
      await updateMyFood(options.editingId, validated);
      setOwnFoodOpen(false);
      setEditingMyFood(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }

    let savedFood: SgFoodItem | null = null;
    if (options.saveToMyFoods) {
      savedFood = await saveMyFood(validated);
    }

    const isPer100 = validated.servingMode === 'per_100g' && typeof validated.gramsEaten === 'number';
    const mealNutrition = isPer100
      ? per100gToServing(validated, validated.gramsEaten!)
      : {
          calories: validated.calories,
          proteinG: validated.proteinG,
          carbsG: validated.carbsG,
          fatG: validated.fatG,
        };
    const grams = isPer100 ? validated.gramsEaten! : validated.servingGrams;
    const portionLabel = isPer100
      ? `${grams} g`
      : validated.servingDesc || '1 serving';

    if (savedFood) {
      void recordFoodAmount(
        savedFood.id,
        isPer100 ? { mode: 'grams', amount: validated.gramsEaten! } : { mode: 'servings', amount: 1 },
      );
    }

    const newItem: MealItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: validated.name,
      ...(savedFood ? { matchedFoodId: savedFood.id } : {}),
      portionLabel,
      portionMultiplier: isPer100 ? cleanDecimal(validated.gramsEaten! / 100, 4) : 1,
      grams,
      calories: mealNutrition.calories,
      proteinG: mealNutrition.proteinG,
      carbsG: mealNutrition.carbsG,
      fatG: mealNutrition.fatG,
      source: 'user_custom',
      sourceLabel: 'By hand',
      confidence: 1,
      uncertaintyPct: 0,
      manualOverride: true,
    };

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setOwnFoodOpen(false);
    setEditingMyFood(null);
    appendOrStartDraft(newItem, validated.name, 'Entered by you.', 'user-custom');
  };

  const handleSaveDraftToLog = async () => {
    if (!finalDraft || finalDraft.items.length === 0) return;
    setIsSaving(true);
    settledRef.current = true;
    try {
      const parsedCost = expenseTrackingEnabled ? parsePositiveCost(costInput) : undefined;
      const fromQueue = jobRef.current;
      const meal = draftToMeal(finalDraft, {
        photoUris,
        dateKey: fromQueue?.dateKey ?? startedRef.current?.dateKey ?? selectedDateKey,
        loggedAt: fromQueue?.createdAt ?? (startedRef.current ? startedEarlier(startedRef.current) : undefined),
        costSgd: parsedCost,
      });
      await saveMeal(meal);
      if (fromQueue) removeScan(fromQueue.id, { keepPhotos: true });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSaved?.(meal);
      onClose();
    } catch (error) {
      settledRef.current = false;
      throw error;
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
  // The review reuses the search list's scroll view, so it would open part-way down.
  const bodyRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    bodyRef.current?.scrollTo({ y: 0, animated: false });
  }, [showReview, addingToReview]);

  /** Looks for another food for the meal on screen, from a clean search. */
  const addAnotherFood = () => {
    setSearchQuery('');
    setDebouncedSearchQuery('');
    setChainFilter('All');
    setOwnFoodOpen(false);
    setEditingMyFood(null);
    setMode('search');
    setAddingToReview(true);
  };

  const handleRequestClose = () => {
    if (addingPhoto) {
      setAddingPhoto(false);
      return;
    }
    if (addingToReview) {
      setAddingToReview(false);
      return;
    }
    const unsavedManualMeal =
      !jobRef.current && finalDraft !== null && finalDraft.items.length > 0 && !lastAnalysisInputRef.current;
    if (unsavedManualMeal) {
      Alert.alert(
        'Discard this meal?',
        'You haven’t logged it yet.',
        [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: () => { dropMeal(); onClose(); } },
        ],
      );
      return;
    }
    leave();
  };

  // Closing clears the meal while the sheet slides away. That must not start the camera.
  const capturingRef = useRef(false);
  if (visible) {
    capturingRef.current = addingPhoto || cameraFree;
  }
  const showCapture = capturingRef.current;

  const modeTabs = scanModeTabs(trackByHandEnabled);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleRequestClose}
    >
      {showCapture ? (
        <>
          <StatusBar style="light" />
          <CaptureView
            adding={addingPhoto}
            barcodeHint={mode === 'barcode' && !addingPhoto}
            scansLeft={cloudUsage?.trialActive && subscriptionPlan !== 'none' && !addingPhoto ? cloudUsage.photosLeftToday : undefined}
            keepSnapping={addingPhoto || mode === 'barcode' ? undefined : keepSnapping}
            onKeepSnapping={setKeepSnapping}
            snapped={snapped}
            splitCount={splitCount}
            picks={picks.filter((pick) => myPicks.includes(pick.id) && (pick.place === 'add') === addingPhoto)}
            // Android opens one album at a time, and won't open another until the photos are in.
            albumBusy={Platform.OS === 'android' && picks.some((pick) => pick.state === 'getting' || pick.state === 'slow')}
            onPickAgain={(id) => photoPicks.again(id)}
            onRemovePick={(id) => photoPicks.dismiss(id)}
            sameMeal={
              asking && !addingPhoto
                ? {
                    photoUris: asking.photoUris,
                    onOne: answerOneMeal,
                    onSeparate: answerSeparate,
                    onRemove: () => discardScan(asking.id),
                  }
                : null
            }
            // The sheet can be closed while the camera is still finishing a photo.
            onPhoto={(uri) => (batching || !visibleRef.current ? queuePhotos([uri]) : scanPhotos([uri]))}
            onBarcode={(code) => void handleBarcodeLookup(code)}
            onPickLibrary={handlePickGallery}
            onType={() => {
              setAddingPhoto(false);
              if (finalDraft) addAnotherFood();
              else setMode('type');
            }}
            onSearch={() => {
              setAddingPhoto(false);
              if (finalDraft) addAnotherFood();
              else setMode('search');
            }}
            onEnterBarcode={() => setManualBarcode(true)}
            onInfo={() => setInfoOpen(true)}
            onClose={addingPhoto ? () => setAddingPhoto(false) : leave}
            onDone={goToToday}
            onExercise={
              onOpenExercise
                ? () => {
                    playTap();
                    onOpenExercise();
                  }
                : undefined
            }
          />
        </>
      ) : (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
        >
          {/* Header */}
          <View style={styles.header}>
            <Pressable
              onPress={handleRequestClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
              testID="scan-close"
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
                  // Redoing a queued meal throws that estimate away.
                  if (jobRef.current) removeScan(jobRef.current.id);
                  else for (const uri of photoUris) void deleteMealPhoto(uri);
                  jobRef.current = null;
                  setFinalDraft(null);
                  setPhotoUris([]);
                  setCostInput('');
                  itemBaseRef.current = {};
                }}
                hitSlop={10}
                style={styles.redo}
                accessibilityRole="button"
                testID="review-redo"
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
                      // A photo that couldn't be counted stays with the meal typed instead, or waits on Today.
                      if (tab.id === 'snap' && photoUris.length > 0) {
                        if (leftover() !== 'none') sentToTodayRef.current = true;
                        keepUnfinished();
                        setPhotoUris([]);
                      }
                      setNeedsTrial(false);
                      setAnalysisError(null);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
              {onOpenExercise ? (
                <Pressable
                  onPress={() => {
                    playTap();
                    onOpenExercise();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Log exercise instead"
                  style={styles.segmentBtn}
                >
                  <Text maxFontSizeMultiplier={1.2} style={styles.segmentLabel}>
                    Exercise
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}

          <ScrollView
            ref={bodyRef}
            contentContainerStyle={styles.scrollBody}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {needsTrial && !busy && mode === 'snap' && (
              <View style={styles.trialCard}>
                <Text style={styles.trialTitle}>Let Kaki count this for you</Text>
                <Text style={styles.trialText}>
                  You get 3 photo scans a day, free for 3 days. No card needed, and nothing is charged when it ends. Your photo is
                  sent securely to our AI provider to be read.
                </Text>
                <Pressable
                  onPress={() => void handleStartTrial()}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
                  accessibilityRole="button"
                  testID="scan-start-trial"
                >
                  <Text style={styles.primaryBtnText}>Start free and scan</Text>
                </Pressable>
              </View>
            )}

            {/* Friendly Error Banner */}
            {analysisError && !isAnalyzing && !barcodeBusy && (
              <View style={styles.errorBox} testID="scan-error">
                <View style={styles.errorCopy}>
                  <Text style={styles.errorTitle}>{analysisError.title}</Text>
                  <Text style={styles.errorText}>{analysisError.message}</Text>
                </View>
                {analysisError.upgrade ? (
                  <View style={styles.errorActionsRow}>
                    {pro.offers.length > 0 ? (
                      <Pressable
                        onPress={() => {
                          playTap();
                          setUpgradeOpen(true);
                        }}
                        style={({ pressed }) => [styles.errorRetryBtn, pressed && styles.pressedSubtle]}
                        accessibilityRole="button"
                      >
                        <Text style={styles.errorRetryBtnText}>See Pro plans</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => {
                        playTap();
                        setAnalysisError(null);
                        setMode('search');
                      }}
                      style={({ pressed }) => [styles.errorSearchBtn, pressed && styles.pressedSubtle]}
                      accessibilityRole="button"
                    >
                      <SearchIcon size={13} color={colors.ink} />
                      <Text style={styles.errorSearchBtnText}>By hand instead</Text>
                    </Pressable>
                    <UpgradeSheet
                      visible={upgradeOpen}
                      onClose={() => setUpgradeOpen(false)}
                      onBought={() => {
                        const last = lastAnalysisInputRef.current;
                        if (last) void runAnalysis(last);
                        else setAnalysisError(null);
                      }}
                    />
                  </View>
                ) : null}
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
                      testID="scan-try-again"
                    >
                      <Text style={styles.errorRetryBtnText}>Try again</Text>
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
                      <Text style={styles.errorSearchBtnText}>By hand instead</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Cal AI-style Scanning Progress Card */}
            {(isAnalyzing || barcodeBusy) && (
              <View style={styles.scanProgressCard} testID="scan-progress">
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
                {isAnalyzing && runningRef.current ? (
                  <Pressable
                    onPress={finishLater}
                    style={({ pressed }) => [styles.laterBtn, pressed && styles.pressedSubtle]}
                    accessibilityRole="button"
                    accessibilityHint="Closes this. The result will be waiting on Today."
                    testID="scan-later"
                  >
                    <Text style={styles.laterText}>Don’t wait, check it later</Text>
                  </Pressable>
                ) : null}
              </View>
            )}

            {/* Editable Review Sheet */}
            {showReview && finalDraft ? (
              <View style={styles.reviewWrap} testID="meal-review">
                {picks
                  .filter((pick) => pick.place === 'add' && myPicks.includes(pick.id))
                  .map((pick) => (
                    <PhotosOnTheWay
                      key={pick.id}
                      pick={pick}
                      onAgain={(id) => photoPicks.again(id)}
                      onRemove={(id) => photoPicks.dismiss(id)}
                    />
                  ))}
                <MealReview
                  draft={finalDraft}
                  photoUris={photoUris}
                  tweaks={tweaksFor(finalDraft.items)}
                  canAddPhoto={photoUris.length < MAX_MEAL_PHOTOS && !isExactMeal(finalDraft.items)}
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
                  onExactItem={handleExactItem}
                  onSwap={(itemId, name) => void handleSwap(itemId, name)}
                  onRemove={handleRemoveItem}
                  onTweak={(id) => {
                    const mod = SG_HAWKER_MODIFIERS.find((entry) => entry.id === id);
                    if (mod) handleToggleHawkerModifier(mod);
                  }}
                  onAddPhoto={() => setAddingPhoto(true)}
                  onAddSearch={addAnotherFood}
                  addSearchLabel="Add another food"
                  onCorrect={handleCorrect}
                  onInfo={() => setInfoOpen(true)}
                  onShares={handleShares}
                  onLeftovers={handleLeftovers}
                  cost={expenseTrackingEnabled ? { value: costInput, onChange: setCostInput } : undefined}
                />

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
                        returnKeyType="done"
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
                          {barcodeBusy ? '…' : 'Look up'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* BY HAND TAB (Search, barcode, own food, My foods, usuals) */}
                {(addingToReview || mode === 'search') && (
                  <ByHandTab
                    query={searchQuery}
                    debouncedQuery={debouncedSearchQuery}
                    chainFilter={chainFilter}
                    chainFilters={CHAIN_FILTERS}
                    myFoodsMatches={myFoodsMatches}
                    usuals={frequentMeals}
                    dbResults={searchResults}
                    onChangeQuery={(value) => {
                      setSearchQuery(value);
                      if (!value) setDebouncedSearchQuery('');
                    }}
                    onChangeChain={(chain) => {
                      void Haptics.selectionAsync().catch(() => {});
                      setChainFilter(chain);
                    }}
                    onPressBarcode={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setAnalysisError(null);
                      setManualBarcode(false);
                      setMode('barcode');
                    }}
                    onOpenOwnFood={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setEditingMyFood(null);
                      setOwnFoodOpen(true);
                    }}
                    onPickFood={(food) => {
                      void Haptics.selectionAsync().catch(() => {});
                      setPickingFood(food);
                    }}
                    onEditMyFood={(food) => {
                      void Haptics.selectionAsync().catch(() => {});
                      setEditingMyFood(food);
                      setOwnFoodOpen(true);
                    }}
                    onDeleteMyFood={(food) => {
                      void deleteMyFood(food.id);
                    }}
                    onPickUsual={handlePickUsual}
                  />
                )}
              </>
            )}
          </ScrollView>

          {/* Sticky Footer CTA when reviewing draft */}
          {showReview && finalDraft && !keyboardOpen && (
            <View style={[styles.stickyFooter, job && styles.footerRow]}>
              {job ? (
                <Pressable
                  onPress={() => {
                    discardScan(job.id);
                    onClose();
                  }}
                  disabled={isSaving}
                  style={({ pressed }) => [styles.deleteBtn, pressed && styles.primaryBtnPressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Delete this meal"
                  testID="review-delete"
                >
                  <TrashIcon size={18} color={colors.danger} />
                  <Text maxFontSizeMultiplier={1.3} style={styles.deleteBtnText}>Delete</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void handleSaveDraftToLog()}
                disabled={isSaving}
                style={({ pressed }) => [styles.saveBtn, job && styles.flex, pressed && styles.primaryBtnPressed]}
                testID="review-log"
              >
                <CheckIcon size={18} color={colors.inkInverse} />
                <Text style={styles.saveBtnText}>
                  {isSaving
                    ? 'Saving…'
                    : `Log ${Math.round(finalDraft.totalCalories).toLocaleString('en-SG')} kcal${
                        // Someone looking at another day should see that's where it goes.
                        logDay === todayDateKey ? '' : ` · ${formatFriendlyDate(logDay, todayDateKey)}`
                      }`}
                </Text>
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
      )}
      <PortionSheet
        food={pickingFood}
        lastAmount={pickingFood ? lastAmounts[pickingFood.id] : null}
        onClose={() => setPickingFood(null)}
        onAdd={handleConfirmPortion}
      />
      <OwnFoodSheet
        visible={ownFoodOpen}
        editingFood={editingMyFood}
        onClose={() => {
          setOwnFoodOpen(false);
          setEditingMyFood(null);
        }}
        onSubmit={handleOwnFoodSubmit}
      />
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
    minHeight: 44,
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
  laterBtn: { minHeight: 46, borderRadius: radii.pill, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  laterText: { fontSize: 15, fontWeight: '700', color: colors.ink },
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
    minHeight: 40,
    paddingVertical: 0,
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
  footerRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.md },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  deleteBtnText: { fontSize: 15, fontWeight: '700', color: colors.danger },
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
