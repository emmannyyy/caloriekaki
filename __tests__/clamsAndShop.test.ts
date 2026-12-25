import { describe, expect, it } from '@jest/globals';
import { InMemoryRepository, getSgtDateKey } from '../src/db/repository';
import { DEFAULT_GOALS, DEFAULT_HABITS } from '../src/db/schema';
import { computeBadges } from '../src/features/journey/badges';
import { CLAM_RULES, computeClams, STREAK_CLAM_REWARDS } from '../src/features/journey/clams';
import { computeJourney } from '../src/features/journey/engine';
import { findShopItem, isItemUnlocked, ownedItemIdsFromLedger, SHOP_ITEMS } from '../src/features/journey/shop';
import { computeWeeklyVibe } from '../src/features/journey/weeklyVibe';
import type { ClamLedgerEntry, HabitLog, MealLog, WorkoutSession } from '../src/types';

const TODAY = '2026-12-25';

function makeMeal(overrides: Partial<MealLog> & { id: string; dateKey: string }): MealLog {
  return {
    loggedAt: `${overrides.dateKey}T12:00:00+08:00`,
    mealType: 'lunch',
    title: 'Chicken rice',
    totalCalories: 600,
    totalProteinG: 40,
    totalCarbsG: 70,
    totalFatG: 16,
    uncertaintyPct: 10,
    aiProvider: 'local_heuristic',
    aiModel: 'test',
    items: [],
    ...overrides,
  };
}

function makeWorkout(id: string, dateKey: string, extra: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id,
    loggedAt: `${dateKey}T18:00:00+08:00`,
    dateKey,
    category: 'gym',
    title: 'Upper body',
    durationMin: 45,
    caloriesBurned: 300,
    xpEarned: 50,
    exercises: [],
    ...extra,
  };
}

function makeWaterLog(dateKey: string, count = 8): HabitLog {
  return {
    id: `wl-${dateKey}`,
    habitId: 'habit-water',
    dateKey,
    count,
    updatedAt: `${dateKey}T20:00:00Z`,
  };
}

describe('clams currency maths', () => {
  it('caps daily meals at +4, workouts at +3, protein at +3, and water at +2 (12/day)', () => {
    const meals = [
      makeMeal({ id: 'm1', dateKey: TODAY, totalProteinG: 50 }),
      makeMeal({ id: 'm2', dateKey: TODAY, totalProteinG: 50 }),
      makeMeal({ id: 'm3', dateKey: TODAY, totalProteinG: 50 }),
      makeMeal({ id: 'm4', dateKey: TODAY, totalProteinG: 10 }), // over cap
      makeMeal({ id: 'm5', dateKey: TODAY, totalProteinG: 10 }), // over cap
    ];
    const workouts = [makeWorkout('w1', TODAY), makeWorkout('w2', TODAY)]; // capped 1/day
    const habitLogs = [makeWaterLog(TODAY, 8)];
    const journey = computeJourney([TODAY], TODAY);
    const clams = computeClams({
      meals,
      workouts,
      habitLogs,
      habits: DEFAULT_HABITS,
      goals: { proteinG: 140 },
      journey,
      badges: { earnedClams: 0 },
      ledger: [],
      todayDateKey: TODAY,
    });
    expect(clams.todayEarned).toBe(
      CLAM_RULES.firstMeal + CLAM_RULES.secondMeal + CLAM_RULES.thirdMeal + CLAM_RULES.proteinHit + CLAM_RULES.waterHit + CLAM_RULES.workout,
    );
    expect(clams.todayEarned).toBe(12);
    expect(clams.balance).toBe(12);
  });

  it('ignores future dates, invalid dates, and never rewards low calorie intake', () => {
    const meals = [
      makeMeal({ id: 'future', dateKey: '2026-12-26', totalCalories: 500, totalProteinG: 150 }),
      makeMeal({ id: 'invalid', dateKey: '2026-02-29', totalCalories: 500, totalProteinG: 150 }),
      makeMeal({ id: 'tiny', dateKey: TODAY, totalCalories: 100, totalProteinG: 5 }),
    ];
    const clams = computeClams({
      meals,
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: { proteinG: 140 },
      journey: computeJourney([TODAY, '2026-12-26'], TODAY),
      badges: { earnedClams: 0 },
      ledger: [],
      todayDateKey: TODAY,
    });
    // Only the 1 meal logged today (+2), zero deficit/low-kcal bonus, zero future/invalid credit
    expect(clams.earned).toBe(2);
    expect(clams.breakdown.protein).toBe(0);
  });

  it('handles SGT midnight boundary accurately', () => {
    const beforeMidnight = new Date('2026-12-24T15:59:59Z');
    const afterMidnight = new Date('2026-12-24T16:00:00Z');
    expect(getSgtDateKey(beforeMidnight)).toBe('2026-12-24');
    expect(getSgtDateKey(afterMidnight)).toBe('2026-12-25');
    const meals = [makeMeal({ id: 'm1', dateKey: '2026-12-24' })];
    const journey = computeJourney(['2026-12-24'], getSgtDateKey(beforeMidnight));
    const atBefore = computeClams({
      meals,
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: { proteinG: 140 },
      journey,
      badges: { earnedClams: 0 },
      ledger: [],
      todayDateKey: getSgtDateKey(beforeMidnight),
    });
    const atAfter = computeClams({
      meals,
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: { proteinG: 140 },
      journey: computeJourney(['2026-12-24'], getSgtDateKey(afterMidnight)),
      badges: { earnedClams: 0 },
      ledger: [],
      todayDateKey: getSgtDateKey(afterMidnight),
    });
    expect(atBefore.todayEarned).toBe(2);
    expect(atAfter.todayEarned).toBe(0);
    expect(atAfter.earned).toBe(2);
  });

  it('recalculates on backfill, streak breaks, and deletions without negative balances', () => {
    const days = ['2026-12-20', '2026-12-21', '2026-12-22']; // 3-day streak
    const meals = days.map((d, i) => makeMeal({ id: `m${i}`, dateKey: d, totalProteinG: 40 }));
    const journey3 = computeJourney(days, TODAY);
    expect(journey3.best).toBe(3);

    const ledger: ClamLedgerEntry[] = [
      { id: 'sp-1', kind: 'spend', itemId: 'accessory:kopi_cup', amount: 15, createdAt: `${TODAY}T10:00:00Z` },
    ];
    const badges = computeBadges({
      meals,
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: DEFAULT_GOALS,
      journey: journey3,
      todayDateKey: TODAY,
    });
    const beforeDelete = computeClams({
      meals,
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: DEFAULT_GOALS,
      journey: journey3,
      badges,
      ledger,
      todayDateKey: TODAY,
    });
    expect(beforeDelete.breakdown.streaks).toBe(STREAK_CLAM_REWARDS[3]);
    expect(beforeDelete.balance).toBe(beforeDelete.earned - 15);

    // Delete all meals — balance clamps at 0 and owned item stays owned in ledger
    const afterDelete = computeClams({
      meals: [],
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: DEFAULT_GOALS,
      journey: computeJourney([], TODAY),
      badges: { earnedClams: 0 },
      ledger,
      todayDateKey: TODAY,
    });
    expect(afterDelete.earned).toBe(0);
    expect(afterDelete.spent).toBe(15);
    expect(afterDelete.balance).toBe(0);
    expect(ownedItemIdsFromLedger(ledger).has('accessory:kopi_cup')).toBe(true);
  });
});

describe('shop ledger, export/import, and weekly vibe', () => {
  it('persists clam spend ledger in export/import and clears on wipe', async () => {
    const repo = new InMemoryRepository();
    const entry: ClamLedgerEntry = {
      id: 'spend-1',
      kind: 'spend',
      itemId: 'pet:kingfisher',
      amount: 45,
      createdAt: `${TODAY}T08:00:00Z`,
    };
    await repo.recordClamSpend(entry);
    await repo.recordClamSpend(entry); // idempotent
    expect(await repo.listClamLedger()).toHaveLength(1);

    const bundle = await repo.exportAllData();
    expect(bundle.clamLedger).toHaveLength(1);

    const restored = new InMemoryRepository();
    await restored.importBundle(bundle);
    expect(await restored.listClamLedger()).toEqual([entry]);

    await restored.wipeAllLocalData();
    expect(await restored.listClamLedger()).toEqual([]);
  });

  it('keeps streak-only and invite-only items separate from clam shop items', () => {
    const empty = computeJourney([], TODAY);
    const owned = new Set<string>(['outfit:singlet', 'background:hawker']);
    expect(isItemUnlocked(findShopItem('outfit:crown')!, { journey: empty, ownedIds: owned, inviteOutfitUnlocked: false })).toBe(false);
    expect(isItemUnlocked(findShopItem('outfit:singlet')!, { journey: empty, ownedIds: owned, inviteOutfitUnlocked: false })).toBe(true);
    expect(isItemUnlocked(findShopItem('background:hawker')!, { journey: empty, ownedIds: owned, inviteOutfitUnlocked: false })).toBe(true);
    expect(isItemUnlocked(findShopItem('outfit:buddy_scarf')!, { journey: empty, ownedIds: owned, inviteOutfitUnlocked: false })).toBe(false);
    expect(isItemUnlocked(findShopItem('outfit:buddy_scarf')!, { journey: empty, ownedIds: owned, inviteOutfitUnlocked: true })).toBe(true);
    expect(SHOP_ITEMS.filter((i) => i.slot === 'background')).toHaveLength(6);
  });

  it('computes kind weekly vibes without punishing low calories', () => {
    const rested = computeWeeklyVibe({ meals: [], workouts: [], activeDateKeys: [], goals: { proteinG: 140 }, todayDateKey: TODAY });
    expect(rested.vibe).toBe('rested');
    expect(rested.shortLine).not.toMatch(/fail|lazy|miss|fat|skinny|bad/i);

    const cozy = computeWeeklyVibe({
      meals: [makeMeal({ id: 'm1', dateKey: TODAY, totalCalories: 100 })],
      workouts: [],
      activeDateKeys: [TODAY],
      goals: { proteinG: 140 },
      todayDateKey: TODAY,
    });
    expect(cozy.vibe).toBe('cozy');

    const steady = computeWeeklyVibe({
      meals: [],
      workouts: [],
      activeDateKeys: ['2026-12-23', '2026-12-24', TODAY],
      goals: { proteinG: 140 },
      todayDateKey: TODAY,
    });
    expect(steady.vibe).toBe('steady');

    const radiant = computeWeeklyVibe({
      meals: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', TODAY].map((d, i) => makeMeal({ id: `r${i}`, dateKey: d })),
      workouts: [],
      activeDateKeys: [],
      goals: { proteinG: 140 },
      todayDateKey: TODAY,
    });
    expect(radiant.vibe).toBe('radiant');
  });
});
