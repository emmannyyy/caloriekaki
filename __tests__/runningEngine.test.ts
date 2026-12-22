import { describe, expect, test } from '@jest/globals';
import {
  cameraForCoordinates,
  decodePolyline,
  distanceToPolylineMeters,
  encodePolyline,
  haversineMeters,
  kmMarkersForRoute,
  polylineLengthMeters,
} from '../src/features/running/engine/polyline';
import { createFilterState, filterGpsSample } from '../src/features/running/engine/gpsFilter';
import {
  computeSplits,
  createRunState,
  finalizeRun,
  getAveragePaceSecPerKm,
  getCurrentPaceSecPerKm,
  ingestGpsBatch,
  pauseRun,
  resumeRun,
  tickClock,
} from '../src/features/running/engine/runTracker';
import { findEarlierRunsOnRoute } from '../src/features/running/storage/runRecordings';
import { runHistory, weeklyTotals } from '../src/services/trainProgress';
import { computeWorkoutXp } from '../src/services/workoutEngine';
import type { LatLng, RawGpsPoint } from '../src/features/running/types';

// Local metre offsets around Marina Bay, Singapore.
const BASE: LatLng = { lat: 1.2834, lng: 103.8607 };
const M_PER_DEG_LAT = 111_132.92;
const M_PER_DEG_LNG = 111_412.84 * Math.cos((BASE.lat * Math.PI) / 180);

function offsetMeters(eastM: number, northM: number): LatLng {
  return {
    lat: BASE.lat + northM / M_PER_DEG_LAT,
    lng: BASE.lng + eastM / M_PER_DEG_LNG,
  };
}

describe('running polyline utilities', () => {
  test('encode/decode round-trip stays within ~1.5 m', () => {
    const pts: LatLng[] = [
      offsetMeters(0, 0),
      offsetMeters(120, 45),
      offsetMeters(350, -80),
      offsetMeters(500, 200),
    ];
    const encoded = encodePolyline(pts);
    const decoded = decodePolyline(encoded);
    expect(decoded).toHaveLength(pts.length);
    for (let i = 0; i < pts.length; i += 1) {
      expect(haversineMeters(pts[i], decoded[i])).toBeLessThan(1.5);
    }
  });

  test('computes straight-line distance accurately and km markers for tracks', () => {
    const a = offsetMeters(0, 0);
    const b = offsetMeters(1000, 0);
    expect(haversineMeters(a, b)).toBeCloseTo(1000, -1);
    expect(polylineLengthMeters([a, b])).toBeCloseTo(1000, -1);

    // 400 m square track repeated 6 laps = 2.4 km -> markers at 1 km and 2 km.
    const lap: LatLng[] = [
      offsetMeters(0, 0),
      offsetMeters(100, 0),
      offsetMeters(100, 100),
      offsetMeters(0, 100),
      offsetMeters(0, 0),
    ];
    const markers = kmMarkersForRoute(lap, 6);
    expect(markers.map((m) => m.km)).toEqual([1, 2]);
  });

  test('distanceToPolylineMeters and cameraForCoordinates handle Singapore scale', () => {
    const line = [offsetMeters(0, 0), offsetMeters(1000, 0)];
    const off = distanceToPolylineMeters(offsetMeters(500, 75), line);
    expect(off.distanceM).toBeCloseTo(75, 0);
    expect(off.alongM).toBeCloseTo(500, 0);

    const cam = cameraForCoordinates(line);
    expect(cam.latitude).toBeCloseTo(BASE.lat, 4);
    expect(cam.zoom).toBeGreaterThan(12);
    expect(cam.zoom).toBeLessThan(17.5);
  });
});

describe('GPS bad-point and standing-still drift filter', () => {
  test('rejects poor accuracy and impossible teleport spikes', () => {
    const t0 = 1_700_000_000_000;
    const f0 = filterGpsSample(null, { ...BASE, timestampMs: t0, accuracyM: 8 }, createFilterState());
    expect(f0.accepted).toBe(true);

    const poor = filterGpsSample(
      f0.point,
      { ...offsetMeters(20, 0), timestampMs: t0 + 2000, accuracyM: 55 },
      f0.nextState,
    );
    expect(poor.accepted).toBe(false);
    expect(poor.reason).toBe('poor_accuracy');

    const spike = filterGpsSample(
      f0.point,
      { ...offsetMeters(250, 0), timestampMs: t0 + 2000, accuracyM: 6 },
      f0.nextState,
    );
    expect(spike.accepted).toBe(false);
    expect(spike.reason).toBe('teleport');
  });

  test('150 noisy standing-still samples over 5 minutes produce zero distance', () => {
    const t0 = 1_700_000_000_000;
    let state = createFilterState();
    let prev = null;
    let totalDist = 0;

    // Deterministic pseudo-random +/- 6 m jitter every 2 s.
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (let i = 0; i < 150; i += 1) {
      const east = rand() * 6;
      const north = rand() * 6;
      const raw: RawGpsPoint = {
        ...offsetMeters(east, north),
        timestampMs: t0 + i * 2000,
        accuracyM: 6 + Math.abs(rand()) * 6,
        speedMps: 0.2,
      };
      const decision = filterGpsSample(prev, raw, state);
      state = decision.nextState;
      if (decision.accepted && decision.point) {
        prev = decision.point;
        totalDist += decision.distanceDeltaM;
      }
    }

    expect(totalDist).toBe(0);
  });
});

describe('live run tracker, splits, auto-pause, off-route and recovery', () => {
  test('steady 5:00/km run over 3.2 km produces exact km splits and partial finish split', () => {
    const t0 = 1_700_000_000_000;
    // 5:00/km = 3.3333 m/s; sample every 3 s = 10 m per sample for 3200 m (960 s).
    const samples: RawGpsPoint[] = [];
    for (let s = 0; s <= 320; s += 1) {
      samples.push({
        ...offsetMeters(s * 10, 0),
        timestampMs: t0 + s * 3000,
        accuracyM: 5,
        speedMps: 3.33,
        altitudeM: 5,
        verticalAccuracyM: 6,
      });
    }

    let state = createRunState({ id: 'steady', startedAtMs: t0, autoPauseEnabled: true });
    state = ingestGpsBatch(state, samples);

    expect(state.distanceM / 1000).toBeCloseTo(3.2, 1);
    expect(getAveragePaceSecPerKm(state)).toBeGreaterThanOrEqual(297);
    expect(getAveragePaceSecPerKm(state)).toBeLessThanOrEqual(303);
    expect(getCurrentPaceSecPerKm(state)).toBeGreaterThanOrEqual(295);
    expect(getCurrentPaceSecPerKm(state)).toBeLessThanOrEqual(305);

    const splits = computeSplits(state.splitMarks);
    expect(splits).toHaveLength(4);
    expect(splits[0].durationSec).toBeGreaterThanOrEqual(297);
    expect(splits[0].durationSec).toBeLessThanOrEqual(303);
    expect(splits[1].durationSec).toBeGreaterThanOrEqual(297);
    expect(splits[1].durationSec).toBeLessThanOrEqual(303);
    expect(splits[2].durationSec).toBeGreaterThanOrEqual(297);
    expect(splits[2].durationSec).toBeLessThanOrEqual(303);
    expect(splits[3].partial).toBe(true);
    expect(splits[3].distanceM).toBeGreaterThanOrEqual(180);
    expect(splits[3].distanceM).toBeLessThanOrEqual(220);

    // Check finalizeRun integrates cleanly with WorkoutSession / trainProgress / XP.
    const finished = finalizeRun(state, { userWeightKg: 70, dateKey: '2026-12-22' });
    expect(finished.session.category).toBe('running');
    expect(finished.session.runMetrics?.distanceKm).toBeCloseTo(3.2, 1);
    expect(finished.session.xpEarned).toBe(computeWorkoutXp(finished.session));
    expect(runHistory([finished.session])).toHaveLength(1);
    const weeks = weeklyTotals([finished.session], '2026-12-22', 4);
    expect(weeks[weeks.length - 1].distanceKm).toBeCloseTo(3.2, 1);
    expect(finished.recording.splits).toHaveLength(4);
    expect(decodePolyline(finished.recording.encodedPath).length).toBeGreaterThanOrEqual(2);
  });

  test('variable pace splits reflect faster second kilometre', () => {
    const t0 = 1_700_000_000_000;
    const samples: RawGpsPoint[] = [];
    // First 1 km at 6:00/km (2.778 m/s, 360 s) -> step every 5 s = 13.89 m
    for (let i = 0; i <= 72; i += 1) {
      samples.push({
        ...offsetMeters(i * 13.89, 0),
        timestampMs: t0 + i * 5000,
        accuracyM: 5,
        speedMps: 2.78,
      });
    }
    // Second 1 km at 4:30/km (3.704 m/s, 270 s) -> step every 5 s = 18.52 m
    const start2 = 72 * 13.89;
    const t2 = t0 + 72 * 5000;
    for (let i = 1; i <= 54; i += 1) {
      samples.push({
        ...offsetMeters(start2 + i * 18.52, 0),
        timestampMs: t2 + i * 5000,
        accuracyM: 5,
        speedMps: 3.7,
      });
    }

    const state = ingestGpsBatch(createRunState({ id: 'var', startedAtMs: t0 }), samples);
    const splits = computeSplits(state.splitMarks);
    expect(splits.length).toBeGreaterThanOrEqual(2);
    expect(splits[0].paceSecPerKm).toBeGreaterThan(345);
    expect(splits[0].paceSecPerKm).toBeLessThan(375);
    expect(splits[1].paceSecPerKm).toBeGreaterThan(255);
    expect(splits[1].paceSecPerKm).toBeLessThan(285);
  });

  test('auto-pause freezes moving time after 6 s idle and resumes on running', () => {
    const t0 = 1_700_000_000_000;
    let state = createRunState({ id: 'ap', startedAtMs: t0, autoPauseEnabled: true });

    // Run 100 m in 30 s.
    const run1: RawGpsPoint[] = [];
    for (let i = 0; i <= 10; i += 1) {
      run1.push({ ...offsetMeters(i * 10, 0), timestampMs: t0 + i * 3000, accuracyM: 5, speedMps: 3.3 });
    }
    state = ingestGpsBatch(state, run1);
    const movingBeforeStop = state.movingMs;

    // Stand still for 30 s with small jitter.
    for (let i = 1; i <= 10; i += 1) {
      state = ingestGpsBatch(state, [
        {
          ...offsetMeters(100 + (i % 2 === 0 ? 1 : -1), 0),
          timestampMs: t0 + 30_000 + i * 3000,
          accuracyM: 6,
          speedMps: 0.1,
        },
      ]);
      state = tickClock(state, t0 + 30_000 + i * 3000);
    }

    expect(state.autoPaused).toBe(true);
    expect(state.movingMs).toBeLessThanOrEqual(movingBeforeStop + 1000);
    expect(state.elapsedMs).toBeGreaterThanOrEqual(60_000);
    expect(getCurrentPaceSecPerKm(state)).toBeNull();

    // Resume running clearly.
    state = ingestGpsBatch(state, [
      { ...offsetMeters(118, 0), timestampMs: t0 + 64_000, accuracyM: 5, speedMps: 3.6 },
      { ...offsetMeters(130, 0), timestampMs: t0 + 67_000, accuracyM: 5, speedMps: 3.6 },
    ]);
    expect(state.autoPaused).toBe(false);
    expect(state.distanceM).toBeGreaterThan(120);
  });

  test('manual pause freezes moving time while elapsed continues', () => {
    const t0 = 1_700_000_000_000;
    let state = createRunState({ id: 'mp', startedAtMs: t0 });
    state = tickClock(state, t0 + 10_000);
    state = pauseRun(state, t0 + 10_000);
    state = tickClock(state, t0 + 40_000);
    expect(state.movingMs).toBe(10_000);
    expect(state.elapsedMs).toBe(40_000);
    state = resumeRun(state, t0 + 40_000);
    state = tickClock(state, t0 + 50_000);
    expect(state.movingMs).toBe(20_000);
    expect(state.elapsedMs).toBe(50_000);
  });

  test('off-route triggers after 2 consecutive points > 60 m and clears <= 40 m', () => {
    const t0 = 1_700_000_000_000;
    const routeCoords = [offsetMeters(0, 0), offsetMeters(1000, 0)];
    let state = createRunState({
      id: 'off',
      startedAtMs: t0,
      routeCoords,
      autoPauseEnabled: false,
    });

    state = ingestGpsBatch(state, [
      { ...offsetMeters(0, 0), timestampMs: t0, accuracyM: 5, speedMps: 3 },
      { ...offsetMeters(20, 80), timestampMs: t0 + 15_000, accuracyM: 5, speedMps: 3 },
    ]);
    expect(state.isOffRoute).toBe(false); // Only 1 off-route fix so far.

    state = ingestGpsBatch(state, [
      { ...offsetMeters(40, 85), timestampMs: t0 + 21_000, accuracyM: 5, speedMps: 3 },
    ]);
    expect(state.isOffRoute).toBe(true);
    expect(state.offRouteMeters).toBeGreaterThan(60);

    // Return within 25 m of route.
    state = ingestGpsBatch(state, [
      { ...offsetMeters(60, 25), timestampMs: t0 + 36_000, accuracyM: 5, speedMps: 3 },
    ]);
    expect(state.isOffRoute).toBe(false);
  });

  test('draft survives JSON serialization and matches earlier efforts on same route', () => {
    const t0 = 1_700_000_000_000;
    let state = createRunState({ id: 'rec1', startedAtMs: t0, routeCoords: [offsetMeters(0, 0), offsetMeters(500, 0)] });
    state = ingestGpsBatch(state, [
      { ...offsetMeters(0, 0), timestampMs: t0, accuracyM: 5 },
      { ...offsetMeters(20, 0), timestampMs: t0 + 6000, accuracyM: 5, speedMps: 3.3 },
    ]);
    const restored = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(restored.distanceM).toBeCloseTo(state.distanceM, 1);

    const finished = finalizeRun(
      { ...restored, routeId: 'marina-bay-loop', routeName: 'Marina Bay Loop' },
      { userWeightKg: 68, dateKey: '2026-12-22' },
    );
    const earlier = findEarlierRunsOnRoute(
      'marina-bay-loop',
      'Marina Bay Loop',
      [finished.session],
      [finished.recording],
    );
    expect(earlier).toHaveLength(1);
    expect(earlier[0].hasPath).toBe(true);
  });
});
