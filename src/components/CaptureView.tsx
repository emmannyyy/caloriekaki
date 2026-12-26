import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { countingJobs, useScanJobs } from '../context/ScanQueueContext';
import type { PhotoPick } from '../services/photoPicks';
import { colors, radii, spacing } from '../theme/tokens';
import { CameraIcon, DumbbellIcon, GalleryIcon, SearchIcon, TypeIcon, XIcon } from './AppIcons';
import { PhotosOnTheWay, PhotoThumb, SameMeal } from './PhotoTray';

export interface CaptureViewProps {
  /** True when adding another dish to a meal that is already being reviewed. */
  adding?: boolean;
  /** Barcode-first wording; the camera reads barcodes either way. */
  barcodeHint?: boolean;
  /** Photo scans left today on the free trial. */
  scansLeft?: number;
  /** Undefined hides the choice, e.g. when adding to a meal. */
  keepSnapping?: boolean;
  onKeepSnapping?: (next: boolean) => void;
  /** Photos already queued in this session. */
  snapped?: string[];
  /** Album photos that haven't arrived yet. */
  picks?: PhotoPick[];
  /** This many photos were too many for one meal, so each became its own. */
  splitCount?: number;
  /** The album can't be opened again yet. */
  albumBusy?: boolean;
  onPickAgain: (id: string) => void;
  onRemovePick: (id: string) => void;
  /** Several photos waiting to hear whether they are one meal. */
  sameMeal?: { photoUris: string[]; onOne: () => void; onSeparate: () => void; onRemove: () => void } | null;
  onPhoto: (uri: string) => void;
  onBarcode: (code: string) => void;
  onPickLibrary: () => void;
  onType: () => void;
  onSearch: () => void;
  onEnterBarcode: () => void;
  onInfo: () => void;
  onClose: () => void;
  /** Finished snapping a batch. */
  onDone: () => void;
  /** Switches to logging exercise instead of food. */
  onExercise?: () => void;
}

/** Full-screen camera: one tap takes the photo and starts the scan. */
export function CaptureView({
  adding = false,
  barcodeHint = false,
  scansLeft,
  keepSnapping,
  onKeepSnapping,
  snapped = [],
  picks = [],
  albumBusy = false,
  splitCount = 0,
  onPickAgain,
  onRemovePick,
  sameMeal = null,
  onPhoto,
  onBarcode,
  onPickLibrary,
  onType,
  onSearch,
  onEnterBarcode,
  onInfo,
  onClose,
  onDone,
  onExercise,
}: CaptureViewProps) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [taking, setTaking] = useState(false);
  const [torch, setTorch] = useState(false);
  const barcodeSeen = useRef(false);
  const asked = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && !asked.current) {
      asked.current = true;
      void requestPermission();
    }
  }, [permission, requestPermission]);

  const takePhoto = useCallback(async () => {
    if (!cameraRef.current || !ready || taking) return;
    setTaking(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (photo?.uri) onPhoto(photo.uri);
    } catch {
      setFailed(true);
    } finally {
      setTaking(false);
    }
  }, [onPhoto, ready, taking]);

  const handleBarcode = useCallback(
    (result: BarcodeScanningResult) => {
      if (barcodeSeen.current || taking) return;
      barcodeSeen.current = true;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onBarcode(result.data);
    },
    [onBarcode, taking],
  );

  // A quick flash and a bump on the photo stack say "got it" without leaving the camera.
  const flash = useRef(new Animated.Value(0)).current;
  const bump = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (snapped.length === 0) return;
    flash.setValue(0.7);
    bump.setValue(1.25);
    Animated.parallel([
      Animated.timing(flash, { toValue: 0, duration: 260, useNativeDriver: true }),
      Animated.spring(bump, { toValue: 1, friction: 5, useNativeDriver: true }),
    ]).start();
  }, [snapped.length, flash, bump]);

  const denied = permission !== null && !permission.granted && !permission.canAskAgain;
  const live = Boolean(permission?.granted) && !failed;
  const coming = picks.filter((pick) => pick.state !== 'opening');
  const loading = coming.some((pick) => pick.state !== 'failed');

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {live ? (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          onCameraReady={() => setReady(true)}
          onMountError={() => setFailed(true)}
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
          onBarcodeScanned={adding || sameMeal || splitCount > 0 ? undefined : handleBarcode}
        />
      ) : null}

      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.flash, { opacity: flash }]} />

      <View style={[styles.top, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={onClose} style={styles.roundBtn} accessibilityRole="button" accessibilityLabel="Close camera" testID="camera-close">
          <XIcon size={20} color="#FFFFFF" />
        </Pressable>
        <View style={styles.topActions}>
        {live ? (
          <Pressable
            onPress={() => setTorch((on) => !on)}
            style={[styles.torchBtn, torch && styles.torchBtnOn]}
            accessibilityRole="switch"
            accessibilityState={{ checked: torch }}
            accessibilityLabel="Light"
          >
            <Text maxFontSizeMultiplier={1.2} style={[styles.torchText, torch && styles.torchTextOn]}>{torch ? 'Light on' : 'Light'}</Text>
          </Pressable>
        ) : null}
          <Pressable onPress={onInfo} style={styles.roundBtn} accessibilityRole="button" accessibilityLabel="How accurate are photos?">
            <Text maxFontSizeMultiplier={1.2} style={styles.infoText}>i</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.middle} pointerEvents="box-none">
        {live ? (
          <View style={barcodeHint ? styles.barcodeFrame : styles.plateFrame} pointerEvents="none">
            <View style={[styles.corner, styles.topLeft]} />
            <View style={[styles.corner, styles.topRight]} />
            <View style={[styles.corner, styles.bottomLeft]} />
            <View style={[styles.corner, styles.bottomRight]} />
          </View>
        ) : (
          <View style={styles.fallback}>
            <CameraIcon size={34} color="#FFFFFF" />
            <Text style={styles.fallbackTitle}>
              {denied ? 'Camera access is off' : failed ? 'Camera isn’t available' : 'Allow the camera to scan meals'}
            </Text>
            <Text style={styles.fallbackText}>
              {denied
                ? 'Turn it on in Settings, or choose a photo you already took.'
                : 'You can also choose a photo you already took, or type what you ate.'}
            </Text>
            <Pressable
              onPress={() => (denied ? void Linking.openSettings() : failed ? onPickLibrary() : void requestPermission())}
              style={({ pressed }) => [styles.fallbackBtn, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={styles.fallbackBtnText}>
                {denied ? 'Open Settings' : failed ? 'Choose a photo' : 'Continue'}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) + spacing.sm }]}>
        {sameMeal ? (
          <View style={styles.tray}>
            <SameMeal onCamera {...sameMeal} />
          </View>
        ) : (
        <>
        {splitCount > 0 ? (
          <Text style={styles.tip} testID="camera-split-note" accessibilityLiveRegion="polite">
            {splitCount} photos, so each one is its own meal
          </Text>
        ) : coming.length > 0 ? (
          <View style={styles.tray}>
            {coming.map((pick) => (
              <PhotosOnTheWay key={pick.id} pick={pick} onCamera onAgain={onPickAgain} onRemove={onRemovePick} />
            ))}
          </View>
        ) : keepSnapping && !adding && !barcodeHint && snapped.length > 0 ? (
          <CountingTip />
        ) : (
        <Text style={styles.tip}>
          {adding
            ? 'Snap the next dish or drink'
            : barcodeHint
              ? 'Point at the barcode'
              : keepSnapping
                ? 'One photo per meal. Results wait on Today'
              : scansLeft !== undefined
                ? scansLeft === 0
                  ? 'No photo scans left today. Barcodes still work.'
                  : `Snap your food, or point at a barcode\n${scansLeft} photo ${scansLeft === 1 ? 'scan' : 'scans'} left today`
                : 'Snap your food, or point at a barcode'}
        </Text>
        )}

        {keepSnapping !== undefined && onKeepSnapping && coming.length === 0 && splitCount === 0 ? (
          <View style={styles.pace} accessibilityRole="radiogroup">
            {([false, true] as const).map((later) => (
              <Pressable
                key={String(later)}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  onKeepSnapping(later);
                }}
                style={[styles.paceBtn, keepSnapping === later && styles.paceBtnOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: keepSnapping === later }}
                testID={later ? 'camera-keep-snapping' : 'camera-see-now'}
              >
                <Text maxFontSizeMultiplier={1.2} style={[styles.paceText, keepSnapping === later && styles.paceTextOn]}>
                  {later ? 'Keep snapping' : 'See result now'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.shutterRow}>
          <Pressable
            onPress={onPickLibrary}
            disabled={albumBusy}
            style={({ pressed }) => [styles.sideBtn, albumBusy && styles.shutterOff, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Choose from photos"
            testID="camera-photos"
          >
            <GalleryIcon size={22} color="#FFFFFF" />
            <Text maxFontSizeMultiplier={1.2} style={styles.sideLabel}>Photos</Text>
          </Pressable>

          <Pressable
            onPress={() => void takePhoto()}
            disabled={!live || !ready || taking}
            style={({ pressed }) => [styles.shutter, (!live || !ready) && styles.shutterOff, pressed && styles.shutterPressed]}
            accessibilityRole="button"
            accessibilityLabel="Take photo and scan"
            testID="camera-shutter"
          >
            <View style={styles.shutterCore}>{taking ? <ActivityIndicator color={colors.primary} /> : null}</View>
          </Pressable>

          {snapped.length > 0 || (loading && !adding) ? (
            <Pressable
              onPress={onDone}
              style={({ pressed }) => [styles.sideBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={
                snapped.length > 0
                  ? `Done, ${snapped.length} ${snapped.length === 1 ? 'meal' : 'meals'} snapped`
                  : 'Done, photos still loading'
              }
              testID="camera-done"
            >
              <Animated.View style={{ transform: [{ scale: bump }] }}>
                {snapped.length > 0 ? (
                  <PhotoThumb uri={snapped[snapped.length - 1]} style={styles.stack} />
                ) : (
                  <View style={[styles.stack, styles.stackLoading]}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                )}
                {snapped.length > 0 ? (
                  <View style={styles.stackBadge}>
                    <Text maxFontSizeMultiplier={1} style={styles.stackCount}>{snapped.length}</Text>
                  </View>
                ) : null}
              </Animated.View>
              <Text maxFontSizeMultiplier={1.2} style={styles.doneLabel}>Done</Text>
            </Pressable>
          ) : barcodeHint ? (
            <Pressable
              onPress={onEnterBarcode}
              style={({ pressed }) => [styles.sideBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Enter barcode number"
              testID="camera-enter-barcode"
            >
              <Text style={styles.digits}>123</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.sideLabel}>Enter</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={onType}
              style={({ pressed }) => [styles.sideBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Type what you ate"
              testID="camera-type"
            >
              <TypeIcon size={22} color="#FFFFFF" />
              <Text maxFontSizeMultiplier={1.2} style={styles.sideLabel}>Type</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.bottomActions}>
          <Pressable
            onPress={onSearch}
            style={({ pressed }) => [styles.searchBar, styles.searchBarFlex, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Add food by hand"
            testID="camera-by-hand"
          >
            <SearchIcon size={16} color="rgba(255,255,255,0.8)" />
            <Text maxFontSizeMultiplier={1.25} style={styles.searchText} numberOfLines={1}>
              {onExercise && !adding ? 'Add by hand' : 'By hand · search or enter'}
            </Text>
          </Pressable>

          {onExercise && !adding ? (
            <Pressable
              onPress={onExercise}
              style={({ pressed }) => [styles.exercisePill, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Log exercise instead"
              testID="camera-exercise"
            >
              <DumbbellIcon size={16} color="#FFFFFF" strokeWidth={2} />
              <Text maxFontSizeMultiplier={1.25} style={styles.exercisePillText}>Exercise</Text>
            </Pressable>
          ) : null}
        </View>
        </>
        )}
      </View>
    </View>
  );
}

/** Watches the queue by itself, so a finished meal doesn't redraw the camera. */
function CountingTip() {
  const counting = useScanJobs(countingJobs);
  const stuck = useScanJobs((jobs) => jobs.some((job) => job.status === 'failed'));
  return (
    <Text style={styles.tip}>
      {counting > 0
        ? `Counting ${counting}. Snap the next meal or tap Done`
        : stuck
          ? 'Photos saved, not all counted yet. Tap Done'
          : 'All counted. Tap Done to check them'}
    </Text>
  );
}

const CORNER = 34;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#161412' },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  roundBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topActions: { flexDirection: 'row', gap: spacing.sm },
  infoText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  torchBtn: {
    height: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.42)',
    justifyContent: 'center',
  },
  torchBtnOn: { backgroundColor: '#FFFFFF' },
  torchText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  torchTextOn: { color: colors.ink },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
  plateFrame: { width: '100%', maxWidth: 420, aspectRatio: 1 },
  barcodeFrame: { width: '92%', maxWidth: 380, height: 150 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: 'rgba(255,255,255,0.9)' },
  topLeft: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 16 },
  topRight: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 16 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 16 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 16 },
  fallback: { alignItems: 'center', gap: spacing.md, maxWidth: 300 },
  fallbackTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', textAlign: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.75)', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  fallbackBtn: {
    marginTop: spacing.sm,
    height: 48,
    paddingHorizontal: spacing.xxl,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  fallbackBtnText: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  bottom: { paddingHorizontal: spacing.xl, gap: spacing.lg },
  tip: {
    alignSelf: 'center',
    overflow: 'hidden',
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.42)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.lg,
  },
  flash: { backgroundColor: '#FFFFFF' },
  tray: { padding: spacing.md, gap: spacing.md, borderRadius: radii.xl, backgroundColor: 'rgba(0,0,0,0.62)' },
  pace: { alignSelf: 'center', flexDirection: 'row', padding: 3, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.42)' },
  paceBtn: { minHeight: 42, paddingHorizontal: 16, borderRadius: 21, justifyContent: 'center' },
  paceBtnOn: { backgroundColor: '#FFFFFF' },
  paceText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '600' },
  paceTextOn: { color: colors.ink, fontWeight: '700' },
  stack: { width: 46, height: 46, borderRadius: 12, borderWidth: 2, borderColor: '#FFFFFF' },
  stackLoading: { backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  stackBadge: {
    position: 'absolute',
    top: -7,
    right: -7,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stackCount: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  doneLabel: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sideBtn: { width: 72, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 5 },
  sideLabel: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  digits: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', lineHeight: 22 },
  shutter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOff: { opacity: 0.35 },
  shutterPressed: { transform: [{ scale: 0.93 }] },
  shutterCore: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  searchBar: {
    minHeight: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.14)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  searchBarFlex: {
    flex: 1,
    minWidth: 0,
  },
  searchText: { flexShrink: 1, color: 'rgba(255,255,255,0.88)', fontSize: 14, fontWeight: '600' },
  exercisePill: {
    minHeight: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 6,
    flexShrink: 0,
  },
  exercisePillText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.65 },
});
