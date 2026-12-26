import { MAX_MEAL_PHOTOS } from '../ai/analyzer';
import type { MealType } from '../types';

export { MAX_MEAL_PHOTOS };
/** The most photos picked from the album in one go. */
export const MAX_PICKED = 10;
/** The album covers the screen for at least this long, so nothing shows before then. */
const OPENING_MS = 600;
/** From tapping Photos, choosing included. */
const SLOW_MS = 25_000;

/**
 * What the photos were picked for: the meal on screen, a result right now, or
 * meals to count in the background.
 */
export type PickPlace = 'add' | 'now' | 'later';
export type PickPlan = 'add' | 'scan' | 'ask' | 'separate';

/** `live` is false once the screen they were picked from has moved on. */
export function planPick({ count, place, live }: { count: number; place: PickPlace; live: boolean }): PickPlan {
  if (place === 'later') return 'separate';
  if (place === 'add' && live) return 'add';
  if (count === 1) return live ? 'scan' : 'separate';
  return count <= MAX_MEAL_PHOTOS ? 'ask' : 'separate';
}

/** True when several photos became separate meals without the person choosing it. */
export const splitForThem = (count: number, place: PickPlace): boolean => place !== 'later' && count > MAX_MEAL_PHOTOS;

export function pickLimit(place: PickPlace, photosOnMeal: number): number {
  return place === 'add' ? Math.max(1, MAX_MEAL_PHOTOS - photosOnMeal) : MAX_PICKED;
}

export interface PhotoPick {
  id: string;
  place: PickPlace;
  /** The day being looked at when the photos were picked. */
  dateKey: string;
  mealType: MealType;
  /** `opening` isn't shown: the album is still on its way up. */
  state: 'opening' | 'getting' | 'slow' | 'failed';
}

interface PickRecord {
  pick: PhotoPick;
  limit: number;
  /** Tries still going. The newest one wins. */
  open: Set<number>;
  tries: number;
  failed: boolean;
  /** Photos from an older try, in case the newer one is backed out of. */
  held: string[] | null;
}

export interface PhotoPicksDeps {
  /** Opens the album. Null means the person backed out. */
  open: (limit: number) => Promise<string[] | null>;
  deliver: (uris: string[], pick: PhotoPick) => void;
  wait?: (ms: number, then: () => void) => void;
}

/**
 * Photos chosen from the album that haven't arrived yet. The phone can take
 * seconds to hand them over, so they live here rather than on the camera screen.
 */
export class PhotoPicks {
  private records: PickRecord[] = [];
  private picks: PhotoPick[] = [];
  private listeners = new Set<() => void>();
  private made = 0;

  constructor(private deps: PhotoPicksDeps) {}

  setDeps(deps: PhotoPicksDeps): void {
    this.deps = deps;
  }

  getPicks = (): PhotoPick[] => this.picks;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  pick({ limit, ...about }: Omit<PhotoPick, 'id' | 'state'> & { limit: number }): string {
    const record: PickRecord = {
      pick: { ...about, id: `pick_${(this.made += 1)}`, state: 'opening' },
      limit,
      open: new Set(),
      tries: 0,
      failed: false,
      held: null,
    };
    this.records.push(record);
    this.later(OPENING_MS, () => {
      if (record.pick.state === 'opening') this.show(record, 'getting');
    });
    this.go(record);
    this.changed();
    return record.pick.id;
  }

  again(id: string): void {
    const record = this.records.find((entry) => entry.pick.id === id);
    if (!record) return;
    this.show(record, 'getting');
    this.go(record);
  }

  dismiss(id: string): void {
    this.records = this.records.filter((entry) => entry.pick.id !== id);
    this.changed();
  }

  clear(): void {
    this.records = [];
    this.changed();
  }

  private go(record: PickRecord): void {
    const attempt = (record.tries += 1);
    record.open.add(attempt);
    this.later(SLOW_MS, () => {
      if (record.open.has(attempt) && record.tries === attempt && record.pick.state === 'getting') this.show(record, 'slow');
    });
    // An album that won't open can throw straight away.
    void new Promise<string[] | null>((ok) => ok(this.deps.open(record.limit))).then(
      (uris) => this.settle(record, attempt, uris === null ? 'cancelled' : uris.length > 0 ? uris : 'failed'),
      (error: unknown) => {
        console.warn('Album failed:', error instanceof Error ? error.message : error);
        this.settle(record, attempt, 'failed');
      },
    );
  }

  private settle(record: PickRecord, attempt: number, result: string[] | 'cancelled' | 'failed'): void {
    record.open.delete(attempt);
    if (!this.records.includes(record)) return;
    if (result === 'failed') record.failed = true;
    const newerOpen = [...record.open].some((other) => other > attempt);
    if (Array.isArray(result)) {
      if (newerOpen) record.held = result;
      else this.finish(record, result);
      return;
    }
    if (newerOpen) return;
    if (record.held) this.finish(record, record.held);
    else if (record.open.size > 0) this.show(record, 'slow');
    else if (record.failed) this.show(record, 'failed');
    else this.dismiss(record.pick.id);
  }

  private finish(record: PickRecord, uris: string[]): void {
    this.records = this.records.filter((entry) => entry !== record);
    // Hand over first, so the photos never blink out between the two lists.
    this.deps.deliver(uris, record.pick);
    this.changed();
  }

  private show(record: PickRecord, state: PhotoPick['state']): void {
    if (!this.records.includes(record)) return;
    record.pick = { ...record.pick, state };
    this.changed();
  }

  private later(ms: number, then: () => void): void {
    (this.deps.wait ?? ((after, run) => void setTimeout(run, after)))(ms, then);
  }

  private changed(): void {
    this.picks = this.records.map((record) => record.pick);
    for (const listener of this.listeners) listener();
  }
}

export interface ClosingState {
  /** Logged, thrown away, or already handed over. */
  settled: boolean;
  photos: number;
  /** How many photos the meal had on Today, when it was opened from there. */
  queuedPhotos: number | null;
  analysing: boolean;
  /** The scan going on can finish without the screen. */
  running: boolean;
  hasDraft: boolean;
  /** Counting it could still work: an error, a limit or the trial question got in the way. */
  uncounted: boolean;
}

/** What to move to Today when the scan sheet closes, so a photo is never lost. */
export function leftoverOnClose(state: ClosingState): 'none' | 'running' | 'draft' | 'again' | 'update' {
  if (state.settled || state.photos === 0) return 'none';
  if (state.queuedPhotos !== null) return state.hasDraft && state.photos > state.queuedPhotos ? 'update' : 'none';
  if (state.analysing && state.running) return 'running';
  if (state.hasDraft) return 'draft';
  return state.uncounted ? 'again' : 'none';
}
