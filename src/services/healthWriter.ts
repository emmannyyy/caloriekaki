/**
 * Writes meals and typed weights to Apple Health and keeps them in step. Each
 * number has a fixed sync name, so writing it twice, or again after a reinstall,
 * replaces it instead of adding another.
 */
import { Platform } from 'react-native';
import { addDaysToDateKey, getSgtDateKey } from '../db/repository';
import type { MealLog } from '../types';
import type { WeightLogEntry } from './adaptiveTdee';
import {
  FOOD_KEYS,
  FOOD_TYPES,
  mealEntry,
  planFood,
  printOf,
  weightEntry,
  type FoodKey,
  type HealthEntry,
  type WrittenEntry,
} from './healthFood';

const SYNC_ID = 'HKMetadataKeySyncIdentifier';
const SYNC_VERSION = 'HKMetadataKeySyncVersion';
/** How far back a routine check looks. Changes to older meals say so themselves. */
const CHECK_DAYS = 60;
const FILE = 'health-written.json';

/** The few things we need from Apple Health, so the rules can be tested without a phone. */
export interface FoodStore {
  allowed(key: FoodKey): boolean;
  save(key: FoodKey, value: number, at: Date, metadata: Record<string, string | number | boolean>): Promise<void>;
  /** Deletes our own record with this sync name. Without a name, all of ours. */
  remove(key: FoodKey, syncId?: string): Promise<void>;
  /** Weights other apps and scales saved between two times. */
  otherWeights(from: Date, to: Date): Promise<number[]>;
  /** Optional whole-meal upsert used on Android Health Connect (one NutritionRecord per meal). */
  saveMeal?: (entry: HealthEntry, version: number) => Promise<void>;
  /** Optional whole-meal delete used on Android Health Connect. */
  removeMeal?: (entryId: string) => Promise<void>;
}

export interface Ledger {
  written: Record<string, WrittenEntry>;
  /** The earliest day with a change that hasn't reached Health. */
  dirtyFrom: string | null;
}

export interface LedgerStore {
  load(): Promise<Ledger>;
  save(ledger: Ledger): Promise<void>;
}

const load = () => import('@kingstinct/react-native-healthkit');
type HealthKit = Awaited<ReturnType<typeof load>>;

export function healthFoodStore(hk: HealthKit): FoodStore {
  return {
    allowed: (key) => hk.authorizationStatusFor(FOOD_TYPES[key].type) === hk.AuthorizationStatus.sharingAuthorized,
    async save(key, value, at, metadata) {
      const { type, unit } = FOOD_TYPES[key];
      if (!(await hk.saveQuantitySample(type, unit, value, at, at, metadata))) throw new Error('Apple Health did not save this');
    },
    async remove(key, syncId) {
      await hk.deleteObjects(FOOD_TYPES[key].type, { metadata: { withMetadataKey: SYNC_ID, ...(syncId ? { value: syncId } : {}) } });
    },
    async otherWeights(from, to) {
      const ours = hk.currentAppSource().bundleIdentifier;
      const samples = await hk.queryQuantitySamples(FOOD_TYPES.weight.type, { unit: 'kg', limit: 0, filter: { date: { startDate: from, endDate: to } } });
      return samples.filter((sample) => sample.sourceRevision.source.bundleIdentifier !== ours).map((sample) => sample.quantity);
    },
  };
}

const EMPTY: Ledger = { written: {}, dirtyFrom: null };

const fileLedger: LedgerStore = {
  async load() {
    try {
      const fs = await import('expo-file-system/legacy');
      const saved = JSON.parse(await fs.readAsStringAsync(`${fs.documentDirectory}${FILE}`)) as Partial<Ledger>;
      return { written: saved.written ?? {}, dirtyFrom: saved.dirtyFrom ?? null };
    } catch {
      return { ...EMPTY, written: {} };
    }
  },
  async save(ledger) {
    const fs = await import('expo-file-system/legacy');
    await fs.writeAsStringAsync(`${fs.documentDirectory}${FILE}`, JSON.stringify(ledger));
  },
};

const syncId = (entry: string, key: FoodKey) => `otterlyfit:${entry}:${key}`;

export class FoodWriter {
  private ledger: Ledger | null = null;
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly openStore: () => Promise<FoodStore> = async () =>
      Platform.OS === 'android'
        ? (await import('./healthAndroid')).androidFoodStore()
        : healthFoodStore(await load()),
    private readonly file: LedgerStore = fileLedger,
  ) {}

  /** One job at a time, so two saves can't both think a meal is new. */
  private queue<T>(job: () => Promise<T>): Promise<T> {
    const next = this.last.then(job, job);
    this.last = next.catch(() => undefined);
    return next;
  }

  private async open(): Promise<Ledger> {
    this.ledger ??= await this.file.load();
    return this.ledger;
  }

  /** Remembers that a day needs another look, even if the app closes before it's written. */
  markDirty(change: { id: string; dateKey?: string }): Promise<void> {
    return this.queue(async () => {
      const ledger = await this.open();
      const days = [ledger.dirtyFrom, change.dateKey, ledger.written[change.id]?.dateKey].filter((day): day is string => Boolean(day));
      const from = days.sort()[0] ?? null;
      if (from === ledger.dirtyFrom) return;
      ledger.dirtyFrom = from;
      await this.file.save(ledger);
    });
  }

  /** Brings Health in line with the log. Throws when Health is locked; the next call carries on. */
  sync(input: {
    since: string;
    meals: (from: string, to: string) => Promise<MealLog[]>;
    weights: () => Promise<WeightLogEntry[]>;
    now?: Date;
  }): Promise<void> {
    return this.queue(async () => {
      const ledger = await this.open();
      const store = await this.openStore();
      const allowed = new Set(FOOD_KEYS.filter((key) => store.allowed(key)));
      if (allowed.size === 0) return;
      const now = input.now ?? new Date();
      const today = getSgtDateKey(now);
      const recent = [addDaysToDateKey(today, -CHECK_DAYS), input.since].sort()[1];
      const from = ledger.dirtyFrom && ledger.dirtyFrom < recent ? ledger.dirtyFrom : recent;
      // Unreadable is not the same as none: meals still go, and weights are left exactly as they are.
      const weights = await input.weights().catch(() => null);
      const entries = [
        ...(await input.meals(from, today)).map(mealEntry),
        ...(weights ?? []).filter((log) => log.dateKey >= from).flatMap((log) => weightEntry(log) ?? []),
      ];
      const plan = planFood({ entries, written: ledger.written, allowed, from, since: input.since, now });
      if (!weights) plan.remove = plan.remove.filter((id) => !id.startsWith('weight:'));
      if (plan.write.length + plan.remove.length === 0 && ledger.dirtyFrom === null) return;
      try {
        for (const id of plan.remove) {
          if (!id.startsWith('weight:') && store.removeMeal) {
            await store.removeMeal(id);
          } else {
            for (const key of keysFor(id)) if (allowed.has(key)) await store.remove(key, syncId(id, key));
          }
          delete ledger.written[id];
        }
        // Noted before the first number goes, so a meal cut off halfway and then deleted is still found and removed.
        const before = new Map(plan.write.map((entry) => [entry.id, ledger.written[entry.id]] as const));
        for (const entry of plan.write) {
          // Always higher than last time, even if the phone's clock went back.
          const version = Math.max(+now, (before.get(entry.id)?.version ?? 0) + 1);
          ledger.written[entry.id] = { dateKey: entry.dateKey, print: '', version };
        }
        if (plan.write.length > 0) await this.file.save(ledger);
        for (const entry of plan.write) await this.writeEntry(store, ledger, entry, allowed, before.get(entry.id) !== undefined);
        if (weights) ledger.dirtyFrom = null;
      } finally {
        await this.file.save(ledger);
      }
    });
  }

  private async writeEntry(store: FoodStore, ledger: Ledger, entry: HealthEntry, allowed: ReadonlySet<FoodKey>, writtenBefore: boolean): Promise<void> {
    const { version } = ledger.written[entry.id];
    const at = new Date(entry.at);
    // Android Health Connect stores one NutritionRecord per meal rather than one sample per nutrient.
    if (!entry.id.startsWith('weight:') && store.saveMeal) {
      await store.saveMeal(entry, version);
      ledger.written[entry.id] = { dateKey: entry.dateKey, print: printOf(entry, allowed), version };
      return;
    }
    // The same weight from a scale is already there.
    const twin = entry.values.weight !== undefined && allowed.has('weight') && (await this.scaleHas(store, entry));
    for (const key of keysFor(entry.id)) {
      if (!allowed.has(key)) continue;
      const value = twin ? undefined : entry.values[key];
      if (value === undefined) {
        // It had this number before and doesn't now.
        if (writtenBefore) await store.remove(key, syncId(entry.id, key));
        continue;
      }
      await store.save(key, value, at, {
        [SYNC_ID]: syncId(entry.id, key),
        [SYNC_VERSION]: version,
        HKWasUserEntered: true,
        ...(entry.name ? { HKFoodType: entry.name } : {}),
      });
    }
    ledger.written[entry.id] = { dateKey: entry.dateKey, print: printOf(entry, allowed), version };
  }

  private async scaleHas(store: FoodStore, entry: HealthEntry): Promise<boolean> {
    const start = new Date(`${entry.dateKey}T00:00:00+08:00`);
    const others = await store.otherWeights(start, new Date(+start + 86_400_000));
    return others.some((kg) => Math.abs(kg - entry.values.weight!) < 0.06);
  }

  /** Takes back every meal and weight we ever added, including from before a reinstall. */
  removeAll(): Promise<void> {
    return this.queue(async () => {
      const store = await this.openStore();
      for (const key of FOOD_KEYS) if (store.allowed(key)) await store.remove(key);
      this.ledger = { written: {}, dirtyFrom: null };
      await this.file.save(this.ledger);
    });
  }

  /** Forgets what was written, leaving Health as it is. */
  forget(): Promise<void> {
    return this.queue(async () => {
      this.ledger = { written: {}, dirtyFrom: null };
      await this.file.save(this.ledger).catch(() => undefined);
    });
  }
}

const keysFor = (id: string): FoodKey[] => FOOD_KEYS.filter((key) => (key === 'weight') === id.startsWith('weight:'));

export const foodWriter = new FoodWriter();
