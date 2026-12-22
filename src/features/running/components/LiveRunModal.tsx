import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatRunTime } from '../../../services/ippt';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { WorkoutSession } from '../../../types';
import { executeFinishRun } from '../engine/finishRunFlow';
import {
  computeSplits,
  getAveragePaceSecPerKm,
  getCurrentPaceSecPerKm,
  ingestGpsBatch,
  pauseRun,
  reconcilePendingSamples,
  resumeRun,
  setAutoPauseEnabled,
  tickClock,
  type RunTrackerState,
} from '../engine/runTracker';
import {
  openAppSettings,
  startLiveRunLocation,
  stopLiveRunLocation,
  type LocationAccuracyLevel,
} from '../services/locationService';
import {
  clearActiveRunDraft,
  createDraftWriteScheduler,
  loadActiveRunDraft,
  saveActiveRunDraft,
} from '../storage/activeRunStore';
import { saveRunRecording } from '../storage/runRecordings';
import type { FinishedRunResult, MapStyleMode, RunningRoute } from '../types';
import { ApproximateAccuracyBanner } from './LocationRationaleModal';
import { RunningMap } from './RunningMap';
import { SplitsChart } from './SplitsChart';

export function LiveRunModal({
  visible,
  initialState,
  route,
  accuracyLevel,
  userWeightKg,
  dateKey,
  onSaveWorkout,
  onFinished,
  onDiscarded,
}: {
  visible: boolean;
  initialState: RunTrackerState | null;
  route: RunningRoute | null;
  accuracyLevel: LocationAccuracyLevel;
  userWeightKg: number;
  dateKey: string;
  onSaveWorkout?: (session: WorkoutSession) => Promise<void>;
  onFinished: (result: FinishedRunResult) => Promise<void>;
  onDiscarded: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<RunTrackerState | null>(initialState);
  const stateRef = useRef<RunTrackerState | null>(initialState);
  const finishEndedAtRef = useRef<number | null>(null);
  const schedulerRef = useRef(
    createDraftWriteScheduler({ intervalMs: 5_000, saveFn: saveActiveRunDraft }),
  );
  const [mapStyle, setMapStyle] = useState<MapStyleMode>('standard');
  const [backgroundOk, setBackgroundOk] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!visible || !initialState) return;
    setState(initialState);
    stateRef.current = initialState;
    finishEndedAtRef.current = null;
    setSaveError(null);
    let active = true;
    const scheduler = schedulerRef.current;

    void scheduler.flush({
      state: initialState,
      pendingSamples: [],
      savedAtMs: Date.now(),
    });

    const flushPendingSamples = async () => {
      try {
        const draft = await loadActiveRunDraft();
        if (!active || !draft || draft.pendingSamples.length === 0 || !stateRef.current) return;
        const merged = reconcilePendingSamples(stateRef.current, draft.pendingSamples);
        stateRef.current = merged;
        setState(merged);
        await scheduler.flush({
          state: merged,
          pendingSamples: [],
          savedAtMs: Date.now(),
        });
      } catch {
        // Keep in-memory state intact if draft read fails transiently.
      }
    };

    void flushPendingSamples();

    void startLiveRunLocation((samples) => {
      if (!active || !stateRef.current) return;
      const next = ingestGpsBatch(stateRef.current, samples);
      stateRef.current = next;
      setState(next);
      scheduler.schedule({
        state: next,
        pendingSamples: [],
        savedAtMs: Date.now(),
      });
    }).then((info) => {
      if (active) setBackgroundOk(info.backgroundSupported);
    });

    const timer = setInterval(() => {
      if (!active || !stateRef.current) return;
      const ticked = tickClock(stateRef.current, Date.now());
      stateRef.current = ticked;
      setState(ticked);
    }, 1000);

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void flushPendingSamples();
      } else if (stateRef.current) {
        void scheduler.flush({
          state: stateRef.current,
          pendingSamples: [],
          savedAtMs: Date.now(),
        });
      }
    });

    return () => {
      active = false;
      clearInterval(timer);
      appSub.remove();
      scheduler.cancel();
      void stopLiveRunLocation();
    };
  }, [visible, initialState]);

  const liveCoords = useMemo(
    () => (state ? state.points.map((p) => ({ lat: p.lat, lng: p.lng })) : []),
    [state],
  );
  const splits = useMemo(() => (state ? computeSplits(state.splitMarks) : []), [state]);

  if (!visible || !state) return null;

  const avgPace = getAveragePaceSecPerKm(state);
  const currentPace = getCurrentPaceSecPerKm(state);
  const lastCoord = liveCoords.length > 0 ? liveCoords[liveCoords.length - 1] : null;
  const polylines = [
    ...(state.routeCoords.length >= 2
      ? [{ id: 'planned', coordinates: state.routeCoords, color: colors.inkMuted, width: 3.5 }]
      : []),
    ...(liveCoords.length >= 2
      ? [{ id: 'live', coordinates: liveCoords, color: colors.primary, width: 5 }]
      : []),
  ];

  const handleTogglePause = () => {
    const now = Date.now();
    const next = state.manualPaused ? resumeRun(state, now) : pauseRun(state, now);
    stateRef.current = next;
    setState(next);
    if (!next.manualPaused) finishEndedAtRef.current = null;
    void schedulerRef.current.flush({ state: next, pendingSamples: [], savedAtMs: now });
  };

  const handleToggleAutoPause = () => {
    const next = setAutoPauseEnabled(state, !state.autoPauseEnabled);
    stateRef.current = next;
    setState(next);
    void schedulerRef.current.flush({ state: next, pendingSamples: [], savedAtMs: Date.now() });
  };

  const performSave = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    const endedAtMs = finishEndedAtRef.current ?? Date.now();
    finishEndedAtRef.current = endedAtMs;
    const current = stateRef.current ?? state;
    try {
      const { pausedState, result } = await executeFinishRun({
        state: current,
        userWeightKg,
        dateKey,
        endedAtMs,
        stopLocation: stopLiveRunLocation,
        flushDraft: (paused) =>
          schedulerRef.current.flush({
            state: paused,
            pendingSamples: [],
            savedAtMs: Date.now(),
          }),
        saveWorkout: async (session) => {
          if (onSaveWorkout) {
            await onSaveWorkout(session);
          }
        },
        saveRecording: saveRunRecording,
        clearDraft: clearActiveRunDraft,
      });
      stateRef.current = pausedState;
      setState(pausedState);
      await onFinished(result);
    } catch {
      // Keep the run open and paused with the draft intact so Finish can be retried cleanly.
      const paused = current.manualPaused ? current : pauseRun(current, endedAtMs);
      stateRef.current = paused;
      setState(paused);
      setSaveError(
        'Could not save your run. It is paused and safe on this phone — tap Finish to try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const performDiscard = async () => {
    schedulerRef.current.cancel();
    await stopLiveRunLocation();
    await clearActiveRunDraft();
    onDiscarded();
  };

  const handleFinishTap = () => {
    const km = (state.distanceM / 1000).toFixed(2);
    const time = formatDuration(state.movingMs / 1000);
    if (state.distanceM < 50) {
      Alert.alert(
        'Very short run',
        'Less than 50 m was recorded. Discard this run or keep going?',
        [
          { text: 'Keep going', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: () => void performDiscard() },
        ],
      );
      return;
    }
    Alert.alert(
      'Finish this run?',
      `${km} km in ${time}. Save to your workout log and Apple Health if connected?`,
      [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void performDiscard() },
        { text: 'Save run', onPress: () => void performSave() },
      ],
    );
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={handleFinishTap}>
      <View style={[styles.root, { paddingTop: Math.max(spacing.md, insets.top) }]}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>
              {state.manualPaused
                ? 'PAUSED'
                : state.autoPaused
                  ? 'AUTO-PAUSED'
                  : 'RECORDING'}
            </Text>
            <Text style={styles.title} numberOfLines={1}>
              {route ? route.name : 'Free run'}
            </Text>
          </View>
          <Pressable
            onPress={handleToggleAutoPause}
            accessibilityRole="switch"
            accessibilityState={{ checked: state.autoPauseEnabled }}
            style={[styles.autoPill, state.autoPauseEnabled && styles.autoPillOn]}
          >
            <Text style={[styles.autoText, state.autoPauseEnabled && styles.autoTextOn]}>
              Auto-pause {state.autoPauseEnabled ? 'on' : 'off'}
            </Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 112 }]}>
          {saveError ? (
            <View style={styles.offRouteBanner} accessibilityRole="alert">
              <Text style={styles.offRouteTitle}>Save failed</Text>
              <Text style={styles.offRouteText}>{saveError}</Text>
            </View>
          ) : null}

          {accuracyLevel === 'reduced' ? (
            <ApproximateAccuracyBanner onOpenSettings={() => void openAppSettings()} />
          ) : null}

          {state.isOffRoute ? (
            <View style={styles.offRouteBanner}>
              <Text style={styles.offRouteTitle}>Off route</Text>
              <Text style={styles.offRouteText}>
                About {state.offRouteMeters ?? 60} m from the planned path.
              </Text>
            </View>
          ) : null}

          <RunningMap
            height={260}
            mapStyle={mapStyle}
            onChangeMapStyle={setMapStyle}
            polylines={polylines}
            start={route?.start ?? liveCoords[0] ?? null}
            finish={route && route.kind !== 'loop' && route.kind !== 'track' ? route.finish : null}
            showUserLocation
            followCenter={lastCoord}
            followZoom={16}
          />

          {/* Hero stats */}
          <View style={styles.heroCard}>
            <View style={styles.heroRow}>
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>DISTANCE</Text>
                <Text style={styles.statBig}>
                  {(state.distanceM / 1000).toFixed(2)}
                  <Text style={styles.statUnit}> km</Text>
                </Text>
              </View>
              <View style={styles.dividerV} />
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>MOVING TIME</Text>
                <Text style={styles.statBig}>{formatDuration(state.movingMs / 1000)}</Text>
              </View>
            </View>

            <View style={styles.dividerH} />

            <View style={styles.heroRow}>
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>CURRENT PACE</Text>
                <Text style={styles.statMid}>
                  {currentPace ? formatRunTime(currentPace) : '—'}
                  <Text style={styles.statUnit}> /km</Text>
                </Text>
              </View>
              <View style={styles.dividerV} />
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>AVG PACE</Text>
                <Text style={styles.statMid}>
                  {avgPace ? formatRunTime(avgPace) : '—'}
                  <Text style={styles.statUnit}> /km</Text>
                </Text>
              </View>
            </View>

            <Text style={styles.lockHint}>
              {backgroundOk
                ? 'Keeps recording when your screen locks. All GPS data stays on this phone.'
                : 'Keep the app open while running on this device build.'}
            </Text>
          </View>

          {splits.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Kilometre splits</Text>
              <SplitsChart splits={splits} />
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
          <Pressable
            onPress={handleTogglePause}
            style={({ pressed }) => [
              styles.pauseBtn,
              state.manualPaused && styles.resumeBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.pauseBtnText}>
              {state.manualPaused ? 'Resume' : 'Pause'}
            </Text>
          </Pressable>
          <Pressable
            disabled={saving}
            onPress={handleFinishTap}
            style={({ pressed }) => [styles.finishBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.finishBtnText}>{saving ? 'Saving…' : 'Finish'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerCopy: { flex: 1, gap: 2 },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.primaryDark,
  },
  title: { fontSize: 18, lineHeight: 23, fontWeight: '700', color: colors.ink },
  autoPill: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
  },
  autoPillOn: { backgroundColor: colors.proteinSoft },
  autoText: { fontSize: 12.5, fontWeight: '700', color: colors.inkSecondary },
  autoTextOn: { color: colors.protein },
  scroll: { padding: spacing.lg, gap: spacing.md },
  offRouteBanner: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    padding: spacing.md,
    gap: 2,
  },
  offRouteTitle: { fontSize: 14.5, fontWeight: '700', color: colors.danger },
  offRouteText: { fontSize: 13.5, color: colors.inkSecondary },
  heroCard: {
    backgroundColor: colors.ink,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  statCell: { flex: 1, alignItems: 'center', gap: 2 },
  statLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.85, color: '#A8A29E' },
  statBig: {
    fontSize: 30,
    lineHeight: 35,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  statMid: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  statUnit: { fontSize: 13, fontWeight: '500', color: '#D6D3D1' },
  dividerV: { width: 1, height: 42, backgroundColor: '#2E2B27' },
  dividerH: { height: 1, backgroundColor: '#2E2B27' },
  lockHint: { fontSize: 12, lineHeight: 16, textAlign: 'center', color: '#A8A29E' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pauseBtn: {
    minHeight: 50,
    flex: 1,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeBtn: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  pauseBtnText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  finishBtn: {
    minHeight: 50,
    flex: 1.2,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishBtnText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
});
