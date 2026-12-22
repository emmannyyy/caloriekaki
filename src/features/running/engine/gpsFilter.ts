import type { AcceptedGpsPoint, LatLng, RawGpsPoint } from '../types';
import { haversineMeters } from './polyline';

export const GPS_MAX_ACCURACY_M = 35;
export const GPS_MAX_SPEED_MPS = 10.5;
export const GPS_MIN_MOVING_SPEED_MPS = 0.75;

export interface FilterState {
  anchor: LatLng | null;
  anchorTimestampMs: number | null;
  isStationary: boolean;
  /** Consecutive samples moving away from the stationary anchor. */
  breakoutCandidate: RawGpsPoint | null;
  lastRawAcceptedTimestampMs: number | null;
}

export interface FilterDecision {
  accepted: boolean;
  /** True when the point is valid and reflects real movement (not jitter). */
  moving: boolean;
  reason?:
    | 'invalid'
    | 'non_monotonic'
    | 'poor_accuracy'
    | 'teleport'
    | 'stationary_drift';
  distanceDeltaM: number;
  point: AcceptedGpsPoint | null;
  nextState: FilterState;
}

export function createFilterState(): FilterState {
  return {
    anchor: null,
    anchorTimestampMs: null,
    isStationary: true,
    breakoutCandidate: null,
    lastRawAcceptedTimestampMs: null,
  };
}

function isValidCoord(raw: RawGpsPoint): boolean {
  return (
    Number.isFinite(raw.lat) &&
    Number.isFinite(raw.lng) &&
    Number.isFinite(raw.timestampMs) &&
    raw.lat >= -90 &&
    raw.lat <= 90 &&
    raw.lng >= -180 &&
    raw.lng <= 180
  );
}

/**
 * Filters raw GPS fixes to drop poor-accuracy readings, impossible jumps,
 * and standing-still drift. Pure and deterministic for unit testing.
 */
export function filterGpsSample(
  prev: AcceptedGpsPoint | null,
  raw: RawGpsPoint,
  state: FilterState,
): FilterDecision {
  if (!isValidCoord(raw)) {
    return {
      accepted: false,
      moving: false,
      reason: 'invalid',
      distanceDeltaM: 0,
      point: null,
      nextState: state,
    };
  }

  const accuracy = raw.accuracyM != null && Number.isFinite(raw.accuracyM) && raw.accuracyM > 0
    ? raw.accuracyM
    : 10;

  if (accuracy > GPS_MAX_ACCURACY_M) {
    return {
      accepted: false,
      moving: false,
      reason: 'poor_accuracy',
      distanceDeltaM: 0,
      point: null,
      nextState: state,
    };
  }

  if (prev && raw.timestampMs <= prev.timestampMs) {
    return {
      accepted: false,
      moving: false,
      reason: 'non_monotonic',
      distanceDeltaM: 0,
      point: null,
      nextState: state,
    };
  }

  if (!prev) {
    const first: AcceptedGpsPoint = { ...raw, cumulativeDistanceM: 0 };
    return {
      accepted: true,
      moving: false,
      distanceDeltaM: 0,
      point: first,
      nextState: {
        anchor: { lat: raw.lat, lng: raw.lng },
        anchorTimestampMs: raw.timestampMs,
        isStationary: true,
        breakoutCandidate: null,
        lastRawAcceptedTimestampMs: raw.timestampMs,
      },
    };
  }

  const stepDistM = haversineMeters(prev, raw);
  const dtSec = Math.max(0.1, (raw.timestampMs - prev.timestampMs) / 1000);
  const impliedSpeedMps = stepDistM / dtSec;

  // Reject impossible GPS spikes/teleports.
  if (
    impliedSpeedMps > GPS_MAX_SPEED_MPS ||
    (dtSec > 15 && impliedSpeedMps > 7.5)
  ) {
    return {
      accepted: false,
      moving: false,
      reason: 'teleport',
      distanceDeltaM: 0,
      point: null,
      nextState: state,
    };
  }

  const anchor = state.anchor ?? { lat: prev.lat, lng: prev.lng };
  const distFromAnchorM = haversineMeters(anchor, raw);
  const jitterFloorM = Math.max(5.5, 0.85 * accuracy);
  const reportedSpeed = raw.speedMps != null && Number.isFinite(raw.speedMps) && raw.speedMps >= 0
    ? raw.speedMps
    : null;

  // When stationary, hold an anchor so +/- 6 m jitter never accumulates distance.
  if (state.isStationary) {
    // Trust low Doppler speed when provided unless user has clearly moved far away.
    if (reportedSpeed !== null && reportedSpeed < 0.6 && distFromAnchorM < Math.max(20, accuracy * 2.5)) {
      return {
        accepted: false,
        moving: false,
        reason: 'stationary_drift',
        distanceDeltaM: 0,
        point: null,
        nextState: { ...state, breakoutCandidate: null },
      };
    }

    const clearBreakout =
      distFromAnchorM >= Math.max(12, jitterFloorM * 1.45) &&
      (reportedSpeed === null ? impliedSpeedMps >= 0.85 : reportedSpeed >= 0.85);

    if (clearBreakout) {
      const nextPt: AcceptedGpsPoint = {
        ...raw,
        cumulativeDistanceM: prev.cumulativeDistanceM + stepDistM,
      };
      return {
        accepted: true,
        moving: true,
        distanceDeltaM: stepDistM,
        point: nextPt,
        nextState: {
          anchor: { lat: raw.lat, lng: raw.lng },
          anchorTimestampMs: raw.timestampMs,
          isStationary: false,
          breakoutCandidate: null,
          lastRawAcceptedTimestampMs: raw.timestampMs,
        },
      };
    }

    // Require two consecutive consistent steps moving beyond the jitter floor to leave stationary.
    if (distFromAnchorM >= Math.max(10, jitterFloorM * 1.25)) {
      const cand = state.breakoutCandidate;
      if (cand) {
        const candFromAnchor = haversineMeters(anchor, cand);
        const stepFromCand = haversineMeters(cand, raw);
        const candDt = Math.max(0.1, (raw.timestampMs - cand.timestampMs) / 1000);
        const candSpeed = stepFromCand / candDt;
        const movingAway = distFromAnchorM > candFromAnchor + 2.0 && candSpeed >= 0.8;
        if (movingAway) {
          const nextPt: AcceptedGpsPoint = {
            ...raw,
            cumulativeDistanceM: prev.cumulativeDistanceM + stepDistM,
          };
          return {
            accepted: true,
            moving: true,
            distanceDeltaM: stepDistM,
            point: nextPt,
            nextState: {
              anchor: { lat: raw.lat, lng: raw.lng },
              anchorTimestampMs: raw.timestampMs,
              isStationary: false,
              breakoutCandidate: null,
              lastRawAcceptedTimestampMs: raw.timestampMs,
            },
          };
        }
      }
      return {
        accepted: false,
        moving: false,
        reason: 'stationary_drift',
        distanceDeltaM: 0,
        point: null,
        nextState: { ...state, breakoutCandidate: raw },
      };
    }

    return {
      accepted: false,
      moving: false,
      reason: 'stationary_drift',
      distanceDeltaM: 0,
      point: null,
      nextState: { ...state, breakoutCandidate: null },
    };
  }

  // While moving: suppress tiny sub-threshold jitter or near-zero speed readings.
  const effectiveSpeed = reportedSpeed !== null ? reportedSpeed : impliedSpeedMps;
  if (
    stepDistM < Math.max(3.0, 0.45 * accuracy) ||
    effectiveSpeed < GPS_MIN_MOVING_SPEED_MPS ||
    impliedSpeedMps < GPS_MIN_MOVING_SPEED_MPS * 0.7
  ) {
    const idleAnchorTs = state.anchorTimestampMs ?? prev.timestampMs;
    const becomeStationary = raw.timestampMs - idleAnchorTs >= 6000 && distFromAnchorM < Math.max(8, jitterFloorM);
    return {
      accepted: false,
      moving: false,
      reason: 'stationary_drift',
      distanceDeltaM: 0,
      point: null,
      nextState: becomeStationary
        ? {
            ...state,
            isStationary: true,
            breakoutCandidate: null,
          }
        : state,
    };
  }

  const nextPt: AcceptedGpsPoint = {
    ...raw,
    cumulativeDistanceM: prev.cumulativeDistanceM + stepDistM,
  };
  return {
    accepted: true,
    moving: true,
    distanceDeltaM: stepDistM,
    point: nextPt,
    nextState: {
      anchor: { lat: raw.lat, lng: raw.lng },
      anchorTimestampMs: raw.timestampMs,
      isStationary: false,
      breakoutCandidate: null,
      lastRawAcceptedTimestampMs: raw.timestampMs,
    },
  };
}
