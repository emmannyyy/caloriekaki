import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  type AppStateStatus,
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
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import {
  CameraIcon,
  CheckIcon,
  ChevronLeftIcon,
  GalleryIcon,
  PlusIcon,
  ShieldIcon,
  TrashIcon,
  XIcon,
} from '../components/AppIcons';
import {
  PHYSIQUE_ANGLES,
  addPhysiqueEntry,
  authenticateVault,
  deletePhysiqueEntry,
  discardVaultDraft,
  getBeforeAfterPair,
  listPhysiqueEntries,
  listPhysiqueMonths,
  openPhysiqueVault,
  protectPhysiqueVault,
  wipePhysiqueVault,
  type BeforeAfterPair,
  type PhysiqueMonthSummary,
} from '../services/physiqueVault';
import {
  biometricShortCopy,
  keystoreName,
  phoneLabel,
  vaultHeroSubtitleCopy,
} from '../services/platformCopy';
import { setVaultPrivacyCover } from '../services/vaultProtection';
import { pageSheetTopInset } from '../theme/platform';
import { useHoldCelebrations, whileOpen } from '../features/journey/hold';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { PhysiqueAngle, PhysiqueEntry } from '../types';

export interface PhysiqueScreenProps {
  /** Optional back/close handler when presented outside a tab slot. */
  onClose?: () => void;
}

type TimelineScope = 'angle' | 'all';
type MonthPickerSlot = 'A' | 'B' | null;

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const ANGLE_META: Record<
  PhysiqueAngle,
  { label: string; shortLabel: string; guide: string }
> = {
  front: {
    label: 'Front',
    shortLabel: 'FRONT',
    guide: 'Face camera · Arms relaxed at sides · Even lighting',
  },
  side: {
    label: 'Side',
    shortLabel: 'SIDE',
    guide: '90° profile · Natural posture · Chin level',
  },
  back: {
    label: 'Back',
    shortLabel: 'BACK',
    guide: 'Back to camera · Heels together · Relax shoulders',
  },
};

/* -------------------------------------------------------------------------- */
/* Local crisp SVG icons & pose silhouette guides                             */
/* -------------------------------------------------------------------------- */

function VaultLockIcon({
  size = 28,
  color = colors.inkInverse,
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={5}
        y={10.5}
        width={14}
        height={10}
        rx={2.8}
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M8.2 10.5V7.8C8.2 5.7 9.9 4 12 4C14.1 4 15.8 5.7 15.8 7.8V10.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Circle cx={12} cy={15.2} r={1.25} fill={color} />
    </Svg>
  );
}

function TinyLockIcon({
  size = 11,
  color = colors.protein,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5} y={10.5} width={14} height={10} rx={2.5} stroke={color} strokeWidth={2.4} />
      <Path
        d="M8.5 10.5V7.8C8.5 5.87 10.07 4.3 12 4.3C13.93 4.3 15.5 5.87 15.5 7.8V10.5"
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function FaceIdIcon({
  size = 19,
  color = colors.inkInverse,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8.5V6.5C4 5.12 5.12 4 6.5 4H8.5M15.5 4H17.5C18.88 4 20 5.12 20 6.5V8.5M20 15.5V17.5C20 18.88 18.88 20 17.5 20H15.5M8.5 20H6.5C5.12 20 4 18.88 4 17.5V15.5"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
      <Line x1={9} y1={9.2} x2={9} y2={11} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
      <Line x1={15} y1={9.2} x2={15} y2={11} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
      <Path
        d="M12.2 9.4V12.6C12.2 13.05 11.85 13.4 11.4 13.4H11"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
      <Path
        d="M9 15.6C9.75 16.55 10.8 17 12 17C13.2 17 14.25 16.55 15 15.6"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function AngleSilhouetteGuide({
  angle,
  color = colors.inkMuted,
  overlay = false,
}: {
  angle: PhysiqueAngle;
  color?: string;
  overlay?: boolean;
}) {
  const stroke = overlay ? 'rgba(255,255,255,0.82)' : color;
  const guideStroke = overlay ? 'rgba(255,255,255,0.42)' : colors.borderStrong;

  return (
    <Svg width="100%" height="100%" viewBox="0 0 180 240" fill="none">
      {/* Corner framing brackets */}
      <Path
        d="M18 34V18H34M146 18H162V34M162 206V222H146M34 222H18V206"
        stroke={guideStroke}
        strokeWidth={1.5}
        strokeLinecap="round"
      />
      {/* Plumb line + shoulder/hip horizon ticks */}
      <Line
        x1={90}
        y1={24}
        x2={90}
        y2={216}
        stroke={guideStroke}
        strokeWidth={1}
        strokeDasharray="4 5"
      />
      <Line
        x1={38}
        y1={72}
        x2={142}
        y2={72}
        stroke={guideStroke}
        strokeWidth={1}
        strokeDasharray="3 5"
      />
      <Line
        x1={48}
        y1={142}
        x2={132}
        y2={142}
        stroke={guideStroke}
        strokeWidth={1}
        strokeDasharray="3 5"
      />

      {angle === 'side' ? (
        <>
          <Circle cx={92} cy={46} r={14} stroke={stroke} strokeWidth={1.6} />
          <Path
            d="M84 62C76 68 74 88 76 112C77 124 80 134 78 148L76 206M98 62C104 70 105 86 102 104C99 120 108 134 103 150L99 206"
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <Path
            d="M88 78C92 98 92 118 89 138"
            stroke={stroke}
            strokeWidth={1.4}
            strokeLinecap="round"
            opacity={0.75}
          />
        </>
      ) : (
        <>
          <Circle cx={90} cy={46} r={14} stroke={stroke} strokeWidth={1.6} />
          <Path
            d="M81 60C74 63 62 67 56 76C50 86 48 110 47 136M99 60C106 63 118 67 124 76C130 86 132 110 133 136"
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <Path
            d="M66 84L69 122C70 132 67 142 66 154L68 208M114 84L111 122C110 132 113 142 114 154L112 208"
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <Path
            d="M90 156L84 208M90 156L96 208"
            stroke={stroke}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          {angle === 'back' && (
            <Path
              d="M77 78L90 92L103 78"
              stroke={stroke}
              strokeWidth={1.3}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.7}
            />
          )}
        </>
      )}
    </Svg>
  );
}

function CompareGhostIcon({ size = 20, color = colors.inkMuted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.5} y={4.5} width={7} height={15} rx={2} stroke={color} strokeWidth={1.6} />
      <Rect x={13.5} y={4.5} width={7} height={15} rx={2} stroke={color} strokeWidth={1.6} />
      <Line x1={12} y1={3} x2={12} y2={21} stroke={color} strokeWidth={1.2} strokeDasharray="2 2.5" />
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Formatting helpers                                                         */
/* -------------------------------------------------------------------------- */

function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  return `${MONTH_NAMES[monthIdx] ?? match[2]} ${year}`;
}

function formatShortDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const day = Number(match[3]);
  const monthIdx = Number(match[2]) - 1;
  return `${day} ${MONTH_NAMES[monthIdx] ?? match[2]}`;
}

function formatFullDate(isoOrDateKey: string): string {
  const parsed = new Date(isoOrDateKey);
  if (Number.isNaN(parsed.getTime())) return isoOrDateKey;
  const day = parsed.getDate();
  const month = MONTH_NAMES[parsed.getMonth()] ?? '';
  const year = parsed.getFullYear();
  return `${day} ${month} ${year}`;
}

function formatSignedDelta(delta: number | undefined, unit: string): string {
  if (delta === undefined || !Number.isFinite(delta)) return '—';
  const abs = Math.abs(delta).toFixed(1);
  if (delta > 0) return `+${abs} ${unit}`;
  if (delta < 0) return `−${abs} ${unit}`;
  return `0.0 ${unit}`;
}

function parseOptionalPositiveNumber(raw: string): { valid: boolean; value?: number } {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return { valid: true, value: undefined };
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0 || num > 400) {
    return { valid: false };
  }
  return { valid: true, value: Math.round(num * 10) / 10 };
}

function isRenderableUri(uri: string | undefined): uri is string {
  return Boolean(uri && !uri.startsWith('memory://'));
}

/* -------------------------------------------------------------------------- */
/* Reusable thumbnail / photo frame                                           */
/* -------------------------------------------------------------------------- */

function VaultPhoto({
  entry,
  style,
  broken,
  onBroken,
}: {
  entry: PhysiqueEntry;
  style?: object;
  broken: boolean;
  onBroken: (id: string) => void;
}) {
  if (!isRenderableUri(entry.localFilePath) || broken) {
    return (
      <View style={[styles.photoFallback, style]}>
        <AngleSilhouetteGuide angle={entry.angle} color={colors.inkMuted} />
        <Text style={styles.photoFallbackLabel}>On this phone</Text>
      </View>
    );
  }
  return (
    <Image
      source={{ uri: entry.localFilePath }}
      style={[styles.photoImage, style]}
      resizeMode="cover"
      onError={() => onBroken(entry.id)}
    />
  );
}

/** Hides the vault in the app switcher. */
function PrivacyCover() {
  return (
    <View style={[StyleSheet.absoluteFill, styles.privacyCover]}>
      <TinyLockIcon size={36} />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Main Screen                                                                */
/* -------------------------------------------------------------------------- */

export function PhysiqueScreen({ onClose }: PhysiqueScreenProps) {
  const insets = useSafeAreaInsets();
  const appStateRef = useRef<AppStateStatus | string | null | undefined>(AppState.currentState);
  const loadGenRef = useRef(0);
  const askingPermissionRef = useRef(false);

  // Security & lock state — locked by default on every mount
  const [locked, setLockedState] = useState(true);
  const lockedRef = useRef(true);
  const setLocked = useCallback((next: boolean) => {
    lockedRef.current = next;
    setLockedState(next);
    void setVaultPrivacyCover(!next);
  }, []);
  /** True whenever the app isn't in front. */
  const [covered, setCovered] = useState(false);
  /** Set only once iOS confirms it, so the screen never promises more than is true. */
  const [outOfBackups, setOutOfBackups] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authUnavailableMsg, setAuthUnavailableMsg] = useState<string | null>(null);
  const [unlockedWithoutBiometrics, setUnlockedWithoutBiometrics] = useState(false);

  // Vault data (kept strictly empty while locked)
  const [loadingData, setLoadingData] = useState(false);
  const [entries, setEntries] = useState<PhysiqueEntry[]>([]);
  const [months, setMonths] = useState<PhysiqueMonthSummary[]>([]);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());

  // Navigation / filters
  const [selectedAngle, setSelectedAngle] = useState<PhysiqueAngle>('front');
  const [timelineScope, setTimelineScope] = useState<TimelineScope>('angle');
  const [monthA, setMonthA] = useState<string | null>(null);
  const [monthB, setMonthB] = useState<string | null>(null);
  const [pair, setPair] = useState<BeforeAfterPair | null>(null);
  const [monthPickerSlot, setMonthPickerSlot] = useState<MonthPickerSlot>(null);

  // Check-in modal state
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [draftAngle, setDraftAngle] = useState<PhysiqueAngle>('front');
  const [draftUri, setDraftUriState] = useState<string | null>(null);
  const draftUriRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  /** Shows a picked photo and deletes the copy it replaces. */
  const setDraftUri = useCallback((next: string | null) => {
    const before = draftUriRef.current;
    draftUriRef.current = next;
    setDraftUriState(next);
    // While saving, the vault is still copying from it.
    if (before && before !== next && !savingRef.current) void discardVaultDraft(before);
  }, []);
  const [draftWeight, setDraftWeight] = useState('');
  const [draftWaist, setDraftWaist] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [showOverlayGuide, setShowOverlayGuide] = useState(true);
  const [savingEntry, setSavingEntry] = useState(false);

  // Viewer modal state
  const [activeEntry, setActiveEntry] = useState<PhysiqueEntry | null>(null);
  useHoldCelebrations(checkInOpen || monthPickerSlot !== null || activeEntry !== null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [wiping, setWiping] = useState(false);

  const clearSensitiveMemory = useCallback(() => {
    loadGenRef.current += 1;
    setEntries([]);
    setMonths([]);
    setPair(null);
    setMonthA(null);
    setMonthB(null);
    setBrokenImages(new Set());
    setActiveEntry(null);
    setCheckInOpen(false);
    setMonthPickerSlot(null);
    setDraftUri(null);
    setDraftWeight('');
    setDraftWaist('');
    setDraftNote('');
    setDraftError(null);
    setLoadingData(false);
  }, [setDraftUri]);

  const lockVault = useCallback(
    (withHaptic = false) => {
      if (withHaptic) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      setLocked(true);
      setUnlockedWithoutBiometrics(false);
      setAuthError(null);
      clearSensitiveMemory();
    },
    [clearSensitiveMemory, setLocked],
  );

  const closeCheckIn = () => {
    setCheckInOpen(false);
    setDraftUri(null);
  };

  // Immediately lock and clear in-memory data whenever the app leaves active state
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lockNow = () => {
      if (!lockedRef.current) lockVault();
    };
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      appStateRef.current = nextState;
      setCovered(nextState !== 'active');
      clearTimeout(timer);
      if (nextState === 'active') return;
      // Our own permission alert makes the app inactive; locking then would throw the check-in away.
      if (nextState === 'inactive' && askingPermissionRef.current) return;
      // The Face ID prompt does too, and there is nothing to lock then.
      if (lockedRef.current) return;
      if (nextState === 'background') lockNow();
      // Let the cover draw first: closing an open photo animates, and that would show in the app switcher.
      else if (nextState === 'inactive') timer = setTimeout(lockNow, 60);
    });
    return () => {
      subscription.remove();
      clearTimeout(timer);
      loadGenRef.current += 1;
      void setVaultPrivacyCover(false);
      if (!savingRef.current) void discardVaultDraft(draftUriRef.current);
    };
  }, [lockVault]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      void setVaultPrivacyCover(true);
    }
    void protectPhysiqueVault().then(setOutOfBackups);
  }, []);

  const markImageBroken = useCallback((id: string) => {
    setBrokenImages((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const refreshVault = useCallback(async (tidy = false) => {
    const gen = ++loadGenRef.current;
    setLoadingData(true);
    try {
      if (tidy) {
        const { recovered } = await openPhysiqueVault();
        if (recovered > 0) {
          Alert.alert(
            'Photos recovered',
            `We found ${recovered} vault photo${recovered === 1 ? '' : 's'} without details on this phone and kept ${recovered === 1 ? 'it' : 'them'}. Dates and angles are a guess.`,
          );
        }
        setOutOfBackups(await protectPhysiqueVault());
      }
      const [allEntries, monthList] = await Promise.all([
        listPhysiqueEntries(),
        listPhysiqueMonths(),
      ]);
      if (gen !== loadGenRef.current) return;
      setEntries(allEntries);
      setMonths(monthList);

      // Keep selected months valid; default to oldest/previous vs latest when 2+ months exist
      const keys = monthList.map((m) => m.monthKey); // newest first
      if (keys.length >= 2) {
        setMonthB((prev) => (prev && keys.includes(prev) ? prev : keys[0]));
        setMonthA((prev) => {
          if (prev && keys.includes(prev)) return prev;
          return keys[1];
        });
      } else if (keys.length === 1) {
        setMonthA(keys[0]);
        setMonthB(null);
      } else {
        setMonthA(null);
        setMonthB(null);
      }
    } catch {
      if (gen === loadGenRef.current) {
        Alert.alert('Couldn’t open your vault', 'Your photos are still on this phone. Lock the vault and try again.');
      }
    } finally {
      if (gen === loadGenRef.current) {
        setLoadingData(false);
      }
    }
  }, []);

  // Load vault once unlocked
  useEffect(() => {
    if (!locked) {
      void refreshVault(true);
    }
  }, [locked, refreshVault]);

  // Keep side-by-side pair synced with selectedAngle + monthA + monthB
  useEffect(() => {
    if (locked || !monthA || !monthB) {
      setPair(null);
      return;
    }
    let cancelled = false;
    void getBeforeAfterPair(selectedAngle, monthA, monthB)
      .catch(() => null) // Loading the list already reported it.
      .then((nextPair) => {
        if (!cancelled) setPair(nextPair);
      });
    return () => {
      cancelled = true;
    };
  }, [locked, selectedAngle, monthA, monthB, entries]);

  /* ----------------------------- Authentication ----------------------------- */

  const handleUnlock = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    setAuthUnavailableMsg(null);
    try {
      const result = await authenticateVault();
      if (result.authenticated) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setUnlockedWithoutBiometrics(false);
        setLocked(false);
        return;
      }
      if (result.method === 'unavailable') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        setAuthUnavailableMsg(
          result.error ?? `${biometricShortCopy()} is not available on this device.`,
        );
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      if (result.error && result.error !== 'user_cancel' && result.error !== 'app_cancel') {
        setAuthError(result.error);
      } else {
        setAuthError('Unlock cancelled. Tap Unlock to try again.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSimulatorPreviewUnlock = () => {
    if (!__DEV__) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setUnlockedWithoutBiometrics(true);
    setAuthError(null);
    setLocked(false);
  };

  /* --------------------------- Derived collections -------------------------- */

  const angleCounts = useMemo(() => {
    const counts: Record<PhysiqueAngle, number> = { front: 0, side: 0, back: 0 };
    for (const entry of entries) {
      counts[entry.angle] += 1;
    }
    return counts;
  }, [entries]);

  const timelineGroups = useMemo(() => {
    const filtered =
      timelineScope === 'angle'
        ? entries.filter((e) => e.angle === selectedAngle)
        : entries;
    const grouped = new Map<string, PhysiqueEntry[]>();
    for (const entry of filtered) {
      const list = grouped.get(entry.monthKey) ?? [];
      list.push(entry);
      grouped.set(entry.monthKey, list);
    }
    return Array.from(grouped.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [entries, timelineScope, selectedAngle]);

  const latestMonthKey = months[0]?.monthKey ?? null;
  const hasTwoMonths = months.length >= 2;

  /* ---------------------------- Check-in actions ---------------------------- */

  const openCheckIn = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setDraftAngle(selectedAngle);
    setDraftUri(null);
    setDraftWeight('');
    setDraftWaist('');
    setDraftNote('');
    setDraftError(null);
    setShowOverlayGuide(true);
    setCheckInOpen(true);
  };

  const acceptPicked = (res: ImagePicker.ImagePickerResult) => {
    const uri = res.canceled ? undefined : res.assets[0]?.uri;
    if (!uri) return;
    if (lockedRef.current) {
      // The vault locked while the camera or library was open.
      void discardVaultDraft(uri);
      return;
    }
    void Haptics.selectionAsync().catch(() => {});
    setDraftUri(uri);
  };

  const handlePickCamera = async () => {
    setDraftError(null);
    try {
      askingPermissionRef.current = true;
      const perm = await ImagePicker.requestCameraPermissionsAsync().finally(() => {
        askingPermissionRef.current = false;
      });
      if (!perm.granted) {
        Alert.alert(
          'Camera Permission Needed',
          'Allow camera access in Settings or pick a photo from your library.',
        );
        return;
      }
      const res = await whileOpen(ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      }));
      acceptPicked(res);
    } catch {
      Alert.alert(
        'Camera Unavailable',
        'Could not open the camera on this device. Try selecting from your Photo Library.',
      );
    }
  };

  const handlePickLibrary = async () => {
    setDraftError(null);
    try {
      // The system picker only shares what is chosen, so no permission prompt is needed.
      const res = await whileOpen(ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      }));
      acceptPicked(res);
    } catch {
      Alert.alert('Couldn’t open your photos', 'Please try again.');
    }
  };

  const handleSaveEntry = async () => {
    if (savingEntry) return;
    if (!draftUri) {
      setDraftError('Capture or choose a photo first.');
      return;
    }
    const weightParsed = parseOptionalPositiveNumber(draftWeight);
    if (!weightParsed.valid) {
      setDraftError('Enter a valid positive weight in kg (or leave blank).');
      return;
    }
    const waistParsed = parseOptionalPositiveNumber(draftWaist);
    if (!waistParsed.valid) {
      setDraftError('Enter a valid positive waist measurement in cm (or leave blank).');
      return;
    }

    setDraftError(null);
    setSavingEntry(true);
    savingRef.current = true;
    try {
      const created = await addPhysiqueEntry({
        sourceUri: draftUri,
        angle: draftAngle,
        weightKg: weightParsed.value,
        waistCm: waistParsed.value,
        note: draftNote.trim() || undefined,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (lockedRef.current) return;
      setSelectedAngle(created.angle);
      setCheckInOpen(false);
      setDraftUri(null);
      setDraftWeight('');
      setDraftWaist('');
      setDraftNote('');
      await refreshVault();
    } catch (error) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setDraftError(
        error instanceof Error ? error.message : 'Could not save photo to private vault.',
      );
    } finally {
      savingRef.current = false;
      setSavingEntry(false);
      // Locking mid-save leaves the picked copy for us to delete.
      if (draftUriRef.current !== draftUri) void discardVaultDraft(draftUri);
    }
  };

  /* ------------------------- Delete & wipe handlers ------------------------- */

  const confirmDeleteEntry = (entry: PhysiqueEntry) => {
    Alert.alert(
      'Delete Check-In?',
      `Permanently remove this ${ANGLE_META[entry.angle].label.toLowerCase()} photo from ${formatFullDate(entry.takenAt)}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeletingId(entry.id);
              try {
                await deletePhysiqueEntry(entry.id);
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                  () => {},
                );
                setActiveEntry((prev) => (prev?.id === entry.id ? null : prev));
                await refreshVault();
              } catch {
                Alert.alert('Couldn’t delete that photo', 'Please try again.');
              } finally {
                setDeletingId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const confirmWipeVault = () => {
    if (wiping) return;
    Alert.alert(
      'Wipe Physique Vault?',
      'This will permanently erase every local photo, measurement, and note in your Physique Vault. They cannot be recovered.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Last check',
              entries.length > 0
                ? `Permanently delete ${entries.length} check-in${entries.length === 1 ? '' : 's'}? This cannot be undone.`
                : `Erase the private vault directory and reset its ${keystoreName()} index?`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Permanently Wipe',
                  style: 'destructive',
                  onPress: () => {
                    void (async () => {
                      setWiping(true);
                      try {
                        await wipePhysiqueVault();
                        void Haptics.notificationAsync(
                          Haptics.NotificationFeedbackType.Warning,
                        ).catch(() => {});
                        clearSensitiveMemory();
                        Alert.alert(
                          'Vault wiped',
                          'Every photo, measurement and note in it is gone.',
                        );
                      } catch {
                        Alert.alert(
                          'Wipe Failed',
                          'Could not finish erasing the vault. Please try again.',
                        );
                      } finally {
                        setWiping(false);
                      }
                    })();
                  },
                },
              ],
            );
          },
        },
      ],
    );
  };

  /* -------------------------------------------------------------------------- */
  /* Locked View                                                                */
  /* -------------------------------------------------------------------------- */

  if (locked) {
    return (
      <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={styles.lockScrollContent}
          showsVerticalScrollIndicator={false}
        >
          {onClose && (
            <View style={styles.lockTopBar}>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.backCircleBtn, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel="Back"
              >
                <ChevronLeftIcon size={18} color={colors.ink} />
              </Pressable>
            </View>
          )}

          <View style={styles.lockCenter}>
            <View style={styles.lockTagPill}>
              <TinyLockIcon size={11} color={colors.protein} />
              <Text style={styles.lockTagText}>PRIVATE VAULT</Text>
            </View>

            <View style={styles.lockHaloOuter}>
              <View style={styles.lockBadgeObsidian}>
                <VaultLockIcon size={32} color={colors.inkInverse} strokeWidth={1.85} />
              </View>
            </View>

            <Text style={styles.lockTitle}>Physique Vault</Text>
            <Text style={styles.lockSubtitle}>
              {vaultHeroSubtitleCopy()}
            </Text>

            <View style={styles.privacyCard}>
              <View style={styles.privacyCardHeader}>
                <View style={styles.privacyShieldWrap}>
                  <ShieldIcon size={17} color={colors.protein} strokeWidth={2} />
                </View>
                <Text style={styles.privacyCardTitle}>Only on this phone</Text>
              </View>

              <Text style={styles.privacyCardBody}>
                Your progress photos stay inside this app on this phone. They’re never uploaded,
                never shown to AI, and left out when you export your data.{' '}
                {outOfBackups
                  ? `They are also left out of ${phoneLabel()} backups, so they won’t move to a new phone.`
                  : `A backup of this ${phoneLabel()} may include them.`}
              </Text>

              <View style={styles.privacySpecs}>
                <View style={styles.privacySpecRow}>
                  <View style={styles.privacyDot} />
                  <Text style={styles.privacySpecText}>
                    Not in your photo library
                  </Text>
                </View>
                <View style={styles.privacySpecDivider} />
                <View style={styles.privacySpecRow}>
                  <View style={styles.privacyDot} />
                  <Text style={styles.privacySpecText}>
                    Never in sync, AI or shared pictures
                  </Text>
                </View>
                <View style={styles.privacySpecDivider} />
                <View style={styles.privacySpecRow}>
                  <View style={styles.privacyDot} />
                  <Text style={styles.privacySpecText}>
                    Locks itself when you leave the app
                  </Text>
                </View>
              </View>
            </View>

            <Pressable
              onPress={() => void handleUnlock()}
              disabled={authBusy}
              accessibilityRole="button"
              accessibilityLabel="Unlock vault"
              style={({ pressed }) => [
                styles.unlockBtn,
                pressed && styles.unlockBtnPressed,
                authBusy && { opacity: 0.78 },
              ]}
            >
              {authBusy ? (
                <ActivityIndicator size="small" color={colors.inkInverse} />
              ) : (
                <FaceIdIcon size={19} color={colors.inkInverse} />
              )}
              <Text style={styles.unlockBtnText}>
                {authBusy ? 'Checking…' : 'Unlock'}
              </Text>
            </Pressable>

            {authError && (
              <View style={styles.authNoteBox}>
                <Text style={styles.authErrorText}>{authError}</Text>
              </View>
            )}

            {authUnavailableMsg && (
              <View style={styles.simulatorFallbackCard}>
                <Text style={styles.simulatorFallbackTitle}>The vault is staying locked</Text>
                <Text style={styles.simulatorFallbackBody}>{authUnavailableMsg}</Text>
                {__DEV__ ? (
                  <Pressable
                    onPress={handleSimulatorPreviewUnlock}
                    style={({ pressed }) => [
                      styles.simulatorFallbackBtn,
                      pressed && { opacity: 0.8 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Open without a lock (development build)"
                  >
                    <Text style={styles.simulatorFallbackBtnText}>Open without a lock (dev build)</Text>
                  </Pressable>
                ) : null}
              </View>
            )}

            <Text style={styles.lockFooterHint}>
              Works with {biometricShortCopy()}.
            </Text>
          </View>
        </ScrollView>
      </View>
    );
  }

  /* -------------------------------------------------------------------------- */
  /* Unlocked View                                                              */
  /* -------------------------------------------------------------------------- */

  const beforeEntry = pair?.before ?? null;
  const afterEntry = pair?.after ?? null;
  /** Before a second month there is nothing to compare, but the first photo is still worth showing. */
  const onlyEntry = entries.find((entry) => entry.angle === selectedAngle && entry.monthKey === months[0]?.monthKey) ?? null;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Minimal Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {onClose && (
              <Pressable
                onPress={() => {
                  lockVault(false);
                  onClose();
                }}
                style={({ pressed }) => [styles.backCircleBtn, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel="Back and lock vault"
              >
                <ChevronLeftIcon size={18} color={colors.ink} />
              </Pressable>
            )}
            <View style={styles.headerTitleGroup}>
              <Text style={styles.title}>Physique</Text>
              <View style={styles.onDevicePill}>
                <TinyLockIcon size={10} color={colors.protein} />
                <Text style={styles.onDevicePillText}>On this phone</Text>
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => lockVault(true)}
            style={({ pressed }) => [styles.lockBtn, pressed && styles.lockBtnPressed]}
            accessibilityRole="button"
            accessibilityLabel="Lock Physique Vault"
          >
            <TinyLockIcon size={12} color={colors.ink} />
            <Text style={styles.lockBtnText}>Lock</Text>
          </Pressable>
        </View>

        {unlockedWithoutBiometrics && (
          <View style={styles.previewBanner}>
            <Text style={styles.previewBannerText}>
              Development build: opened without a device lock.
            </Text>
          </View>
        )}

        {/* Angle Filter Bar */}
        <View style={styles.segmentedTrack}>
          {PHYSIQUE_ANGLES.map((angle) => {
            const active = selectedAngle === angle;
            const count = angleCounts[angle];
            return (
              <Pressable
                key={angle}
                onPress={() => {
                  if (!active) {
                    void Haptics.selectionAsync().catch(() => {});
                    setSelectedAngle(angle);
                  }
                }}
                style={[styles.segmentedItem, active && styles.segmentedItemActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${ANGLE_META[angle].label} angle`}
              >
                <Text style={[styles.segmentedLabel, active && styles.segmentedLabelActive]}>
                  {ANGLE_META[angle].label}
                </Text>
                {count > 0 && (
                  <Text style={[styles.segmentedCount, active && styles.segmentedCountActive]}>
                    {count}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>

        {/* Guided Check-In Card */}
        <View style={styles.checkInCard}>
          <View style={styles.checkInTopRow}>
            <View style={styles.checkInIconBox}>
              <CameraIcon size={19} color={colors.inkInverse} strokeWidth={1.9} />
            </View>
            <View style={styles.checkInTextBlock}>
              <Text style={styles.checkInTitle}>Monthly Check-In</Text>
              <Text style={styles.checkInSubtitle}>
                {latestMonthKey
                  ? `Latest: ${formatMonthLabel(latestMonthKey)} · Same light, relaxed posture`
                  : 'Same light, relaxed posture · Stored locally only'}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={openCheckIn}
            style={({ pressed }) => [styles.checkInCta, pressed && styles.checkInCtaPressed]}
            accessibilityRole="button"
            accessibilityLabel="Add Monthly Check-In"
          >
            <PlusIcon size={17} color={colors.inkInverse} strokeWidth={2.4} />
            <Text style={styles.checkInCtaText}>Add Monthly Check-In</Text>
          </Pressable>
        </View>

        {/* Side-by-Side Monthly Comparison Card */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionCardHeader}>
            <View style={styles.sectionCardTitleRow}>
              <Text style={styles.sectionCardTitle}>Comparison</Text>
              <View style={styles.angleTag}>
                <Text style={styles.angleTagText}>{ANGLE_META[selectedAngle].shortLabel}</Text>
              </View>
            </View>
            {hasTwoMonths && monthA && monthB && (
              <Text style={styles.sectionCardMeta}>Side by Side</Text>
            )}
          </View>

          {hasTwoMonths && monthA && monthB ? (
            <>
              <View style={styles.monthSelectorRow}>
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    setMonthPickerSlot('A');
                  }}
                  style={({ pressed }) => [styles.monthPill, pressed && { opacity: 0.78 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Select Month A, currently ${formatMonthLabel(monthA)}`}
                >
                  <Text style={styles.monthPillMicro}>MONTH A</Text>
                  <Text style={styles.monthPillValue}>{formatMonthLabel(monthA)}</Text>
                </Pressable>

                <Text style={styles.monthArrow}>→</Text>

                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    setMonthPickerSlot('B');
                  }}
                  style={({ pressed }) => [styles.monthPill, pressed && { opacity: 0.78 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Select Month B, currently ${formatMonthLabel(monthB)}`}
                >
                  <Text style={styles.monthPillMicro}>MONTH B</Text>
                  <Text style={styles.monthPillValue}>{formatMonthLabel(monthB)}</Text>
                </Pressable>
              </View>

              <View style={styles.compareGrid}>
                {/* Month A Frame */}
                <View style={styles.compareCol}>
                  {beforeEntry ? (
                    <Pressable
                      onPress={() => setActiveEntry(beforeEntry)}
                      style={({ pressed }) => [
                        styles.compareFrame,
                        pressed && { opacity: 0.9 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`View ${ANGLE_META[selectedAngle].label} photo for ${formatMonthLabel(monthA)}`}
                    >
                      <VaultPhoto
                        entry={beforeEntry}
                        broken={brokenImages.has(beforeEntry.id)}
                        onBroken={markImageBroken}
                      />
                      <View style={styles.compareOverlayBadge}>
                        <Text style={styles.compareOverlayMonth}>{formatMonthLabel(monthA)}</Text>
                        <Text style={styles.compareOverlayDate}>
                          {formatShortDate(beforeEntry.dateKey)}
                        </Text>
                      </View>
                    </Pressable>
                  ) : (
                    <View style={styles.compareEmptyFrame}>
                      <AngleSilhouetteGuide angle={selectedAngle} color={colors.borderStrong} />
                      <View style={styles.compareEmptyTextWrap}>
                        <Text style={styles.compareEmptyTitle}>No {ANGLE_META[selectedAngle].label}</Text>
                        <Text style={styles.compareEmptySub}>{formatMonthLabel(monthA)}</Text>
                      </View>
                    </View>
                  )}
                </View>

                {/* Month B Frame */}
                <View style={styles.compareCol}>
                  {afterEntry ? (
                    <Pressable
                      onPress={() => setActiveEntry(afterEntry)}
                      style={({ pressed }) => [
                        styles.compareFrame,
                        pressed && { opacity: 0.9 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`View ${ANGLE_META[selectedAngle].label} photo for ${formatMonthLabel(monthB)}`}
                    >
                      <VaultPhoto
                        entry={afterEntry}
                        broken={brokenImages.has(afterEntry.id)}
                        onBroken={markImageBroken}
                      />
                      <View style={styles.compareOverlayBadge}>
                        <Text style={styles.compareOverlayMonth}>{formatMonthLabel(monthB)}</Text>
                        <Text style={styles.compareOverlayDate}>
                          {formatShortDate(afterEntry.dateKey)}
                        </Text>
                      </View>
                    </Pressable>
                  ) : (
                    <View style={styles.compareEmptyFrame}>
                      <AngleSilhouetteGuide angle={selectedAngle} color={colors.borderStrong} />
                      <View style={styles.compareEmptyTextWrap}>
                        <Text style={styles.compareEmptyTitle}>No {ANGLE_META[selectedAngle].label}</Text>
                        <Text style={styles.compareEmptySub}>{formatMonthLabel(monthB)}</Text>
                      </View>
                    </View>
                  )}
                </View>
              </View>

              {/* Tabular Delta Readouts */}
              <View style={styles.deltaStrip}>
                <View style={styles.deltaCell}>
                  <Text style={styles.deltaLabel}>WEIGHT CHANGE</Text>
                  <Text style={styles.deltaValue}>
                    {formatSignedDelta(pair?.weightDeltaKg, 'kg')}
                  </Text>
                  <Text style={styles.deltaSub}>
                    {beforeEntry?.weightKg !== undefined && afterEntry?.weightKg !== undefined
                      ? `${beforeEntry.weightKg.toFixed(1)} → ${afterEntry.weightKg.toFixed(1)} kg`
                      : 'Log weight in both months'}
                  </Text>
                </View>

                <View style={styles.deltaDivider} />

                <View style={styles.deltaCell}>
                  <Text style={styles.deltaLabel}>WAIST CHANGE</Text>
                  <Text style={styles.deltaValue}>
                    {formatSignedDelta(pair?.waistDeltaCm, 'cm')}
                  </Text>
                  <Text style={styles.deltaSub}>
                    {beforeEntry?.waistCm !== undefined && afterEntry?.waistCm !== undefined
                      ? `${beforeEntry.waistCm.toFixed(1)} → ${afterEntry.waistCm.toFixed(1)} cm`
                      : 'Log waist in both months'}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <View style={styles.comparePreviewBox}>
              <View style={styles.comparePreviewFrames}>
                <View style={[styles.comparePreviewSlot, onlyEntry && styles.comparePreviewSlotFull]}>
                  {onlyEntry ? (
                    <VaultPhoto entry={onlyEntry} broken={brokenImages.has(onlyEntry.id)} onBroken={markImageBroken} />
                  ) : (
                    <AngleSilhouetteGuide angle={selectedAngle} color={colors.inkMuted} />
                  )}
                  <Text style={styles.comparePreviewTag}>
                    {months[0] ? formatMonthLabel(months[0].monthKey) : 'Month A'}
                  </Text>
                </View>
                <View style={[styles.comparePreviewSlot, onlyEntry && { padding: 0 }]}>
                  <CompareGhostIcon size={22} color={colors.inkMuted} />
                  <Text style={styles.comparePreviewSub}>Next Month</Text>
                </View>
              </View>

              <Text style={styles.comparePreviewCopy}>
                Check in during two different months to see them side by side, with the change in
                weight and waist.
              </Text>

              <View style={styles.previewDeltaPills}>
                <View style={styles.previewDeltaPill}>
                  <Text style={styles.previewDeltaPillText}>Weight change  —</Text>
                </View>
                <View style={styles.previewDeltaPill}>
                  <Text style={styles.previewDeltaPillText}>Waist change  —</Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {/* Monthly Timeline Grid */}
        <View style={styles.timelineHeaderRow}>
          <View style={styles.timelineHeaderLeft}>
            <Text style={styles.sectionTitle}>Timeline</Text>
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>
                {timelineScope === 'angle' ? angleCounts[selectedAngle] : entries.length}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setTimelineScope((prev) => (prev === 'angle' ? 'all' : 'angle'));
            }}
            style={styles.scopeToggleBtn}
            accessibilityRole="button"
            accessibilityLabel="Toggle timeline angle filter"
          >
            <Text style={styles.scopeToggleText}>
              {timelineScope === 'angle'
                ? `${ANGLE_META[selectedAngle].label} only`
                : 'All angles'}
            </Text>
          </Pressable>
        </View>

        {loadingData ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator size="small" color={colors.inkSecondary} />
            <Text style={styles.emptySubtitle}>Opening your vault…</Text>
          </View>
        ) : timelineGroups.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <VaultLockIcon size={20} color={colors.inkSecondary} strokeWidth={1.8} />
            </View>
            <Text style={styles.emptyTitle}>
              {entries.length === 0
                ? 'Your vault is empty'
                : `No ${ANGLE_META[selectedAngle].label.toLowerCase()} check-ins yet`}
            </Text>
            <Text style={styles.emptySubtitle}>
              {entries.length === 0
                ? `Capture your first monthly check-in. Photos stay strictly on this ${phoneLabel()}.`
                : 'Switch angles, tap "All angles", or add a new check-in for this view.'}
            </Text>
          </View>
        ) : (
          timelineGroups.map(([monthKey, monthEntries]) => (
            <View key={monthKey} style={styles.monthGroupCard}>
              <View style={styles.monthGroupHeader}>
                <View>
                  <Text style={styles.monthGroupTitle}>{formatMonthLabel(monthKey)}</Text>
                </View>
                <Text style={styles.monthGroupCount}>
                  {monthEntries.length} {monthEntries.length === 1 ? 'photo' : 'photos'}
                </Text>
              </View>

              <View style={styles.thumbGrid}>
                {monthEntries.map((entry) => (
                  <Pressable
                    key={entry.id}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setActiveEntry(entry);
                    }}
                    style={({ pressed }) => [styles.thumbCard, pressed && { opacity: 0.88 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${ANGLE_META[entry.angle].label} check-in from ${entry.dateKey}`}
                  >
                    <View style={styles.thumbImageWrap}>
                      <VaultPhoto
                        entry={entry}
                        broken={brokenImages.has(entry.id)}
                        onBroken={markImageBroken}
                      />
                      <View style={styles.thumbAngleBadge}>
                        <Text style={styles.thumbAngleText}>
                          {ANGLE_META[entry.angle].shortLabel}
                        </Text>
                      </View>
                      {entry.note ? <View style={styles.thumbNoteDot} /> : null}
                    </View>

                    <View style={styles.thumbMeta}>
                      <Text style={styles.thumbDate}>{formatShortDate(entry.dateKey)}</Text>
                      <Text style={styles.thumbMetrics} numberOfLines={1}>
                        {[
                          entry.weightKg !== undefined ? `${entry.weightKg.toFixed(1)} kg` : null,
                          entry.waistCm !== undefined ? `${entry.waistCm.toFixed(1)} cm` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No metrics'}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}

        {/* Security Footer */}
        <View style={styles.securityFooter}>
          <View style={styles.securityFooterInfo}>
            <ShieldIcon size={15} color={colors.protein} strokeWidth={2} />
            <Text style={styles.securityFooterText}>
              Your photos stay on this phone. They’re left out of sync and exports
              {outOfBackups ? ', and of phone backups' : ''}.
            </Text>
          </View>

          <Pressable
            onPress={confirmWipeVault}
            disabled={wiping}
            style={({ pressed }) => [
              styles.wipeBtn,
              pressed && styles.wipeBtnPressed,
              wiping && { opacity: 0.6 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Permanently Wipe Vault"
          >
            <TrashIcon size={14} color={colors.danger} strokeWidth={1.9} />
            <Text style={styles.wipeBtnText}>
              {wiping ? 'Wiping Vault…' : 'Permanently Wipe Vault'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* ------------------------------------------------------------------ */}
      {/* Add Monthly Check-In Modal                                         */}
      {/* ------------------------------------------------------------------ */}
      <Modal
        visible={checkInOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeCheckIn}
      >
        <KeyboardAvoidingView
          style={[styles.modalRoot, { paddingTop: pageSheetTopInset(insets.top) }]}
          behavior={Platform.OS === 'android' ? 'padding' : undefined}
        >
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>New Check-In</Text>
              <Text style={styles.modalSubtitle}>Saved only on this phone</Text>
            </View>
            <Pressable
              onPress={closeCheckIn}
              style={({ pressed }) => [styles.modalCloseBtn, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="Close check-in modal"
            >
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={[
              styles.modalScrollContent,
              { paddingBottom: Math.max(insets.bottom, 24) + spacing.lg },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
          >
            {/* Angle Selector */}
            <Text style={styles.fieldLabel}>ANGLE</Text>
            <View style={styles.segmentedTrack}>
              {PHYSIQUE_ANGLES.map((angle) => {
                const active = draftAngle === angle;
                return (
                  <Pressable
                    key={angle}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setDraftAngle(angle);
                    }}
                    style={[styles.segmentedItem, active && styles.segmentedItemActive]}
                  >
                    <Text style={[styles.segmentedLabel, active && styles.segmentedLabelActive]}>
                      {ANGLE_META[angle].label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Pose Framing Guide / Photo Preview */}
            <View style={styles.guideFrame}>
              {draftUri ? (
                <>
                  <Image
                    source={{ uri: draftUri }}
                    style={styles.photoImage}
                    resizeMode="cover"
                  />
                  {showOverlayGuide && (
                    <View style={StyleSheet.absoluteFill} pointerEvents="none">
                      <AngleSilhouetteGuide angle={draftAngle} overlay />
                    </View>
                  )}
                  <View style={styles.previewActionsRow}>
                    <Pressable
                      onPress={() => setShowOverlayGuide((v) => !v)}
                      style={styles.previewOverlayChip}
                    >
                      <Text style={styles.previewOverlayChipText}>
                        {showOverlayGuide ? 'Hide Guide' : 'Show Guide'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setDraftUri(null)}
                      style={styles.previewOverlayChip}
                    >
                      <Text style={styles.previewOverlayChipText}>Remove</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <View style={styles.guideEmpty}>
                  <AngleSilhouetteGuide angle={draftAngle} color={colors.inkMuted} />
                  <View style={styles.guideCaptionPill}>
                    <Text style={styles.guideCaptionText}>{ANGLE_META[draftAngle].guide}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* Camera / Photo Library Pickers */}
            <View style={styles.pickerRow}>
              <Pressable
                onPress={() => void handlePickCamera()}
                style={({ pressed }) => [styles.pickerBtn, pressed && styles.pickerBtnPressed]}
                accessibilityRole="button"
                accessibilityLabel="Take Photo"
              >
                <CameraIcon size={18} color={colors.ink} strokeWidth={1.9} />
                <Text style={styles.pickerBtnText}>Camera</Text>
              </Pressable>

              <Pressable
                onPress={() => void handlePickLibrary()}
                style={({ pressed }) => [styles.pickerBtn, pressed && styles.pickerBtnPressed]}
                accessibilityRole="button"
                accessibilityLabel="Choose from Photo Library"
              >
                <GalleryIcon size={18} color={colors.ink} strokeWidth={1.9} />
                <Text style={styles.pickerBtnText}>Photo Library</Text>
              </Pressable>
            </View>

            <Text style={styles.tempNote}>
              The photo is kept inside this app only. Your photo library isn’t changed.
            </Text>

            {/* Optional Measurements */}
            <View style={styles.metricsRow}>
              <View style={styles.metricField}>
                <Text style={styles.fieldLabel}>WEIGHT (KG)</Text>
                <TextInput
                  value={draftWeight}
                  onChangeText={setDraftWeight}
                  placeholder="e.g. 72.4"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  style={styles.input}
                  maxLength={6}
                />
              </View>
              <View style={styles.metricField}>
                <Text style={styles.fieldLabel}>WAIST (CM)</Text>
                <TextInput
                  value={draftWaist}
                  onChangeText={setDraftWaist}
                  placeholder="e.g. 80.0"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  style={styles.input}
                  maxLength={6}
                />
              </View>
            </View>

            <Text style={styles.fieldLabel}>NOTE (OPTIONAL)</Text>
            <TextInput
              value={draftNote}
              onChangeText={setDraftNote}
              placeholder="Morning, fasted, natural lighting…"
              placeholderTextColor={colors.inkMuted}
              style={[styles.input, styles.noteInput]}
              maxLength={140}
              multiline
            />

            {draftError && (
              <View style={styles.draftErrorBox}>
                <Text style={styles.draftErrorText}>{draftError}</Text>
              </View>
            )}

            <Pressable
              onPress={() => void handleSaveEntry()}
              disabled={savingEntry}
              style={({ pressed }) => [
                styles.saveBtn,
                pressed && styles.unlockBtnPressed,
                savingEntry && { opacity: 0.75 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Save to Private Vault"
            >
              {savingEntry ? (
                <ActivityIndicator size="small" color={colors.inkInverse} />
              ) : (
                <TinyLockIcon size={13} color={colors.inkInverse} />
              )}
              <Text style={styles.saveBtnText}>
                {savingEntry ? 'Saving Locally…' : 'Save to Private Vault'}
              </Text>
            </Pressable>
          </ScrollView>
          {covered ? <PrivacyCover /> : null}
        </KeyboardAvoidingView>
      </Modal>

      {/* ------------------------------------------------------------------ */}
      {/* Month Picker Modal for Comparison                                  */}
      {/* ------------------------------------------------------------------ */}
      <Modal
        visible={monthPickerSlot !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMonthPickerSlot(null)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setMonthPickerSlot(null)}
        >
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                Select Month {monthPickerSlot === 'A' ? 'A (Before)' : 'B (After)'}
              </Text>
              <Pressable
                onPress={() => setMonthPickerSlot(null)}
                style={styles.sheetClose}
              >
                <XIcon size={18} color={colors.ink} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {months.map((m) => {
                const selected =
                  monthPickerSlot === 'A' ? monthA === m.monthKey : monthB === m.monthKey;
                const hasAngle = m.angles.includes(selectedAngle);
                return (
                  <Pressable
                    key={m.monthKey}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      if (monthPickerSlot === 'A') {
                        setMonthA(m.monthKey);
                      } else if (monthPickerSlot === 'B') {
                        setMonthB(m.monthKey);
                      }
                      setMonthPickerSlot(null);
                    }}
                    style={[styles.sheetOption, selected && styles.sheetOptionSelected]}
                  >
                    <View>
                      <Text style={styles.sheetOptionTitle}>
                        {formatMonthLabel(m.monthKey)}{' '}
                        <Text style={styles.sheetOptionCode}>({m.monthKey})</Text>
                      </Text>
                      <Text style={styles.sheetOptionMeta}>
                        {m.count} {m.count === 1 ? 'photo' : 'photos'} ·{' '}
                        {hasAngle
                          ? `Has ${ANGLE_META[selectedAngle].label}`
                          : `No ${ANGLE_META[selectedAngle].label} yet`}
                      </Text>
                    </View>
                    {selected && <CheckIcon size={17} color={colors.ink} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
          {covered ? <PrivacyCover /> : null}
        </Pressable>
      </Modal>

      {/* ------------------------------------------------------------------ */}
      {/* Full-Screen Photo Detail Viewer Modal                              */}
      {/* ------------------------------------------------------------------ */}
      <Modal
        visible={activeEntry !== null}
        animationType="fade"
        onRequestClose={() => setActiveEntry(null)}
      >
        <View style={styles.viewerRoot}>
          <StatusBar style="light" />
          <View
            style={[
              styles.viewerHeader,
              { paddingTop: Math.max(insets.top, 16) + spacing.sm },
            ]}
          >
            <View style={styles.viewerHeaderLeft}>
              {activeEntry && (
                <>
                  <View style={styles.viewerAngleBadge}>
                    <Text style={styles.viewerAngleText}>
                      {ANGLE_META[activeEntry.angle].shortLabel}
                    </Text>
                  </View>
                  <Text style={styles.viewerDateText}>
                    {formatFullDate(activeEntry.takenAt)}
                  </Text>
                </>
              )}
            </View>
            <Pressable
              onPress={() => setActiveEntry(null)}
              style={styles.viewerCloseBtn}
              accessibilityRole="button"
              accessibilityLabel="Close photo viewer"
            >
              <XIcon size={20} color={colors.inkInverse} />
            </Pressable>
          </View>

          <View style={styles.viewerImageStage}>
            {activeEntry &&
              (isRenderableUri(activeEntry.localFilePath) && !brokenImages.has(activeEntry.id) ? (
                <Image
                  source={{ uri: activeEntry.localFilePath }}
                  style={styles.viewerImage}
                  resizeMode="contain"
                  onError={() => markImageBroken(activeEntry.id)}
                />
              ) : (
                <View style={styles.viewerFallback}>
                  <AngleSilhouetteGuide angle={activeEntry.angle} overlay />
                  <Text style={styles.viewerFallbackText}>
                    Couldn’t show this photo
                  </Text>
                </View>
              ))}
          </View>

          {activeEntry && (
            <View
              style={[
                styles.viewerFooter,
                { paddingBottom: Math.max(insets.bottom, 16) + spacing.md },
              ]}
            >
              <View style={styles.viewerMetricsRow}>
                <View style={styles.viewerMetricPill}>
                  <Text style={styles.viewerMetricLabel}>WEIGHT</Text>
                  <Text style={styles.viewerMetricValue}>
                    {activeEntry.weightKg !== undefined
                      ? `${activeEntry.weightKg.toFixed(1)} kg`
                      : '—'}
                  </Text>
                </View>
                <View style={styles.viewerMetricPill}>
                  <Text style={styles.viewerMetricLabel}>WAIST</Text>
                  <Text style={styles.viewerMetricValue}>
                    {activeEntry.waistCm !== undefined
                      ? `${activeEntry.waistCm.toFixed(1)} cm`
                      : '—'}
                  </Text>
                </View>
                <View style={styles.viewerMetricPill}>
                  <Text style={styles.viewerMetricLabel}>MONTH</Text>
                  <Text style={styles.viewerMetricValue}>{formatMonthLabel(activeEntry.monthKey)}</Text>
                </View>
              </View>

              {activeEntry.note ? (
                <Text style={styles.viewerNote}>{activeEntry.note}</Text>
              ) : null}

              <View style={styles.viewerBottomBar}>
                <View style={styles.viewerPrivacyHint}>
                  <TinyLockIcon size={11} color="#86EFAC" />
                  <Text style={styles.viewerPrivacyText}>On this phone</Text>
                </View>

                <Pressable
                  onPress={() => confirmDeleteEntry(activeEntry)}
                  disabled={deletingId === activeEntry.id}
                  style={({ pressed }) => [
                    styles.viewerDeleteBtn,
                    pressed && { opacity: 0.78 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Delete check-in photo"
                >
                  <TrashIcon size={15} color="#FCA5A5" strokeWidth={1.9} />
                  <Text style={styles.viewerDeleteText}>
                    {deletingId === activeEntry.id ? 'Deleting…' : 'Delete Photo'}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
          {covered ? <PrivacyCover /> : null}
        </View>
      </Modal>
      {covered ? <PrivacyCover /> : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Styles — Apple-Vault Obsidian & Alabaster                                  */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 118,
    gap: spacing.lg,
  },

  /* Locked State */
  lockScrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 124,
    justifyContent: 'flex-start',
  },
  lockTopBar: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.lg,
    zIndex: 2,
  },
  lockCenter: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  lockTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    marginBottom: spacing.md,
  },
  lockTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.protein,
  },
  lockHaloOuter: {
    width: 96,
    height: 96,
    borderRadius: 30,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
    ...shadows.card,
  },
  lockBadgeObsidian: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.elevated,
  },
  lockTitle: {
    textAlign: 'center',
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '700',
    letterSpacing: -0.7,
    color: colors.ink,
    marginBottom: spacing.xs + 2,
  },
  lockSubtitle: {
    fontSize: 14.5,
    lineHeight: 21,
    color: colors.inkSecondary,
    textAlign: 'center',
    maxWidth: 300,
    marginBottom: spacing.xxl,
  },
  privacyCover: { backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  privacyCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    ...shadows.card,
  },
  privacyCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    marginBottom: spacing.sm + 2,
  },
  privacyShieldWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyCardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
  },
  privacyCardBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.inkSecondary,
    marginBottom: spacing.lg,
  },
  privacySpecs: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  privacySpecRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
  },
  privacyDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.protein,
  },
  privacySpecText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.inkSecondary,
  },
  privacySpecDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
  unlockBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.ink,
    borderRadius: radii.lg,
    paddingVertical: 16,
    ...shadows.elevated,
  },
  unlockBtnPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.985 }],
  },
  unlockBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: -0.15,
    color: colors.inkInverse,
  },
  authNoteBox: {
    width: '100%',
    marginTop: spacing.md,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  authErrorText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  simulatorFallbackCard: {
    width: '100%',
    marginTop: spacing.md,
    backgroundColor: colors.warningSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  simulatorFallbackTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.carbsDark,
  },
  simulatorFallbackBody: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  simulatorFallbackBtn: {
    marginTop: spacing.xs,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.surface,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  simulatorFallbackBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  lockFooterHint: {
    marginTop: spacing.md + 2,
    fontSize: 12,
    color: colors.inkMuted,
    textAlign: 'center',
  },

  /* Unlocked Header */
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  backCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 25,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.55,
    color: colors.ink,
  },
  onDevicePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
  },
  onDevicePillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.1,
    color: colors.protein,
  },
  lockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    ...shadows.soft,
  },
  lockBtnPressed: {
    backgroundColor: colors.surfacePressed,
  },
  lockBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
  },
  previewBanner: {
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 1,
  },
  previewBannerText: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.carbsDark,
    fontWeight: '500',
  },

  /* Segmented Control */
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md + 2,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 3,
  },
  segmentedItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: radii.md - 1,
  },
  segmentedItemActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  segmentedLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  segmentedLabelActive: {
    color: colors.ink,
    fontWeight: '700',
  },
  segmentedCount: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },
  segmentedCountActive: {
    color: colors.inkSecondary,
  },

  /* Check-In Card */
  checkInCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  checkInTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  checkInIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkInTextBlock: {
    flex: 1,
  },
  checkInTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
  },
  checkInSubtitle: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  checkInCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.ink,
    borderRadius: radii.md + 2,
    paddingVertical: 13,
  },
  checkInCtaPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.985 }],
  },
  checkInCtaText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.inkInverse,
    letterSpacing: -0.1,
  },

  /* Comparison Card */
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  sectionCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionCardTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  sectionCardMeta: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  angleTag: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  angleTagText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkSecondary,
  },
  monthSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  monthPill: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  monthPillMicro: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkMuted,
    marginBottom: 1,
  },
  monthPillValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  monthArrow: {
    fontSize: 15,
    color: colors.inkMuted,
    fontWeight: '600',
  },
  compareGrid: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
  },
  compareCol: {
    flex: 1,
  },
  compareFrame: {
    aspectRatio: 3 / 4,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  compareEmptyFrame: {
    aspectRatio: 3 / 4,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.sm,
  },
  compareEmptyTextWrap: {
    position: 'absolute',
    bottom: spacing.sm + 2,
    left: spacing.xs,
    right: spacing.xs,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: radii.sm,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  compareEmptyTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  compareEmptySub: {
    fontSize: 10.5,
    color: colors.inkMuted,
  },
  compareOverlayBadge: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(20,19,17,0.72)',
    borderRadius: radii.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  compareOverlayMonth: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  compareOverlayDate: {
    fontSize: 10.5,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.8)',
    ...tabularNums,
  },
  deltaStrip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md + 2,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
  },
  deltaCell: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  deltaDivider: {
    width: 1,
    backgroundColor: colors.border,
  },
  deltaLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
    marginBottom: 4,
  },
  deltaValue: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
    ...tabularNums,
  },
  deltaSub: {
    marginTop: 3,
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
    textAlign: 'center',
    ...tabularNums,
  },
  comparePreviewBox: {
    gap: spacing.md,
  },
  comparePreviewFrames: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
  },
  comparePreviewSlot: {
    flex: 1,
    aspectRatio: 3 / 4,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.sm,
  },
  comparePreviewSlotFull: { padding: 0, overflow: 'hidden', borderStyle: 'solid', borderColor: colors.border },
  comparePreviewTag: {
    position: 'absolute',
    bottom: spacing.sm + 2,
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkSecondary,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  comparePreviewSub: {
    marginTop: spacing.xs + 2,
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  comparePreviewCopy: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  previewDeltaPills: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  previewDeltaPill: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  previewDeltaPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },

  /* Timeline */
  timelineHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    marginBottom: -spacing.sm,
  },
  timelineHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.ink,
  },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  scopeToggleBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5.5,
  },
  scopeToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.xxl + 4,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadows.soft,
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkMuted,
    textAlign: 'center',
    maxWidth: 260,
  },
  monthGroupCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  monthGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  monthGroupTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
    ...tabularNums,
  },
  monthGroupCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  thumbGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.sm + 2,
  },
  thumbCard: {
    width: '48.2%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  thumbImageWrap: {
    aspectRatio: 3 / 4,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  thumbAngleBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(20,19,17,0.74)',
    borderRadius: radii.xs,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  thumbAngleText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkInverse,
  },
  thumbNoteDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: colors.inkInverse,
    borderWidth: 1,
    borderColor: 'rgba(20,19,17,0.35)',
  },
  thumbMeta: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    gap: 2,
  },
  thumbDate: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  thumbMetrics: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },

  /* Photos */
  photoImage: {
    width: '100%',
    height: '100%',
  },
  photoFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.sm,
  },
  photoFallbackLabel: {
    position: 'absolute',
    bottom: 8,
    fontSize: 10,
    fontWeight: '600',
    color: colors.inkMuted,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
    overflow: 'hidden',
  },

  /* Security Footer */
  securityFooter: {
    marginTop: spacing.xs,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.md,
    alignItems: 'center',
  },
  securityFooterInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  securityFooterText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkMuted,
  },
  wipeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: 9,
  },
  wipeBtnPressed: {
    opacity: 0.78,
  },
  wipeBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.danger,
  },

  /* Check-In Modal */
  modalRoot: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.ink,
  },
  modalSubtitle: {
    fontSize: 12.5,
    color: colors.inkMuted,
    marginTop: 1,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.inkMuted,
    marginBottom: -spacing.xs,
  },
  guideFrame: {
    alignSelf: 'center',
    width: '76%',
    aspectRatio: 3 / 4,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  guideEmpty: {
    flex: 1,
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideCaptionPill: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  guideCaptionText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  previewActionsRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  previewOverlayChip: {
    backgroundColor: 'rgba(20,19,17,0.72)',
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  previewOverlayChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkInverse,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
  },
  pickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md + 2,
    paddingVertical: 13,
    ...shadows.soft,
  },
  pickerBtnPressed: {
    backgroundColor: colors.surfacePressed,
  },
  pickerBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  tempNote: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.inkMuted,
    textAlign: 'center',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    marginTop: spacing.xs,
  },
  metricField: {
    flex: 1,
    gap: spacing.sm,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    paddingVertical: 0,
    fontSize: 15,
    fontWeight: '500',
    color: colors.ink,
    ...tabularNums,
  },
  noteInput: {
    paddingVertical: 12,
    minHeight: 72,
    textAlignVertical: 'top',
  },
  draftErrorBox: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  draftErrorText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.danger,
  },
  saveBtn: {
    marginTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.ink,
    borderRadius: radii.lg,
    paddingVertical: 16,
    ...shadows.elevated,
  },
  saveBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: colors.inkInverse,
  },

  /* Month Picker Sheet */
  sheetBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  sheetCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    ...shadows.elevated,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  sheetClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm + 2,
    borderRadius: radii.md,
    marginBottom: 4,
  },
  sheetOptionSelected: {
    backgroundColor: colors.surfaceSubtle,
  },
  sheetOptionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
    ...tabularNums,
  },
  sheetOptionCode: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  sheetOptionMeta: {
    marginTop: 2,
    fontSize: 12,
    color: colors.inkMuted,
  },

  /* Full-Screen Viewer */
  viewerRoot: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  viewerHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  viewerAngleBadge: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radii.xs,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  viewerAngleText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkInverse,
  },
  viewerDateText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.inkInverse,
    ...tabularNums,
  },
  viewerCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImageStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  viewerImage: {
    width: '100%',
    height: '100%',
  },
  viewerFallback: {
    width: '72%',
    aspectRatio: 3 / 4,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  viewerFallbackText: {
    position: 'absolute',
    bottom: 14,
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.75)',
  },
  viewerFooter: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    gap: spacing.md,
  },
  viewerMetricsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  viewerMetricPill: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  viewerMetricLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: 'rgba(255,255,255,0.55)',
    marginBottom: 2,
  },
  viewerMetricValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  viewerNote: {
    fontSize: 13.5,
    lineHeight: 20,
    color: 'rgba(255,255,255,0.82)',
  },
  viewerBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewerPrivacyHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  viewerPrivacyText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#86EFAC',
  },
  viewerDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(220,38,38,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(252,165,165,0.35)',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: 8,
  },
  viewerDeleteText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#FCA5A5',
  },
});
