import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRightIcon, XIcon } from '../../../components/AppIcons';
import { formatRunTime } from '../../../services/ippt';
import { stageRunTrack } from '../../../services/healthRun';
import { healthPlatformName } from '../../../services/platformCopy';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { WorkoutSession } from '../../../types';
import { filterAndSortRoutes, getRouteCoordinates, ROUTES } from '../data/routes';
import { executeFinishRun } from '../engine/finishRunFlow';
import { directionArrows, formatMetres, guideToStart, turnaroundPoint, WALKABLE_M } from '../engine/guidance';
import {
  computeSplits,
  createRunState,
  getAveragePaceSecPerKm,
  getCurrentPaceSecPerKm,
  ingestGpsBatch,
  OFF_ROUTE_CLEAR_M,
  pauseRun,
  reconcilePendingSamples,
  resumeRun,
  setAutoPauseEnabled,
  tickClock,
  type RunTrackerState,
} from '../engine/runTracker';
import {
  openAppSettings,
  openDirectionsInAppleMaps,
  startLiveRunLocation,
  stopLiveRunLocation,
  watchReadyLocation,
} from '../services/locationService';
import type { LocationAccessControl } from '../services/useLocationAccess';
import {
  clearActiveRunDraft,
  createDraftWriteScheduler,
  loadActiveRunDraft,
  saveActiveRunDraft,
} from '../storage/activeRunStore';
import { saveRunRecording } from '../storage/runRecordings';
import type { FinishedRunResult, LatLng, RunningRoute } from '../types';
import { ApproximateAccuracyBanner, TurnOnLocationCard } from './LocationBanners';
import { ChevronDownIcon, PauseIcon, RouteIcon } from './RunIcons';
import { RouteShape } from './RouteShape';
import { RunningMap, type MapLabel } from './RunningMap';
import { SplitsChart } from './SplitsChart';

export interface RecorderSession {
  route: RunningRoute | null;
  /** Set when continuing an unfinished run. */
  resume?: RunTrackerState;
}

type Fix = LatLng & { accuracyM: number | null };

const ALL_ROUTES_FILTER = {
  distance: 'all',
  area: 'all',
  surface: 'all',
  carFreeOnly: false,
  litOnly: false,
} as const;

function gpsStrength(fix: Fix | null): { text: string; color: string } {
  if (!fix) return { text: 'Finding you…', color: colors.inkMuted };
  if (fix.accuracyM !== null && fix.accuracyM > 30) return { text: 'Weak GPS. Try open sky', color: colors.warning };
  return { text: 'GPS ready', color: colors.success };
}

/**
 * Full-screen run recorder. Get ready on the map, count down, then live stats
 * over the map. Nothing is recorded until Start is tapped.
 */
export function RunRecorderModal({
  session,
  location,
  userWeightKg,
  onSaveWorkout,
  onFinished,
  onClose,
}: {
  session: RecorderSession | null;
  location: LocationAccessControl;
  userWeightKg: number;
  onSaveWorkout?: (session: WorkoutSession) => Promise<void>;
  onFinished: (result: FinishedRunResult) => Promise<void>;
  /** Closed without a saved run: backed out before starting, or discarded. */
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const hasLocation = location.access === 'granted';
  const [route, setRoute] = useState<RunningRoute | null>(null);
  const [state, setState] = useState<RunTrackerState | null>(null);
  const stateRef = useRef<RunTrackerState | null>(null);
  const finishEndedAtRef = useRef<number | null>(null);
  const schedulerRef = useRef(
    createDraftWriteScheduler({ intervalMs: 5_000, saveFn: saveActiveRunDraft }),
  );
  const [fix, setFix] = useState<Fix | null>(null);
  const [autoPause, setAutoPause] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [pickingRoute, setPickingRoute] = useState(false);
  const [following, setFollowing] = useState(true);
  const [expanded, setExpanded] = useState(false);
  /** Distance already covered on reaching the route, so the walk to the start isn't counted. Null until then. */
  const [routeFromM, setRouteFromM] = useState<number | null>(null);
  const reachedRoute = routeFromM !== null;
  const [backgroundOk, setBackgroundOk] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // A new session resets everything; closing clears it.
  useEffect(() => {
    const resume = session?.resume ?? null;
    setRoute(session?.route ?? null);
    setState(resume);
    stateRef.current = resume;
    finishEndedAtRef.current = null;
    setFix(null);
    setAutoPause(resume?.autoPauseEnabled ?? true);
    setCountdown(null);
    setPickingRoute(false);
    setFollowing(resume !== null || !session?.route);
    setExpanded(false);
    setRouteFromM(resume && resume.distanceM > 0 ? 0 : null);
    setSaveError(null);
  }, [session]);

  const runId = state?.id ?? null;

  // Before the run: position for the map, GPS strength and distance to the start.
  useEffect(() => {
    if (!session || runId || !hasLocation) return;
    let active = true;
    let stop: (() => void) | null = null;
    void watchReadyLocation((next) => {
      if (active) setFix(next);
    }).then((remove) => {
      if (active) stop = remove;
      else remove();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [session, runId, hasLocation]);

  // During the run: GPS, clock and crash-safe draft.
  useEffect(() => {
    const initial = stateRef.current;
    if (!runId || !initial) return;
    let active = true;
    const scheduler = schedulerRef.current;

    void scheduler.flush({ state: initial, pendingSamples: [], savedAtMs: Date.now() });

    const flushPendingSamples = async () => {
      try {
        const draft = await loadActiveRunDraft();
        if (!active || !draft || draft.pendingSamples.length === 0 || !stateRef.current) return;
        const merged = reconcilePendingSamples(stateRef.current, draft.pendingSamples);
        stateRef.current = merged;
        setState(merged);
        await scheduler.flush({ state: merged, pendingSamples: [], savedAtMs: Date.now() });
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
      scheduler.schedule({ state: next, pendingSamples: [], savedAtMs: Date.now() });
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
        void scheduler.flush({ state: stateRef.current, pendingSamples: [], savedAtMs: Date.now() });
      }
    });

    return () => {
      active = false;
      clearInterval(timer);
      appSub.remove();
      scheduler.cancel();
      void stopLiveRunLocation();
    };
    // Reconnects GPS if location is turned on partway through a resumed run.
  }, [runId, hasLocation]);

  // 3, 2, 1, then recording starts.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      // Follow the runner, unless they first need to see the way to the start.
      const toStart = route && fix ? guideToStart(fix, route.start) : null;
      setFollowing(!toStart || toStart.atStart || !toStart.walkable);
      const started = createRunState({
        id: `gps_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        startedAtMs: Date.now(),
        route,
        autoPauseEnabled: autoPause,
      });
      stateRef.current = started;
      setState(started);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
    // Reads the latest fix when it fires. New fixes must not restart the count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdown, route, autoPause]);

  useEffect(() => {
    if (state && !reachedRoute && state.offRouteMeters !== null && state.offRouteMeters <= OFF_ROUTE_CLEAR_M) {
      setRouteFromM(state.distanceM);
      setFollowing(true);
    }
  }, [state, reachedRoute]);

  const points = state?.points;
  const liveCoords = useMemo(() => (points ?? []).map((p) => ({ lat: p.lat, lng: p.lng })), [points]);
  const splitMarks = state?.splitMarks;
  const splits = useMemo(() => (splitMarks ? computeSplits(splitMarks) : []), [splitMarks]);
  const routeCoords = useMemo(() => (route ? getRouteCoordinates(route) : []), [route]);

  const polylines = useMemo(
    () => [
      ...(routeCoords.length >= 2 ? [{ id: 'planned', coordinates: routeCoords, color: colors.primary, width: 5 }] : []),
      ...(liveCoords.length >= 2 ? [{ id: 'live', coordinates: liveCoords, color: colors.fat, width: 5, onTop: true }] : []),
    ],
    [routeCoords, liveCoords],
  );

  const labels = useMemo<MapLabel[]>(() => {
    if (!route) return [];
    const turn = route.kind === 'out_and_back' ? turnaroundPoint(routeCoords) : null;
    return [
      ...(route.kind === 'one_way'
        ? [{ id: 'finish', text: 'FINISH', coord: route.finish, tone: 'finish' as const }]
        : []),
      ...(turn ? [{ id: 'turn', text: 'TURN', coord: turn, tone: 'finish' as const }] : []),
      { id: 'start', text: 'START', coord: route.start, tone: 'start' as const },
    ];
  }, [route, routeCoords]);
  const arrows = useMemo(() => (route ? directionArrows(route, routeCoords) : []), [route, routeCoords]);

  const lastLive = liveCoords.length > 0 ? liveCoords[liveCoords.length - 1] : null;
  const me: LatLng | null = lastLive ?? fix;
  const meLat = me?.lat;
  const meLng = me?.lng;
  const followCenter = useMemo(
    () => (following && meLat !== undefined && meLng !== undefined ? { lat: meLat, lng: meLng } : null),
    [following, meLat, meLng],
  );
  const guidance = route && me ? guideToStart(me, route.start) : null;

  // On the ready screen, show the way from here to the start together with the route.
  const nearEnough = guidance !== null && guidance.distanceM <= WALKABLE_M;
  const focusCoords = useMemo(() => {
    if (routeCoords.length < 2) return undefined;
    // Started away from the route: keep the runner and START both in view on the way there.
    if (runId && !reachedRoute && nearEnough && fix) return [routeCoords[0], { lat: fix.lat, lng: fix.lng }];
    return !runId && nearEnough && fix ? [...routeCoords, { lat: fix.lat, lng: fix.lng }] : routeCoords;
    // Only the first nearby fix should move the camera, not every GPS update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeCoords, runId, nearEnough, reachedRoute]);

  if (!session) return null;

  const updateState = (next: RunTrackerState) => {
    stateRef.current = next;
    setState(next);
    void schedulerRef.current.flush({ state: next, pendingSamples: [], savedAtMs: Date.now() });
  };

  const locateMe = async () => {
    if (!(await location.turnOn())) return null;
    setFollowing(true);
    return me;
  };

  /** Start always does something: it counts down, or gets location on first. */
  const handleStart = async () => {
    if (hasLocation || (await location.turnOn())) setCountdown(3);
  };

  const handleTogglePause = () => {
    if (!state) return;
    const now = Date.now();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (state.manualPaused) finishEndedAtRef.current = null;
    updateState(state.manualPaused ? resumeRun(state, now) : pauseRun(state, now));
  };

  const handleToggleAutoPause = (enabled: boolean) => {
    setAutoPause(enabled);
    if (state) updateState(setAutoPauseEnabled(state, enabled));
  };

  const performSave = async () => {
    if (saving || !state) return;
    setSaving(true);
    setSaveError(null);
    const endedAtMs = finishEndedAtRef.current ?? Date.now();
    finishEndedAtRef.current = endedAtMs;
    const current = stateRef.current ?? state;
    try {
      const { pausedState, result } = await executeFinishRun({
        state: current,
        userWeightKg,
        endedAtMs,
        stopLocation: stopLiveRunLocation,
        flushDraft: (paused) =>
          schedulerRef.current.flush({
            state: paused,
            pendingSamples: [],
            savedAtMs: Date.now(),
          }),
        stageTrack: stageRunTrack,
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
    onClose();
  };

  const handleFinishTap = () => {
    if (!state) return;
    if (state.distanceM < 50) {
      Alert.alert('Very short run', 'Less than 50 m was recorded. Discard this run or keep going?', [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void performDiscard() },
      ]);
      return;
    }
    Alert.alert(
      'Finish this run?',
      `${(state.distanceM / 1000).toFixed(2)} km in ${formatDuration(state.movingMs / 1000)}. Save to your workout log and ${healthPlatformName()} if connected?`,
      [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Save run', onPress: () => void performSave() },
        { text: 'Discard', style: 'destructive', onPress: () => void performDiscard() },
      ],
    );
  };

  const paused = Boolean(state?.manualPaused);
  const gps =
    hasLocation || location.access === 'checking' ? gpsStrength(fix) : { text: 'Location is off', color: colors.inkMuted };
  const sheetPad = { paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.xs) };
  const status = !state
    ? null
    : paused
      ? 'Paused'
      : state.autoPaused
        ? 'Auto-paused'
        : 'Recording';

  const renderBanner = () => {
    if (saveError) return <Banner tone="danger" title="Save failed" text={saveError} />;
    if (state && !hasLocation && location.access !== 'checking') {
      return <TurnOnLocationCard access={location.access} onTurnOn={() => void location.turnOn()} />;
    }
    if (!state || !route) return null;
    if (!reachedRoute && guidance && !guidance.atStart) {
      return <Banner tone="info" title="Head to the start" text={`${guidance.where}. We’re already recording.`} />;
    }
    if (reachedRoute && state.isOffRoute) {
      return (
        <Banner
          tone="danger"
          title="Off route"
          text={`The orange line is about ${formatMetres(state.offRouteMeters ?? 60)} away.`}
        />
      );
    }
    return null;
  };

  const renderReady = () => (
    <View style={[styles.sheet, sheetPad]}>
      <Pressable
        onPress={() => setPickingRoute(true)}
        accessibilityRole="button"
        accessibilityLabel={route ? `Route: ${route.name}. Change route` : 'Free run. Choose a route'}
        style={({ pressed }) => [styles.routeRow, pressed && styles.pressed]}
      >
        <View style={styles.routeThumb}>
          {route ? <RouteShape coordinates={routeCoords} size={48} /> : <RouteIcon size={24} color={colors.inkSecondary} />}
        </View>
        <View style={styles.flex}>
          <Text style={styles.routeName} numberOfLines={1}>
            {route ? route.name : 'Free run'}
          </Text>
          <Text style={styles.routeMeta} numberOfLines={1}>
            {route ? `${route.distanceKm.toFixed(1)} km from ${route.startName}` : 'Go anywhere, or choose a route'}
          </Text>
        </View>
        <Text style={styles.link}>{route ? 'Change' : 'Choose'}</Text>
      </Pressable>

      <TurnOnLocationCard access={location.access} onTurnOn={() => void location.turnOn()} />

      {route && guidance ? (
        <View style={[styles.startCard, guidance.atStart && styles.startCardHere]}>
          <View style={styles.flex}>
            <Text style={styles.startTitle}>
              {guidance.atStart ? 'You’re at the start' : `${formatMetres(guidance.distanceM)} to the start`}
            </Text>
            <Text style={styles.startText}>
              {guidance.atStart
                ? 'Follow the arrows along the orange line.'
                : guidance.walkable
                  ? `It’s ${guidance.direction} of you, at the green label.`
                  : `${route.nearestMrt.name} MRT is ${formatMetres(route.nearestMrt.distanceM)} from the start.`}
            </Text>
          </View>
          {!guidance.atStart ? (
            <Pressable
              onPress={() => void openDirectionsInAppleMaps(route.start.lat, route.start.lng, route.startName)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.directions, pressed && styles.pressed]}
            >
              <Text style={styles.directionsText}>Directions</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.autoRow}>
        <Text style={styles.autoLabel}>Pause when I stop moving</Text>
        <Switch accessibilityLabel="Auto-pause" style={styles.switch} value={autoPause} onValueChange={handleToggleAutoPause} trackColor={{ true: colors.success }} />
      </View>

      <View style={styles.actionRow}>
        <RoundButton label="Start" tone="primary" onPress={() => void handleStart()} />
      </View>
    </View>
  );

  const renderLive = (run: RunTrackerState) => {
    const avgPace = getAveragePaceSecPerKm(run);
    const currentPace = getCurrentPaceSecPerKm(run);
    const km = run.distanceM / 1000;
    const routeKm = route?.distanceKm ?? 0;
    const doneKm = routeFromM === null ? 0 : Math.max(0, km - routeFromM / 1000);
    return (
      <View style={[styles.sheet, sheetPad, expanded && styles.sheetExpanded]}>
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show the map' : 'Show all stats'}
          style={styles.statTap}
        >
          <View style={[styles.grabber, expanded && styles.grabberDown]}>
            {expanded ? <ChevronDownIcon size={24} color={colors.inkSecondary} /> : null}
          </View>
          {expanded ? (
            <>
              <Stat label="Time" value={formatDuration(run.movingMs / 1000)} size="xl" />
              <Stat label="Distance" value={km.toFixed(2)} unit="km" size="xl" />
              <View style={styles.statRow}>
                <Stat label="Pace now" value={currentPace ? formatRunTime(currentPace) : '--:--'} unit="/km" />
                <Stat label="Average pace" value={avgPace ? formatRunTime(avgPace) : '--:--'} unit="/km" />
              </View>
            </>
          ) : (
            <View style={styles.statRow}>
              <Stat label="Time" value={formatDuration(run.movingMs / 1000)} />
              <Stat label="Distance" value={km.toFixed(2)} unit="km" />
              <Stat label="Pace" value={currentPace ? formatRunTime(currentPace) : avgPace ? formatRunTime(avgPace) : '--:--'} unit="/km" />
            </View>
          )}
        </Pressable>

        {routeKm > 0 ? (
          <View style={styles.progress}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.min(100, (doneKm / routeKm) * 100)}%` }]} />
            </View>
            <Text style={styles.progressText}>
              {doneKm.toFixed(1)} of {routeKm.toFixed(1)} km
            </Text>
          </View>
        ) : null}

        {expanded ? (
          <ScrollView style={styles.flex} contentContainerStyle={styles.expandedBody}>
            {splits.length > 0 ? (
              <>
                <Text style={styles.cardTitle}>Kilometre splits</Text>
                <SplitsChart splits={splits} />
              </>
            ) : null}
            <View style={styles.autoRow}>
              <Text style={styles.autoLabel}>Pause when I stop moving</Text>
              <Switch accessibilityLabel="Auto-pause" style={styles.switch} value={run.autoPauseEnabled} onValueChange={handleToggleAutoPause} trackColor={{ true: colors.success }} />
            </View>
            <Text style={styles.hint}>
              {backgroundOk
                ? 'Keeps recording when your screen locks. Your GPS path stays on this phone.'
                : 'Keep the app open while you run so it keeps recording.'}
            </Text>
          </ScrollView>
        ) : null}

        <View style={styles.actionRow}>
          {paused ? (
            <>
              <RoundButton label="Resume" tone="primary" onPress={handleTogglePause} />
              <RoundButton label={saving ? 'Saving…' : 'Finish'} tone="dark" disabled={saving} onPress={handleFinishTap} />
            </>
          ) : (
            <RoundButton label="Pause" tone="primary" icon={<PauseIcon size={34} />} onPress={handleTogglePause} />
          )}
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (pickingRoute) {
          setPickingRoute(false);
          return;
        }
        if (countdown !== null) {
          setCountdown(null);
          return;
        }
        if (state) handleFinishTap();
        else onClose();
      }}
    >
      <View style={styles.root}>
        <View style={[styles.flex, expanded && styles.hidden]}>
          <RunningMap
            polylines={polylines}
            labels={labels}
            arrows={arrows}
            toilets={route?.suitability.toilets}
            waterPoints={route?.suitability.waterPoints}
            focusCoords={focusCoords}
            showUserLocation={hasLocation}
            followCenter={followCenter}
            onLocateMe={locateMe}
            controlsBottom={spacing.xl}
            topCover={insets.top + 48}
          />
          <View style={[styles.statusBar, { height: insets.top }]} pointerEvents="none" />
          <View style={[styles.top, { top: insets.top + spacing.xs }]} pointerEvents="box-none">
            <View style={styles.topRow} pointerEvents="box-none">
              {!state ? (
                <Pressable
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={({ pressed }) => [styles.close, pressed && styles.pressed]}
                >
                  <XIcon size={18} color={colors.ink} />
                </Pressable>
              ) : null}
              <View style={styles.statusPill} accessibilityRole="text">
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: !state ? gps.color : status === 'Recording' ? colors.danger : colors.warning },
                  ]}
                />
                <Text style={styles.statusText} numberOfLines={1}>
                  {state ? `${status} · ${route ? route.name : 'Free run'}` : gps.text}
                </Text>
              </View>
            </View>
            {location.accuracy === 'reduced' && hasLocation ? (
              <ApproximateAccuracyBanner onOpenSettings={() => void openAppSettings()} />
            ) : null}
            {renderBanner()}
          </View>
        </View>

        {expanded ? <View style={{ height: insets.top }} /> : null}
        {state ? renderLive(state) : renderReady()}

        {pickingRoute ? (
          <RoutePicker
            me={me}
            selectedId={route?.id ?? null}
            onClose={() => setPickingRoute(false)}
            onPick={(next) => {
              setRoute(next);
              setFollowing(next === null);
              setPickingRoute(false);
            }}
          />
        ) : null}

        {countdown !== null && countdown > 0 ? (
          <View style={styles.countdown}>
            <Text style={styles.countNumber} accessibilityLiveRegion="assertive">
              {countdown}
            </Text>
            <Text style={styles.countText}>{route ? route.name : 'Free run'}</Text>
            <View style={styles.countActions}>
              <Pressable onPress={() => setCountdown(null)} accessibilityRole="button" style={styles.countButton}>
                <Text style={styles.countButtonText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => setCountdown(0)} accessibilityRole="button" style={styles.countButton}>
                <Text style={styles.countButtonText}>Start now</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function Banner({ tone, title, text }: { tone: 'info' | 'danger'; title: string; text: string }) {
  return (
    <View style={[styles.banner, tone === 'danger' && styles.bannerDanger]} accessibilityRole="alert">
      <Text style={[styles.bannerTitle, tone === 'danger' && { color: colors.danger }]}>{title}</Text>
      <Text style={styles.bannerText}>{text}</Text>
    </View>
  );
}

function Stat({ label, value, unit, size = 'md' }: { label: string; value: string; unit?: string; size?: 'md' | 'xl' }) {
  return (
    <View style={[styles.stat, size === 'md' && styles.statShared]}>
      <Text style={[styles.statValue, size === 'xl' && styles.statValueXl]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
        {unit ? <Text style={styles.statUnit}> {unit}</Text> : null}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function RoundButton({
  label,
  tone,
  icon,
  disabled = false,
  onPress,
}: {
  label: string;
  tone: 'primary' | 'dark';
  icon?: React.ReactNode;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.round,
        tone === 'dark' && styles.roundDark,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      {icon ?? <Text style={styles.roundText}>{label}</Text>}
    </Pressable>
  );
}

function RoutePicker({
  me,
  selectedId,
  onPick,
  onClose,
}: {
  me: LatLng | null;
  selectedId: string | null;
  onPick: (route: RunningRoute | null) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  // Order is fixed when the list opens so rows don't move under a thumb.
  const [items] = useState(() => filterAndSortRoutes(ROUTES, ALL_ROUTES_FILTER, me));
  return (
    <View style={[styles.picker, { paddingTop: insets.top }]}>
      <View style={styles.pickerHead}>
        <Text style={styles.pickerTitle}>{me ? 'Routes near you' : 'Choose a route'}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close routes" style={styles.pickerClose}>
          <XIcon size={18} color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.lg }}>
        <Pressable onPress={() => onPick(null)} accessibilityRole="button" style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed]}>
          <View style={styles.routeThumb}>
            <RouteIcon size={24} color={colors.inkSecondary} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.routeName}>Free run</Text>
            <Text style={styles.routeMeta}>No route, go anywhere</Text>
          </View>
          {selectedId === null ? <Text style={styles.link}>Selected</Text> : null}
        </Pressable>
        {items.map(({ route, distanceFromUserKm }) => (
          <Pressable
            key={route.id}
            onPress={() => onPick(route)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed]}
          >
            <View style={styles.routeThumb}>
              <RouteShape coordinates={getRouteCoordinates(route)} size={48} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.routeName} numberOfLines={1}>
                {route.name}
              </Text>
              <Text style={styles.routeMeta} numberOfLines={1}>
                {route.distanceKm.toFixed(1)} km
                {distanceFromUserKm !== null ? ` · starts ${formatMetres(distanceFromUserKm * 1000)} away` : ` · ${route.startName}`}
              </Text>
            </View>
            {selectedId === route.id ? <Text style={styles.link}>Selected</Text> : <ChevronRightIcon size={16} color={colors.inkMuted} />}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1 },
  hidden: { display: 'none' },
  pressed: { opacity: 0.75 },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.scrimGlass },
  top: { position: 'absolute', left: spacing.md, right: spacing.md, gap: spacing.sm },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  close: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPill: {
    flexShrink: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  dot: { width: 9, height: 9, borderRadius: 5 },
  statusText: { flexShrink: 1, fontSize: 14, fontWeight: '700', color: colors.ink },
  banner: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, gap: 2 },
  bannerDanger: { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.dangerBorder },
  bannerTitle: { fontSize: 15.5, fontWeight: '700', color: colors.ink },
  bannerText: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary },
  sheet: {
    // Sits below the map, never over it: Apple's Legal link must stay visible.
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  sheetExpanded: { flex: 1, borderTopWidth: 0 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 },
  routeThumb: {
    width: 52,
    height: 52,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeName: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.ink },
  routeMeta: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary, ...tabularNums },
  link: { fontSize: 14.5, fontWeight: '700', color: colors.primaryDark },
  startCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.md,
  },
  startCardHere: { backgroundColor: colors.successSoft },
  startTitle: { fontSize: 15.5, lineHeight: 20, fontWeight: '700', color: colors.ink, ...tabularNums },
  startText: { fontSize: 13.5, lineHeight: 18, color: colors.inkSecondary },
  directions: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    justifyContent: 'center',
  },
  directionsText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  autoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  switch: { alignSelf: 'center' },
  autoLabel: { fontSize: 15, color: colors.ink },
  actionRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xxxl },
  round: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundDark: { backgroundColor: colors.ink },
  roundText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse },
  statTap: { gap: spacing.md },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong },
  grabberDown: { height: 28, backgroundColor: 'transparent', alignItems: 'center' },
  statRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  stat: { alignItems: 'center', gap: 2 },
  statShared: { flexGrow: 1, flexBasis: 0 },
  statValue: { fontSize: 29, lineHeight: 35, fontWeight: '700', letterSpacing: -0.5, color: colors.ink, ...tabularNums },
  statValueXl: { fontSize: 64, lineHeight: 72, letterSpacing: -2 },
  statUnit: { fontSize: 14, fontWeight: '600', letterSpacing: 0, color: colors.inkSecondary },
  statLabel: { fontSize: 13, fontWeight: '600', color: colors.inkSecondary },
  progress: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  progressTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surfacePressed, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.fat },
  progressText: { fontSize: 13.5, fontWeight: '600', color: colors.inkSecondary, ...tabularNums },
  expandedBody: { gap: spacing.md, paddingVertical: spacing.sm },
  cardTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  hint: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary },
  countdown: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  countNumber: { fontSize: 160, lineHeight: 176, fontWeight: '800', color: colors.inkInverse, ...tabularNums },
  countText: { fontSize: 18, fontWeight: '600', color: colors.inkInverse },
  countActions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xxxl },
  countButton: {
    minHeight: 48,
    minWidth: 120,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.inkInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countButtonText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  picker: { ...StyleSheet.absoluteFill, backgroundColor: colors.surface },
  pickerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  pickerTitle: { fontSize: 23, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  pickerClose: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
});
