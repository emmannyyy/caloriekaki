import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useApp } from '../../../context/AppContext';
import { readRunBody } from '../../../services/healthRun';
import { shouldCheckBody } from '../engine/heart';
import { updateRunRecording } from '../storage/runRecordings';
import type { RecordedRun } from '../types';

/** Looks again while the summary is open, since a watch takes a little while to hand its data over. */
const LOOK_AGAIN_MS = [30_000, 90_000, 240_000];
const JUST_RAN_MS = 2 * 3_600_000;

/**
 * A run with whatever Apple Health has for it added. Results are saved with
 * the run, so a finished answer is never read twice.
 */
export function useRunBody(recording: RecordedRun | null, onUpdated?: () => void): RecordedRun | null {
  const { biometrics, health } = useApp();
  const [latest, setLatest] = useState<RecordedRun | null>(recording);
  const age = biometrics?.age ?? null;
  const sessionId = recording?.sessionId;
  const run = latest && latest.sessionId === sessionId ? latest : recording;
  const now = useRef({ run, age, onUpdated, sync: health.sync });
  now.current = { run, age, onUpdated, sync: health.sync };

  useEffect(() => {
    if (!sessionId || !health.connected) return;
    let open = true;
    let busy = false;
    const look = async (again: boolean) => {
      const current = now.current.run;
      if (!open || busy || !current || !shouldCheckBody(current, Date.now())) return;
      busy = true;
      try {
        // Brings in the watch's own copy of this run, for its calories.
        if (again) await now.current.sync();
        const found = await readRunBody(current, now.current.age);
        await updateRunRecording(current.sessionId, found);
        if (open) {
          setLatest({ ...current, ...found });
          now.current.onUpdated?.();
        }
      } catch {
        // Health is locked or busy. Opening the run again tries again.
      } finally {
        busy = false;
      }
    };
    void look(false);
    const justRan = Date.now() - Date.parse(now.current.run?.endedAt ?? '') < JUST_RAN_MS;
    const timers = justRan ? LOOK_AGAIN_MS.map((ms) => setTimeout(() => void look(true), ms)) : [];
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void look(false);
    });
    return () => {
      open = false;
      timers.forEach(clearTimeout);
      sub.remove();
    };
  }, [sessionId, health.connected]);

  return run;
}
