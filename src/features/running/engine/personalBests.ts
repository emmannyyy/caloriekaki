import type { WorkoutSession } from '../../../types';
import type { AcceptedGpsPoint, RecordedRun, RunBests } from '../types';

export type BestKind = 'k1' | 'k3' | 'k5' | 'longest';

export const BEST_NAMES: Record<BestKind, string> = {
  k1: 'Fastest 1 km',
  k3: 'Fastest 3 km',
  k5: 'Fastest 5 km',
  longest: 'Longest run',
};

const TIMED: ReadonlyArray<{ kind: Exclude<BestKind, 'longest'>; km: number }> = [
  { kind: 'k1', km: 1 },
  { kind: 'k3', km: 3 },
  { kind: 'k5', km: 5 },
];
/** Quicker than 2:40 a kilometre, only a handful of elite runners. For everyone else it's a bike, a bus or a GPS fault. */
const IMPOSSIBLE_SEC_PER_KM = 160;
/** Old runs only kept moving time, so they count only when they barely stopped. */
const OLD_RUN_MAX_STOPPED_SEC = 60;
const LONGER_BY_KM = 0.05;

/** Quickest stretch of `distanceM` anywhere in a run, by the clock on the wall: stops count. */
export function fastestStretchSec(points: readonly AcceptedGpsPoint[], distanceM: number): number | null {
  let best = Infinity;
  let from = 0;
  for (const end of points) {
    const startAt = end.cumulativeDistanceM - distanceM;
    if (startAt < 0) continue;
    while (points[from + 1].cumulativeDistanceM <= startAt) from += 1;
    const a = points[from];
    const b = points[from + 1];
    const share = (startAt - a.cumulativeDistanceM) / (b.cumulativeDistanceM - a.cumulativeDistanceM);
    const startMs = a.timestampMs + share * (b.timestampMs - a.timestampMs);
    best = Math.min(best, (end.timestampMs - startMs) / 1000);
  }
  const sec = Math.round(best);
  return Number.isFinite(best) && sec / (distanceM / 1000) >= IMPOSSIBLE_SEC_PER_KM ? sec : null;
}

export function bestsFromPoints(points: readonly AcceptedGpsPoint[]): RunBests {
  const bests: RunBests = {};
  for (const { kind, km } of TIMED) {
    const sec = fastestStretchSec(points, km * 1000);
    if (sec !== null) bests[kind] = sec;
  }
  return bests;
}

/** Runs saved before bests were kept still have whole-kilometre splits. */
export function bestsOf(run: RecordedRun): RunBests {
  if (run.bests) {
    // Saved when the limit was looser.
    return Object.fromEntries(TIMED.flatMap(({ kind, km }) => (run.bests![kind] !== undefined && run.bests![kind]! / km >= IMPOSSIBLE_SEC_PER_KM ? [[kind, run.bests![kind]]] : [])));
  }
  if (run.elapsedSec - run.movingSec > OLD_RUN_MAX_STOPPED_SEC) return {};
  const whole = run.splits.filter((s) => !s.partial).map((s) => s.durationSec);
  const bests: RunBests = {};
  for (const { kind, km } of TIMED) {
    for (let i = 0; i + km <= whole.length; i += 1) {
      const sec = whole.slice(i, i + km).reduce((sum, s) => sum + s, 0);
      if (sec / km >= IMPOSSIBLE_SEC_PER_KM && sec < (bests[kind] ?? Infinity)) bests[kind] = sec;
    }
  }
  return bests;
}

export interface BestResult {
  kind: BestKind;
  /** Seconds, or kilometres for the longest run. */
  value: number;
  previous: number;
}

export interface RunVerdict {
  /** No earlier run to compare with. */
  firstRun: boolean;
  /** Beat an earlier run. */
  records: BestResult[];
  /** First time this distance was covered, with nothing to beat. */
  firsts: BestKind[];
}

/** How a run compares with the ones before it, so an old run keeps the verdict it earned that day. */
export function judgeRun(
  run: RecordedRun,
  recordings: readonly RecordedRun[],
  sessions: readonly WorkoutSession[] = [],
): RunVerdict {
  const earlier = recordings.filter((r) => r.sessionId !== run.sessionId && r.startedAt < run.startedAt);
  const mine = bestsOf(run);
  const before = bestTimes(earlier);
  // A run from a watch or typed in has no stretches to compare, but it does have a length.
  const longestBefore = Math.max(
    0,
    ...earlier.map((r) => r.distanceKm),
    ...sessions
      .filter((s) => s.runMetrics && s.id !== run.sessionId && s.loggedAt < run.startedAt)
      .map((s) => s.runMetrics!.distanceKm),
  );
  const verdict: RunVerdict = { firstRun: earlier.length === 0 && longestBefore === 0, records: [], firsts: [] };
  if (verdict.firstRun) return verdict;
  for (const { kind } of TIMED) {
    const value = mine[kind];
    if (value === undefined) continue;
    const previous = before[kind];
    if (previous === undefined) verdict.firsts.push(kind);
    else if (value < previous) verdict.records.push({ kind, value, previous });
  }
  if (longestBefore > 0 && run.distanceKm >= longestBefore + LONGER_BY_KM) {
    verdict.records.push({ kind: 'longest', value: run.distanceKm, previous: longestBefore });
  }
  return verdict;
}

/** Best time over each distance across these runs. */
export function bestTimes(recordings: readonly RecordedRun[]): RunBests {
  const out: RunBests = {};
  for (const run of recordings) {
    const bests = bestsOf(run);
    for (const { kind } of TIMED) {
      const sec = bests[kind];
      if (sec !== undefined && sec < (out[kind] ?? Infinity)) out[kind] = sec;
    }
  }
  return out;
}
