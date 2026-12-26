/** Small Train and sharing settings and the unfinished workout, kept in one file on the phone. */
import type { DayCardNumbers, DayCardShape, DayCardTemplate, DayCardTheme } from './dayCard';
import type { HealthDay } from './health';
import { secureUuid } from './secureRandom';

export interface GymDraftSet {
  weight: string;
  reps: string;
  seconds: string;
  done: boolean;
}

export interface GymDraft {
  title: string;
  startedAt: number | null;
  manualMin: number | null;
  exercises: Array<{ id: string; sets: GymDraftSet[] }>;
}

/** How the shared picture of a day looked last time. */
export interface DayCardChoices {
  /** Missing for anyone who chose before there were templates. */
  template?: DayCardTemplate;
  shape: DayCardShape;
  numbers: DayCardNumbers;
  theme: DayCardTheme;
  showTotal: boolean;
}

export interface TrainStore {
  weeklyGoal: number;
  /** Rest between sets in seconds; 0 turns the timer off. */
  restSec: number;
  draft: GymDraft | null;
  /** Random, made on this phone. Moves the hidden spot on shared run pictures. */
  shareSecret?: string;
  dayCard?: DayCardChoices;
  health: {
    connected: boolean;
    lastSync: number | null;
    /** Imported workouts deleted here, so they stay deleted. */
    ignored: string[];
    /** In memory only. */
    day: HealthDay | null;
    /** The day meals and typed weights started going to Apple Health. Null when that's off. */
    foodSince: string | null;
  };
}

export const DEFAULT_TRAIN_STORE: TrainStore = {
  weeklyGoal: 4,
  restSec: 90,
  draft: null,
  health: { connected: false, lastSync: null, ignored: [], day: null, foodSince: null },
};

const FILE = 'train.json';
let cache: TrainStore | null = null;
let writing: Promise<void> = Promise.resolve();

export async function loadTrainStore(): Promise<TrainStore> {
  if (cache) return cache;
  let saved: Partial<TrainStore> = {};
  try {
    const fs = await import('expo-file-system/legacy');
    saved = JSON.parse(await fs.readAsStringAsync(`${fs.documentDirectory}${FILE}`)) as Partial<TrainStore>;
  } catch {
    // First run, or nothing readable.
  }
  cache ??= {
    ...DEFAULT_TRAIN_STORE,
    ...saved,
    health: { ...DEFAULT_TRAIN_STORE.health, ...saved.health },
  };
  return cache;
}

export async function updateTrainStore(change: (store: TrainStore) => Partial<TrainStore>): Promise<TrainStore> {
  const current = await loadTrainStore();
  const next = { ...(cache ?? current), ...change(cache ?? current) };
  cache = next;
  // One write at a time, so an older snapshot can never land last.
  writing = writing.then(async () => {
    try {
      const fs = await import('expo-file-system/legacy');
      // This file is backed up, and today's numbers came from Apple Health. They're read again within a second of opening.
      const store = cache ?? DEFAULT_TRAIN_STORE;
      await fs.writeAsStringAsync(`${fs.documentDirectory}${FILE}`, JSON.stringify({ ...store, health: { ...store.health, day: null } }));
    } catch {
      // Kept in memory for this session.
    }
  });
  await writing;
  return next;
}

/** The same for every run, so many shared pictures can't be averaged to find a front door. */
export async function shareSecret(): Promise<string> {
  const current = await loadTrainStore();
  if (current.shareSecret) return current.shareSecret;
  const secret = `${secureUuid()}-${secureUuid()}`;
  const store = await updateTrainStore((s) => ({ shareSecret: s.shareSecret ?? secret }));
  return store.shareSecret!;
}

export async function clearTrainStore(): Promise<void> {
  await updateTrainStore(() => ({ ...DEFAULT_TRAIN_STORE, shareSecret: undefined, dayCard: undefined }));
}
