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
const SEARCH_DEBOUNCE_MS = 140;
const GRAM_STEP = 25;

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
      return { label: 'Gemini Free Key', color: colors.protein, bg: colors.proteinSoft };
    case 'deepseek_byok':
      return { label: 'DeepSeek Key', color: colors.fatDark, bg: colors.fatSoft };
    case 'openrouter_paid':
      return { label: 'Pro OpenRouter', color: colors.primaryDark, bg: colors.primarySoft };
    default:
      return { label: 'Offline SG DB', color: colors.carbsDark, bg: colors.carbsSoft };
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
    saveMeal,
    recordProScanUsed,
    refreshCloudUsage,
  } = useApp();

  const [mode, setMode] = useState<ScanInitialMode>(initialMode);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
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
  const itemBaseRef = useRef<Record<string, MealItem>>({});

  // Streaming state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [toolChips, setToolChips] = useState<Array<{ name: string; summary: string }>>([]);
  const [streamTokens, setStreamTokens] = useState('');
  const [partialDraft, setPartialDraft] = useState<Partial<MealDraft> | null>(null);
  const [finalDraft, setFinalDraft] = useState<MealDraft | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Adding extra item from search while keeping review open
  const [addingToReview, setAddingToReview] = useState(false);

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setBarcodeLocked(false);
      setAnalysisError(null);
      setAddingToReview(false);
    } else {
      // Reset ephemeral draft on dismiss
      setIsAnalyzing(false);
      setStatusMessage('');
      setToolChips([]);
      setStreamTokens('');
      setPartialDraft(null);
      setFinalDraft(null);
      setPhotoUri(null);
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
      itemBaseRef.current = {};
    }
  }, [visible, initialMode]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!isAnalyzing) {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.35, duration: 550, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 550, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isAnalyzing, pulseAnim]);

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
    async (input: { text?: string; imageUri?: string; barcode?: string; notes?: string }) => {
      setIsAnalyzing(true);
      setAnalysisError(null);
      setStatusMessage('Preparing SG nutrition lookup…');
      setToolChips([]);
      setStreamTokens('');
      setPartialDraft(null);
      setFinalDraft(null);
      setEditingGramId(null);
      itemBaseRef.current = {};

      const handleEvent = (event: StreamEvent) => {
        switch (event.type) {
          case 'status':
            setStatusMessage(event.message);
            break;
          case 'tool_call':
            setToolChips((prev) => {
              const label = event.name;
              if (prev.some((c) => c.name === label && c.summary === 'Running…')) return prev;
              return [...prev.slice(-4), { name: label, summary: 'Running…' }];
            });
            break;
          case 'tool_result':
            setToolChips((prev) => {
              const next = [...prev];
              const idx = next.findIndex((c) => c.name === event.name && c.summary === 'Running…');
              if (idx >= 0) {
                next[idx] = { name: event.name, summary: event.summary };
              } else {
                next.push({ name: event.name, summary: event.summary });
              }
              return next.slice(-5);
            });
            break;
          case 'token':
            setStreamTokens((prev) => (prev + event.text).slice(-600));
            break;
          case 'partial_meal':
            setPartialDraft(event.draft);
            break;
          case 'final_meal':
            setFinalDraft(recalcDraft(event.draft));
            setPartialDraft(null);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => {},
            );
            break;
          case 'error':
            setAnalysisError(event.message);
            break;
        }
      };

      try {
        await analyzeMealStream(
          {
            ...input,
            mealType: inferDefaultMealType(),
          },
          providerConfig,
          toolDeps,
          handleEvent,
        );
        if (providerConfig.mode === 'openrouter_paid') {
          void recordProScanUsed();
          void refreshCloudUsage();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not analyse meal.';
        setAnalysisError(msg);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        setIsAnalyzing(false);
      }
    },
    [providerConfig, toolDeps, recordProScanUsed, refreshCloudUsage],
  );

  const handlePickCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Camera Permission Needed',
          'Allow camera access in Settings or pick a photo from your library.',
        );
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.78,
        allowsEditing: false,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        setPhotoUri(res.assets[0].uri);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        void runAnalysis({
          imageUri: res.assets[0].uri,
          text: photoCaption.trim() || undefined,
        });
      }
    } catch {
      Alert.alert(
        'Camera Unavailable',
        'Camera is not available on this device. Pick a meal photo from your library or try Quick Type.',
      );
    }
  };

  const handlePickGallery = async () => {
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
      });
      if (!res.canceled && res.assets[0]?.uri) {
        setPhotoUri(res.assets[0].uri);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        void runAnalysis({
          imageUri: res.assets[0].uri,
          text: photoCaption.trim() || undefined,
        });
      }
    } catch (err) {
      Alert.alert(
        'Could not open gallery',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const handleBarcodeLookup = async (rawCode: string) => {
    const code = rawCode.replace(/[\s-]/g, '');
    if (!/^\d{8,14}$/.test(code)) {
      setAnalysisError('Enter a valid 8–14 digit barcode (e.g. 8888021200010).');
      return;
    }
    setBarcodeBusy(true);
    setAnalysisError(null);
    setStatusMessage(`Looking up barcode ${code} on Open Food Facts…`);
    try {
      const item = await lookupBarcode(code);
      if (!item) {
        setAnalysisError(`Barcode ${code} was not found in Open Food Facts. Try SG Search instead.`);
        setBarcodeLocked(false);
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
        reasoning: `Matched verified barcode ${code} via Open Food Facts.`,
        aiProvider: 'local_heuristic',
        aiModel: 'open-food-facts-v2',
      });
      itemBaseRef.current = {};
      setEditingGramId(null);
      setFinalDraft(draft);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      setAnalysisError('Network error looking up barcode. Try again or use SG Search.');
      setBarcodeLocked(false);
    } finally {
      setBarcodeBusy(false);
      setStatusMessage('');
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
      const meal: MealLog = {
        id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        loggedAt: new Date().toISOString(),
        dateKey: selectedDateKey,
        mealType: finalDraft.mealType,
        title: finalDraft.title.trim() || finalDraft.items[0].name,
        photoUri: photoUri ?? undefined,
        notes: finalDraft.reasoning || undefined,
        totalCalories: finalDraft.totalCalories,
        totalProteinG: finalDraft.totalProteinG,
        totalCarbsG: finalDraft.totalCarbsG,
        totalFatG: finalDraft.totalFatG,
        uncertaintyPct: finalDraft.uncertaintyPct,
        aiProvider: finalDraft.aiProvider,
        aiModel: finalDraft.aiModel,
        items: finalDraft.items,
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
            {/* Error Banner */}
            {analysisError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorTitle}>Heads up</Text>
                <Text style={styles.errorText}>{analysisError}</Text>
              </View>
            )}

            {/* Live Streaming Status Card */}
            {(isAnalyzing || barcodeBusy) && (
              <View style={styles.streamCard}>
                <View style={styles.streamTop}>
                  <Animated.View style={[styles.pulseDot, { opacity: pulseAnim }]} />
                  <Text style={styles.streamStatus}>
                    {statusMessage || 'Analysing meal…'}
                  </Text>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>

                {toolChips.length > 0 && (
                  <View style={styles.toolChipsWrap}>
                    {toolChips.map((chip, idx) => (
                      <View key={`${chip.name}-${idx}`} style={styles.toolChip}>
                        <Text style={styles.toolChipText}>
                          Tool: {chip.name}
                          {chip.summary && chip.summary !== 'Running…' ? ` · ${chip.summary}` : ''}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                {streamTokens.length > 0 && (
                  <View style={styles.tokenBox}>
                    <Text style={styles.tokenText} numberOfLines={5}>
                      {streamTokens}
                    </Text>
                  </View>
                )}

                {partialDraft?.items && partialDraft.items.length > 0 && (
                  <View style={styles.partialWrap}>
                    <Text style={styles.partialHeading}>
                      Detected items ({partialDraft.items.length})
                    </Text>
                    {partialDraft.items.map((item) => (
                      <View key={item.id} style={styles.partialRow}>
                        <Text style={styles.partialName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={styles.partialKcal}>{Math.round(item.calories)} kcal</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Editable Review Sheet */}
            {showReview && finalDraft ? (
              <View style={styles.reviewWrap}>
                {photoUri && (
                  <Image source={{ uri: photoUri }} style={styles.reviewPhoto} resizeMode="cover" />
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
                        setPhotoUri(null);
                        setToolChips([]);
                        setStreamTokens('');
                        setEditingGramId(null);
                        setEditingGramText('');
                        itemBaseRef.current = {};
                      }}
                    >
                      <Text style={styles.rescanLink}>Start over</Text>
                    </Pressable>
                  </View>
                </View>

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
                    {photoUri ? (
                      <View style={styles.photoPreviewWrap}>
                        <Image source={{ uri: photoUri }} style={styles.photoPreview} resizeMode="cover" />
                        <Pressable
                          onPress={() => setPhotoUri(null)}
                          style={styles.removePhotoBtn}
                        >
                          <XIcon size={16} color={colors.inkInverse} />
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.cameraDropzone}>
                        <View style={styles.dropzoneIcon}>
                          <CameraIcon size={28} color={colors.primary} />
                        </View>
                        <Text style={styles.dropzoneTitle}>Snap your hawker plate or drink</Text>
                        <Text style={styles.dropzoneSub}>
                          Uses your configured AI key (or local SG DB fallback when offline).
                        </Text>
                      </View>
                    )}

                    <View style={styles.snapActions}>
                      <Pressable
                        onPress={() => void handlePickCamera()}
                        style={({ pressed }) => [styles.primaryBtn, styles.flex, pressed && styles.primaryBtnPressed]}
                      >
                        <CameraIcon size={17} color={colors.inkInverse} />
                        <Text style={styles.primaryBtnText}>Take Photo</Text>
                      </Pressable>

                      <Pressable
                        onPress={() => void handlePickGallery()}
                        style={({ pressed }) => [styles.secondaryBtn, styles.flex, pressed && styles.pressedSubtle]}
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

                    {photoUri && (
                      <Pressable
                        onPress={() =>
                          void runAnalysis({
                            imageUri: photoUri,
                            text: photoCaption.trim() || undefined,
                          })
                        }
                        disabled={isAnalyzing}
                        style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
                      >
                        <SparklesIcon size={16} color={colors.inkInverse} />
                        <Text style={styles.primaryBtnText}>
                          {isAnalyzing ? 'Analysing…' : 'Analyse Photo'}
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
                          setAnalysisError('Type a meal description or tap a preset above.');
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
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 2,
  },
  errorTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.ink,
  },
  streamCard: {
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  streamTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  pulseDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  streamStatus: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
  },
  toolChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  toolChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  toolChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  tokenBox: {
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tokenText: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkSecondary,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  partialWrap: {
    gap: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#EDD9C8',
  },
  partialHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  partialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  partialName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: colors.ink,
  },
  partialKcal: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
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
  photoPreviewWrap: {
    position: 'relative',
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  photoPreview: {
    width: '100%',
    height: 220,
    backgroundColor: colors.surfaceSubtle,
  },
  removePhotoBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.scrimDark,
    alignItems: 'center',
    justifyContent: 'center',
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
