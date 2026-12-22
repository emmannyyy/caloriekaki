import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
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
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { analyzeMealStream } from '../ai/analyzer';
import {
  BarcodeIcon,
  CameraIcon,
  CheckIcon,
  GalleryIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  TypeIcon,
  XIcon,
} from '../components/AppIcons';
import { UncertaintyBadge } from '../components';
import { useApp, round1 } from '../context/AppContext';
import { getSgtClock } from '../db/repository';
import { lookupBarcode } from '../services/barcode';
import { playTap } from '../services/feedback';
import { lookupChainMenu, searchSgFoodDb } from '../services/foodSearch';
import {
  colors,
  mealTypeMeta,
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
  onSaved?: () => void;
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

const MULTIPLIERS = [0.5, 1, 1.5, 2] as const;
const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const QUICK_COST_CHIPS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '$4', value: '4.00' },
  { label: '$5', value: '5.00' },
  { label: '$6.50', value: '6.50' },
  { label: '$8', value: '8.00' },
  { label: '$12', value: '12.00' },
];
const SEARCH_DEBOUNCE_MS = 140;
const GRAM_STEP = 25;
const MAX_SNAP_PHOTOS = 4;
const MAX_DETECTED_DISH_PILLS = 8;

function parsePositiveCost(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[^\d.,]/g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(parsed * 100) / 100;
}

const SCAN_STEPS: readonly string[] = [
  'Spotting items on your plate',
  'Matching Singapore nutrition',
  'Calculating calories & macros',
];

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
      message: 'AI is busy right now — tap Try Again or log quickly from SG Search.',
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
    chipLabel: 'Less rice (−120 kcal)',
    itemName: 'Modifier: Less rice',
    calories: -120,
    proteinG: -2,
    carbsG: -28,
    fatG: 0,
  },
  {
    id: 'sg-mod-no-skin',
    chipLabel: 'No skin (−90 kcal)',
    itemName: 'Modifier: No skin',
    calories: -90,
    proteinG: -4,
    carbsG: 0,
    fatG: -8,
  },
  {
    id: 'sg-mod-extra-gravy',
    chipLabel: 'Extra gravy / oil (+110 kcal)',
    itemName: 'Modifier: Extra gravy / oil',
    calories: 110,
    proteinG: 0,
    carbsG: 5,
    fatG: 10,
  },
  {
    id: 'sg-mod-less-oil',
    chipLabel: 'Less oil (−70 kcal)',
    itemName: 'Modifier: Less oil',
    calories: -70,
    proteinG: 0,
    carbsG: 0,
    fatG: -8,
  },
  {
    id: 'sg-mod-siu-dai',
    chipLabel: 'Siu dai (−35 kcal)',
    itemName: 'Modifier: Siu dai',
    calories: -35,
    proteinG: 0,
    carbsG: -9,
    fatG: 0,
  },
];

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

function formatSignedDelta(value: number, unit: string): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded}${unit}`;
  if (rounded < 0) return `−${Math.abs(rounded)}${unit}`;
  return `0${unit}`;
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

function providerBadgeLabel(mode: string): { label: string; color: string; bg: string } {
  switch (mode) {
    case 'gemini_byok':
      return { label: 'Gemini AI', color: colors.protein, bg: colors.proteinSoft };
    case 'deepseek_byok':
      return { label: 'DeepSeek AI', color: colors.fatDark, bg: colors.fatSoft };
    case 'openrouter_paid':
      return { label: 'CalorieKaki AI', color: colors.primaryDark, bg: colors.primarySoft };
    default:
      return { label: 'Offline Lookup', color: colors.carbsDark, bg: colors.carbsSoft };
  }
}

function sgFoodToDraftItem(food: SgFoodItem): MealItem {
  const uncertaintyPct =
    food.source === 'sg_chain' || food.source === 'open_food_facts'
      ? 5
      : food.source === 'hpb_sg_foodid'
        ? 6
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
    ...base,
    portionMultiplier: clampedMult,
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

export function ScanScreen({ visible, initialMode, onClose, onSaved }: ScanScreenProps) {
  const {
    providerConfig,
    toolDeps,
    selectedDateKey,
    expenseTrackingEnabled,
    saveMeal,
    recordProScanUsed,
    refreshCloudUsage,
  } = useApp();

  const [mode, setMode] = useState<ScanInitialMode>(initialMode);
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [photoCaption, setPhotoCaption] = useState('');
  const [mealText, setMealText] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [barcodeLocked, setBarcodeLocked] = useState(false);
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

  // Inline gram editor state inside Review Sheet
  const [editingGramId, setEditingGramId] = useState<string | null>(null);
  const [editingGramText, setEditingGramText] = useState('');
  const [costInput, setCostInput] = useState('');
  const itemBaseRef = useRef<Record<string, MealItem>>({});
  const lastAnalysisInputRef = useRef<AnalysisRequestInput | null>(null);

  // Clean progress state (zero raw developer logs shown to users)
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStep, setScanStep] = useState<0 | 1 | 2 | 3>(0);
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

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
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
      setBarcodeLocked(false);
      setAnalysisError(null);
      setAddingToReview(false);
    } else {
      // Reset ephemeral draft on dismiss
      setIsAnalyzing(false);
      setScanProgress(0);
      setScanStep(0);
      setDetectedDishNames([]);
      setFinalDraft(null);
      setPhotoUris([]);
      setPhotoCaption('');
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
      setEditingGramId(null);
      setEditingGramText('');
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

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: scanProgress,
      duration: scanProgress === 0 ? 120 : 420,
      useNativeDriver: false,
    }).start();
  }, [scanProgress, progressAnim]);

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

  const providerBadge = providerBadgeLabel(providerConfig.mode);

  const runAnalysis = useCallback(
    async (input: AnalysisRequestInput) => {
      lastAnalysisInputRef.current = input;
      setIsAnalyzing(true);
      setAnalysisError(null);
      setDetectedDishNames([]);
      setFinalDraft(null);
      setEditingGramId(null);
      setCostInput('');
      setScanStep(0);
      setScanProgress(12);
      itemBaseRef.current = {};

      // Gentle initial ramp so the progress bar feels alive right away
      const rampTimer = setTimeout(() => {
        setScanProgress((prev) => (prev < 35 ? 35 : prev));
        setScanStep((prev) => (prev < 1 ? 1 : prev));
      }, 650);

      let toolCount = 0;

      const handleEvent = (event: StreamEvent) => {
        switch (event.type) {
          case 'status':
            if (typeof event.detectedItem === 'string' && event.detectedItem.trim()) {
              registerDetectedDish(toDisplayDishName(event.detectedItem));
            }
            setScanProgress((prev) =>
              Math.max(
                prev,
                typeof event.progressPct === 'number' && Number.isFinite(event.progressPct)
                  ? Math.min(95, Math.max(0, event.progressPct))
                  : 35,
              ),
            );
            setScanStep((prev) => (prev < 1 ? 1 : prev));
            break;
          case 'tool_call': {
            toolCount += 1;
            const cleanName = extractCleanDishName(event.args);
            registerDetectedDish(cleanName);
            setScanStep((prev) => (prev < 1 ? 1 : prev));
            setScanProgress((prev) => Math.max(prev, Math.min(82, 58 + toolCount * 7)));
            break;
          }
          case 'tool_result':
            setScanStep((prev) => (prev < 1 ? 1 : prev));
            setScanProgress((prev) => Math.max(prev, 72));
            break;
          case 'token':
            setScanStep((prev) => (prev < 2 ? 2 : prev));
            setScanProgress((prev) => Math.max(prev, 86));
            break;
          case 'partial_meal':
            if (event.draft.items && event.draft.items.length > 0) {
              for (const item of event.draft.items) {
                registerDetectedDish(toDisplayDishName(item.name));
              }
            }
            setScanStep(2);
            setScanProgress((prev) => Math.max(prev, 95));
            break;
          case 'final_meal':
            setScanStep(3);
            setScanProgress(100);
            setFinalDraft(recalcDraft(event.draft));
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => {},
            );
            break;
          case 'error':
            setFriendlyError(event.message);
            break;
        }
      };

      const normalizedUris =
        input.imageUris && input.imageUris.length > 0
          ? input.imageUris.slice(0, MAX_SNAP_PHOTOS)
          : input.imageUri
            ? [input.imageUri]
            : undefined;

      try {
        const analyzePayload: ExtendedAnalyzeMealInput = {
          text: input.text,
          barcode: input.barcode,
          notes: input.notes,
          mealType: inferDefaultMealType(),
          ...(normalizedUris && normalizedUris.length > 0
            ? {
                imageUri: normalizedUris[0],
                imageUris: normalizedUris,
              }
            : {}),
        };
        await analyzeMealStream(
          analyzePayload,
          providerConfig,
          toolDeps,
          handleEvent,
        );
        if (providerConfig.mode === 'openrouter_paid') {
          void recordProScanUsed();
          void refreshCloudUsage();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        setFriendlyError(msg);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        clearTimeout(rampTimer);
        setIsAnalyzing(false);
      }
    },
    [
      providerConfig,
      toolDeps,
      recordProScanUsed,
      refreshCloudUsage,
      registerDetectedDish,
      setFriendlyError,
    ],
  );

  const handlePickCamera = async () => {
    if (photoUris.length >= MAX_SNAP_PHOTOS) {
      Alert.alert('Maximum 4 photos', 'Remove a photo first to snap another dish or drink.');
      return;
    }
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Camera Permission Needed',
          'Allow camera access in Settings or pick photos from your library.',
        );
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.78,
        allowsEditing: false,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        const uri = res.assets[0].uri;
        setAnalysisError(null);
        setPhotoUris((prev) => [...prev, uri].slice(0, MAX_SNAP_PHOTOS));
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    } catch {
      Alert.alert(
        'Camera Unavailable',
        'Camera is not available on this device. Pick meal photos from your library or try Quick Type.',
      );
    }
  };

  const handlePickGallery = async () => {
    const remaining = Math.max(1, MAX_SNAP_PHOTOS - photoUris.length);
    if (photoUris.length >= MAX_SNAP_PHOTOS) {
      Alert.alert('Maximum 4 photos', 'Remove a photo first to add another dish or drink.');
      return;
    }
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photo Library Permission', 'Allow photo library access to pick meal photos.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.78,
        allowsEditing: false,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
      });
      if (!res.canceled && res.assets.length > 0) {
        const picked = res.assets
          .map((asset) => asset.uri)
          .filter((uri): uri is string => Boolean(uri));
        if (picked.length > 0) {
          setAnalysisError(null);
          setPhotoUris((prev) => {
            const existing = new Set(prev);
            const deduped = picked.filter((u) => !existing.has(u));
            return [...prev, ...deduped].slice(0, MAX_SNAP_PHOTOS);
          });
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }
      }
    } catch (err) {
      Alert.alert(
        'Could not open gallery',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const handlePromptAddPhoto = () => {
    Alert.alert(
      'Add Dish or Drink',
      'Snap another plate, side dish, or drink to combine into one meal.',
      [
        { text: 'Take Photo', onPress: () => void handlePickCamera() },
        { text: 'Photo Library', onPress: () => void handlePickGallery() },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  const handleRemovePhoto = (index: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setPhotoUris((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleBarcodeLookup = async (rawCode: string) => {
    const code = rawCode.replace(/[\s-]/g, '');
    if (!/^\d{8,14}$/.test(code)) {
      setFriendlyError('Enter a valid 8–14 digit barcode (e.g. 8888021200010).');
      return;
    }
    setBarcodeBusy(true);
    setAnalysisError(null);
    setDetectedDishNames([]);
    setScanStep(1);
    setScanProgress(45);
    try {
      const item = await lookupBarcode(code);
      if (!item) {
        setFriendlyError(`Barcode ${code} was not found in Open Food Facts. Try SG Search instead.`);
        setBarcodeLocked(false);
        return;
      }
      setScanStep(2);
      setScanProgress(92);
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
        reasoning: `Matched verified barcode ${code} via Open Food Facts.`,
        aiProvider: 'local_heuristic',
        aiModel: 'open-food-facts-v2',
      });
      itemBaseRef.current = {};
      setEditingGramId(null);
      setScanStep(3);
      setScanProgress(100);
      setFinalDraft(draft);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      setFriendlyError('AI is busy right now — tap Try Again or log quickly from SG Search.');
      setBarcodeLocked(false);
    } finally {
      setBarcodeBusy(false);
    }
  };

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (barcodeLocked || barcodeBusy) return;
    setBarcodeLocked(true);
    setBarcodeInput(result.data);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    void handleBarcodeLookup(result.data);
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
      setEditingGramId(null);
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
          reasoning: `Selected directly from CalorieKaki SG Food DB (${food.source === 'sg_chain' ? food.chainName : 'HPB SG FoodID'}).`,
          aiProvider: 'local_heuristic',
          aiModel: 'sg-food-db',
        }),
      );
    }
  };

  const handleRescaleItemMultiplier = (itemId: string, nextMult: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setEditingGramId(null);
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

  const handleCommitGramEdit = (itemId: string) => {
    if (editingGramId !== itemId) return;
    const parsed = parseInt(editingGramText.replace(/[^\d]/g, ''), 10);
    setEditingGramId(null);
    setEditingGramText('');
    if (Number.isFinite(parsed) && parsed > 0) {
      handleSetItemGrams(itemId, parsed);
    }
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
      setEditingGramId(null);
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
          reasoning: 'Custom nutrition entry logged directly from label or manual macros.',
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
        items: finalDraft.items,
        ...(parsedCost !== undefined ? { costSgd: parsedCost } : {}),
      };
      await saveMeal(meal);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSaved?.();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const showReview = Boolean(finalDraft) && !addingToReview;

  const modeTabs: Array<{ id: ScanInitialMode; label: string; icon: React.ReactNode }> = [
    { id: 'snap', label: 'Snap', icon: <CameraIcon size={14} color={mode === 'snap' ? colors.primaryDark : colors.inkSecondary} /> },
    { id: 'type', label: 'Type', icon: <TypeIcon size={14} color={mode === 'type' ? colors.primaryDark : colors.inkSecondary} /> },
    { id: 'barcode', label: 'Barcode', icon: <BarcodeIcon size={14} color={mode === 'barcode' ? colors.primaryDark : colors.inkSecondary} /> },
    { id: 'search', label: 'SG DB', icon: <SearchIcon size={14} color={mode === 'search' ? colors.primaryDark : colors.inkSecondary} /> },
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Header */}
          <View style={styles.header}>
            <Pressable
              onPress={addingToReview ? () => setAddingToReview(false) : onClose}
              style={styles.closeBtn}
              accessibilityLabel="Close scanner"
            >
              <XIcon size={20} color={colors.ink} />
            </Pressable>

            <View style={styles.headerCenter}>
              <Text style={styles.headerTitle}>
                {addingToReview ? 'Add SG Item' : showReview ? 'Review Meal' : 'Log a Meal'}
              </Text>
              <View style={[styles.enginePill, { backgroundColor: providerBadge.bg }]}>
                <View style={[styles.engineDot, { backgroundColor: providerBadge.color }]} />
                <Text style={[styles.engineText, { color: providerBadge.color }]}>
                  {providerBadge.label}
                </Text>
              </View>
            </View>

            <View style={styles.headerSpacer} />
          </View>

          {/* Segmented Mode Bar (hidden while reviewing final meal) */}
          {!showReview && !addingToReview && (
            <View style={styles.segmentWrap}>
              {modeTabs.map((tab) => {
                const active = mode === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setMode(tab.id);
                      setAnalysisError(null);
                    }}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  >
                    {tab.icon}
                    <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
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
                            text: photoCaption.trim() || undefined,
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
                      <Text style={styles.errorSearchBtnText}>SG Search</Text>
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

                {/* Heading + live percentage pill */}
                <View style={styles.scanProgressHead}>
                  <View style={styles.scanHeadingRow}>
                    <Animated.View style={[styles.pulseDot, { opacity: pulseAnim }]} />
                    <Text style={styles.scanProgressTitle}>
                      {barcodeBusy
                        ? 'Checking Open Food Facts'
                        : photoUris.length > 1
                          ? `Combining ${photoUris.length} photos`
                          : 'Scanning your meal'}
                    </Text>
                  </View>
                  <View style={styles.scanPctPill}>
                    <Text style={styles.scanPctText}>{Math.round(scanProgress)}%</Text>
                  </View>
                </View>

                {/* Animated terracotta progress bar */}
                <View style={styles.progressTrack}>
                  <Animated.View
                    style={[
                      styles.progressFill,
                      {
                        width: progressAnim.interpolate({
                          inputRange: [0, 100],
                          outputRange: ['0%', '100%'],
                        }),
                      },
                    ]}
                  />
                </View>

                {/* 3 plain-English step indicators */}
                <View style={styles.stepsList}>
                  {SCAN_STEPS.map((label, idx) => {
                    const isDone = scanStep > idx;
                    const isActive = scanStep === idx;
                    return (
                      <View key={label} style={styles.stepRow}>
                        <View
                          style={[
                            styles.stepCircle,
                            isDone && styles.stepCircleDone,
                            isActive && styles.stepCircleActive,
                          ]}
                        >
                          {isDone ? (
                            <CheckIcon size={11} color={colors.inkInverse} strokeWidth={3} />
                          ) : isActive ? (
                            <ActivityIndicator size="small" color={colors.primary} style={styles.stepSpinner} />
                          ) : (
                            <View style={styles.stepIdleDot} />
                          )}
                        </View>
                        <Text
                          style={[
                            styles.stepLabel,
                            isDone && styles.stepLabelDone,
                            isActive && styles.stepLabelActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </View>
                    );
                  })}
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
                {photoUris.length === 1 && (
                  <Image
                    source={{ uri: photoUris[0] }}
                    style={styles.reviewPhoto}
                    resizeMode="cover"
                  />
                )}
                {photoUris.length > 1 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.reviewPhotoStrip}
                  >
                    {photoUris.map((uri, idx) => (
                      <View key={`${uri}-${idx}`} style={styles.reviewPhotoCard}>
                        <Image
                          source={{ uri }}
                          style={styles.reviewPhotoStripImg}
                          resizeMode="cover"
                        />
                        <View style={styles.photoIndexBadge}>
                          <Text style={styles.photoIndexBadgeText}>{idx + 1}</Text>
                        </View>
                      </View>
                    ))}
                  </ScrollView>
                )}

                <View style={styles.reviewMetaCard}>
                  <Text style={styles.fieldLabel}>MEAL TITLE</Text>
                  <TextInput
                    value={finalDraft.title}
                    onChangeText={(text) =>
                      setFinalDraft((prev) => (prev ? { ...prev, title: text } : null))
                    }
                    style={styles.reviewTitleInput}
                    placeholder="Meal name"
                    placeholderTextColor={colors.inkMuted}
                  />

                  <Text style={[styles.fieldLabel, { marginTop: spacing.sm }]}>MEAL TYPE</Text>
                  <View style={styles.mealTypeRow}>
                    {MEAL_TYPES.map((mt) => {
                      const active = finalDraft.mealType === mt;
                      const meta = mealTypeMeta[mt];
                      return (
                        <Pressable
                          key={mt}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => {});
                            setFinalDraft((prev) => (prev ? { ...prev, mealType: mt } : null));
                          }}
                          style={[
                            styles.mealTypeChip,
                            active && {
                              backgroundColor: meta.bgColor,
                              borderColor: meta.accentColor,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.mealTypeChipText,
                              active && { color: meta.textColor, fontWeight: '700' },
                            ]}
                          >
                            {meta.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.totalsRow}>
                    <View style={styles.totalCell}>
                      <Text style={styles.totalKcal}>{Math.round(finalDraft.totalCalories)}</Text>
                      <Text style={styles.totalUnit}>kcal</Text>
                    </View>
                    <View style={styles.totalPipe} />
                    <View style={styles.totalCell}>
                      <Text style={[styles.totalMacro, { color: colors.protein }]}>
                        {Math.round(finalDraft.totalProteinG)}g
                      </Text>
                      <Text style={styles.totalUnit}>Protein</Text>
                    </View>
                    <View style={styles.totalPipe} />
                    <View style={styles.totalCell}>
                      <Text style={[styles.totalMacro, { color: colors.carbsDark }]}>
                        {Math.round(finalDraft.totalCarbsG)}g
                      </Text>
                      <Text style={styles.totalUnit}>Carbs</Text>
                    </View>
                    <View style={styles.totalPipe} />
                    <View style={styles.totalCell}>
                      <Text style={[styles.totalMacro, { color: colors.fatDark }]}>
                        {Math.round(finalDraft.totalFatG)}g
                      </Text>
                      <Text style={styles.totalUnit}>Fat</Text>
                    </View>
                  </View>

                  <View style={styles.reviewConfidenceRow}>
                    <UncertaintyBadge
                      source={finalDraft.items[0]?.source ?? 'ai_estimate'}
                      sourceLabel={finalDraft.items[0]?.sourceLabel}
                      uncertaintyPct={finalDraft.uncertaintyPct}
                      size="md"
                    />
                    <Pressable
                      onPress={() => {
                        setFinalDraft(null);
                        setPhotoUris([]);
                        setDetectedDishNames([]);
                        setScanProgress(0);
                        setScanStep(0);
                        setEditingGramId(null);
                        setEditingGramText('');
                        setCostInput('');
                        itemBaseRef.current = {};
                      }}
                    >
                      <Text style={styles.rescanLink}>Start over</Text>
                    </Pressable>
                  </View>
                </View>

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

                {/* 1-Tap SG Hawker Modifiers */}
                <View style={styles.modifierSection}>
                  <Text style={styles.fieldLabel}>SG HAWKER MODIFIERS</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.modifierScroll}
                  >
                    {SG_HAWKER_MODIFIERS.map((mod) => {
                      const active = finalDraft.items.some((i) => i.matchedFoodId === mod.id);
                      const isCut = mod.calories < 0;
                      return (
                        <Pressable
                          key={mod.id}
                          onPress={() => handleToggleHawkerModifier(mod)}
                          style={({ pressed }) => [
                            styles.modifierChip,
                            active &&
                              (isCut ? styles.modifierChipCutActive : styles.modifierChipAddActive),
                            pressed && styles.pressedSubtle,
                          ]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={mod.chipLabel}
                        >
                          {active && (
                            <CheckIcon
                              size={12}
                              color={isCut ? colors.success : colors.primaryDark}
                            />
                          )}
                          <Text
                            style={[
                              styles.modifierChipText,
                              active &&
                                (isCut
                                  ? styles.modifierChipCutTextActive
                                  : styles.modifierChipAddTextActive),
                            ]}
                          >
                            {mod.chipLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>

                <View style={styles.itemsHeader}>
                  <Text style={styles.fieldLabel}>ITEMS ({finalDraft.items.length})</Text>
                  <Pressable
                    onPress={() => setAddingToReview(true)}
                    style={styles.addItemLink}
                  >
                    <PlusIcon size={14} color={colors.primary} />
                    <Text style={styles.addItemLinkText}>Add SG item</Text>
                  </Pressable>
                </View>

                {finalDraft.items.map((item) => {
                  const isModifier = isHawkerModifierItem(item);
                  const isEditingGrams = editingGramId === item.id;
                  const canAdjustGrams = !isModifier && item.grams > 0;
                  const isCutMod = isModifier && item.calories < 0;
                  return (
                    <View
                      key={item.id}
                      style={[styles.itemCard, isModifier && styles.modifierItemCard]}
                    >
                      <View style={styles.itemTop}>
                        <View style={styles.itemInfo}>
                          <Text style={styles.itemName}>{item.name}</Text>
                          <Text style={styles.itemServing}>
                            {item.grams > 0 ? `${Math.round(item.grams)}g · ` : ''}
                            {item.portionLabel}
                            {!isModifier && Math.abs(item.portionMultiplier - 1) >= 0.05
                              ? ` · ${item.portionMultiplier}×`
                              : ''}
                          </Text>
                        </View>
                        <View style={styles.itemRight}>
                          <Text
                            style={[
                              styles.itemKcal,
                              isModifier && {
                                color: isCutMod ? colors.success : colors.primaryDark,
                              },
                            ]}
                          >
                            {isModifier
                              ? `${formatSignedDelta(item.calories, ' kcal')}`
                              : `${Math.round(item.calories)} kcal`}
                          </Text>
                          {finalDraft.items.length > 1 && (
                            <Pressable
                              onPress={() => {
                                void Haptics.selectionAsync().catch(() => {});
                                delete itemBaseRef.current[item.id];
                                if (editingGramId === item.id) {
                                  setEditingGramId(null);
                                  setEditingGramText('');
                                }
                                setFinalDraft((prev) => {
                                  if (!prev) return null;
                                  return recalcDraft({
                                    ...prev,
                                    items: prev.items.filter((i) => i.id !== item.id),
                                  });
                                });
                              }}
                              hitSlop={8}
                              accessibilityLabel={`Remove ${item.name}`}
                            >
                              <TrashIcon size={15} color={colors.inkMuted} />
                            </Pressable>
                          )}
                        </View>
                      </View>

                      <View style={styles.itemMetaRow}>
                        <UncertaintyBadge
                          source={item.source}
                          sourceLabel={item.sourceLabel}
                          uncertaintyPct={item.uncertaintyPct}
                          showUncertainty={!isModifier}
                        />
                        <Text style={styles.itemMacros}>
                          {isModifier
                            ? `P ${formatSignedDelta(item.proteinG, 'g')} · C ${formatSignedDelta(item.carbsG, 'g')} · F ${formatSignedDelta(item.fatG, 'g')}`
                            : `P ${Math.round(item.proteinG)}g · C ${Math.round(item.carbsG)}g · F ${Math.round(item.fatG)}g`}
                        </Text>
                      </View>

                      {!isModifier && (
                        <>
                          <View style={styles.multiplierRow}>
                            {MULTIPLIERS.map((m) => {
                              const active = Math.abs(item.portionMultiplier - m) < 0.05;
                              return (
                                <Pressable
                                  key={m}
                                  onPress={() => handleRescaleItemMultiplier(item.id, m)}
                                  style={[styles.multPill, active && styles.multPillActive]}
                                >
                                  <Text style={[styles.multText, active && styles.multTextActive]}>
                                    {m}×
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>

                          {canAdjustGrams && (
                            <View style={styles.gramControlRow}>
                              <Text style={styles.gramControlLabel}>Weight</Text>
                              <View style={styles.gramStepper}>
                                <Pressable
                                  onPress={() =>
                                    handleSetItemGrams(
                                      item.id,
                                      Math.max(5, Math.round(item.grams) - GRAM_STEP),
                                    )
                                  }
                                  style={({ pressed }) => [
                                    styles.gramStepBtn,
                                    pressed && styles.pressedSubtle,
                                  ]}
                                  accessibilityLabel={`Decrease ${item.name} weight by 25 grams`}
                                >
                                  <Text style={styles.gramStepText}>−{GRAM_STEP}g</Text>
                                </Pressable>

                                {isEditingGrams ? (
                                  <View style={styles.gramInputWrap}>
                                    <TextInput
                                      value={editingGramText}
                                      onChangeText={(t) =>
                                        setEditingGramText(t.replace(/[^\d]/g, ''))
                                      }
                                      keyboardType="number-pad"
                                      returnKeyType="done"
                                      autoFocus
                                      selectTextOnFocus
                                      maxLength={4}
                                      onSubmitEditing={() => handleCommitGramEdit(item.id)}
                                      onBlur={() => handleCommitGramEdit(item.id)}
                                      style={styles.gramInput}
                                      accessibilityLabel={`Weight in grams for ${item.name}`}
                                    />
                                    <Text style={styles.gramInputSuffix}>g</Text>
                                  </View>
                                ) : (
                                  <Pressable
                                    onPress={() => {
                                      void Haptics.selectionAsync().catch(() => {});
                                      setEditingGramId(item.id);
                                      setEditingGramText(String(Math.round(item.grams)));
                                    }}
                                    style={({ pressed }) => [
                                      styles.gramValuePill,
                                      pressed && styles.pressedSubtle,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Edit weight in grams for ${item.name}, currently ${Math.round(item.grams)} grams`}
                                  >
                                    <Text style={styles.gramValueText}>
                                      {Math.round(item.grams)}g
                                    </Text>
                                  </Pressable>
                                )}

                                <Pressable
                                  onPress={() =>
                                    handleSetItemGrams(
                                      item.id,
                                      Math.round(item.grams) + GRAM_STEP,
                                    )
                                  }
                                  style={({ pressed }) => [
                                    styles.gramStepBtn,
                                    pressed && styles.pressedSubtle,
                                  ]}
                                  accessibilityLabel={`Increase ${item.name} weight by 25 grams`}
                                >
                                  <Text style={styles.gramStepText}>+{GRAM_STEP}g</Text>
                                </Pressable>
                              </View>
                            </View>
                          )}
                        </>
                      )}
                    </View>
                  );
                })}

                {finalDraft.reasoning ? (
                  <View style={styles.reasoningBox}>
                    <View style={styles.reasoningHead}>
                      <SparklesIcon size={14} color={colors.primary} />
                      <Text style={styles.reasoningTitle}>Estimation notes</Text>
                    </View>
                    <Text style={styles.reasoningText}>{finalDraft.reasoning}</Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <>
                {/* SNAP / GALLERY */}
                {!addingToReview && mode === 'snap' && (
                  <View style={styles.modeCard}>
                    {photoUris.length > 0 ? (
                      <View style={styles.multiPhotoSection}>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.multiPhotoStrip}
                        >
                          {photoUris.map((uri, idx) => (
                            <View key={`${uri}-${idx}`} style={styles.multiPhotoCard}>
                              <Image
                                source={{ uri }}
                                style={styles.multiPhotoImg}
                                resizeMode="cover"
                              />
                              <View style={styles.photoIndexBadge}>
                                <Text style={styles.photoIndexBadgeText}>{idx + 1}</Text>
                              </View>
                              <Pressable
                                onPress={() => handleRemovePhoto(idx)}
                                hitSlop={6}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove photo ${idx + 1}`}
                                style={styles.removePhotoBtnSmall}
                              >
                                <XIcon size={13} color={colors.inkInverse} strokeWidth={2.6} />
                              </Pressable>
                            </View>
                          ))}

                          {photoUris.length < MAX_SNAP_PHOTOS && (
                            <Pressable
                              onPress={handlePromptAddPhoto}
                              accessibilityRole="button"
                              accessibilityLabel="Add dish or drink photo"
                              style={({ pressed }) => [
                                styles.addPhotoTile,
                                pressed && styles.pressedSubtle,
                              ]}
                            >
                              <View style={styles.addPhotoTileIcon}>
                                <PlusIcon size={18} color={colors.primaryDark} strokeWidth={2.3} />
                              </View>
                              <Text style={styles.addPhotoTileText}>Add Dish /{'\n'}Drink</Text>
                            </Pressable>
                          )}
                        </ScrollView>

                        <Text style={styles.multiPhotoHelper}>
                          Add up to 4 photos (main dish, sides, drink) — Kaki combines them into one meal.
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.cameraDropzone}>
                        <View style={styles.dropzoneIcon}>
                          <CameraIcon size={28} color={colors.primary} />
                        </View>
                        <Text style={styles.dropzoneTitle}>Snap your hawker plate or drink</Text>
                        <Text style={styles.dropzoneSub}>
                          Add up to 4 photos (main dish, sides, drink) — Kaki combines them into one meal.
                        </Text>
                      </View>
                    )}

                    <View style={styles.snapActions}>
                      <Pressable
                        onPress={() => void handlePickCamera()}
                        disabled={photoUris.length >= MAX_SNAP_PHOTOS}
                        style={({ pressed }) => [
                          styles.primaryBtn,
                          styles.flex,
                          photoUris.length >= MAX_SNAP_PHOTOS && styles.btnDisabled,
                          pressed && styles.primaryBtnPressed,
                        ]}
                      >
                        <CameraIcon size={17} color={colors.inkInverse} />
                        <Text style={styles.primaryBtnText}>Take Photo</Text>
                      </Pressable>

                      <Pressable
                        onPress={() => void handlePickGallery()}
                        disabled={photoUris.length >= MAX_SNAP_PHOTOS}
                        style={({ pressed }) => [
                          styles.secondaryBtn,
                          styles.flex,
                          photoUris.length >= MAX_SNAP_PHOTOS && styles.btnDisabled,
                          pressed && styles.pressedSubtle,
                        ]}
                      >
                        <GalleryIcon size={17} color={colors.ink} />
                        <Text style={styles.secondaryBtnText}>Library</Text>
                      </Pressable>
                    </View>

                    <Text style={styles.fieldLabel}>OPTIONAL HINT (SINGLISH / MANDARIN OK)</Text>
                    <TextInput
                      value={photoCaption}
                      onChangeText={setPhotoCaption}
                      placeholder='e.g. "less rice, extra chilli, kopi o kosong"'
                      placeholderTextColor={colors.inkMuted}
                      style={styles.input}
                    />

                    {photoUris.length > 0 && (
                      <Pressable
                        onPress={() =>
                          void runAnalysis({
                            imageUri: photoUris[0],
                            imageUris: photoUris,
                            text: photoCaption.trim() || undefined,
                          })
                        }
                        disabled={isAnalyzing}
                        style={({ pressed }) => [
                          styles.primaryBtn,
                          isAnalyzing && styles.btnDisabled,
                          pressed && styles.primaryBtnPressed,
                        ]}
                      >
                        <SparklesIcon size={16} color={colors.inkInverse} />
                        <Text style={styles.primaryBtnText}>
                          {isAnalyzing
                            ? 'Analysing…'
                            : photoUris.length > 1
                              ? `Analyse ${photoUris.length} Photos`
                              : 'Analyse Photo'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                )}

                {/* QUICK TYPE */}
                {!addingToReview && mode === 'type' && (
                  <View style={styles.modeCard}>
                    <Text style={styles.fieldLabel}>DESCRIBE YOUR MEAL</Text>
                    <TextInput
                      value={mealText}
                      onChangeText={setMealText}
                      placeholder="e.g. Roasted chicken rice + kopi o kosong"
                      placeholderTextColor={colors.inkMuted}
                      multiline
                      numberOfLines={3}
                      textAlignVertical="top"
                      style={[styles.input, styles.multilineInput]}
                    />

                    <Text style={styles.fieldLabel}>1-TAP SINGAPORE PRESETS</Text>
                    <View style={styles.presetsWrap}>
                      {PRESET_MEALS.map((preset) => (
                        <Pressable
                          key={preset}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => {});
                            setMealText(preset);
                            void runAnalysis({ text: preset });
                          }}
                          style={({ pressed }) => [styles.presetChip, pressed && styles.pressedSubtle]}
                        >
                          <Text style={styles.presetText}>{preset}</Text>
                        </Pressable>
                      ))}
                    </View>

                    <Pressable
                      onPress={() => {
                        if (!mealText.trim()) {
                          setFriendlyError('Type a meal description or tap a preset above.');
                          return;
                        }
                        void runAnalysis({ text: mealText.trim() });
                      }}
                      disabled={isAnalyzing}
                      style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
                    >
                      <SparklesIcon size={16} color={colors.inkInverse} />
                      <Text style={styles.primaryBtnText}>
                        {isAnalyzing ? 'Analysing…' : 'Analyse Meal'}
                      </Text>
                    </Pressable>
                  </View>
                )}

                {/* BARCODE */}
                {!addingToReview && mode === 'barcode' && (
                  <View style={styles.modeCard}>
                    {cameraPermission?.granted ? (
                      <View style={styles.scannerBox}>
                        <CameraView
                          style={StyleSheet.absoluteFill}
                          facing="back"
                          barcodeScannerSettings={{
                            barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'],
                          }}
                          onBarcodeScanned={barcodeLocked ? undefined : handleBarcodeScanned}
                        />
                        <View style={styles.scannerOverlay} pointerEvents="none">
                          <View style={styles.scannerReticle} />
                          <Text style={styles.scannerHint}>Align barcode inside frame</Text>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.cameraDropzone}>
                        <View style={[styles.dropzoneIcon, { backgroundColor: colors.fatSoft }]}>
                          <BarcodeIcon size={28} color={colors.fatDark} />
                        </View>
                        <Text style={styles.dropzoneTitle}>Scan packaged food barcode</Text>
                        <Text style={styles.dropzoneSub}>
                          Powered by Open Food Facts v2. Enable camera or type the EAN number below.
                        </Text>
                        <Pressable
                          onPress={() => void requestCameraPermission()}
                          style={styles.secondaryBtn}
                        >
                          <Text style={styles.secondaryBtnText}>Enable Camera Scanner</Text>
                        </Pressable>
                      </View>
                    )}

                    <Text style={styles.fieldLabel}>MANUAL BARCODE (EAN-13 / UPC)</Text>
                    <View style={styles.barcodeRow}>
                      <TextInput
                        value={barcodeInput}
                        onChangeText={(t) => {
                          setBarcodeInput(t);
                          setBarcodeLocked(false);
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
                        placeholder="Search HPB SG, hawker, McDonald's, Ya Kun…"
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
                          ? `${searchResults.length} MATCHES · UPDATING…`
                          : `${searchResults.length} MATCHES`}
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
                          {showCustomFoodForm ? 'Close' : 'Custom Food'}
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
                          <Text style={styles.primaryBtnText}>Add to Meal</Text>
                        </Pressable>
                      </View>
                    )}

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
                          <View style={styles.resultBottom}>
                            <UncertaintyBadge
                              source={item.source}
                              sourceLabel={item.chainName || undefined}
                              uncertaintyPct={item.source === 'sg_chain' ? 5 : 6}
                            />
                            <Text style={styles.resultMacros}>
                              {item.servingDesc} · P{Math.round(item.proteinG)} C{Math.round(item.carbsG)} F{Math.round(item.fatG)}
                            </Text>
                          </View>
                        </Pressable>
                      ))
                    )}
                  </View>
                )}
              </>
            )}
          </ScrollView>

          {/* Sticky Footer CTA when reviewing draft */}
          {showReview && finalDraft && (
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
                    : `Save to Log · ${Math.round(finalDraft.totalCalories)} kcal`}
                </Text>
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  enginePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  engineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  engineText: {
    fontSize: 10.5,
    fontWeight: '700',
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
    height: 152,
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
  scanProgressHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  scanHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  pulseDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  scanProgressTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
  },
  scanPctPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  scanPctText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
    ...tabularNums,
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
  stepsList: {
    gap: 9,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleDone: {
    backgroundColor: colors.protein,
    borderColor: colors.protein,
  },
  stepCircleActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  stepSpinner: {
    transform: [{ scale: 0.58 }],
  },
  stepIdleDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.borderStrong,
  },
  stepLabel: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  stepLabelDone: {
    color: colors.inkSecondary,
    fontWeight: '600',
  },
  stepLabelActive: {
    color: colors.ink,
    fontWeight: '700',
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
  cameraDropzone: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    borderStyle: 'dashed',
    backgroundColor: colors.surfaceWarm,
    gap: spacing.sm,
  },
  dropzoneIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  dropzoneTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  dropzoneSub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  multiPhotoSection: {
    gap: spacing.sm,
  },
  multiPhotoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  multiPhotoCard: {
    width: 112,
    height: 112,
    borderRadius: radii.lg,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  multiPhotoImg: {
    width: '100%',
    height: '100%',
  },
  photoIndexBadge: {
    position: 'absolute',
    top: 7,
    left: 7,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.scrimDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoIndexBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  removePhotoBtnSmall: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.scrimDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoTile: {
    width: 104,
    height: 112,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    backgroundColor: colors.surfaceWarm,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.xs,
  },
  addPhotoTileIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoTileText: {
    fontSize: 11.5,
    lineHeight: 14.5,
    fontWeight: '700',
    color: colors.primaryDark,
    textAlign: 'center',
  },
  multiPhotoHelper: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  snapActions: {
    flexDirection: 'row',
    gap: spacing.sm,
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
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 13,
    paddingHorizontal: spacing.md,
  },
  secondaryBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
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
  scannerBox: {
    height: 220,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  scannerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  scannerReticle: {
    width: 220,
    height: 110,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: 'rgba(232,93,42,0.08)',
  },
  scannerHint: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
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
  resultBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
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
  reviewPhoto: {
    width: '100%',
    height: 190,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSubtle,
  },
  reviewPhotoStrip: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  reviewPhotoCard: {
    width: 148,
    height: 132,
    borderRadius: radii.lg,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewPhotoStripImg: {
    width: '100%',
    height: '100%',
  },
  reviewMetaCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadows.card,
  },
  reviewTitleInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  mealTypeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  mealTypeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  mealTypeChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkSecondary,
  },
  totalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: '#F0DEC8',
  },
  totalCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  totalKcal: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
    ...tabularNums,
  },
  totalMacro: {
    fontSize: 16,
    fontWeight: '700',
    ...tabularNums,
  },
  totalUnit: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  totalPipe: {
    width: 1,
    height: 24,
    backgroundColor: '#E8D6C3',
  },
  reviewConfidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  rescanLink: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  itemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addItemLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addItemLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  itemCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    ...shadows.soft,
  },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  itemInfo: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  itemServing: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  itemRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  itemKcal: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  itemMacros: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  multiplierRow: {
    flexDirection: 'row',
    gap: 6,
  },
  multPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  multPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  multText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  multTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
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
  modifierSection: {
    gap: 6,
  },
  modifierScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  modifierChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  modifierChipCutActive: {
    backgroundColor: colors.successSoft,
    borderColor: colors.successBorder,
  },
  modifierChipAddActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  modifierChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  modifierChipCutTextActive: {
    color: colors.success,
    fontWeight: '700',
  },
  modifierChipAddTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  modifierItemCard: {
    backgroundColor: colors.surfaceWarm,
    borderColor: colors.border,
  },
  gramControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  gramControlLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  gramStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  gramStepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  gramStepText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  gramValuePill: {
    minWidth: 68,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  gramValueText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  gramInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 68,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  gramInput: {
    minWidth: 34,
    padding: 0,
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'right',
    ...tabularNums,
  },
  gramInputSuffix: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
    marginLeft: 1,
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
  reasoningBox: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#EDE2D4',
    padding: spacing.md,
    gap: 4,
  },
  reasoningHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reasoningTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  reasoningText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.inkSecondary,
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
