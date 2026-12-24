import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { climbFromPoints, climbWithHysteresis } from '../src/features/running/engine/climb';
import { labelSides, runEndLabels } from '../src/features/running/engine/guidance';
import {
  ageMaxHr,
  bucketHeart,
  chooseMaxHr,
  heartPerSplit,
  shouldCheckBody,
  summariseHeart,
  sustainedPeak,
  zoneSeconds,
  type HeartSample,
} from '../src/features/running/engine/heart';
import { bestsFromPoints, bestsOf, judgeRun } from '../src/features/running/engine/personalBests';
import { haversineMeters } from '../src/features/running/engine/polyline';
import {
  computeSplits,
  continueAfterClosing,
  createRunState,
  finalizeRun,
  ingestGpsBatch,
  pauseRun,
  resumeRun,
  setAutoPauseEnabled,
  tickClock,
  type RunTrackerState,
} from '../src/features/running/engine/runTracker';
import { hiddenCentres, HIDE_RADIUS_M, projectSegments, shareSegments } from '../src/features/running/engine/shareRoute';
import {
  deleteRunRecording,
  listRunRecordings,
  saveRunRecording,
  setRecordingsFsForTests,
  updateRunRecording,
} from '../src/features/running/storage/runRecordings';
import type { AcceptedGpsPoint, LatLng, RawGpsPoint, RecordedRun, RunTrack } from '../src/features/running/types';
import { mergeHealthWorkouts, type HealthWorkout } from '../src/services/healthMerge';
import {
  cadenceFrom,
  distancePieces,
  hasRunTrack,
  isHeartRateDense,
  readRunBody,
  removeWorkoutFromHealth,
  resetPeakCacheForTests,
  routeLocations,
  saveRunToHealth,
  stageRunTrack,
} from '../src/services/healthRun';
import { estimateRunCalories } from '../src/services/workoutEngine';
import type { WorkoutSession } from '../src/types';

const kit: Record<string, any> = {};
jest.mock('@kingstinct/react-native-healthkit', () => kit);

// Open sea, nobody's street.
const BASE: LatLng = { lat: 1.2, lng: 103.9 };
const T0 = Date.parse('2026-12-20T09:00:00.000Z');
const at = (east: number, north = 0): LatLng => ({ lat: BASE.lat + north / 111_133, lng: BASE.lng + east / 111_388 });
let seed = 7;
const random = () => {
  seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
  return seed / 0xffffffff;
};
beforeEach(() => {
  seed = 7;
});

/** A run due east at a steady speed, one fix every 3 s. */
function fixes(metres: number, speed = 3.3, fromMs = T0, fromM = 0): RawGpsPoint[] {
  const out: RawGpsPoint[] = [];
  for (let m = 0; m <= metres; m += speed * 3) {
    out.push({ ...at(fromM + m), timestampMs: fromMs + (m / speed) * 1000, accuracyM: 5, speedMps: speed, altitudeM: 10, verticalAccuracyM: 4 });
  }
  return out;
}
const start = (id = 'gps_1') => createRunState({ id, startedAtMs: T0 });
const finish = (state: RunTrackerState, weight = 65, endedAtMs?: number) =>
  finalizeRun(state, { userWeightKg: weight, dateKey: '2026-12-20', endedAtMs });
const run = (over: Partial<RecordedRun> = {}): RecordedRun => ({
  id: 'r', sessionId: 's', dateKey: '2026-12-20', startedAt: new Date(T0).toISOString(), endedAt: new Date(T0 + 934_000).toISOString(),
  distanceKm: 3.15, movingSec: 934, elapsedSec: 934, avgPaceSecPerKm: 297, elevationGainM: 0, encodedPath: '', splits: [], ...over,
});

describe('calories', () => {
  const example = (weightKg: number, climbM = 0) => estimateRunCalories({ distanceKm: 3.15, movingSec: 934, weightKg, climbM });
  test('3.15 km in 15:34 is about 1 kcal per kg per km above resting', () => {
    expect([55, 65, 75].map((kg) => example(kg))).toEqual([173, 205, 236]);
    expect(example(65, 20)).toBe(211);
  });
  test('a walk costs half as much per km as a run, and time alone changes nothing', () => {
    const kcal = (movingSec: number) => estimateRunCalories({ distanceKm: 5, movingSec, weightKg: 70 });
    expect(kcal(3600)).toBe(175);
    expect(kcal(1500)).toBe(350);
    expect(kcal(1200)).toBe(350);
    expect(kcal(2500)).toBeGreaterThan(175);
    expect(estimateRunCalories({ distanceKm: 0, movingSec: 60, weightKg: 70 })).toBe(0);
  });
  test('walk breaks count as walking', () => {
    const runOnly = finish(ingestGpsBatch(start(), fixes(2000))).session.caloriesBurned;
    const mixed = ingestGpsBatch(ingestGpsBatch(start(), fixes(1000)), fixes(1000, 1.4, T0 + 305_000, 1000));
    const kcal = finish(mixed).session.caloriesBurned;
    expect(kcal).toBeLessThan(runOnly * 0.85);
    expect(kcal).toBeGreaterThan(runOnly * 0.65);
  });
});

describe('climb', () => {
  const profile = (height: (m: number) => number, noise = 0, accuracy = 4) => {
    let drift = 0;
    return Array.from({ length: 316 }, (_, i) => {
      // Phone altitude wanders slowly as well as jumping about.
      drift = drift * 0.8 + (random() - 0.5) * noise;
      return { cumulativeDistanceM: i * 10, altitudeM: height(i * 10) + drift + (random() - 0.5) * noise, verticalAccuracyM: accuracy };
    });
  };
  test('flat ground with wandering readings is flat', () => {
    const total = { before: 0, now: 0 };
    for (let i = 0; i < 20; i += 1) {
      const flat = profile(() => 12, 5);
      let ref = flat[0].altitudeM;
      for (const p of flat) {
        if (Math.abs(p.altitudeM - ref) < 3) continue;
        total.before += Math.max(0, p.altitudeM - ref) / 20;
        ref = p.altitudeM;
      }
      total.now += climbFromPoints(flat)! / 20;
    }
    expect(total.before).toBeGreaterThan(50); // how build 21 counted it
    expect(total.now).toBeLessThan(8);
  });
  test('a steady hill keeps its height', () => {
    expect(climbFromPoints(profile((m) => m * 0.02, 3))!).toBeGreaterThan(56);
    expect(climbFromPoints(profile((m) => m * 0.02, 3))!).toBeLessThan(68);
    expect(climbFromPoints(profile((m) => 63 - m * 0.02, 2))!).toBeLessThan(7);
  });
  test('rolling ground adds up each rise', () => {
    const climb = climbFromPoints(profile((m) => 10 * Math.sin((m / 3150) * 6 * Math.PI), 2))!;
    expect(climb).toBeGreaterThan(48);
    expect(climb).toBeLessThan(66);
  });
  test('says nothing without enough good readings', () => {
    expect(climbFromPoints(profile(() => 1, 0, 40))).toBeNull();
    expect(climbFromPoints([])).toBeNull();
    expect(climbWithHysteresis([0, 4, 0, 4, 0], 5)).toBe(0);
    expect(climbWithHysteresis([10, 0, 8, 2, 12], 5)).toBe(18);
  });
});

describe('map labels', () => {
  const square = (gapM: number) => [at(0), at(500), at(500, 500), at(0, 500), at(0, gapM)];
  test('a loop gets one label, a one-way run two', () => {
    expect(runEndLabels(square(30)).map((l) => l.text)).toEqual(['START / FINISH']);
    expect(runEndLabels(square(400)).map((l) => l.text)).toEqual(['FINISH', 'START']);
    expect(runEndLabels([])).toEqual([]);
  });

  test('a loop label at the edge of the map keeps clear of the buttons', () => {
    const line = [{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }];
    const at = (lng: number, text = 'START / FINISH') => labelSides(line, [{ text, coord: { lat: 0, lng } }]);
    expect(at(1).right).toBeGreaterThan(at(0.5).right);
    expect(at(0).left).toBeGreaterThan(at(0.5).left);
    expect(at(1, 'FINISH')).toEqual(at(0.5));
  });
});

describe('pauses and picking a run up again', () => {
  test('a manual pause is kept, and moving while paused is not running', () => {
    let state = ingestGpsBatch(start(), fixes(500));
    const pausedAt = state.lastTickMs + 1000;
    state = resumeRun(pauseRun(state, pausedAt), pausedAt + 600_000);
    const before = state.distanceM;
    // Two kilometres away by bus.
    state = ingestGpsBatch(state, fixes(300, 3.3, pausedAt + 603_000, 2500));
    expect(state.distanceM - before).toBeGreaterThan(270);
    expect(state.distanceM - before).toBeLessThan(310);
    expect(state.pauses?.[0]).toEqual({ startMs: pausedAt, endMs: pausedAt + 600_000 });
  });
  test('auto-pause is kept from the last movement, and turning it off ends it', () => {
    let state = ingestGpsBatch(start(), fixes(300));
    const stopped = state.lastMotionMs;
    for (let s = 1; s <= 20; s += 1) state = tickClock(state, stopped + s * 1000);
    expect(state.pausedSinceMs).toBe(stopped);
    expect(setAutoPauseEnabled(state, false).pauses).toEqual([{ startMs: stopped, endMs: stopped + 20_000 }]);
  });
  test('finishing after a long pause ends the run when the running stopped', () => {
    const state = ingestGpsBatch(start(), fixes(1000));
    const stopped = state.lastTickMs;
    const { recording, session } = finish(pauseRun(pauseRun(state, stopped), stopped + 1_200_000), 65, stopped + 1_200_000);
    expect(Date.parse(recording.endedAt)).toBe(stopped);
    expect(session.loggedAt).toBe(recording.endedAt);
    expect(recording.elapsedSec).toBe(Math.round((stopped - T0) / 1000));
    expect(recording.pauses).toEqual([]);
  });
  test('a run continued the next morning does not count the night, even without auto-pause', () => {
    const old = setAutoPauseEnabled(ingestGpsBatch(start(), fixes(1000)), false);
    const morning = old.lastTickMs + 9 * 3_600_000;
    const state = tickClock(continueAfterClosing(old, morning), morning + 1000);
    expect(state.movingMs).toBe(old.movingMs + 1000);
    expect(state.pauses).toHaveLength(1);
    expect(continueAfterClosing(old, old.lastTickMs + 5000)).toBe(old);
  });
  test('a draft from the previous version still finishes', () => {
    const { pauses: _p, pausedSinceMs: _s, ...old } = ingestGpsBatch(start(), fixes(1200));
    const { recording } = finish(pauseRun(JSON.parse(JSON.stringify(old)), old.lastTickMs));
    expect(recording.distanceKm).toBeCloseTo(1.2, 1);
    expect(recording.pauses).toEqual([]);
  });
  test('a very short run is saved without splits, bests or made-up numbers', () => {
    const { recording, session } = finish(ingestGpsBatch(start(), fixes(70)));
    expect(recording.splits).toEqual([]);
    expect(recording.bests).toEqual({});
    expect(session.caloriesBurned).toBeLessThan(6);
  });
});

test('splits keep the last part kilometre and know when they were run', () => {
  const { recording } = finish(ingestGpsBatch(start(), fixes(2060)));
  expect(recording.splits.map((s) => s.partial ?? false)).toEqual([false, false, true]);
  expect(recording.splits[2].distanceM).toBeGreaterThan(40);
  expect(recording.splits[0].startedAtMs).toBe(T0);
  expect(recording.splits[1].startedAtMs).toBe(recording.splits[0].endedAtMs);
  expect(recording.splits[2].endedAtMs).toBe(Date.parse(recording.endedAt));
  expect(computeSplits([{ distanceM: 0, movingSec: 0 }, { distanceM: 90, movingSec: 30 }])).toEqual([]);
});

describe('personal bests', () => {  const points = (legs: Array<[number, number]>): AcceptedGpsPoint[] => {
    const out: AcceptedGpsPoint[] = [{ ...at(0), timestampMs: T0, cumulativeDistanceM: 0 }];
    for (const [metres, secPerKm] of legs) {
      for (let m = 10; m <= metres; m += 10) {
        const last = out[out.length - 1];
        out.push({ ...at(0), timestampMs: last.timestampMs + secPerKm * 10, cumulativeDistanceM: last.cumulativeDistanceM + 10 });
      }
    }
    return out;
  };
  test('a bus ride is not a record, even one saved before the limit was raised', () => {
    expect(bestsFromPoints(points([[1200, 150]]))).toEqual({});
    expect(bestsOf(run({ bests: { k1: 150, k3: 540 } }))).toEqual({ k3: 540 });
  });

  test('finds the fastest stretch anywhere, not only whole splits', () => {
    // The quick kilometre straddles two splits.
    expect(bestsFromPoints(points([[500, 330], [1000, 280], [1600, 330]]))).toEqual({ k1: 280, k3: 940 });
  });
  test('a stop counts, and bus speed never does', () => {
    const stopped = points([[500, 300], [500, 300]]);
    for (let i = 60; i < stopped.length; i += 1) stopped[i] = { ...stopped[i], timestampMs: stopped[i].timestampMs + 60_000 };
    expect(bestsFromPoints(stopped).k1).toBe(360);
    expect(bestsFromPoints(points([[1200, 60]]))).toEqual({});
  });
  const split = (km: number, durationSec: number, partial?: boolean) => ({ km, distanceM: 1000, durationSec, paceSecPerKm: durationSec, ...(partial ? { partial } : {}) });
  test('older runs use whole splits, unless they stopped a lot', () => {
    const old = run({ splits: [split(1, 299), split(2, 316), split(3, 280), split(4, 270, true)] });
    expect(bestsOf(old)).toEqual({ k1: 280, k3: 895 });
    expect(bestsOf({ ...old, elapsedSec: 1300 })).toEqual({});
  });
  test('the first run claims nothing, later ones only what they beat', () => {
    const first = run({ sessionId: 'a', startedAt: '2026-12-01T00:00:00.000Z', distanceKm: 3, bests: { k1: 290, k3: 930 } });
    const second = run({ sessionId: 'b', startedAt: '2026-12-02T00:00:00.000Z', distanceKm: 5.2, bests: { k1: 285, k3: 940, k5: 1600 } });
    expect(judgeRun(first, [first, second])).toEqual({ firstRun: true, records: [], firsts: [] });
    const verdict = judgeRun(second, [first, second]);
    expect(verdict.records.map((r) => r.kind)).toEqual(['k1', 'longest']);
    expect(verdict.firsts).toEqual(['k5']);
    // A longer run from a watch means this isn't the longest.
    const watch = { id: 'w', loggedAt: '2026-11-30T00:00:00.000Z', runMetrics: { distanceKm: 10, durationSec: 3600, paceSecPerKm: 360, runType: '10k' } } as WorkoutSession;
    expect(judgeRun(second, [first, second], [watch]).records.map((r) => r.kind)).toEqual(['k1']);
  });
});

describe('heart rate', () => {
  const END = T0 + 934_000;
  const every = (sec: number, bpm: (s: number) => number): HeartSample[] =>
    Array.from({ length: Math.floor(934 / sec) }, (_, i) => ({ startMs: T0 + i * sec * 1000, endMs: T0 + i * sec * 1000, bpm: bpm(i * sec) }));

  test('a watch that measured throughout gives average, line and zones', () => {
    const heart = summariseHeart(every(5, (s) => (s < 467 ? 140 : 170)), T0, END, [])!;
    expect(heart.highest).toBe(170);
    expect(heart.detail).toMatchObject({ avg: 155, bucketSec: 15, coverage: 0.98 });
    const zones = zoneSeconds({ ...heart.detail!, max: { bpm: 187, basis: 'age' } }, T0, []);
    expect(zones.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(915);
    expect(zones[2]).toBeGreaterThan(400);
    expect(zones[4]).toBeGreaterThan(400);
  });
  test('Garmin’s high and low are never averaged', () => {
    const points = [{ startMs: T0 + 5000, endMs: T0 + 5000, bpm: 92 }, { startMs: T0 + 800_000, endMs: T0 + 800_000, bpm: 178 }];
    expect(summariseHeart(points, T0, END, [])).toEqual({ highest: 178 });
    const stretched = [{ startMs: T0, endMs: END, bpm: 92 }, { startMs: T0, endMs: END, bpm: 178 }];
    expect(summariseHeart(stretched, T0, END, [])).toEqual({ highest: 178 });
    // Checks every five minutes, or only the first third of the run.
    expect(summariseHeart(every(300, () => 150), T0, END, [])?.detail).toBeUndefined();
    expect(summariseHeart(every(5, () => 150).slice(0, 60), T0, END, [])?.detail).toBeUndefined();
    expect(summariseHeart(points.slice(0, 1), T0, END, [])).toBeNull();
  });
  test('once a minute is enough, and long gaps stay gaps', () => {
    expect(summariseHeart(every(60, () => 150), T0, END, [])?.detail?.coverage).toBeGreaterThanOrEqual(0.9);
    const bpm = bucketHeart([{ startMs: T0, endMs: T0, bpm: 120 }, { startMs: T0 + 300_000, endMs: T0 + 300_000, bpm: 160 }], T0, T0 + 600_000);
    expect(bpm[0]).toBe(120);
    expect(bpm[10]).toBeNull();
  });
  test('pauses are left out', () => {
    const pauses = [{ startMs: T0 + 300_000, endMs: T0 + 600_000 }];
    const heart = summariseHeart(every(5, (s) => (s >= 300 && s < 600 ? 90 : 160)), T0, END, pauses)!;
    expect(heart.detail?.avg).toBe(160);
    expect(zoneSeconds({ ...heart.detail!, max: { bpm: 180, basis: 'age' } }, T0, pauses)[0]).toBe(0);
  });
  test('the maximum is their own when they have pushed, else from age', () => {
    expect(ageMaxHr(30)).toBe(187);
    expect(chooseMaxHr([], 30)).toEqual({ bpm: 187, basis: 'age' });
    expect(chooseMaxHr([181, 192], 30)).toEqual({ bpm: 192, basis: 'workouts' });
    expect(chooseMaxHr([140], 30)).toEqual({ bpm: 187, basis: 'age' }); // only easy workouts
    expect(chooseMaxHr([226], 30)).toEqual({ bpm: 187, basis: 'age' }); // counting footsteps
    expect(chooseMaxHr([], null)).toBeNull();
    expect(sustainedPeak([150, 210, 152, 160, 161])).toBe(160);
  });
  test('each split gets its own average, old runs too if they barely stopped', () => {
    const splits = [{ km: 1, distanceM: 1000, durationSec: 467, paceSecPerKm: 467 }, { km: 2, distanceM: 1000, durationSec: 467, paceSecPerKm: 467 }];
    const heart = summariseHeart(every(5, (s) => (s < 467 ? 140 : 170)), T0, END, [])!;
    const old = run({ splits, body: { checkedAtMs: END, heart } });
    expect(heartPerSplit(old)[0]).toBeCloseTo(140, -1);
    expect(heartPerSplit(old)[1]).toBeCloseTo(170, -1);
    expect(heartPerSplit({ ...old, elapsedSec: 1100 })).toEqual([null, null]);
    expect(heartPerSplit(run({ splits }))).toEqual([null, null]);
  });
  test('looks again for a late watch, then stops', () => {
    const HOUR = 3_600_000;
    const detail = { avg: 150, bucketSec: 15, bpm: [150], coverage: 1 };
    const checked = (ms: number, body = {}) => run({ body: { checkedAtMs: END + ms, ...body } });
    expect(shouldCheckBody(run(), END)).toBe(true);
    expect(shouldCheckBody(checked(5 * HOUR), END + 6 * HOUR)).toBe(true);
    expect(shouldCheckBody(checked(60_000, { heart: { highest: 170, detail }, cadenceSpm: 170 }), END + HOUR)).toBe(true);
    expect(shouldCheckBody(checked(2 * HOUR, { heart: { highest: 170, detail }, cadenceSpm: 170 }), END + 3 * HOUR)).toBe(false);
    expect(shouldCheckBody(checked(15 * 24 * HOUR), END + 99 * 24 * HOUR)).toBe(false);
  });
  test('cadence ignores pauses and sums that are not running', () => {
    const minutes = (steps: number) => Array.from({ length: 15 }, (_, i) => ({ startMs: T0 + i * 60_000, steps }));
    expect(cadenceFrom(minutes(171), run())).toBe(171);
    expect(cadenceFrom(minutes(20), run())).toBeUndefined();
    expect(cadenceFrom(minutes(171).slice(0, 2), run())).toBeUndefined();
  });
});

describe('sharing', () => {
  // A 3.2 km square loop that passes its own start again halfway.
  const loop = [at(0), at(800), at(800, 800), at(0, 800), at(0)];
  test('hiding leaves out everything near either end, on every pass', () => {
    for (const path of [loop, [...loop, ...loop.slice(1)], [at(0), at(2000)]]) {
      const shown = shareSegments(path, true, 'run').flat();
      expect(shown.length).toBeGreaterThan(20);
      for (const p of shown) {
        expect(haversineMeters(p, path[0])).toBeGreaterThan(HIDE_RADIUS_M - 100);
        expect(haversineMeters(p, path[path.length - 1])).toBeGreaterThan(HIDE_RADIUS_M - 100);
      }
    }
    expect(shareSegments(loop, false, 'run')).toEqual([loop]);
  });
  test('the middle of the hidden circle is not the door', () => {
    for (let i = 0; i < 200; i += 1) {
      const [start, finish] = hiddenCentres(loop, `run ${i}`);
      const off = haversineMeters(start, loop[0]);
      expect(off).toBeGreaterThan(35);
      expect(off).toBeLessThan(101);
      // One door, one circle.
      expect(haversineMeters(start, finish)).toBeLessThan(0.01);
      for (const p of shareSegments(loop, true, `run ${i}`).flat()) expect(haversineMeters(p, loop[0])).toBeGreaterThan(195);
    }
    expect(hiddenCentres(loop, 'a')).toEqual(hiddenCentres(loop, 'a'));
    expect(hiddenCentres(loop, 'a')).not.toEqual(hiddenCentres(loop, 'b'));
  });
  test('a run too short to hide shows no route at all', () => {
    expect(shareSegments([at(0), at(600)], true, 'run')).toEqual([]);
    expect(shareSegments([], true, 'run')).toEqual([]);
    expect(projectSegments([], 100, 100, 10)).toBeNull();
  });
  test('the shape fits its box', () => {
    const { d } = projectSegments(shareSegments(loop, true, 'run'), 324, 236, 14)!;
    const numbers = [...d.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(Math.min(...numbers.flat())).toBeGreaterThanOrEqual(14);
    expect(Math.max(...numbers.map((n) => n[1]))).toBeLessThanOrEqual(222);
  });
});

describe('one run on the phone and the watch', () => {
  const phone: WorkoutSession = {
    id: 'wo_run_gps_1766221200000_ab12c', loggedAt: '2026-12-20T09:15:34.000Z', dateKey: '2026-12-20', category: 'running', title: '3.15 km Run',
    durationMin: 16, caloriesBurned: 205, xpEarned: 40, exercises: [], runMetrics: { distanceKm: 3.15, durationSec: 934, paceSecPerKm: 297, runType: 'easy' },
  };
  // Started 90 s earlier, stopped a minute later, 3% longer. No route, high and low heart rate only.
  const garmin: HealthWorkout = {
    uuid: 'g1', activity: 'running', start: new Date('2026-12-20T08:58:30Z'), end: new Date('2026-12-20T09:16:30Z'), minutes: 18, kcal: 238, distanceKm: 3.25, avgHr: 135, source: 'Connect',
  };
  const merge = (existing: WorkoutSession[], workouts: HealthWorkout[], ignored: string[] = []) => mergeHealthWorkouts({ existing, workouts, ignored: new Set(ignored), weightKg: 65 });

  test('a Garmin run arriving hours later joins the phone’s', () => {
    const { save, remove } = merge([{ ...phone, healthSavedUuid: 'ours' }], [garmin]);
    expect(save).toHaveLength(1);
    expect(remove).toEqual([]);
    expect(save[0]).toMatchObject({ id: phone.id, title: phone.title, caloriesBurned: 238, runMetrics: phone.runMetrics, health: { uuid: 'g1', source: 'Garmin', imported: false } });
    expect(save[0].runMetrics?.avgHr).toBeUndefined();
    expect(merge(save, [garmin])).toEqual({ save: [], remove: [] });
  });
  test('without calories from the watch, ours stay', () => {
    expect(merge([phone], [{ ...garmin, kcal: undefined }]).save[0].caloriesBurned).toBe(205);
  });
  test('the same distance that morning stays a separate run', () => {
    const morning = { ...garmin, uuid: 'g0', start: new Date('2026-12-19T23:00:00Z'), end: new Date('2026-12-19T23:16:00Z'), minutes: 16 };
    const { save } = merge([phone], [morning, garmin]);
    expect(save.map((s) => s.id).sort()).toEqual(['health_g0', phone.id]);
    expect(merge([phone], [morning]).save.map((s) => s.id)).toEqual(['health_g0']);
  });
  test('a watch copy that came in first gives way to the phone’s run', () => {
    const [imported] = merge([], [garmin]).save;
    const { save, remove } = merge([imported, phone], [garmin]);
    expect(save.map((s) => s.id)).toEqual([phone.id]);
    expect(remove).toEqual([imported.id]);
  });
  test('a second device that syncs later doesn’t add the session again, however good its record', () => {
    const band = { ...garmin, uuid: 'late', source: 'WHOOP', minutes: garmin.minutes + 5, kcal: 999, distanceKm: 9 };
    const plain = { ...garmin, kcal: undefined, distanceKm: undefined };
    const [first] = merge([], [plain]).save;
    expect(merge([first], [plain, band])).toEqual({ save: [], remove: [] });
    // Deleted here, so the other device's copy of it stays away too.
    expect(merge([], [plain, band], [plain.uuid])).toEqual({ save: [], remove: [] });
    // Deleting one copy doesn't take the other with it.
    expect(merge([first], [plain, band], ['late'])).toEqual({ save: [], remove: [] });
  });
  test('Garmin, Strava and the phone are still one run', () => {
    expect(merge([phone], [garmin, { ...garmin, uuid: 's1', source: 'Strava', kcal: undefined }]).save).toHaveLength(1);
  });
});

describe('Apple Health', () => {
  const track = (): RunTrack => {
    let state = ingestGpsBatch(start(), fixes(500));
    const stop = state.lastTickMs;
    state = resumeRun(pauseRun(state, stop), stop + 300_000);
    state = ingestGpsBatch(state, fixes(500, 3.3, stop + 303_000, 505));
    return finish(state).track;
  };
  const session = { id: 'wo_run_gps_1', caloriesBurned: 70, runMetrics: { distanceKm: 1 } } as WorkoutSession;
  const allow = (...denied: string[]) => (id: string) => (denied.includes(id) ? 1 : 2);
  const saveWorkoutRoute = jest.fn(async (_locations: unknown[]) => true);
  const none = async () => [];
  beforeEach(() => {
    resetPeakCacheForTests();
    saveWorkoutRoute.mockClear();
    Object.assign(kit, {
      AuthorizationStatus: { sharingAuthorized: 2 },
      WorkoutActivityType: { running: 37 },
      authorizationStatusFor: allow(),
      currentAppSource: () => ({ bundleIdentifier: 'us' }),
      saveWorkoutSample: jest.fn(async () => ({ uuid: 'new', saveWorkoutRoute })),
      queryWorkoutSamples: jest.fn(none),
      queryQuantitySamples: jest.fn(none),
      queryStatisticsCollectionForQuantity: jest.fn(none),
      deleteObjects: jest.fn(async () => 1),
    });
  });

  test('writes true times, distance outside the pause only, right totals and the route', async () => {
    const t = track();
    stageRunTrack(session.id, t);
    expect(await saveRunToHealth(kit as never, session)).toBe('new');
    const [, samples, from, to, totals, metadata] = kit.saveWorkoutSample.mock.calls[0];
    expect([+from, +to]).toEqual([t.startMs, t.endMs]);
    expect(totals).toEqual({ distance: 1000, energyBurned: 70 });
    expect(metadata).toMatchObject({ HKExternalUUID: session.id });
    expect(metadata).not.toHaveProperty('HKWasUserEntered');
    const [pause] = t.pauses;
    for (const s of samples) {
      expect(+s.endDate).toBeGreaterThan(+s.startDate);
      expect(+s.startDate >= pause.endMs || +s.endDate <= pause.startMs).toBe(true);
    }
    const sum = (unit: string) => samples.filter((s: { unit: string }) => s.unit === unit).reduce((a: number, s: { quantity: number }) => a + s.quantity, 0);
    expect(sum('km')).toBeCloseTo(1, 5);
    expect(sum('kcal')).toBeCloseTo(70, 5);
    expect(saveWorkoutRoute).toHaveBeenCalledTimes(1);
    expect(hasRunTrack(session.id)).toBe(false);
  });
  test('without route permission, or if the route fails, the run is still saved', async () => {
    kit.authorizationStatusFor = allow('HKWorkoutRouteTypeIdentifier');
    stageRunTrack(session.id, track());
    expect(await saveRunToHealth(kit as never, session)).toBe('new');
    expect(saveWorkoutRoute).not.toHaveBeenCalled();
    kit.authorizationStatusFor = allow();
    saveWorkoutRoute.mockRejectedValueOnce(new Error('no'));
    stageRunTrack(session.id, track());
    expect(await saveRunToHealth(kit as never, session)).toBe('new');
  });
  test('route points leave out poor ones and say when something isn’t known', () => {
    const t = track();
    t.points[3] = { ...t.points[3], accuracyM: 34 };
    t.points[4] = { ...t.points[4], altitudeM: null, speedMps: -1 };
    const locations = routeLocations(t);
    expect(locations).toHaveLength(t.points.length - 1);
    expect(locations[3]).toMatchObject({ verticalAccuracy: -1, speed: -1, course: -1 });
    expect(distancePieces({ ...t, points: [] })).toEqual([]);
  });
  test('deleting takes the route, distance and calories too', async () => {
    const workout = { uuid: 'x' };
    kit.queryWorkoutSamples = jest.fn(async () => [workout]);
    await removeWorkoutFromHealth('x');
    expect(kit.deleteObjects.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      'HKWorkoutRouteTypeIdentifier', 'HKQuantityTypeIdentifierDistanceWalkingRunning', 'HKQuantityTypeIdentifierActiveEnergyBurned', 'HKWorkoutTypeIdentifier',
    ]);
    expect(kit.deleteObjects.mock.calls[0][1]).toEqual({ workout });
  });

  const reading = (sec: number, bpm: number, source = 'watch') => ({
    startDate: new Date(T0 + sec * 1000), endDate: new Date(T0 + sec * 1000), quantity: bpm, sourceRevision: { source: { bundleIdentifier: source } },
  });
  test('reads only the run’s minutes for its heart rate, from one device', async () => {
    kit.queryQuantitySamples = jest.fn(async () => [
      ...Array.from({ length: 186 }, (_, i) => reading(i * 5, 160)),
      reading(10, 60, 'band'), reading(500, 60, 'band'),
    ]);
    const { body } = await readRunBody(run(), 30, T0 + 1_000_000);
    expect(body?.heart).toMatchObject({ highest: 160, detail: { avg: 160, max: { bpm: 187, basis: 'age' } } });
    const { filter, limit } = kit.queryQuantitySamples.mock.calls[0][1];
    expect([+filter.date.startDate, +filter.date.endDate]).toEqual([T0, T0 + 934_000]);
    expect(limit).toBeGreaterThan(0);
  });
  test('a Garmin workout gives its highest and climb, and nothing invented', async () => {
    kit.queryWorkoutSamples = jest.fn(async () => [{
      startDate: new Date(T0 - 90_000), endDate: new Date(T0 + 990_000), metadata: { HKElevationAscended: { quantity: 22, unit: 'm' } },
      sourceRevision: { source: { bundleIdentifier: 'com.garmin.connect.mobile' } },
      getStatistic: async () => ({ averageQuantity: { quantity: 135 }, maximumQuantity: { quantity: 178 } }),
    }]);
    const found = await readRunBody(run(), 30, T0 + 20_000_000);
    expect(found.body?.heart).toEqual({ highest: 178 });
    expect(found).toMatchObject({ elevationGainM: 22, climbBasis: 'watch' });
  });
  test('no watch leaves no heart rate, and a worse second look keeps the first', async () => {
    expect((await readRunBody(run(), 30, T0)).body).toEqual({ checkedAtMs: T0 });
    const heart = { highest: 170, detail: { avg: 150, bucketSec: 15, bpm: [150], coverage: 1 } };
    expect((await readRunBody(run({ body: { checkedAtMs: 1, heart, cadenceSpm: 170 } }), 30, T0)).body).toMatchObject({ heart, cadenceSpm: 170 });
    // A lone highest, as Garmin gives, isn't lost either.
    expect((await readRunBody(run({ body: { checkedAtMs: 1, heart: { highest: 171 } } }), 30, T0)).body?.heart).toEqual({ highest: 171 });
    kit.queryQuantitySamples = jest.fn(async () => { throw new Error('locked'); });
    await expect(readRunBody(run(), 30, T0)).resolves.toBeDefined();
  });
  test('a high and a low spread over a workout don’t pass for a real average', async () => {
    const minutes = (bpm: (i: number) => number) => async () => Array.from({ length: 15 }, (_, i) => ({ averageQuantity: { quantity: bpm(i) } }));
    const [from, to] = [new Date(T0), new Date(T0 + 934_000)];
    kit.queryStatisticsCollectionForQuantity = minutes(() => 135);
    expect(await isHeartRateDense(from, to)).toBe(false);
    kit.queryStatisticsCollectionForQuantity = minutes((i) => 130 + i);
    expect(await isHeartRateDense(from, to)).toBe(true);
    kit.queryStatisticsCollectionForQuantity = async () => [];
    expect(await isHeartRateDense(from, to)).toBe(false);
  });
});

test('saved runs: one failed write doesn’t block the next, and a deleted run stays deleted', async () => {
  let file: string | null = null;
  let broken = true;
  setRecordingsFsForTests({
    documentDirectory: 'x/',
    getInfoAsync: async () => ({ exists: file !== null }),
    readAsStringAsync: async () => file!,
    writeAsStringAsync: async (_uri, text) => {
      if (broken) throw new Error('full');
      file = text;
    },
    moveAsync: async () => undefined,
    deleteAsync: async () => undefined,
  });
  await expect(saveRunRecording(run())).rejects.toThrow('full');
  broken = false;
  await saveRunRecording(run());
  await Promise.all([updateRunRecording('s', { elevationGainM: 9 }), saveRunRecording(run({ id: 'r2', sessionId: 's2' }))]);
  expect((await listRunRecordings()).map((r) => [r.sessionId, r.elevationGainM]).sort()).toEqual([['s', 9], ['s2', 0]]);
  await deleteRunRecording('s');
  await updateRunRecording('s', { elevationGainM: 1 });
  expect((await listRunRecordings()).map((r) => r.sessionId)).toEqual(['s2']);
  setRecordingsFsForTests(null);
});

test('heart rate from Health goes to a file that isn’t backed up, and the run itself stays in one that is', async () => {
  const files = new Map<string, string>();
  const fs = {
    documentDirectory: 'docs/', cacheDirectory: 'cache/',
    getInfoAsync: async (uri: string) => ({ exists: files.has(uri) }),
    readAsStringAsync: async (uri: string) => files.get(uri)!,
    writeAsStringAsync: async (uri: string, text: string) => void files.set(uri, text),
    moveAsync: async () => undefined,
    deleteAsync: async (uri: string) => void files.delete(uri),
  };
  setRecordingsFsForTests(fs);
  const heart = { highest: 187, detail: { avg: 151, bucketSec: 15, bpm: [149], coverage: 1 } };
  await saveRunRecording(run({ elevationGainM: 7, climbBasis: 'phone' }));
  await updateRunRecording('s', { body: { checkedAtMs: 1, heart }, elevationGainM: 22, climbBasis: 'watch' });
  setRecordingsFsForTests(fs); // The app was closed and opened again.
  expect((await listRunRecordings())[0]).toMatchObject({ body: { heart }, elevationGainM: 22, climbBasis: 'watch' });
  const backedUp = files.get('docs/running-recordings.json')!;
  expect(backedUp).not.toMatch(/187|151|149|heart|watch/);
  expect(JSON.parse(backedUp)[0]).toMatchObject({ elevationGainM: 7, climbBasis: 'phone' });
  // iOS emptied the cache: the run is whole, and Health is asked again.
  files.delete('cache/running-health.json');
  setRecordingsFsForTests(fs);
  expect((await listRunRecordings())[0]).toMatchObject({ elevationGainM: 7, climbBasis: 'phone' });
  expect((await listRunRecordings())[0].body).toBeUndefined();
  await updateRunRecording('s', { body: { checkedAtMs: 2, heart } });
  await deleteRunRecording('s');
  expect(files.get('cache/running-health.json')).toBe('{}');
  setRecordingsFsForTests(null);
});

test('nothing that talks to an AI or a server can reach a run’s heart rate or route', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  const root = join(__dirname, '..');
  const readers = [...files(join(root, 'src')), ...files(join(root, 'convex'))]
    .filter((path) => !path.includes('features/running/'))
    .filter((path) => /healthRun'|runRecordings'|SessionRunSummary'/.test(readFileSync(path, 'utf8')))
    .map((path) => path.slice(root.length + 1))
    .filter((file) => !file.startsWith('src/features/body/dev/')) // Sample data, never in the app: healthPrivacy.test.ts checks.
    .sort();
  // The log, deleting, and the Health writer. Anything new here needs a look.
  expect(readers).toEqual(['src/components/train/SessionSheet.tsx', 'src/context/AppContext.tsx', 'src/context/useHealth.ts', 'src/services/health.ts']);
});
