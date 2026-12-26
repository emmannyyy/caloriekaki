/**
 * Bringing friends: what the raft shows, what it says, and when the card on
 * Today may appear. How many friends make a month, how long it is and how many
 * someone can have all come from the server.
 */
import type { FreeMonths, ReferralCache } from '../../types';
import { toDay } from './engine';

export const APP_LINK = 'https://otterlyfit.emmanbuilds.com';
/** Friends the server gives clams for. */
export const CLAM_FRIENDS = 20;
const DAY_MS = 86_400_000;

const friends = (count: number) => `${count} ${count === 1 ? 'friend' : 'friends'}`;
const months = (count: number) => `${count} free ${count === 1 ? 'month' : 'months'}`;

export interface Raft {
  spots: number;
  filled: number;
  line: string;
}

/** The raft and the one line under it. */
export function raftOf(free: FreeMonths): Raft {
  const spots = free.friendsPerMonth;
  if (free.monthsEarned >= free.maxMonths) {
    return { spots, filled: spots, line: `You’ve earned all ${months(free.maxMonths)}. Thank you for bringing your friends!` };
  }
  const filled = free.friendsCounted % spots;
  if (filled === 0 && free.friendsCounted > 0 && free.monthsReady > 0) {
    return { spots, filled: spots, line: `${spots} of ${spots} friends. You’ve earned a free month of Pro!` };
  }
  if (free.friendsCounted === 0) return { spots, filled, line: `Bring ${spots} friends for a free month of Pro.` };
  return { spots, filled, line: `${filled} of ${spots} friends. ${spots - filled} more for a free month of Pro.` };
}

/** Said once every month is earned. Clams stop some way after that, badges don't. */
export const afterAllMonths = (qualified: number): string =>
  qualified < CLAM_FRIENDS ? 'More friends still count for clams and badges.' : 'More friends still count for badges.';

/** Never says which friend, or what they logged. */
export const pendingLine = (count: number): string | null => (count > 0 ? `${friends(count)} still getting started` : null);

/** Friends who finished their days but can't count towards a month yet. */
export function uncountedLine(status: ReferralCache): string | null {
  const free = status.freeMonths;
  if (!free || free.monthsEarned >= free.maxMonths) return null;
  const waiting = status.qualifiedCount - free.friendsCounted;
  if (waiting <= 0) return null;
  return `${friends(waiting)} joined but ${waiting === 1 ? 'doesn’t' : 'don’t'} count for a free month yet. We need to confirm ${waiting === 1 ? 'it’s a real phone' : 'they’re real phones'} first.`;
}

/** Free months can still be earned. Nothing is promised when the server doesn't offer them. */
export const canEarnMonths = (status: ReferralCache | null): boolean =>
  status === null || (status.freeMonths !== undefined && status.freeMonths.monthsEarned < status.freeMonths.maxMonths);

/** "25 Jan" */
export const shortDate = (ms: number): string => new Date(ms).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });

export const isMonthRunning = (rewardEndsAt: number | undefined, now = Date.now()): boolean => (rewardEndsAt ?? 0) > now;

/** When a month started now would end. One already running is added to. */
export const nextMonthEnds = (free: FreeMonths, now: number): number => Math.max(now, free.rewardEndsAt) + free.monthDays * DAY_MS;

/** Months ready to start that haven't been, as ids to celebrate once each. */
export function monthAchievements(free: FreeMonths | undefined): string[] {
  if (!free) return [];
  return Array.from({ length: free.monthsReady }, (_, i) => `month-${free.monthsUsed + i + 1}`);
}

/** Only says what the friend really gets. */
export const inviteMessage = (code: string, rewardClams: number, requiredDays: number): string =>
  `I log my food with Otterly Fit. Use my code ${code} when you join. You’ll get ${rewardClams} clams and a Squad Scarf for your otter after you log on ${requiredDays} days. ${APP_LINK}`;

export const FRIEND_CARD_EVERY_DAYS = 14;
const FRIEND_CARD_FROM_DAYS = 3;

/** The card stays for the day it appears, then waits two weeks. */
export function isFriendCardDue(input: {
  today: string;
  loggedYesterday: boolean;
  totalDays: number;
  card: { shownOn?: string; hidden?: boolean } | undefined;
}): boolean {
  const { today, loggedYesterday, totalDays, card } = input;
  if (card?.hidden || !loggedYesterday || totalDays < FRIEND_CARD_FROM_DAYS) return false;
  if (!card?.shownOn || card.shownOn === today) return true;
  const [now, last] = [toDay(today), toDay(card.shownOn)];
  return now !== null && (last === null || now - last >= FRIEND_CARD_EVERY_DAYS);
}
