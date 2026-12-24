/**
 * Turns raw sleep records into one night per day. Rules:
 * - Only time asleep counts. "In bed" and "awake" don't.
 * - A sleep belongs to the Singapore day the person woke up.
 * - The longest sleep of a day is the night. Shorter ones are naps and stay out of it.
 * - When two devices tracked the same sleep, one of them is used, never both.
 */
import { getSgtClock, getSgtDateKey } from '../../db/repository';

/** Apple's sleep values. */
export const SLEEP_VALUE = { inBed: 0, asleep: 1, awake: 2, core: 3, deep: 4, rem: 5 } as const;

export interface SleepSample {
  start: Date;
  end: Date;
  value: number;
  /** The app or device that saved it. */
  sourceId: string;
  source: string;
}

/** Average heart rate for one half hour. */
export interface HeartBucket {
  start: Date;
  value: number;
  sourceId: string;
  source: string;
}

export interface Night {
  /** The day they woke up. */
  dateKey: string;
  start: Date;
  end: Date;
  asleepMin: number;
  /** Null when the device doesn't split sleep into stages. */
  stages: { deep: number; core: number; rem: number } | null;
  awakeMin: number;
  source: string;
  sourceId: string;
}

type Kind = 'deep' | 'core' | 'rem' | 'awake' | 'asleep';
interface Piece { from: number; to: number; kind: Kind }

const KINDS: Record<number, Kind | undefined> = { 1: 'asleep', 2: 'awake', 3: 'core', 4: 'deep', 5: 'rem' };
/** A named stage beats "awake", which beats a plain "asleep" covering the whole night. */
const RANK: Record<Kind, number> = { deep: 3, rem: 3, core: 3, awake: 2, asleep: 1 };
/** Up for longer than this and it's a new sleep. */
const SPLIT_MS = 2 * 3_600_000;
const NIGHT_MIN = 180;

/** Cuts overlapping records from one device into pieces that never overlap. */
function flatten(samples: readonly SleepSample[]): Piece[] {
  const raw = samples
    .flatMap((sample) => {
      const kind = KINDS[sample.value];
      return kind && +sample.end > +sample.start ? [{ from: +sample.start, to: +sample.end, kind }] : [];
    })
    .sort((a, b) => a.from - b.from);
  const cuts = [...new Set(raw.flatMap((piece) => [piece.from, piece.to]))].sort((a, b) => a - b);
  const pieces: Piece[] = [];
  let open: Piece[] = [];
  let next = 0;
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const from = cuts[i];
    const to = cuts[i + 1];
    while (next < raw.length && raw[next].from <= from) open.push(raw[next++]);
    open = open.filter((piece) => piece.to > from);
    if (open.length === 0) continue;
    const { kind } = open.reduce((best, piece) => (RANK[piece.kind] > RANK[best.kind] ? piece : best));
    const last = pieces[pieces.length - 1];
    if (last && last.to === from && last.kind === kind) last.to = to;
    else pieces.push({ from, to, kind });
  }
  return pieces;
}

const minutes = (pieces: readonly Piece[], ...kinds: Kind[]) =>
  pieces.reduce((sum, piece) => sum + (kinds.includes(piece.kind) ? piece.to - piece.from : 0), 0) / 60_000;

function sleepsOf(samples: readonly SleepSample[]): Night[] {
  const groups: Piece[][] = [];
  let lastAsleep = -Infinity;
  for (const piece of flatten(samples)) {
    if (piece.kind === 'awake') {
      groups[groups.length - 1]?.push(piece);
      continue;
    }
    if (piece.from - lastAsleep > SPLIT_MS) groups.push([]);
    groups[groups.length - 1].push(piece);
    lastAsleep = piece.to;
  }
  return groups.map((group) => {
    const asleep = group.filter((piece) => piece.kind !== 'awake');
    const from = asleep[0].from;
    const to = asleep[asleep.length - 1].to;
    // Lying awake after the last sleep isn't part of it.
    const inside = group.filter((piece) => piece.to <= to);
    const stages = { deep: minutes(inside, 'deep'), core: minutes(inside, 'core'), rem: minutes(inside, 'rem') };
    const staged = stages.deep + stages.core + stages.rem;
    const asleepMin = Math.round(minutes(inside, 'deep', 'core', 'rem', 'asleep'));
    return {
      dateKey: getSgtDateKey(new Date(to)),
      start: new Date(from),
      end: new Date(to),
      asleepMin,
      // A few stray staged minutes don't describe a night.
      stages: staged >= asleepMin * 0.8 && stages.deep + stages.rem > 0
        ? { deep: Math.round(stages.deep), core: Math.round(stages.core), rem: Math.round(stages.rem) }
        : null,
      awakeMin: Math.round(minutes(inside, 'awake')),
      source: samples[0].source,
      sourceId: samples[0].sourceId,
    };
  });
}

/** Three hours is a night whenever it happens. A short one still counts if it began at night. */
function isNight(sleep: Night): boolean {
  const { hour } = getSgtClock(sleep.start);
  return sleep.asleepMin >= NIGHT_MIN || (sleep.asleepMin >= 60 && (hour >= 21 || hour < 5));
}

/** Every device's own night for each day, oldest first. */
export function nightsPerDevice(samples: readonly SleepSample[]): Night[] {
  const bySource = new Map<string, SleepSample[]>();
  for (const sample of samples) {
    const list = bySource.get(sample.sourceId);
    if (list) list.push(sample);
    else bySource.set(sample.sourceId, [sample]);
  }
  return [...bySource]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, own]) => {
      const byDay = new Map<string, Night>();
      for (const sleep of sleepsOf(own)) {
        if (isNight(sleep) && sleep.asleepMin > (byDay.get(sleep.dateKey)?.asleepMin ?? 0)) byDay.set(sleep.dateKey, sleep);
      }
      return [...byDay.values()];
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

/** The best record of each day whoever made it, oldest first. For one night on its own; a history keeps to one device. */
export function nightsFrom(samples: readonly SleepSample[]): Night[] {
  const byDay = new Map<string, Night>();
  // The fuller record wins, but stages are worth a little less length.
  const score = (night: Night) => night.asleepMin * (night.stages ? 1.25 : 1);
  for (const night of nightsPerDevice(samples)) {
    const kept = byDay.get(night.dateKey);
    if (!kept || score(night) > score(kept)) byDay.set(night.dateKey, night);
  }
  return [...byDay.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

const BUCKET_MS = 30 * 60_000;

/**
 * The lowest half-hour average during each night, per device. A night counts
 * only when at least three hours, and most of it, had readings: a few stray
 * ones can't say what the lowest was.
 */
export function lowestAsleep(nights: readonly Night[], buckets: readonly HeartBucket[]): Array<{ dateKey: string; value: number; sourceId: string; source: string }> {
  const sorted = [...buckets].sort((a, b) => +a.start - +b.start);
  const rows: Array<{ dateKey: string; value: number; sourceId: string; source: string }> = [];
  let first = 0;
  for (const night of nights) {
    while (first < sorted.length && +sorted[first].start < +night.start) first += 1;
    const devices = new Map<string, HeartBucket[]>();
    for (let i = first; i < sorted.length && +sorted[i].start + BUCKET_MS <= +night.end; i += 1) {
      const own = devices.get(sorted[i].sourceId);
      if (own) own.push(sorted[i]);
      else devices.set(sorted[i].sourceId, [sorted[i]]);
    }
    const possible = Math.floor((+night.end - +night.start) / BUCKET_MS) - 1;
    for (const own of devices.values()) {
      if (own.length < 6 || own.length < possible * 0.6) continue;
      rows.push({ dateKey: night.dateKey, value: Math.min(...own.map((bucket) => bucket.value)), sourceId: own[0].sourceId, source: own[0].source });
    }
  }
  return rows;
}
