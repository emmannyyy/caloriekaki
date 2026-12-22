import { Platform } from 'react-native';
import { appendBackgroundSamples } from '../storage/activeRunStore';
import type { RawGpsPoint } from '../types';

export const RUN_TRACKING_TASK = 'caloriekaki-live-run-location';

type SampleListener = (samples: RawGpsPoint[]) => void;

const listeners = new Set<SampleListener>();

export function subscribeLiveSamples(listener: SampleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitLiveSamples(samples: RawGpsPoint[]): void {
  if (samples.length === 0) return;
  for (const listener of listeners) {
    listener(samples);
  }
}

interface RawTaskLocation {
  coords?: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    altitude?: number | null;
    altitudeAccuracy?: number | null;
    speed?: number | null;
  };
  timestamp: number;
}

export function toRawGpsPoints(locations: readonly RawTaskLocation[]): RawGpsPoint[] {
  const out: RawGpsPoint[] = [];
  for (const loc of locations) {
    if (!loc?.coords) continue;
    out.push({
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
      timestampMs: loc.timestamp,
      accuracyM: loc.coords.accuracy,
      altitudeM: loc.coords.altitude,
      verticalAccuracyM: loc.coords.altitudeAccuracy,
      speedMps: loc.coords.speed,
    });
  }
  return out;
}

// Guard module-scope task registration so Jest/Node and web never crash.
if (Platform.OS === 'ios' || Platform.OS === 'android') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager');
    if (
      TaskManager &&
      typeof TaskManager.defineTask === 'function' &&
      !TaskManager.isTaskDefined(RUN_TRACKING_TASK)
    ) {
      TaskManager.defineTask(RUN_TRACKING_TASK, async ({ data, error }) => {
        if (error || !data) return;
        const payload = data as { locations?: RawTaskLocation[] };
        if (!Array.isArray(payload.locations) || payload.locations.length === 0) return;
        const points = toRawGpsPoints(payload.locations);
        if (points.length === 0) return;
        await appendBackgroundSamples(points);
        emitLiveSamples(points);
      });
    }
  } catch {
    // Native task manager unavailable in this runtime (e.g. Expo Go or unit tests).
  }
}
