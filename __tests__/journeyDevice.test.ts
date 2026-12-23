import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { MealLog } from '../src/types';

/* The real SQL on a real SQLite, and the reminder scheduling against a fake phone. */

// Jest's own resolver doesn't know this built-in module yet.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const db = new DatabaseSync(':memory:');
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => db.exec(sql),
    runAsync: async (sql: string, args: never[] = []) => db.prepare(sql).run(...args),
    getAllAsync: async (sql: string, args: never[] = []) => db.prepare(sql).all(...args),
    getFirstAsync: async (sql: string, args: never[] = []) => db.prepare(sql).get(...args) ?? null,
    withTransactionAsync: async (work: () => Promise<void>) => work(),
  }),
}), { virtual: true });

const scheduled = new Map<string, { kind: string; date?: Date }>();
let granted = true;
let prompts = 0;
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: () => undefined,
  setNotificationChannelAsync: async () => undefined,
  getPermissionsAsync: async () => ({ granted, canAskAgain: true }),
  requestPermissionsAsync: async () => {
    prompts += 1;
    return { granted };
  },
  getAllScheduledNotificationsAsync: async () =>
    [...scheduled].map(([identifier, { kind }]) => ({ identifier, content: { data: { kind } } })),
  cancelScheduledNotificationAsync: async (id: string) => void scheduled.delete(id),
  scheduleNotificationAsync: async (request: { identifier: string; content: { data: { kind: string } }; trigger: { date: Date } }) => {
    scheduled.set(request.identifier, { kind: request.content.data.kind, date: request.trigger.date });
  },
}), { virtual: true });

import { ExpoSqliteRepository } from '../src/db/repository';
import { syncJourneyReminders } from '../src/services/notifications';

afterAll(() => db.close());

describe('SQLite', () => {
  it('counts meal and workout days, and saves, exports, imports and wipes the choices', async () => {
    const repo = new ExpoSqliteRepository();
    const meal = {
      id: 'm1', dateKey: '2026-12-23', loggedAt: '2026-12-23T12:00:00+08:00', mealType: 'lunch', title: 'Fish soup',
      totalCalories: 300, totalProteinG: 20, totalCarbsG: 20, totalFatG: 5, uncertaintyPct: 5,
      aiProvider: 'local_heuristic', aiModel: '', items: [],
    } as MealLog;
    await repo.saveMeal(meal);
    await repo.saveMeal({ ...meal, id: 'm2' });
    db.exec("INSERT INTO workouts (id, logged_at, date_key, title, activity_type) VALUES ('w1', '', '2026-12-24', 'Run', 'run')");
    expect((await repo.getActiveDateKeys()).sort()).toEqual(['2026-12-23', '2026-12-24']);
    expect(await repo.getStreakDays('2026-12-24')).toBe(2);

    expect(await repo.getJourneyState()).toBeNull();
    const state = { v: 1 as const, celebrated: ['streak-3'], outfit: 'cap' as const };
    await repo.saveJourneyState(state);
    const bundle = await repo.exportAllData();
    expect(bundle.journey).toEqual(state);
    await repo.wipeAllLocalData();
    expect(await repo.getJourneyState()).toBeNull();
    expect(await repo.getActiveDateKeys()).toEqual([]);
    await repo.importBundle(bundle);
    expect(await repo.getJourneyState()).toEqual(state);
    expect(await repo.getStreakDays('2026-12-24')).toBe(2);
    await repo.importBundle({ ...bundle, journey: undefined });
    expect(await repo.getJourneyState()).toBeNull();
  });
});

describe('scheduling', () => {
  const reminder = (dateKey: string) => ({ dateKey, at: new Date(`${dateKey}T20:30:00+08:00`), title: 't', body: 'b' });

  beforeEach(() => {
    scheduled.clear();
    scheduled.set('dinner', { kind: 'meal_nudge' });
    granted = true;
  });

  it('replaces only its own reminders', async () => {
    await syncJourneyReminders([reminder('2026-12-24'), reminder('2026-12-26')]);
    await syncJourneyReminders([reminder('2026-12-25')]);
    expect([...scheduled.keys()]).toEqual(['dinner', 'journey-2026-12-25']);
    await syncJourneyReminders([]);
    expect([...scheduled.keys()]).toEqual(['dinner']);
  });

  it('ends on the newest plan when several logs come at once', async () => {
    await Promise.all([
      syncJourneyReminders([reminder('2026-12-24')]),
      syncJourneyReminders([reminder('2026-12-25')]),
      syncJourneyReminders([reminder('2026-12-26')]),
    ]);
    expect([...scheduled.keys()]).toEqual(['dinner', 'journey-2026-12-26']);
  });

  it('never asks for permission', async () => {
    granted = false;
    await syncJourneyReminders([reminder('2026-12-24')]);
    expect([...scheduled.keys()]).toEqual(['dinner']);
    expect(prompts).toBe(0);
  });
});
