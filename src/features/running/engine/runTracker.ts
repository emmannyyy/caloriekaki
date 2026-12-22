import {
  computeWorkoutXp,
  estimateWorkoutCalories,
  type WorkoutIntensity,
} from '../../../services/workoutEngine';
import type { RunMetrics, WorkoutSession } from '../../../types';
import type {
  AcceptedGpsPoint,
  FinishedRunResult,
  LatLng,
  RawGpsPoint,
  RecordedRun,
  RunKmSplit,
  RunningRoute,
} from '../types';
import { createFilterState, filterGpsSample, type FilterState } from './gpsFilter';
import {
  decodePolyline,
  distanceToPolylineMeters,
  encodePolyline,
  simplifyPolyline,
} from './polyline';

export const AUTO_PAUSE_AFTER_MS = 6_000;
export const OFF_ROUTE_TRIGGER_M = 60;
export const OFF_ROUTE_CLEAR_M = 40;
const MIN_PACE_DISTANCE_M = 50;
const CURRENT_PACE_WINDOW_MS = 18_000;
const CURRENT_PACE_MIN_DIST_M = 40;
const MIN_PARTIAL_SPLIT_M = 100;
const ELEV_DEADBAND_M = 3.0;

export interface RunTrackerState {
  id: string;
  startedAtMs: number;
  lastTickMs: number;
  routeId?: string;
  routeName?: string;
  routeDistanceKm?: number;
  routeElevationGainM?: number;
  /** Decoded route coordinates kept in state for off-route checks (or empty for free run). */
  routeCoords: LatLng[];
  autoPauseEnabled: boolean;
  manualPaused: boolean;
  autoPaused: boolean;
  /** Timestamp of the most recent accepted moving sample (or resume time). */
  lastMotionMs: number;
  /** Highest raw sample timestamp processed (accepted, filtered or paused) to prevent double-counting. */
  lastIngestedRawTimestampMs: number;
  distanceM: number;
  elapsedMs: number;
  movingMs: number;
  elevationGainM: number;
  lastElevationRefM: number | null;
  hasReliableAltitude: boolean;
  points: AcceptedGpsPoint[];
  filterState: FilterState;
  offRouteStreak: number;
  isOffRoute: boolean;
  offRouteMeters: number | null;
  /** Running clock marks for computing exact km splits even when paused mid-km. */
  splitMarks: Array<{ distanceM: number; movingSec: number }>;
}

export interface CreateRunOptions {
  id: string;
  startedAtMs: number;
  route?: RunningRoute | null;
  routeCoords?: LatLng[];
  autoPauseEnabled?: boolean;
}

export function createRunState(options: CreateRunOptions): RunTrackerState {
  const coords = options.routeCoords
    ? options.routeCoords
    : options.route
      ? decodePolyline(options.route.encodedPolyline)
      : [];
  return {
    id: options.id,
    startedAtMs: options.startedAtMs,
    lastTickMs: options.startedAtMs,
    routeId: options.route?.id,
    routeName: options.route?.name,
    routeDistanceKm: options.route?.distanceKm,
    routeElevationGainM: options.route?.elevationGainM,
    routeCoords: coords,
    autoPauseEnabled: options.autoPauseEnabled ?? true,
    manualPaused: false,
    autoPaused: false,
    lastMotionMs: options.startedAtMs,
    lastIngestedRawTimestampMs: 0,
    distanceM: 0,
    elapsedMs: 0,
    movingMs: 0,
    elevationGainM: 0,
    lastElevationRefM: null,
    hasReliableAltitude: false,
    points: [],
    filterState: createFilterState(),
    offRouteStreak: 0,
    isOffRoute: false,
    offRouteMeters: null,
    splitMarks: [{ distanceM: 0, movingSec: 0 }],
  };
}

function advanceClock(state: RunTrackerState, nowMs: number): RunTrackerState {
  if (nowMs <= state.lastTickMs) return state;
  const dt = nowMs - state.lastTickMs;
  const elapsedMs = state.elapsedMs + dt;
  const countingMove = !state.manualPaused && !state.autoPaused;
  const movingMs = countingMove ? state.movingMs + dt : state.movingMs;

  let autoPaused = state.autoPaused;
  if (
    state.autoPauseEnabled &&
    !state.manualPaused &&
    !state.autoPaused &&
    state.distanceM > 0 &&
    nowMs - state.lastMotionMs >= AUTO_PAUSE_AFTER_MS
  ) {
    // Rewind the entire idle tail once auto-pause triggers so standing still doesn't inflate moving time.
    const idleTail = Math.max(0, nowMs - state.lastMotionMs);
    return {
      ...state,
      lastTickMs: nowMs,
      elapsedMs,
      movingMs: Math.max(0, movingMs - idleTail),
      autoPaused: true,
      filterState: {
        ...state.filterState,
        isStationary: true,
        breakoutCandidate: null,
      },
    };
  }

  return {
    ...state,
    lastTickMs: nowMs,
    elapsedMs,
    movingMs,
    autoPaused,
  };
}

export function tickClock(state: RunTrackerState, nowMs: number): RunTrackerState {
  return advanceClock(state, nowMs);
}

export function pauseRun(state: RunTrackerState, nowMs: number): RunTrackerState {
  const advanced = advanceClock(state, nowMs);
  return {
    ...advanced,
    manualPaused: true,
  };
}

export function resumeRun(state: RunTrackerState, nowMs: number): RunTrackerState {
  const advanced = advanceClock(state, nowMs);
  return {
    ...advanced,
    manualPaused: false,
    autoPaused: false,
    lastMotionMs: nowMs,
    filterState: {
      ...advanced.filterState,
      isStationary: true,
      breakoutCandidate: null,
    },
  };
}

export function setAutoPauseEnabled(
  state: RunTrackerState,
  enabled: boolean,
): RunTrackerState {
  return {
    ...state,
    autoPauseEnabled: enabled,
    autoPaused: enabled ? state.autoPaused : false,
  };
}

/** Filters out any pending background sample already processed by live ingestion. */
export function reconcilePendingSamples(
  state: RunTrackerState,
  pending: readonly RawGpsPoint[],
): RunTrackerState {
  const watermark = state.lastIngestedRawTimestampMs ?? 0;
  const fresh = pending.filter((p) => Number.isFinite(p.timestampMs) && p.timestampMs > watermark);
  if (fresh.length === 0) return state;
  return ingestGpsBatch(state, fresh);
}

/** Processes one or more raw GPS fixes (e.g. from foreground watch or background batch). */
export function ingestGpsBatch(
  initial: RunTrackerState,
  rawPoints: readonly RawGpsPoint[],
): RunTrackerState {
  const sorted = [...rawPoints].sort((a, b) => a.timestampMs - b.timestampMs);
  let state = initial;
  let watermark = state.lastIngestedRawTimestampMs ?? 0;

  for (const raw of sorted) {
    if (!Number.isFinite(raw.timestampMs) || raw.timestampMs <= watermark) {
      continue;
    }
    watermark = raw.timestampMs;

    const sampleTime = Math.max(state.lastTickMs, raw.timestampMs);
    if (state.manualPaused) {
      state = {
        ...state,
        lastTickMs: sampleTime,
        lastIngestedRawTimestampMs: watermark,
        elapsedMs: state.elapsedMs + Math.max(0, sampleTime - state.lastTickMs),
      };
      continue;
    }

    // Capture dt BEFORE any silent-gap advanceClock call updates lastTickMs.
    const rawDtMs = Math.max(0, sampleTime - state.lastTickMs);

    // Trigger clock-driven auto-pause before judging a resuming sample after a silent GPS gap.
    if (
      state.autoPauseEnabled &&
      !state.autoPaused &&
      state.distanceM > 0 &&
      sampleTime - state.lastMotionMs >= AUTO_PAUSE_AFTER_MS
    ) {
      state = advanceClock(state, sampleTime);
    }

    const prevPoint = state.points.length > 0 ? state.points[state.points.length - 1] : null;
    const decision = filterGpsSample(prevPoint, raw, state.filterState);

    if (!decision.accepted || !decision.point) {
      state = {
        ...advanceClock(state, sampleTime),
        lastIngestedRawTimestampMs: watermark,
        filterState: decision.nextState,
      };
      continue;
    }

    // Resume from auto-pause when real moving displacement resumes.
    const wasAutoPaused = state.autoPaused;
    let nextMovingMs = state.movingMs;
    const dtSinceLastTick = Math.max(0, sampleTime - state.lastTickMs);
    const nextElapsedMs = state.elapsedMs + dtSinceLastTick;

    if (decision.moving) {
      if (wasAutoPaused) {
        // Count just the time of the resuming step, capped at 5 s.
        nextMovingMs += Math.min(rawDtMs, 5_000);
      } else {
        nextMovingMs += dtSinceLastTick;
      }
    } else if (!wasAutoPaused) {
      nextMovingMs += dtSinceLastTick;
    }

    const nextDistanceM = state.distanceM + decision.distanceDeltaM;
    const nextPoints = [...state.points, decision.point];

    // Elevation gain (only when vertical accuracy <= 15 m).
    let elevationGainM = state.elevationGainM;
    let lastElevationRefM = state.lastElevationRefM;
    let hasReliableAltitude = state.hasReliableAltitude;
    const alt = raw.altitudeM;
    const vAcc = raw.verticalAccuracyM;
    if (
      alt != null &&
      Number.isFinite(alt) &&
      (vAcc == null || (Number.isFinite(vAcc) && vAcc <= 15))
    ) {
      hasReliableAltitude = true;
      if (lastElevationRefM === null) {
        lastElevationRefM = alt;
      } else {
        const diff = alt - lastElevationRefM;
        if (diff >= ELEV_DEADBAND_M) {
          elevationGainM += diff;
          lastElevationRefM = alt;
        } else if (diff <= -ELEV_DEADBAND_M) {
          lastElevationRefM = alt;
        }
      }
    }

    // Off-route check (only when a library route is loaded).
    let offRouteStreak = state.offRouteStreak;
    let isOffRoute = state.isOffRoute;
    let offRouteMeters = state.offRouteMeters;
    if (state.routeCoords.length >= 2) {
      const nearest = distanceToPolylineMeters(
        { lat: decision.point.lat, lng: decision.point.lng },
        state.routeCoords,
      );
      offRouteMeters = Math.round(nearest.distanceM);
      if (nearest.distanceM > OFF_ROUTE_TRIGGER_M) {
        offRouteStreak += 1;
        if (offRouteStreak >= 2) isOffRoute = true;
      } else if (nearest.distanceM <= OFF_ROUTE_CLEAR_M) {
        offRouteStreak = 0;
        isOffRoute = false;
      } else {
        offRouteStreak = 0;
      }
    }

    const splitMarks = decision.moving || state.splitMarks.length === 1
      ? [...state.splitMarks, { distanceM: nextDistanceM, movingSec: nextMovingMs / 1000 }]
      : state.splitMarks;

    state = {
      ...state,
      lastTickMs: sampleTime,
      lastIngestedRawTimestampMs: watermark,
      elapsedMs: nextElapsedMs,
      movingMs: nextMovingMs,
      distanceM: nextDistanceM,
      autoPaused: decision.moving ? false : state.autoPaused,
      lastMotionMs: decision.moving ? sampleTime : state.lastMotionMs,
      elevationGainM,
      lastElevationRefM,
      hasReliableAltitude,
      points: nextPoints,
      filterState: decision.nextState,
      offRouteStreak,
      isOffRoute,
      offRouteMeters,
      splitMarks,
    };
  }

  return state;
}

/** Computes exact interpolated 1 km splits plus a trailing partial split (>= 100 m). */
export function computeSplits(
  splitMarks: readonly { distanceM: number; movingSec: number }[],
): RunKmSplit[] {
  if (splitMarks.length < 2) return [];
  const totalDist = splitMarks[splitMarks.length - 1].distanceM;
  const totalTime = splitMarks[splitMarks.length - 1].movingSec;
  if (totalDist < MIN_PARTIAL_SPLIT_M || totalTime <= 0) return [];

  const timeAtDistance = (targetM: number): number => {
    for (let i = 1; i < splitMarks.length; i += 1) {
      const a = splitMarks[i - 1];
      const b = splitMarks[i];
      if (b.distanceM >= targetM) {
        const span = b.distanceM - a.distanceM;
        if (span <= 0) return b.movingSec;
        const t = Math.max(0, Math.min(1, (targetM - a.distanceM) / span));
        return a.movingSec + (b.movingSec - a.movingSec) * t;
      }
    }
    return totalTime;
  };

  const splits: RunKmSplit[] = [];
  const fullKmCount = Math.floor(totalDist / 1000);
  let prevBoundarySec = 0;

  for (let km = 1; km <= fullKmCount; km += 1) {
    const boundarySec = timeAtDistance(km * 1000);
    const dur = Math.max(1, boundarySec - prevBoundarySec);
    splits.push({
      km,
      distanceM: 1000,
      durationSec: Math.round(dur),
      paceSecPerKm: Math.round(dur),
    });
    prevBoundarySec = boundarySec;
  }

  const remainderM = totalDist - fullKmCount * 1000;
  if (remainderM >= MIN_PARTIAL_SPLIT_M) {
    const dur = Math.max(1, totalTime - prevBoundarySec);
    splits.push({
      km: fullKmCount + 1,
      distanceM: Math.round(remainderM),
      durationSec: Math.round(dur),
      paceSecPerKm: Math.round(dur / (remainderM / 1000)),
      partial: true,
    });
  }

  return splits;
}

export function getAveragePaceSecPerKm(state: RunTrackerState): number | null {
  if (state.distanceM < MIN_PACE_DISTANCE_M || state.movingMs <= 0) return null;
  return Math.round((state.movingMs / 1000) / (state.distanceM / 1000));
}

export function getCurrentPaceSecPerKm(state: RunTrackerState): number | null {
  if (state.manualPaused || state.autoPaused || state.points.length < 2) return null;
  const latest = state.points[state.points.length - 1];
  const cutoff = latest.timestampMs - CURRENT_PACE_WINDOW_MS;
  let anchor = state.points[state.points.length - 2];

  for (let i = state.points.length - 2; i >= 0; i -= 1) {
    anchor = state.points[i];
    if (anchor.timestampMs <= cutoff) break;
  }

  const distM = latest.cumulativeDistanceM - anchor.cumulativeDistanceM;
  const dtSec = (latest.timestampMs - anchor.timestampMs) / 1000;
  if (distM < CURRENT_PACE_MIN_DIST_M || dtSec <= 0) return null;
  const pace = dtSec / (distM / 1000);
  if (!Number.isFinite(pace) || pace < 120 || pace > 1500) return null;
  return Math.round(pace);
}

export function getEstimatedElevationGainM(state: RunTrackerState): number {
  if (state.hasReliableAltitude && state.elevationGainM > 0) {
    return Math.round(state.elevationGainM);
  }
  if (state.routeElevationGainM && state.routeDistanceKm && state.routeDistanceKm > 0) {
    const share = Math.min(1, (state.distanceM / 1000) / state.routeDistanceKm);
    return Math.round(state.routeElevationGainM * share);
  }
  return 0;
}

export function finalizeRun(
  state: RunTrackerState,
  options: { userWeightKg: number; dateKey: string; endedAtMs?: number },
): FinishedRunResult {
  const endedAtMs = options.endedAtMs ?? state.lastTickMs;
  const movingSec = Math.max(1, Math.round(state.movingMs / 1000));
  const elapsedSec = Math.max(movingSec, Math.round(state.elapsedMs / 1000));
  const distanceKm = Math.round((state.distanceM / 1000) * 100) / 100;
  const durationMin = Math.max(1, Math.round(movingSec / 60));
  const avgPaceSecPerKm = distanceKm > 0 ? Math.round(movingSec / distanceKm) : 0;

  let intensity: WorkoutIntensity = 'moderate';
  if (avgPaceSecPerKm > 0 && avgPaceSecPerKm <= 285) intensity = 'high';
  else if (avgPaceSecPerKm >= 420) intensity = 'low';

  const safeWeightKg = options.userWeightKg > 0 ? options.userWeightKg : 70;
  const caloriesBurned = estimateWorkoutCalories('running', durationMin, safeWeightKg, intensity);

  let runType: RunMetrics['runType'] = 'easy';
  if (distanceKm >= 20 && distanceKm <= 22.5) runType = 'half_marathon';
  else if (distanceKm >= 9.5 && distanceKm <= 10.6) runType = '10k';
  else if (distanceKm >= 4.7 && distanceKm <= 5.4) runType = '5k';
  else if (distanceKm >= 14) runType = 'long';

  const runMetrics: RunMetrics = {
    distanceKm,
    durationSec: movingSec,
    paceSecPerKm: avgPaceSecPerKm,
    runType,
    route: state.routeName || undefined,
  };

  const sessionId = `wo_run_${state.id}`;
  const xpEarned = computeWorkoutXp({
    category: 'running',
    durationMin,
    runMetrics,
  });

  const title = state.routeName
    ? state.routeName
    : distanceKm >= 0.1
      ? `${distanceKm.toFixed(1)} km Run`
      : 'Outdoor Run';

  const session: WorkoutSession = {
    id: sessionId,
    loggedAt: new Date(endedAtMs).toISOString(),
    dateKey: options.dateKey,
    category: 'running',
    title,
    durationMin,
    caloriesBurned,
    xpEarned,
    exercises: [],
    runMetrics,
  };

  const rawCoords: LatLng[] = state.points.map((p) => ({ lat: p.lat, lng: p.lng }));
  const simplified = simplifyPolyline(rawCoords, 4);
  const splits = computeSplits(state.splitMarks);

  const recording: RecordedRun = {
    id: `rec_${state.id}`,
    sessionId,
    routeId: state.routeId,
    routeName: state.routeName,
    dateKey: options.dateKey,
    startedAt: new Date(state.startedAtMs).toISOString(),
    endedAt: new Date(endedAtMs).toISOString(),
    distanceKm,
    movingSec,
    elapsedSec,
    avgPaceSecPerKm,
    elevationGainM: getEstimatedElevationGainM(state),
    encodedPath: encodePolyline(simplified),
    splits,
  };

  return { session, recording };
}
