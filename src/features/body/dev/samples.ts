/**
 * Made-up people for tests and for looking at the screens in the simulator.
 * Never part of the app: index.ts doesn't lead here, and a test checks that.
 */
import { addDaysToDateKey, getSgtDateKey } from '../../../db/repository';
import type { SourceDay } from '../history';
import { sgtTime, type BodyReader, type ReadMetric } from '../reader';
import { SLEEP_VALUE, type SleepSample } from '../sleep';

export const PROFILES = ['watch', 'tired', 'garmin', 'whoop', 'phone', 'new', 'late', 'none'] as const;
export type Profile = (typeof PROFILES)[number];

interface Plan {
  days: number;
  source: string;
  id: string;
  stages: boolean;
  has: readonly ReadMetric[];
  /** Heart rate all day but no resting value. */
  allDayHeart?: boolean;
  hardMorning?: boolean;
  nothingToday?: boolean;
}

const EVERYTHING: readonly ReadMetric[] = [
  'restingHr', 'hrv', 'vo2', 'walkingHr', 'hrRecovery', 'breathing', 'oxygen', 'wristTemp', 'weight', 'bodyFat', 'leanMass', 'waist', 'steps', 'exercise', 'activeEnergy',
];
const WATCH = { source: 'Alex’s Apple Watch', id: 'com.apple.health.watch', stages: true, has: EVERYTHING } as const;
const PLANS: Record<Profile, Plan | null> = {
  watch: { ...WATCH, days: 366 },
  tired: { ...WATCH, days: 366, hardMorning: true },
  late: { ...WATCH, days: 366, nothingToday: true },
  new: { ...WATCH, days: 4 },
  garmin: { days: 200, source: 'Garmin Connect', id: 'com.garmin.connect.mobile', stages: false, has: ['steps', 'weight', 'activeEnergy'], allDayHeart: true },
  whoop: { days: 120, source: 'WHOOP', id: 'com.whoop.iphone', stages: true, has: ['restingHr', 'hrv', 'breathing', 'oxygen', 'activeEnergy', 'steps'] },
  phone: { days: 366, source: 'Alex’s iPhone', id: 'com.apple.health.phone', stages: false, has: ['steps'] },
  none: null,
};

/** The same number every time for the same day, so screenshots and tests don't wobble. */
function noise(seed: string): number {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return (((hash ^ (hash >>> 13)) >>> 0) / 4294967296) * 2 - 1;
}

const isoDay = (dateKey: string) => new Date(`${dateKey}T00:00:00Z`).getUTCDay();

function valueFor(id: ReadMetric, day: string, ago: number, hard: boolean): number | null {
  const n = noise(`${id}${day}`);
  const old = ago / 365;
  const tired = hard && ago === 0;
  switch (id) {
    case 'restingHr': return tired ? 63 : 54 + old * 6 + n * 2.2;
    case 'hrv': return tired ? 31 : 52 - old * 9 + n * 9;
    case 'vo2': return ago % 4 === 1 ? 44.6 - old * 5 + n * 0.5 : null;
    case 'walkingHr': return 98 + old * 7 + n * 5;
    case 'hrRecovery': return ago % 5 === 2 ? 31 - old * 6 + n * 4 : null;
    case 'breathing': return 14.4 + n * 0.4;
    case 'oxygen': return 96.8 + n * 1;
    case 'wristTemp': return tired ? 36.3 : 35.6 + n * 0.2;
    case 'weight': return ago % 3 === 0 ? 71.4 + ago * 0.03 - (ago > 90 ? (ago - 90) * 0.018 : 0) + n * 0.4 : null;
    case 'bodyFat': return ago % 6 === 0 ? 17.8 + ago * 0.012 + n * 0.4 : null;
    case 'leanMass': return ago % 6 === 0 ? 58.4 - ago * 0.002 + n * 0.4 : null;
    case 'waist': return ago % 30 === 4 ? 81 + ago * 0.012 + n * 0.3 : null;
    case 'steps': return (ago === 0 ? 4210 : 8600 + n * 3600 + (isoDay(day) === 0 ? -2500 : 0));
    case 'exercise': return ago === 0 ? 12 : Math.max(4, 38 + n * 30);
    case 'activeEnergy': return ago === 0 ? 210 : 520 + n * 180;
  }
}

export function sampleReader(profile: Profile, clock: () => Date = () => new Date()): BodyReader {
  const plan = PLANS[profile];
  const daysBack = (fromDay: string, today: string) => {
    const list: Array<{ day: string; ago: number }> = [];
    for (let ago = Math.min(plan?.days ?? 0, 400) - 1; ago >= 0; ago -= 1) {
      const day = addDaysToDateKey(today, -ago);
      if (day >= fromDay && !(plan?.nothingToday && ago === 0)) list.push({ day, ago });
    }
    return list;
  };
  const bed = (day: string, ago: number) => {
    const start = +sgtTime(day, -0.5 + noise(`bed${day}`) * 0.6);
    const hours = plan?.hardMorning && ago === 0 ? 4.7 : 7.3 + noise(`sleep${day}`) * 0.7;
    return { start, end: start + hours * 3_600_000 };
  };
  return {
    async daily(id, fromDay, now) {
      if (!plan || !plan.has.includes(id)) return [];
      return daysBack(fromDay, getSgtDateKey(now)).flatMap(({ day, ago }): SourceDay[] => {
        const value = valueFor(id, day, ago, Boolean(plan.hardMorning));
        if (value === null) return [];
        const row = { dateKey: day, value, sourceId: plan.id, source: id === 'steps' && profile === 'watch' ? 'Alex’s Apple Watch and Alex’s iPhone' : plan.source };
        return id === 'hrv' ? [{ ...row, night: true }, { ...row, value: value * 0.8, night: false }] : [row];
      });
    },
    async sleep(from, to) {
      if (!plan || profile === 'phone') return [];
      const today = getSgtDateKey(clock());
      return daysBack(getSgtDateKey(from), today).flatMap(({ day, ago }): SleepSample[] => {
        const { start, end } = bed(day, ago);
        if (start > +to || end < +from) return [];
        const piece = (a: number, b: number, value: number) => ({ start: new Date(a), end: new Date(b), value, sourceId: plan.id, source: plan.source });
        if (!plan.stages) return [piece(start, end, SLEEP_VALUE.asleep)];
        const order = [SLEEP_VALUE.core, SLEEP_VALUE.deep, SLEEP_VALUE.core, SLEEP_VALUE.rem, SLEEP_VALUE.core, SLEEP_VALUE.awake, SLEEP_VALUE.core, SLEEP_VALUE.rem];
        const share = [0.12, 0.16, 0.18, 0.1, 0.16, 0.03, 0.12, 0.13];
        let at = start;
        return order.map((value, i) => {
          const next = i === order.length - 1 ? end : at + (end - start) * share[i];
          const made = piece(at, next, value);
          at = next;
          return made;
        });
      });
    },
    async heartRate(from, to) {
      if (!plan?.allDayHeart) return [];
      const buckets = [];
      for (let at = +from; at < +to; at += 1_800_000) {
        const hour = new Date(at + 8 * 3_600_000).getUTCHours();
        const day = getSgtDateKey(new Date(at));
        const asleep = hour < 6;
        const dip = asleep ? Math.cos(((hour - 3.5) / 5) * Math.PI) * 6 : 0;
        buckets.push({ start: new Date(at), value: (asleep ? 58 : 82) - dip + noise(`hr${day}`) * 1.8 + noise(`hr${at}`) * 1.2, sourceId: plan.id, source: plan.source });
      }
      return buckets;
    },
  };
}
