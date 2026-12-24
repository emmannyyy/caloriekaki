/** Three made-up runs on open ocean, so no real street is ever in a screenshot. */
import { addDaysToDateKey, getSgtDateKey } from '../../../db/repository';
import type { WorkoutSession } from '../../../types';
import { encodePolyline } from '../../running/engine/polyline';
import type { LatLng, RecordedRun, RunBody } from '../../running/types';

const LAT = 0.6;
const LNG = -29.5;
const METRE = 1 / 111_320;

/** A wobbly loop of about 3.2 km, ending where it began. */
function loop(): LatLng[] {
  return Array.from({ length: 121 }, (_, i) => {
    const turn = (i / 120) * Math.PI * 2;
    const r = 470 + 95 * Math.sin(turn * 3) + 55 * Math.cos(turn * 5);
    return { lat: LAT + r * Math.sin(turn) * METRE * 0.8, lng: LNG + r * Math.cos(turn) * METRE * 1.15 };
  });
}

function outAndOn(): LatLng[] {
  return Array.from({ length: 100 }, (_, i) => ({ lat: LAT + Math.sin(i / 11) * 210 * METRE + i * 9 * METRE, lng: LNG + i * 42 * METRE }));
}

function recording(id: string, ago: number, path: LatLng[], km: number, pace: number, body: Omit<RunBody, 'checkedAtMs'> | undefined): { run: RecordedRun; session: WorkoutSession } {
  const day = addDaysToDateKey(getSgtDateKey(), -ago);
  const start = Date.parse(`${day}T07:05:00+08:00`);
  const sec = Math.round(km * pace);
  const splits = Array.from({ length: Math.ceil(km) }, (_, i) => {
    const metres = Math.min(1, km - i) * 1000;
    const paceSecPerKm = Math.round(pace + [9, -4, -11, 6, 2][i % 5]);
    const startedAtMs = start + i * pace * 1000;
    const durationSec = Math.round((paceSecPerKm * metres) / 1000);
    return { km: i + 1, distanceM: metres, durationSec, paceSecPerKm, startedAtMs, endedAtMs: startedAtMs + durationSec * 1000, ...(metres < 990 ? { partial: true } : {}) };
  });
  const run: RecordedRun = {
    id, sessionId: id, dateKey: day, startedAt: new Date(start).toISOString(), endedAt: new Date(start + sec * 1000).toISOString(),
    distanceKm: km, movingSec: sec, elapsedSec: sec, avgPaceSecPerKm: pace, elevationGainM: 14, climbBasis: 'phone',
    encodedPath: encodePolyline(path), splits, pauses: [], bests: { k1: pace - 11, ...(km >= 3 ? { k3: pace * 3 - 6 } : {}) },
    body: { checkedAtMs: Date.now(), ...body },
  };
  const session = {
    id, loggedAt: run.endedAt, dateKey: day, category: 'running', title: `${km.toFixed(2)} km run`, durationMin: Math.round(sec / 60), caloriesBurned: Math.round(km * 71),
    xpEarned: 50, exercises: [], runMetrics: { distanceKm: km, durationSec: sec, paceSecPerKm: pace, runType: 'easy' },
  } as WorkoutSession;
  return { run, session };
}

export function sampleRuns(): Array<{ run: RecordedRun; session: WorkoutSession }> {
  const bpm = Array.from({ length: 63 }, (_, i) => Math.round(118 + 48 * (1 - Math.exp(-i / 9)) + Math.sin(i / 4) * 4 + (i > 50 ? 7 : 0)));
  return [
    recording('sample-run-dense', 0, loop(), 3.15, 297, {
      cadenceSpm: 164,
      heart: { highest: 178, detail: { avg: Math.round(bpm.reduce((a, b) => a + b, 0) / bpm.length), bucketSec: 15, bpm, coverage: 1, max: { bpm: 189, basis: 'workouts' } } },
    }),
    recording('sample-run-sparse', 2, outAndOn(), 5.24, 331, { heart: { highest: 171 } }),
    recording('sample-run-bare', 5, loop(), 3.1, 324, undefined),
  ];
}
