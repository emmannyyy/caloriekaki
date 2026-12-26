/// <reference types="jest" />
import { BADGE_DEFS, computeBadges } from '../src/features/journey/badges';
import { computeJourney, describeCelebration } from '../src/features/journey/engine';
import {
  canEarnMonths,
  inviteMessage,
  isFriendCardDue,
  monthAchievements,
  nextMonthEnds,
  pendingLine,
  raftOf,
  uncountedLine,
} from '../src/features/journey/friends';
import { findShopItem, isItemUnlocked } from '../src/features/journey/shop';
import { firstState, newAchievements, parseJourneyState, withShare, wornLook, type JourneyState } from '../src/features/journey/state';
import { fetchReferralStatus, startFreeMonth } from '../src/services/referrals';
import { clearAllSecureKeys, setCloudSessionToken, setCloudUserKey } from '../src/services/secureKeys';
import type { FreeMonths, ReferralCache } from '../src/types';

const TODAY = '2026-12-26';
const free = (friendsCounted: number, monthsUsed = 0): FreeMonths => {
  const monthsEarned = Math.min(3, Math.floor(friendsCounted / 5));
  return { friendsPerMonth: 5, monthDays: 30, maxMonths: 3, friendsCounted, monthsEarned, monthsUsed, monthsReady: monthsEarned - monthsUsed, rewardEndsAt: 0 };
};
const cache = (qualifiedCount: number, freeMonths?: FreeMonths): ReferralCache => ({
  code: 'ABC234',
  qualifiedCount,
  pendingCount: 0,
  bonusClamsEarned: 0,
  inviteOutfitUnlocked: qualifiedCount > 0,
  redeemed: null,
  ...(freeMonths ? { freeMonths } : {}),
  updatedAt: 1,
});
const badgesFor = (extra: object) =>
  computeBadges({ meals: [], workouts: [], habitLogs: [], habits: [], goals: { proteinG: 100 }, journey: { best: 0 }, todayDateKey: TODAY, ...extra });

describe('the raft', () => {
  it('fills up and says how many more', () => {
    expect(raftOf(free(2))).toEqual({ spots: 5, filled: 2, line: '2 of 5 friends. 3 more for a free month of Pro.' });
    expect(raftOf(free(0)).filled).toBe(0);
    expect(raftOf(free(5))).toMatchObject({ filled: 5, line: expect.stringContaining('earned a free month') });
    // Once that month is used, the next raft starts empty.
    expect(raftOf(free(5, 1)).filled).toBe(0);
    expect(raftOf(free(7))).toMatchObject({ filled: 2 });
    expect(raftOf(free(16))).toMatchObject({ filled: 5, line: expect.stringContaining('all 3 free months') });
  });

  it('says who is waiting without saying who they are', () => {
    expect(pendingLine(0)).toBeNull();
    expect(pendingLine(1)).toBe('1 friend still getting started');
    expect(uncountedLine(cache(3, free(3)))).toBeNull();
    expect(uncountedLine(cache(3, free(2)))).toMatch(/^1 friend joined but doesn’t count/);
    expect(uncountedLine(cache(3))).toBeNull();
  });

  it('works out when a month would end', () => {
    expect(nextMonthEnds(free(5), 1000)).toBe(1000 + 30 * 86_400_000);
    expect(nextMonthEnds({ ...free(5), rewardEndsAt: 5000 }, 1000)).toBe(5000 + 30 * 86_400_000);
  });

  it('only promises free months while there are some', () => {
    expect(canEarnMonths(null)).toBe(true);
    expect(canEarnMonths(cache(0))).toBe(false);
    expect(canEarnMonths(cache(5, free(5)))).toBe(true);
    expect(canEarnMonths(cache(15, free(15)))).toBe(false);
  });

  it('shares the code, the link and what the friend gets', () => {
    const text = inviteMessage('ABC234', 40, 3);
    expect(text).toContain('ABC234');
    expect(text).toContain('https://otterlyfit.emmanbuilds.com');
    expect(text).not.toMatch(/free month|Pro|—/);
  });
});

describe('the server’s reply', () => {
  const reply = (status: number, body: unknown) => async () => ({ ok: status < 400, status, json: async () => body }) as Response;
  const old = { code: 'abc234', qualifiedCount: 2, pendingCount: 1, bonusClamsEarned: 80, inviteOutfitUnlocked: true, redeemed: null };
  beforeEach(async () => {
    await clearAllSecureKeys();
    await setCloudSessionToken('t');
    await setCloudUserKey('u');
  });

  it('works without free months', async () => {
    const status = await fetchReferralStatus({ fetchImpl: reply(200, old) });
    expect(status).toMatchObject({ code: 'ABC234', qualifiedCount: 2 });
    expect(status).not.toHaveProperty('freeMonths');
    expect(monthAchievements(status!.freeMonths)).toEqual([]);
  });

  it('reads free months', async () => {
    expect((await fetchReferralStatus({ fetchImpl: reply(200, { ...old, ...free(6) }) }))!.freeMonths).toEqual(free(6));
  });

  it('says why a month didn’t start', async () => {
    expect(await startFreeMonth({ fetchImpl: reply(200, { ok: true, rewardEndsAt: 99 }) })).toEqual({ ok: true, rewardEndsAt: 99 });
    expect(await startFreeMonth({ fetchImpl: reply(400, { ok: false, reason: 'has_plan' }) })).toMatchObject({ ok: false, message: expect.stringContaining('when your plan ends') });
    expect(await startFreeMonth({ fetchImpl: reply(404, {}) })).toMatchObject({ ok: false, message: expect.stringContaining('internet') });
  });
});

describe('friend badges and rewards', () => {
  it.each([
    [0, []],
    [1, ['raft_starter']],
    [2, ['raft_starter']],
    [3, ['raft_starter', 'good_company']],
    [4, ['raft_starter', 'good_company']],
    [5, ['raft_starter', 'good_company', 'full_raft']],
    [14, ['raft_starter', 'good_company', 'full_raft']],
    [15, ['raft_starter', 'good_company', 'full_raft', 'otter_colony']],
  ])('%i friends', (qualifiedFriends, ids) => {
    expect(badgesFor({ qualifiedFriends }).earnedIds).toEqual(ids.map((id) => `badge-${id}`));
  });

  it('counts a day of sharing once, up to what the badges need', () => {
    let state: JourneyState = firstState(computeJourney([], TODAY));
    const share = (day: string) => {
      const sharedOn = withShare(state, day);
      if (sharedOn) state = { ...state, sharedOn };
      return sharedOn !== null;
    };
    expect(share('2026-12-01')).toBe(true);
    expect(share('2026-12-01')).toBe(false);
    expect(badgesFor({ shareDays: state.sharedOn!.length }).earnedIds).toEqual(['badge-show_and_tell']);
    for (let day = 2; day <= 9; day += 1) share(`2026-12-0${day}`);
    expect(badgesFor({ shareDays: state.sharedOn!.length }).earnedIds).not.toContain('badge-storyteller');
    share('2026-12-10');
    expect(badgesFor({ shareDays: state.sharedOn!.length }).earnedIds).toContain('badge-storyteller');
    expect(share('2026-12-11')).toBe(false);
    expect(parseJourneyState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('leaves out sharing badges on a phone that can’t tell, unless already earned', () => {
    const ids = (extra: object) => badgesFor({ countsShares: false, ...extra }).badges.map((badge) => badge.id);
    expect(ids({})).not.toContain('show_and_tell');
    expect(ids({ shareDays: 1 })).toContain('show_and_tell');
    expect(ids({ shareDays: 1 })).not.toContain('storyteller');
    expect(badgesFor({}).badges).toHaveLength(BADGE_DEFS.length);
  });

  it('unlocks the pup at 5 friends and the cap at 15, never with clams', () => {
    const [pup, cap] = [findShopItem('pet:raft_pup')!, findShopItem('outfit:captain_cap')!];
    const has = (item: typeof pup, qualifiedFriends?: number) =>
      isItemUnlocked(item, { journey: null, ownedIds: new Set([item.id]), inviteOutfitUnlocked: true, qualifiedFriends });
    expect([has(pup), has(pup, 4), has(pup, 5)]).toEqual([false, false, true]);
    expect([has(cap), has(cap, 14), has(cap, 15)]).toEqual([false, false, true]);
    const state: JourneyState = { v: 1, celebrated: [], outfit: 'captain_cap', pet: 'raft_pup' };
    expect(wornLook(state, null, new Set(), true, 15)).toMatchObject({ outfit: 'captain_cap', pet: 'raft_pup' });
    expect(wornLook(state, null, new Set(), true, 5)).toMatchObject({ outfit: undefined, pet: 'raft_pup' });
    expect(wornLook(state, null, new Set(), true)).toMatchObject({ outfit: undefined, pet: undefined });
  });

  it('celebrates each ready month once', () => {
    const journey = computeJourney([], TODAY);
    const state = firstState(journey);
    expect(monthAchievements(free(4))).toEqual([]);
    const ids = newAchievements(state, journey, monthAchievements(free(5)));
    expect(ids).toEqual(['month-1']);
    expect(describeCelebration(ids, journey, BADGE_DEFS)).toMatchObject({ freeMonth: true, title: 'You earned a free month!' });
    const seen = { ...state, celebrated: ids };
    expect(newAchievements(seen, journey, monthAchievements(free(9)))).toEqual([]);
    expect(newAchievements(seen, journey, monthAchievements(free(10, 1)))).toEqual(['month-2']);
    // Months already used, as after a reinstall, have nothing left to start.
    expect(monthAchievements(free(10, 2))).toEqual([]);
  });
});

describe('the card on Today', () => {
  const due = (card?: object, extra: object = {}) => isFriendCardDue({ today: TODAY, loggedYesterday: true, totalDays: 5, card, ...extra });
  it('comes after a logged day, at most every 14 days, and can be closed for good', () => {
    expect(due()).toBe(true);
    expect(due(undefined, { loggedYesterday: false })).toBe(false);
    expect(due(undefined, { totalDays: 2 })).toBe(false);
    expect(due({ shownOn: TODAY })).toBe(true);
    expect(due({ shownOn: '2026-12-13' })).toBe(false);
    expect(due({ shownOn: '2026-12-12' })).toBe(true);
    expect(due({ shownOn: '2026-01-01', hidden: true })).toBe(false);
  });
});
