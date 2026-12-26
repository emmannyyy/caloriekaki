/**
 * Keeps the app quick: a tab nobody can see doesn't redraw, a tick shows before it's saved,
 * and one small change doesn't read the whole history again.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createElement, useContext, useState, type ReactElement } from 'react';
import { InMemoryRepository } from '../src/db/repository';
import { InMemoryWorkoutRepo, SplitWorkoutRepo } from '../src/db/workoutRepo';
import { AppContext, AppProvider, bumpHabitLog, useApp, type AppContextValue } from '../src/context/AppContext';
import { TabPane } from '../src/components/TabPane';
import type { MealLog, WorkoutSession } from '../src/types';
import { render } from './support/fabric';

jest.mock('react-native/setup-env', () => ({}));
jest.mock('react-native/react-private-interface', () => require('./support/fabric').privateInterface);
jest.mock('react-native', () => ({
  Platform: { OS: 'web', select: (spec: Record<string, unknown>) => spec.web ?? spec.default },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  StyleSheet: { create: (styles: unknown) => styles },
  View: require('./support/fabric').host('RCTView'),
}));
jest.mock('../src/components/kaki', () => ({ KakiMotion: require('react').createContext(true) }));

const { act } = require('react') as typeof import('react');

/** Waits for reads and saves that are under way. */
const settle = async (ready: () => boolean = () => true) => {
  for (let turn = 0; turn < 200; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    if (turn > 5 && ready()) return;
  }
  throw new Error('Never settled');
};

describe('tabs that are out of sight', () => {
  const setUp = async () => {
    const renders = { left: 0, right: 0 };
    const seen = { left: '', right: '' };
    const state: Partial<Record<'left' | 'right', (n: number) => void>> = {};
    const local = { left: 0, right: 0 };
    function Screen({ side }: { side: 'left' | 'right' }) {
      renders[side] += 1;
      seen[side] = (useContext(AppContext) as unknown as { word: string }).word;
      const [count, setCount] = useState(0);
      local[side] = count;
      state[side] = setCount;
      return null;
    }
    const tree = (word: string, active: 'left' | 'right', covered = false): ReactElement =>
      createElement(
        AppContext.Provider,
        { value: words(word) },
        ...(['left', 'right'] as const).map((side) =>
          createElement(TabPane, { key: side, active: active === side, covered, children: createElement(Screen, { side }) }),
        ),
      );
    // The same object for the same word, as the real context is.
    const cache = new Map<string, AppContextValue>();
    const words = (word: string) => {
      if (!cache.has(word)) cache.set(word, { word } as unknown as AppContextValue);
      return cache.get(word)!;
    };
    const view = render(tree('one', 'left'));
    await view.mounted;
    const reset = () => Object.assign(renders, { left: 0, right: 0 });
    return { view, tree, renders, seen, state, local, reset };
  };

  it('are not redrawn when the app changes, and catch up when shown', async () => {
    const t = await setUp();
    t.reset();
    await t.view.update(t.tree('two', 'left'));
    expect(t.renders).toEqual({ left: 1, right: 0 });
    expect(t.seen.right).toBe('one');

    t.reset();
    await t.view.update(t.tree('two', 'right'));
    expect(t.renders).toEqual({ left: 0, right: 1 });
    expect(t.seen.right).toBe('two');
    await t.view.unmount();
  });

  it('are not redrawn by a tab switch when nothing changed for them', async () => {
    const t = await setUp();
    await t.view.update(t.tree('one', 'right'));
    t.reset();
    await t.view.update(t.tree('one', 'left'));
    expect(t.renders.right).toBe(0);
    await t.view.unmount();
  });

  it('keep their own state and timers working', async () => {
    const t = await setUp();
    await act(async () => t.state.right!(3));
    expect(t.local.right).toBe(3);
    await t.view.unmount();
  });

  it('leaves the screen alone while a sheet opens over it', async () => {
    const t = await setUp();
    t.reset();
    await t.view.update(t.tree('one', 'left', true));
    expect(t.renders.left).toBe(0);
    await t.view.unmount();
  });
});

describe('the app data', () => {
  let app: AppContextValue;
  let view: ReturnType<typeof render>;

  function Probe() {
    app = useApp();
    return null;
  }

  const start = async () => {
    view = render(createElement(AppProvider, null, createElement(Probe)));
    await view.mounted;
    await settle(() => !app.isLoading);
    await settle();
  };
  const water = () => app.habitLogs.find((log) => log.habitId === 'habit-water')?.count ?? 0;
  const spyReads = () => ({
    meals: jest.spyOn(InMemoryRepository.prototype, 'getAllMeals'),
    workouts: jest.spyOn(InMemoryWorkoutRepo.prototype, 'listRecentWorkouts'),
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    if (view) await view.unmount();
  });

  it('reads the history once at launch', async () => {
    const reads = spyReads();
    await start();
    expect(reads.meals).toHaveBeenCalledTimes(1);
    expect(reads.workouts).toHaveBeenCalledTimes(1);
  });

  it('shows a tick before it is saved, without reading the history again', async () => {
    await start();
    const reads = spyReads();
    const save = InMemoryRepository.prototype.toggleOrIncrementHabit;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(InMemoryRepository.prototype, 'toggleOrIncrementHabit').mockImplementation(async function (this: InMemoryRepository, ...args) {
      await held;
      return save.apply(this, args);
    });

    let done: Promise<unknown> = Promise.resolve();
    await act(async () => {
      done = Promise.all([app.toggleHabit('habit-water', 1), app.toggleHabit('habit-water', 1)]);
    });
    expect(water()).toBe(2);

    // A full reload arriving before the save must not take the tick away.
    let reload: Promise<void> = Promise.resolve();
    await act(async () => {
      reload = app.refreshData();
    });
    expect(water()).toBe(2);

    await act(async () => {
      release();
      await Promise.all([done, reload]);
    });
    expect(water()).toBe(2);
    expect((await app.repo.getHabitLogsByDate(app.selectedDateKey))[0].count).toBe(2);
    expect(reads.meals).toHaveBeenCalledTimes(1); // Only the reload asked for above.
  });

  it('puts the tick back when it could not be saved', async () => {
    await start();
    jest.spyOn(InMemoryRepository.prototype, 'toggleOrIncrementHabit').mockRejectedValue(new Error('disk full'));
    await act(async () => {
      await expect(app.toggleHabit('habit-water', 1)).rejects.toThrow('disk full');
    });
    expect(water()).toBe(0);
  });

  it('keeps the day on screen when an older, slower reload finishes late', async () => {
    await start();
    const read = InMemoryRepository.prototype.getAllMeals;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(InMemoryRepository.prototype, 'getAllMeals').mockImplementationOnce(async function (this: InMemoryRepository) {
      await held;
      return read.apply(this);
    });
    let reload: Promise<void> = Promise.resolve();
    await act(async () => {
      reload = app.refreshData();
    });
    await act(async () => app.shiftSelectedDate(-1));
    await settle(() => app.todaySummary.dateKey === app.selectedDateKey);
    await act(async () => {
      release();
      await reload;
    });
    expect(app.todaySummary.dateKey).toBe(app.selectedDateKey);
  });

  it('saves a meal without reading the workouts again, and changes day without reading either', async () => {
    await start();
    const reads = spyReads();
    const day = app.selectedDateKey;
    const meal: MealLog = {
      id: 'speed-meal',
      loggedAt: `${day}T12:00:00+08:00`,
      dateKey: day,
      mealType: 'lunch',
      title: 'Cai fan',
      totalCalories: 600,
      totalProteinG: 30,
      totalCarbsG: 70,
      totalFatG: 20,
      uncertaintyPct: 10,
      aiProvider: 'local_heuristic',
      aiModel: 'test',
      items: [],
    };
    await act(async () => app.saveMeal(meal));
    expect(app.todaySummary.totalCalories).toBe(600);
    expect(app.allMeals).toHaveLength(1);
    expect(app.streakDays).toBe(1);
    expect(reads.workouts).not.toHaveBeenCalled();

    reads.meals.mockClear();
    await act(async () => app.shiftSelectedDate(-1));
    await settle(() => app.todaySummary.dateKey === app.selectedDateKey);
    expect(app.todaySummary.meals).toHaveLength(0);
    await act(async () => app.shiftSelectedDate(1));
    await settle(() => app.todaySummary.dateKey === day);
    expect(app.todaySummary.meals).toHaveLength(1);
    expect(reads.meals).not.toHaveBeenCalled();
    expect(reads.workouts).not.toHaveBeenCalled();
    await view.unmount();
  });
});

describe('small pieces', () => {
  it('counts a habit the way the database will', () => {
    const one = bumpHabitLog([], 'h', '2026-12-26', 1);
    expect(one.map((log) => log.count)).toEqual([1]);
    expect(bumpHabitLog(one, 'h', '2026-12-26', -5)).toEqual([]);
    expect(bumpHabitLog([], 'h', '2026-12-26', -1)).toEqual([]);
  });

  it('lists workout days without reading the sessions, even when Health is unreadable', async () => {
    const main = new InMemoryWorkoutRepo();
    const health = new InMemoryWorkoutRepo();
    const session = (id: string, dateKey: string) =>
      ({ id, dateKey, loggedAt: `${dateKey}T10:00:00+08:00`, category: 'gym', title: 'x', durationMin: 1, caloriesBurned: 1, xpEarned: 0, exercises: [] }) as WorkoutSession;
    await main.saveWorkoutSession(session('a', '2026-12-24'));
    await health.saveWorkoutSession(session('b', '2026-12-25'));
    const split = new SplitWorkoutRepo(main, health);
    await split.listWorkoutDateKeys(); // The one-off move of imported rows reads everything.
    const full = jest.spyOn(main, 'listAllWorkouts');
    expect((await split.listWorkoutDateKeys()).sort()).toEqual(['2026-12-24', '2026-12-25']);
    expect(full).not.toHaveBeenCalled();
    jest.spyOn(health, 'listWorkoutDateKeys').mockRejectedValue(new Error('locked'));
    expect(await split.listWorkoutDateKeys()).toEqual(['2026-12-24']);
  });
});
