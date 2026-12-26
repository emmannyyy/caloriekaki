/**
 * The streak, Kaki's growth and what they unlock, worked out from the dates
 * people logged something. Nothing is counted up and stored, so editing,
 * deleting or backfilling a log always gives the right answer.
 */
import type { KakiOutfit, KakiStage } from '../../components/kaki/types';

const DAY_MS = 86_400_000;

export const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365] as const;
export const DAYS_PER_PASS = 7;
export const MAX_PASSES = 2;

export const STAGES: ReadonlyArray<{ id: KakiStage; name: string; at: number }> = [
  { id: 'pup', name: 'Pup', at: 0 },
  { id: 'paddler', name: 'Paddler', at: 3 },
  { id: 'athlete', name: 'Athlete', at: 14 },
  { id: 'champion', name: 'Champion', at: 50 },
  { id: 'legend', name: 'Legend', at: 150 },
];

/** `active` unlocks on total active days, `streak` on the best streak ever reached. */
export const OUTFITS: ReadonlyArray<{ id: KakiOutfit; name: string; by: 'active' | 'streak'; at: number }> = [
  { id: 'headband', name: 'Headband', by: 'active', at: 0 },
  { id: 'towel', name: 'Towel', by: 'active', at: 2 },
  { id: 'cap', name: 'Cap', by: 'active', at: 5 },
  { id: 'shades', name: 'Shades', by: 'streak', at: 7 },
  { id: 'apron', name: 'Apron', by: 'active', at: 10 },
  { id: 'medal', name: 'Medal', by: 'active', at: 21 },
  { id: 'hoodie', name: 'Hoodie', by: 'streak', at: 30 },
  { id: 'cape', name: 'Cape', by: 'active', at: 75 },
  { id: 'crown', name: 'Crown', by: 'streak', at: 100 },
];

/** Thousands of logs share a few hundred dates, so each is worked out once. */
const dayNumbers = new Map<string, number | null>();

/** Day number for a YYYY-MM-DD key, or null when it isn't a real date. */
export function toDay(dateKey: string): number | null {
  let day = dayNumbers.get(dateKey);
  if (day === undefined) {
    if (dayNumbers.size >= 5000) dayNumbers.clear();
    day = parseDay(dateKey);
    dayNumbers.set(dateKey, day);
  }
  return day;
}

function parseDay(dateKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const ms = Date.parse(`${dateKey}T00:00:00Z`);
  // JavaScript rolls 30 Feb over to March; that isn't the date that was written.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== dateKey) return null;
  return ms / DAY_MS;
}

export function toDateKey(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export interface Journey {
  /** Day numbers, see `toDay`. */
  today: number;
  firstDay: number | null;
  lastDay: number | null;
  streak: number;
  best: number;
  /** Total active days. */
  total: number;
  passes: number;
  /** Active days in a row still needed for the next pass. */
  daysToPass: number;
  todayDone: boolean;
  /** Days since the last active day, null when nothing was ever logged. */
  daysAway: number | null;
  done: ReadonlySet<number>;
  passed: ReadonlySet<number>;
  nextMilestone: number | null;
  stage: KakiStage;
  nextStage: { id: KakiStage; name: string; at: number } | null;
}

export function computeJourney(dateKeys: Iterable<string>, todayDateKey: string): Journey {
  const today = toDay(todayDateKey) ?? 0;
  const done = new Set<number>();
  for (const key of dateKeys) {
    const day = toDay(key);
    // A log dated ahead starts counting when its day comes.
    if (day !== null && day <= today) done.add(day);
  }
  const days = [...done].sort((a, b) => a - b);
  const passed = new Set<number>();
  let streak = 0;
  let best = 0;
  let passes = 0;
  let inARow = 0;

  /** Missed days from `from` up to, not including, `to`. */
  const miss = (from: number, to: number) => {
    const missed = to - from;
    if (missed <= 0) return;
    inARow = 0;
    const spent = Math.min(missed, passes);
    for (let i = 0; i < spent; i += 1) passed.add(from + i);
    passes -= spent;
    if (missed > spent) streak = 0;
  };

  let previous: number | null = null;
  for (const day of days) {
    if (previous !== null) miss(previous + 1, day);
    streak += 1;
    inARow += 1;
    if (inARow === DAYS_PER_PASS) {
      passes = Math.min(MAX_PASSES, passes + 1);
      inARow = 0;
    }
    best = Math.max(best, streak);
    previous = day;
  }
  // Today isn't over, so it is never missed.
  if (previous !== null) miss(previous + 1, today);

  const total = days.length;
  const stageIndex = STAGES.reduce((found, stage, index) => (total >= stage.at ? index : found), 0);
  return {
    today,
    firstDay: days[0] ?? null,
    lastDay: previous,
    streak,
    best,
    total,
    passes,
    daysToPass: DAYS_PER_PASS - inARow,
    todayDone: done.has(today),
    daysAway: previous === null ? null : today - previous,
    done,
    passed,
    nextMilestone: MILESTONES.find((target) => target > streak) ?? null,
    stage: STAGES[stageIndex].id,
    nextStage: STAGES[stageIndex + 1] ?? null,
  };
}

/** Someone who had logged before, whose streak has ended, and who hasn't logged today. */
export const isComeback = (journey: Journey): boolean =>
  journey.total > 0 && journey.streak === 0 && !journey.todayDone;

/* --------------------------------- calendar -------------------------------- */

/** `open` is any day without a log, or today before the first one. */
export type DayStatus = 'done' | 'pass' | 'open' | 'future';

export interface DayCell {
  day: number;
  dateKey: string;
  dayOfMonth: number;
  status: DayStatus;
  isToday: boolean;
}

function cell(journey: Journey, day: number): DayCell {
  const dateKey = toDateKey(day);
  return {
    day,
    dateKey,
    dayOfMonth: Number(dateKey.slice(8)),
    status: journey.done.has(day) ? 'done' : journey.passed.has(day) ? 'pass' : day > journey.today ? 'future' : 'open',
    isToday: day === journey.today,
  };
}

/** Monday is 0. Day 0 (1 Jan 1970) was a Thursday. */
const weekdayOf = (day: number): number => (((day + 3) % 7) + 7) % 7;

/** This week, Monday to Sunday. */
export function weekView(journey: Journey): DayCell[] {
  const monday = journey.today - weekdayOf(journey.today);
  return Array.from({ length: 7 }, (_, index) => cell(journey, monday + index));
}

export const monthOf = (day: number): string => toDateKey(day).slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** One month as Monday-first weeks, with null where the week belongs to another month. */
export function monthView(journey: Journey, month: string): {
  label: string;
  weeks: Array<Array<DayCell | null>>;
  doneCount: number;
  passCount: number;
} {
  const first = toDay(`${month}-01`)!;
  const end = toDay(`${shiftMonth(month, 1)}-01`)!;
  const cells: Array<DayCell | null> = Array.from({ length: weekdayOf(first) }, () => null);
  for (let day = first; day < end; day += 1) cells.push(cell(journey, day));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<DayCell | null>> = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return {
    label: `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`,
    weeks,
    doneCount: cells.filter((entry) => entry?.status === 'done').length,
    passCount: cells.filter((entry) => entry?.status === 'pass').length,
  };
}

/** The closest thing ahead, so there's always something small to look forward to. */
export function nextUnlock(journey: Journey): { days: number; text: string } | null {
  const ahead: Array<{ days: number; what: string }> = [];
  if (journey.nextStage) {
    ahead.push({ days: journey.nextStage.at - journey.total, what: `Kaki becomes ${withArticle(journey.nextStage.name)}` });
  }
  for (const entry of OUTFITS) {
    if (isOutfitUnlocked(entry.id, journey)) continue;
    ahead.push({
      days: entry.at - (entry.by === 'active' ? journey.total : journey.streak),
      what: `Kaki gets ${entry.id === 'shades' ? 'shades' : withArticle(entry.name.toLowerCase())}`,
    });
  }
  if (journey.nextMilestone) {
    ahead.push({ days: journey.nextMilestone - journey.streak, what: `you reach a ${journey.nextMilestone} day streak` });
  }
  // On a tie the first one wins: growing up beats an outfit beats a badge.
  const next = ahead.reduce<(typeof ahead)[number] | null>((best, one) => (!best || one.days < best.days ? one : best), null);
  if (!next) return null;
  if (journey.total === 0) return { days: next.days, text: 'Log anything to start your streak' };
  const text = next.days === 1 ? `Log ${journey.todayDone ? 'tomorrow' : 'today'} and ${next.what}` : `${next.days} more active days and ${next.what}`;
  return { days: next.days, text };
}

/* ------------------------------- achievements ------------------------------ */

export function isOutfitUnlocked(outfit: KakiOutfit, journey: Journey): boolean {
  const entry = OUTFITS.find((item) => item.id === outfit);
  return entry ? (entry.by === 'active' ? journey.total : journey.best) >= entry.at : false;
}

export const unlockText = (entry: (typeof OUTFITS)[number]): string =>
  entry.by === 'active' ? `${entry.at} active days` : `${entry.at} day streak`;

const withArticle = (name: string): string => `${/^[AEIOU]/i.test(name) ? 'an' : 'a'} ${name}`;

/** Everything reached so far, as ids that can be remembered once celebrated. */
export function achievementsOf(journey: Journey): string[] {
  return [
    ...MILESTONES.filter((days) => journey.best >= days).map((days) => `streak-${days}`),
    ...STAGES.filter((stage) => stage.at > 0 && journey.total >= stage.at).map((stage) => `stage-${stage.id}`),
    ...OUTFITS.filter((outfit) => outfit.at > 0 && isOutfitUnlocked(outfit.id, journey)).map((outfit) => `outfit-${outfit.id}`),
  ];
}

export interface Celebration {
  title: string;
  message: string;
  /** Biggest streak milestone in this celebration. */
  milestone: number | null;
  stage: KakiStage | null;
  /** The newest outfit; `outfitNames` has all of them. */
  outfit: KakiOutfit | null;
  outfitNames: string[];
  /** Badge unlocked in this celebration (when any). */
  badgeId?: string;
  badgeName?: string;
  /** A free month of Pro from friends is ready to start. */
  freeMonth?: boolean;
  /** Total clams awarded by milestones/badges in this celebration. */
  clamsAwarded?: number;
}

export interface CelebrationBadgeMeta {
  id: string;
  name: string;
  description: string;
  clams: number;
}

/** Rolls any number of new achievements into one celebration. */
export function describeCelebration(
  ids: readonly string[],
  journey: Journey,
  badgeDefs: readonly CelebrationBadgeMeta[] = [],
  streakClams: Readonly<Record<number, number>> = {},
): Celebration {
  const milestone = [...MILESTONES].reverse().find((days) => ids.includes(`streak-${days}`)) ?? null;
  const stage = [...STAGES].reverse().find((entry) => ids.includes(`stage-${entry.id}`)) ?? null;
  const outfits = OUTFITS.filter((entry) => ids.includes(`outfit-${entry.id}`));
  const newest = outfits[outfits.length - 1] ?? null;
  const badges = badgeDefs.filter((entry) => ids.includes(`badge-${entry.id}`));
  const newestBadge = badges[badges.length - 1] ?? null;
  const clamsAwarded =
    MILESTONES.filter((days) => ids.includes(`streak-${days}`)).reduce((sum, days) => sum + (streakClams[days] ?? 0), 0) +
    badges.reduce((sum, entry) => sum + entry.clams, 0);
  // A free month needs something done with it, so it leads whatever else was reached.
  const freeMonth = ids.some((id) => id.startsWith('month-'));
  const grown = stage ? withArticle(stage.name) : '';
  const days = `${journey.total.toLocaleString('en-SG')} active ${journey.total === 1 ? 'day' : 'days'}`;
  const title = freeMonth
    ? 'You earned a free month!'
    : milestone
    ? `${milestone} day streak!`
    : stage
      ? `Kaki is now ${grown}!`
      : newest
        ? `${newest.name} unlocked!`
        : newestBadge
          ? `${newestBadge.name}!`
          : 'Well done!';
  const message = freeMonth
    ? 'Your friends filled the raft. That’s a month of Pro, to start whenever you like.'
    : milestone && stage
      ? `Kaki grew into ${grown} with you. That’s ${days} so far.`
      : milestone
        ? `You kept showing up. That’s ${days} so far.`
        : stage
          ? `You’ve grown together over ${days}.`
          : newest
            ? `A little something for Kaki, for ${days}.`
            : newestBadge
              ? badges.length > 1
                ? `${newestBadge.description} (+ ${badges.length - 1} more ${badges.length - 1 === 1 ? 'badge' : 'badges'})`
                : newestBadge.description
              : `A little something for Kaki, for ${days}.`;
  return {
    title,
    message,
    milestone,
    stage: stage?.id ?? null,
    outfit: newest?.id ?? null,
    outfitNames: outfits.map((entry) => entry.name),
    ...(newestBadge ? { badgeId: newestBadge.id, badgeName: newestBadge.name } : {}),
    ...(freeMonth ? { freeMonth } : {}),
    ...(clamsAwarded > 0 ? { clamsAwarded } : {}),
  };
}
