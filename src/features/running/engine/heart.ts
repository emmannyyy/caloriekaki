/** Heart rate during one run: buckets, zones and the maximum the zones are based on. Pure. */
import type { HeartDetail, RecordedRun, RunHeart, RunKmSplit, RunPause } from '../types';

export interface HeartSample {
  startMs: number;
  endMs: number;
  bpm: number;
}

/** Readings further apart than this leave a gap in the line instead of a guess. */
const MAX_GAP_SEC = 60;
/** One reading spread over longer than this says nothing about any moment in it. */
const MAX_READING_MS = 60_000;
/** Below this share of the run, an average or zones would be guesswork. */
const MIN_COVERAGE = 0.7;
/** One lone reading could be from any moment, so it isn't called the highest. */
const MIN_READINGS = 2;

export const bucketSizeSec = (durationSec: number): number => (durationSec <= 2700 ? 15 : durationSec <= 5400 ? 30 : 60);

const isPaused = (atMs: number, pauses: readonly RunPause[]) => pauses.some((p) => atMs >= p.startMs && atMs < p.endMs);

/** Average per bucket. Short gaps are bridged, long ones stay empty. */
export function bucketHeart(
  samples: readonly HeartSample[],
  startMs: number,
  endMs: number,
  bucketSec = bucketSizeSec((endMs - startMs) / 1000),
): Array<number | null> {
  const size = bucketSec * 1000;
  const count = Math.max(1, Math.ceil((endMs - startMs) / size));
  const sums = new Array<number>(count).fill(0);
  const seen = new Array<number>(count).fill(0);
  for (const { startMs: from, endMs: to, bpm } of samples) {
    if (!(bpm >= 30 && bpm <= 230) || to < startMs || from >= endMs) continue;
    const first = Math.max(0, Math.floor((from - startMs) / size));
    const last = Math.min(count - 1, Math.floor((Math.max(from, to - 1) - startMs) / size));
    for (let i = first; i <= last; i += 1) {
      sums[i] += bpm;
      seen[i] += 1;
    }
  }
  const out = sums.map((sum, i) => (seen[i] > 0 ? sum / seen[i] : null));
  let previous = -1;
  for (let i = 0; i < count; i += 1) {
    if (seen[i] === 0) continue;
    if (previous >= 0 && i - previous > 1 && (i - previous) * bucketSec <= Math.max(MAX_GAP_SEC, bucketSec * 2)) {
      for (let gap = previous + 1; gap < i; gap += 1) {
        const share = (gap - previous) / (i - previous);
        out[gap] = out[previous]! + (out[i]! - out[previous]!) * share;
      }
    }
    previous = i;
  }
  return out.map((bpm) => (bpm === null ? null : Math.round(bpm)));
}

/** Highest rate held across two buckets in a row, so one stray reading never counts. */
export function sustainedPeak(bpm: ReadonlyArray<number | null>): number | null {
  let best: number | null = null;
  for (let i = 1; i < bpm.length; i += 1) {
    const a = bpm[i - 1];
    const b = bpm[i];
    if (a !== null && b !== null) best = Math.max(best ?? 0, Math.min(a, b));
  }
  return best;
}

/** Tanaka, Monahan & Seals (2001), J Am Coll Cardiol 37(1):153-156. */
export const ageMaxHr = (age: number): number => Math.round(208 - 0.7 * age);

/**
 * The person's own highest rate when they have really pushed; otherwise the age estimate.
 * Peaks far below the estimate mean they have only trained easy, and peaks far
 * above it are the sensor counting footsteps, so neither is used.
 */
export function chooseMaxHr(
  peaks: readonly number[],
  age: number | null,
): { bpm: number; basis: 'workouts' | 'age' } | null {
  const estimate = age && age > 0 ? ageMaxHr(age) : null;
  const lowest = estimate ? estimate * 0.9 : 160;
  const highest = Math.min(220, estimate ? estimate + 20 : 220);
  const own = peaks.filter((p) => p >= lowest && p <= highest);
  if (own.length > 0) return { bpm: Math.round(Math.max(...own)), basis: 'workouts' };
  return estimate ? { bpm: estimate, basis: 'age' } : null;
}

/**
 * What can honestly be said about a run's heart rate: everything when it was
 * measured throughout, only the highest when a few readings came through.
 */
export function summariseHeart(
  samples: readonly HeartSample[],
  startMs: number,
  endMs: number,
  pauses: readonly RunPause[],
): RunHeart | null {
  const inside = samples.filter((s) => s.endMs >= startMs && s.startMs < endMs && s.bpm >= 30 && s.bpm <= 230);
  if (inside.length < MIN_READINGS) return null;
  const highest = Math.round(Math.max(...inside.map((s) => s.bpm)));
  const bucketSec = bucketSizeSec((endMs - startMs) / 1000);
  const brief = inside.filter((s) => s.endMs - s.startMs <= MAX_READING_MS);
  const bpm = bucketHeart(brief, startMs, endMs, bucketSec);
  const running = bpm.filter((_, i) => !isPaused(startMs + (i + 0.5) * bucketSec * 1000, pauses));
  const measured = running.filter((b): b is number => b !== null);
  const coverage = running.length > 0 ? measured.length / running.length : 0;
  // Readings at least every minute or so, not two points with a line drawn between them.
  const enough = brief.length >= Math.max(4, (0.7 * (endMs - startMs)) / 120_000);
  if (!enough || coverage < MIN_COVERAGE) return { highest };
  return {
    highest,
    detail: {
      avg: Math.round(measured.reduce((sum, b) => sum + b, 0) / measured.length),
      bucketSec,
      bpm,
      coverage: Math.round(coverage * 100) / 100,
    },
  };
}

export const ZONES = [
  { name: 'Very easy', from: 0 },
  { name: 'Easy', from: 0.6 },
  { name: 'Steady', from: 0.7 },
  { name: 'Hard', from: 0.8 },
  { name: 'All out', from: 0.9 },
] as const;

/** Seconds spent in each of the five zones while moving. */
export function zoneSeconds(heart: HeartDetail, startMs: number, pauses: readonly RunPause[]): number[] {
  const out = ZONES.map(() => 0);
  if (!heart.max) return out;
  heart.bpm.forEach((bpm, i) => {
    if (bpm === null || isPaused(startMs + (i + 0.5) * heart.bucketSec * 1000, pauses)) return;
    const share = bpm / heart.max!.bpm;
    let zone = 0;
    while (zone < ZONES.length - 1 && share >= ZONES[zone + 1].from) zone += 1;
    out[zone] += heart.bucketSec;
  });
  return out;
}

/** When each split was run. Older runs only have durations, good enough if they barely stopped. */
function splitWindows(run: RecordedRun): Array<[number, number] | null> {
  let at = Date.parse(run.startedAt);
  const barelyStopped = run.elapsedSec - run.movingSec <= 30;
  return run.splits.map((s: RunKmSplit) => {
    if (s.startedAtMs !== undefined && s.endedAtMs !== undefined) return [s.startedAtMs, s.endedAtMs];
    const from = at;
    at += s.durationSec * 1000;
    return barelyStopped ? [from, at] : null;
  });
}

/** Average heart rate for each split, null where it wasn't measured. */
export function heartPerSplit(run: RecordedRun): Array<number | null> {
  const heart = run.body?.heart?.detail;
  if (!heart) return run.splits.map(() => null);
  const startMs = Date.parse(run.startedAt);
  return splitWindows(run).map((window) => {
    if (!window) return null;
    const inside = heart.bpm.filter((bpm, i): bpm is number => {
      const middle = startMs + (i + 0.5) * heart.bucketSec * 1000;
      return bpm !== null && middle >= window[0] && middle < window[1] && !isPaused(middle, run.pauses ?? []);
    });
    return inside.length > 0 ? Math.round(inside.reduce((sum, b) => sum + b, 0) / inside.length) : null;
  });
}

const HOUR_MS = 3_600_000;
const SETTLED_MS = 14 * 24 * HOUR_MS;

/**
 * A watch can hand over its data hours later, and a Garmin only when its own app
 * is next opened. After two weeks, what we have is final.
 */
export function shouldCheckBody(run: RecordedRun, nowMs: number): boolean {
  const { body } = run;
  if (!body) return true;
  const endedMs = Date.parse(run.endedAt);
  if (body.checkedAtMs >= endedMs + SETTLED_MS) return false;
  const complete = (body.heart?.detail?.coverage ?? 0) >= 0.9 && body.cadenceSpm !== undefined;
  return !(complete && body.checkedAtMs >= endedMs + HOUR_MS);
}
