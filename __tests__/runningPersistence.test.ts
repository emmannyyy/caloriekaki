import { describe, expect, test, jest } from '@jest/globals';
import { executeFinishRun } from '../src/features/running/engine/finishRunFlow';
import {
  createRunState,
  ingestGpsBatch,
  reconcilePendingSamples,
  tickClock,
} from '../src/features/running/engine/runTracker';
import {
  appendBackgroundSamples,
  createDraftWriteScheduler,
  loadActiveRunDraft,
  saveActiveRunDraft,
  setBackgroundThrottleHooksForTests,
  setDraftFsForTests,
  type ActiveRunDraft,
} from '../src/features/running/storage/activeRunStore';
import {
  listRunRecordings,
  saveRunRecording,
  setRecordingsFsForTests,
  type RunningFileSystem,
} from '../src/features/running/storage/runRecordings';
import type { LatLng, RawGpsPoint, RecordedRun } from '../src/features/running/types';
import type { WorkoutSession } from '../src/types';

const BASE: LatLng = { lat: 1.2834, lng: 103.8607 };
const M_PER_DEG_LAT = 111_132.92;
const M_PER_DEG_LNG = 111_412.84 * Math.cos((BASE.lat * Math.PI) / 180);

function offsetMeters(eastM: number, northM: number): LatLng {
  return {
    lat: BASE.lat + northM / M_PER_DEG_LAT,
    lng: BASE.lng + eastM / M_PER_DEG_LNG,
  };
}

function createMemoryFs(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial));
  const moves: Array<{ from: string; to: string }> = [];
  const fs: RunningFileSystem = {
    documentDirectory: 'file:///docs/',
    async getInfoAsync(uri) {
      return { exists: files.has(uri) };
    },
    async readAsStringAsync(uri) {
      const value = files.get(uri);
      if (value === undefined) throw new Error(`ENOENT: ${uri}`);
      return value;
    },
    async writeAsStringAsync(uri, contents) {
      files.set(uri, contents);
    },
    async moveAsync({ from, to }) {
      const value = files.get(from);
      if (value === undefined) throw new Error(`ENOENT: ${from}`);
      files.set(to, value);
      files.delete(from);
      moves.push({ from, to });
    },
    async deleteAsync(uri) {
      files.delete(uri);
    },
  };
  return { fs, files, moves };
}

describe('running storage corruption safety (E.1)', () => {
  test('missing recordings file returns empty without moving anything', async () => {
    const { fs, moves } = createMemoryFs();
    setRecordingsFsForTests(fs);
    const list = await listRunRecordings();
    expect(list).toEqual([]);
    expect(moves).toHaveLength(0);
    setRecordingsFsForTests(null);
  });

  test('corrupt recordings file is moved aside before writing a new run', async () => {
    const uri = 'file:///docs/running-recordings.json';
    const corruptPayload = '{not-valid-json';
    const { fs, files, moves } = createMemoryFs({ [uri]: corruptPayload });
    setRecordingsFsForTests(fs);

    const rec: RecordedRun = {
      id: 'rec_1',
      sessionId: 'wo_run_1',
      dateKey: '2026-12-22',
      startedAt: '2026-12-22T00:00:00.000Z',
      endedAt: '2026-12-22T00:20:00.000Z',
      distanceKm: 3.0,
      movingSec: 1000,
      elapsedSec: 1020,
      avgPaceSecPerKm: 333,
      elevationGainM: 0,
      encodedPath: '',
      splits: [],
    };
    await saveRunRecording(rec);

    expect(moves).toHaveLength(1);
    expect(moves[0].from).toBe(uri);
    expect(moves[0].to).toContain('.corrupt-');
    expect(files.get(moves[0].to)).toBe(corruptPayload);
    expect(JSON.parse(files.get(uri) || '[]')).toHaveLength(1);
    setRecordingsFsForTests(null);
  });

  test('corrupt active draft is moved aside before writing a new draft', async () => {
    const uri = 'file:///docs/running-active-draft.json';
    const corruptPayload = '{"state": broken';
    const { fs, files, moves } = createMemoryFs({ [uri]: corruptPayload });
    setDraftFsForTests(fs);

    const loaded = await loadActiveRunDraft();
    expect(loaded).toBeNull();
    expect(moves).toHaveLength(1);
    expect(files.get(moves[0].to)).toBe(corruptPayload);

    const freshDraft: ActiveRunDraft = {
      state: createRunState({ id: 'draft_fresh', startedAtMs: 1_700_000_000_000 }),
      pendingSamples: [],
      savedAtMs: 1_700_000_000_000,
    };
    await saveActiveRunDraft(freshDraft);
    expect(JSON.parse(files.get(uri) || '{}').state.id).toBe('draft_fresh');
    setDraftFsForTests(null);
  });
});

describe('clock-driven auto-pause with distanceInterval (E.2)', () => {
  test('auto-pauses from clock alone when zero GPS samples arrive while standing still', () => {
    const t0 = 1_700_000_000_000;
    let state = createRunState({ id: 'clk_ap', startedAtMs: t0, autoPauseEnabled: true });

    // Run 100 m in 30 s.
    const samples: RawGpsPoint[] = [];
    for (let i = 0; i <= 10; i += 1) {
      samples.push({
        ...offsetMeters(i * 10, 0),
        timestampMs: t0 + i * 3000,
        accuracyM: 5,
        speedMps: 3.3,
      });
    }
    state = ingestGpsBatch(state, samples);
    const movingAtStop = state.movingMs;

    // Stand still for 30 s with ZERO GPS fixes (simulating distanceInterval: 5).
    for (let s = 1; s <= 30; s += 1) {
      state = tickClock(state, t0 + 30_000 + s * 1000);
    }
    expect(state.autoPaused).toBe(true);
    expect(state.movingMs).toBeLessThanOrEqual(movingAtStop + 1000);
    expect(state.elapsedMs).toBeGreaterThanOrEqual(60_000);

    // Start running again: new fixes cleanly clear auto-pause and add distance.
    state = ingestGpsBatch(state, [
      { ...offsetMeters(118, 0), timestampMs: t0 + 64_000, accuracyM: 5, speedMps: 3.5 },
      { ...offsetMeters(130, 0), timestampMs: t0 + 67_000, accuracyM: 5, speedMps: 3.5 },
    ]);
    expect(state.autoPaused).toBe(false);
    expect(state.distanceM).toBeGreaterThan(120);
  });

  test('locked-screen silent gap auto-pauses before accepting resuming sample', () => {
    const t0 = 1_700_000_000_000;
    let state = createRunState({ id: 'gap_ap', startedAtMs: t0, autoPauseEnabled: true });
    state = ingestGpsBatch(state, [
      { ...offsetMeters(0, 0), timestampMs: t0, accuracyM: 5, speedMps: 3.3 },
      { ...offsetMeters(20, 0), timestampMs: t0 + 6_000, accuracyM: 5, speedMps: 3.3 },
    ]);
    // 45 s silent gap (no timer ticks and no GPS fixes), then resume 25 m ahead.
    state = ingestGpsBatch(state, [
      { ...offsetMeters(45, 0), timestampMs: t0 + 51_000, accuracyM: 5, speedMps: 3.5 },
    ]);
    expect(state.elapsedMs).toBe(51_000);
    // Moving time must NOT include the 45 s stop — only ~6 s run + up to 5 s resume step.
    expect(state.movingMs).toBeLessThanOrEqual(12_000);
    expect(state.autoPaused).toBe(false);
  });
});

describe('throttled draft writer (E.3)', () => {
  test('60 samples over 30 s produce ~6 writes and flush writes immediately', async () => {
    jest.useFakeTimers();
    let now = 1_700_000_000_000;
    const saved: number[] = [];
    const scheduler = createDraftWriteScheduler({
      intervalMs: 5_000,
      nowFn: () => now,
      saveFn: async (d) => {
        saved.push(d.savedAtMs);
      },
    });

    const baseState = createRunState({ id: 'thr', startedAtMs: now });
    for (let i = 0; i < 60; i += 1) {
      now = 1_700_000_000_000 + i * 500;
      scheduler.schedule({ state: baseState, pendingSamples: [], savedAtMs: now });
      await jest.advanceTimersByTimeAsync(500);
    }

    expect(saved.length).toBeLessThanOrEqual(7);
    expect(saved.length).toBeGreaterThanOrEqual(5);

    const beforeFlush = saved.length;
    now += 200;
    await scheduler.flush({ state: baseState, pendingSamples: [], savedAtMs: now });
    expect(saved.length).toBe(beforeFlush + 1);
    expect(saved[saved.length - 1]).toBe(now);

    scheduler.cancel();
    jest.useRealTimers();
  });

  test('appendBackgroundSamples throttles in foreground and writes every time in background', async () => {
    const t0 = 1_700_000_000_000;
    const baseDraft: ActiveRunDraft = {
      state: createRunState({ id: 'bg_thr', startedAtMs: t0 }),
      pendingSamples: [],
      savedAtMs: t0,
    };

    // Foreground: 20 callbacks at 1 s intervals should coalesce to <= 5 writes.
    jest.useFakeTimers();
    try {
      let now = t0;
      let writeCount = 0;
      const { fs } = createMemoryFs();
      const origWrite = fs.writeAsStringAsync;
      fs.writeAsStringAsync = async (uri, contents) => {
        writeCount += 1;
        await origWrite(uri, contents);
      };
      setDraftFsForTests(fs);
      setBackgroundThrottleHooksForTests({ getAppState: () => 'active', nowFn: () => now });
      await saveActiveRunDraft(baseDraft);
      writeCount = 0;

      for (let i = 1; i <= 20; i += 1) {
        now = t0 + i * 1000;
        await appendBackgroundSamples([
          { ...offsetMeters(i * 3, 0), timestampMs: now, accuracyM: 5, speedMps: 3 },
        ]);
        await jest.advanceTimersByTimeAsync(1000);
      }
      // Let trailing throttle timer flush the final buffered samples.
      now = t0 + 25_000;
      await jest.advanceTimersByTimeAsync(5000);

      expect(writeCount).toBeLessThanOrEqual(6);
      expect(writeCount).toBeGreaterThanOrEqual(3);
      const afterFg = await loadActiveRunDraft();
      expect(afterFg?.pendingSamples).toHaveLength(20);
    } finally {
      setBackgroundThrottleHooksForTests(null);
      setDraftFsForTests(null);
      jest.useRealTimers();
    }

    // Background: 5 callbacks write immediately every single time.
    try {
      let now = t0;
      let writeCount = 0;
      const { fs } = createMemoryFs();
      const origWrite = fs.writeAsStringAsync;
      fs.writeAsStringAsync = async (uri, contents) => {
        writeCount += 1;
        await origWrite(uri, contents);
      };
      setDraftFsForTests(fs);
      setBackgroundThrottleHooksForTests({ getAppState: () => 'background', nowFn: () => now });
      await saveActiveRunDraft(baseDraft);
      writeCount = 0;

      for (let i = 1; i <= 5; i += 1) {
        now = t0 + i * 1000;
        await appendBackgroundSamples([
          { ...offsetMeters(i * 3, 0), timestampMs: now, accuracyM: 5, speedMps: 3 },
        ]);
      }

      expect(writeCount).toBe(5);
      const afterBg = await loadActiveRunDraft();
      expect(afterBg?.pendingSamples).toHaveLength(5);
    } finally {
      setBackgroundThrottleHooksForTests(null);
      setDraftFsForTests(null);
    }
  });
});

describe('deduplicated recovery from pendingSamples + live listener (E.4)', () => {
  test('replaying the same samples through pendingSamples never double-counts', () => {
    const t0 = 1_700_000_000_000;
    const samples: RawGpsPoint[] = [];
    for (let i = 0; i <= 25; i += 1) {
      samples.push({
        ...offsetMeters(i * 10, 0),
        timestampMs: t0 + i * 3000,
        accuracyM: 5,
        speedMps: 3.33,
      });
    }

    const single = ingestGpsBatch(createRunState({ id: 'single', startedAtMs: t0 }), samples);

    // Simulate background task writing every batch to pendingSamples AND live listener processing the first 20 + all 26.
    let dual = createRunState({ id: 'dual', startedAtMs: t0 });
    dual = ingestGpsBatch(dual, samples.slice(0, 20));
    dual = reconcilePendingSamples(dual, samples);

    expect(dual.distanceM).toBeCloseTo(single.distanceM, 6);
    expect(dual.movingMs).toBe(single.movingMs);
    expect(dual.elapsedMs).toBe(single.elapsedMs);
    expect(dual.points).toHaveLength(single.points.length);
    expect(dual.splitMarks).toEqual(single.splitMarks);
  });
});

describe('safe finish save order and idempotent retry (E.5)', () => {
  test('keeps run paused and draft intact when saveWorkout throws, then retries with same sessionId', async () => {
    const t0 = 1_700_000_000_000;
    const samples: RawGpsPoint[] = [];
    for (let i = 0; i <= 20; i += 1) {
      samples.push({
        ...offsetMeters(i * 10, 0),
        timestampMs: t0 + i * 3000,
        accuracyM: 5,
        speedMps: 3.33,
      });
    }
    const state = ingestGpsBatch(createRunState({ id: 'fin1', startedAtMs: t0 }), samples);

    const callOrder: string[] = [];
    const savedWorkouts: WorkoutSession[] = [];
    const savedRecordings: RecordedRun[] = [];
    let draftCleared = false;
    let shouldFail = true;

    const deps = {
      state,
      userWeightKg: 70,
      endedAtMs: t0 + 62_000,
      stopLocation: async () => {
        callOrder.push('stop');
      },
      flushDraft: async () => {
        callOrder.push('flushDraft');
      },
      saveWorkout: async (session: WorkoutSession) => {
        callOrder.push('saveWorkout');
        if (shouldFail) throw new Error('Network/storage write failed');
        savedWorkouts.push(session);
      },
      saveRecording: async (recording: RecordedRun) => {
        callOrder.push('saveRecording');
        savedRecordings.push(recording);
      },
      clearDraft: async () => {
        callOrder.push('clearDraft');
        draftCleared = true;
      },
    };

    await expect(executeFinishRun(deps)).rejects.toThrow('Network/storage write failed');
    expect(draftCleared).toBe(false);
    expect(savedRecordings).toHaveLength(0);
    expect(savedWorkouts).toHaveLength(0);

    // Retry using the same run state and endedAtMs.
    shouldFail = false;
    callOrder.length = 0;
    const out = await executeFinishRun({ ...deps, state: { ...state, manualPaused: true } });
    expect(callOrder).toEqual(['stop', 'flushDraft', 'saveWorkout', 'saveRecording', 'clearDraft']);
    expect(draftCleared).toBe(true);
    expect(savedWorkouts).toHaveLength(1);
    expect(savedRecordings).toHaveLength(1);
    expect(out.result.session.id).toBe('wo_run_fin1');
    expect(out.result.recording.sessionId).toBe('wo_run_fin1');
    expect(out.result.recording.id).toBe('rec_fin1');
  });
});

test('a run that crosses midnight is saved on the day it began', async () => {
  const startedAtMs = Date.parse('2026-12-24T23:50:00+08:00');
  const { result } = await executeFinishRun({
    state: createRunState({ id: 'late', startedAtMs }),
    userWeightKg: 70,
    endedAtMs: startedAtMs + 30 * 60_000,
    stopLocation: async () => {},
    flushDraft: async () => {},
    saveWorkout: async () => {},
    saveRecording: async () => {},
    clearDraft: async () => {},
  });
  expect(result.session.dateKey).toBe('2026-12-24');
  expect(result.recording.dateKey).toBe('2026-12-24');
});
