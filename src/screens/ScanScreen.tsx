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
  const totalCalories = Math.round(draft.items.reduce((s, i) => s + i.calories, 0));
  const totalProteinG = round1(draft.items.reduce((s, i) => s + i.proteinG, 0));
  const totalCarbsG = round1(draft.items.reduce((s, i) => s + i.carbsG, 0));
  const totalFatG = round1(draft.items.reduce((s, i) => s + i.fatG, 0));
  const weightSum = draft.items.reduce((s, i) => s + Math.max(1, i.calories), 0);
  const uncertaintyPct =
    weightSum > 0
      ? Math.round(
          draft.items.reduce((s, i) => s + i.uncertaintyPct * Math.max(1, i.calories), 0) /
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

function rescaleItem(item: MealItem, nextMult: number): MealItem {
  const prev = item.portionMultiplier > 0 ? item.portionMultiplier : 1;
  const factor = nextMult / prev;
  return {
    ...item,
    portionMultiplier: nextMult,
    grams: Math.round(item.grams * factor),
    calories: Math.round(item.calories * factor),
    proteinG: round1(item.proteinG * factor),
    carbsG: round1(item.carbsG * factor),
    fatG: round1(item.fatG * factor),
  };
}

export function ScanScreen({ visible, initialMode, onClose, onSaved }: ScanScreenProps) {
  const {
    providerConfig,
    toolDeps,
    selectedDateKey,
    saveMeal,
    recordProScanUsed,
  } = useApp();

  const [mode, setMode] = useState<ScanInitialMode>(initialMode);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [mealText, setMealText] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [barcodeLocked, setBarcodeLocked] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [chainFilter, setChainFilter] = useState('All');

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
    }
  }, [visible, initialMode]);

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
    const q = searchQuery.trim();
    if (chainFilter !== 'All') {
      return lookupChainMenu(chainFilter, q).slice(0, 25);
    }
    if (!q) {
      return searchSgFoodDb('chicken rice', 12);
    }
    return searchSgFoodDb(q, 25);
  }, [searchQuery, chainFilter]);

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
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not analyse meal.';
        setAnalysisError(msg);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        setIsAnalyzing(false);
      }
    },
    [providerConfig, toolDeps, recordProScanUsed],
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
        'Camera is not available on this device/simulator. Pick a meal photo from your library or try Quick Type.',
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
                      }}
                    >
                      <Text style={styles.rescanLink}>Start over</Text>
                    </Pressable>
                  </View>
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

                {finalDraft.items.map((item) => (
                  <View key={item.id} style={styles.itemCard}>
                    <View style={styles.itemTop}>
                      <View style={styles.itemInfo}>
                        <Text style={styles.itemName}>{item.name}</Text>
                        <Text style={styles.itemServing}>
                          {item.grams > 0 ? `${Math.round(item.grams)}g · ` : ''}
                          {item.portionLabel}
                        </Text>
                      </View>
                      <View style={styles.itemRight}>
                        <Text style={styles.itemKcal}>{Math.round(item.calories)} kcal</Text>
                        {finalDraft.items.length > 1 && (
                          <Pressable
                            onPress={() => {
                              void Haptics.selectionAsync().catch(() => {});
                              setFinalDraft((prev) => {
                                if (!prev) return null;
                                return recalcDraft({
                                  ...prev,
                                  items: prev.items.filter((i) => i.id !== item.id),
                                });
                              });
                            }}
                            hitSlop={8}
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
                      />
                      <Text style={styles.itemMacros}>
                        P {Math.round(item.proteinG)}g · C {Math.round(item.carbsG)}g · F{' '}
                        {Math.round(item.fatG)}g
                      </Text>
                    </View>

                    <View style={styles.multiplierRow}>
                      {MULTIPLIERS.map((m) => {
                        const active = Math.abs(item.portionMultiplier - m) < 0.05;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => {
                              void Haptics.selectionAsync().catch(() => {});
                              setFinalDraft((prev) => {
                                if (!prev) return null;
                                return recalcDraft({
                                  ...prev,
                                  items: prev.items.map((i) =>
                                    i.id === item.id ? rescaleItem(i, m) : i,
                                  ),
                                });
                              });
                            }}
                            style={[styles.multPill, active && styles.multPillActive]}
                          >
                            <Text style={[styles.multText, active && styles.multTextActive]}>
                              {m}×
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}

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
                        <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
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

                    <Text style={styles.fieldLabel}>
                      {searchResults.length} MATCHES
                    </Text>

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
