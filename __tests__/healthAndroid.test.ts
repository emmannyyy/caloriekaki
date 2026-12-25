import { describe, expect, it, jest } from '@jest/globals';
import {
  androidSourceName,
  bucketDailySamples,
  bucketHeartRateHalfHours,
  dayKeyForSample,
  exerciseTypeToActivity,
  mapNutritionRecord,
  mapSleepSessionToSamples,
  mapWeightRecord,
  OUR_ANDROID_PACKAGE,
  sessionToExerciseType,
  UNSUPPORTED_ANDROID_METRICS,
} from '../src/services/healthConnectMapper';
import { FoodWriter, type FoodStore, type Ledger, type LedgerStore } from '../src/services/healthWriter';
import {
  biometricShortCopy,
  healthCardSubtitleCopy,
  healthDevices,
  healthPlatformName,
  keystoreName,
  noPasscodeMessage,
  openHealthAppLabel,
  phoneLabel,
  vaultHeroSubtitleCopy,
  vaultLockSubCopy,
  vaultOnboardingCopy,
} from '../src/services/platformCopy';
import { SLEEP_VALUE } from '../src/features/body/sleep';
import type { MealLog } from '../src/types';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

describe('healthConnectMapper', () => {
  it('maps Android package origins to readable names', () => {
    expect(androidSourceName('com.sec.android.app.shealth')).toBe('Samsung Health');
    expect(androidSourceName('com.fitbit.FitbitMobile')).toBe('Fitbit');
    expect(androidSourceName('com.google.android.apps.fitness')).toBe('Google Fit');
    expect(androidSourceName('com.garmin.android.apps.connectmobile')).toBe('Garmin Connect');
    expect(androidSourceName('com.whoop.android')).toBe('WHOOP');
    expect(androidSourceName('com.ouraring.oura')).toBe('Oura');
    expect(androidSourceName('com.polar.flow')).toBe('Polar');
    expect(androidSourceName('com.huami.watch.hmwatchmanager')).toBe('Zepp');
    expect(androidSourceName('com.coros.coros')).toBe('COROS');
    expect(androidSourceName('com.strava')).toBe('Strava');
    expect(androidSourceName(OUR_ANDROID_PACKAGE)).toBe('Otterly Fit');
    expect(androidSourceName('com.example.mytracker')).toBe('Mytracker');
    expect(androidSourceName(undefined)).toBe('Health Connect');
  });

  it('maps ExerciseType integers to and from Otterly Fit workout categories', () => {
    expect(exerciseTypeToActivity(56)).toBe('running');
    expect(exerciseTypeToActivity(57)).toBe('running');
    expect(exerciseTypeToActivity(70)).toBe('traditionalStrengthTraining');
    expect(exerciseTypeToActivity(79)).toBe('walking');
    expect(exerciseTypeToActivity(8)).toBe('cycling');
    expect(exerciseTypeToActivity(74)).toBe('swimming');
    expect(exerciseTypeToActivity(36)).toBe('highIntensityIntervalTraining');
    expect(exerciseTypeToActivity(2)).toBe('badminton');
    expect(exerciseTypeToActivity(64)).toBe('soccer');
    expect(exerciseTypeToActivity(5)).toBe('basketball');
    expect(exerciseTypeToActivity(76)).toBe('tennis');
    expect(exerciseTypeToActivity(37)).toBe('hiking');
    expect(exerciseTypeToActivity(83)).toBe('yoga');
    expect(exerciseTypeToActivity(48)).toBe('pilates');
    expect(exerciseTypeToActivity(51)).toBe('climbing');
    expect(exerciseTypeToActivity(16)).toBe('cardioDance');
    expect(exerciseTypeToActivity(11)).toBe('boxing');
    expect(exerciseTypeToActivity(54)).toBe('rowing');
    expect(exerciseTypeToActivity(25)).toBe('elliptical');
    expect(exerciseTypeToActivity(69)).toBe('stairs');
    expect(exerciseTypeToActivity(999)).toBe('other');

    expect(sessionToExerciseType({ category: 'running' })).toBe(56);
    expect(sessionToExerciseType({ category: 'gym' })).toBe(70);
    expect(sessionToExerciseType({ category: 'revel' })).toBe(9);
    expect(sessionToExerciseType({ category: 'hyrox' })).toBe(36);
    expect(sessionToExerciseType({ category: 'bft' })).toBe(36);
    expect(sessionToExerciseType({ category: 'f45', f45Metrics: { classType: 'Cardio' } })).toBe(36);
    expect(sessionToExerciseType({ category: 'f45', f45Metrics: { classType: 'Hybrid' } })).toBe(36);
    expect(sessionToExerciseType({ category: 'f45', f45Metrics: { classType: 'Strength' } })).toBe(70);
    expect(sessionToExerciseType({ category: 'ippt' })).toBe(36);
    expect(sessionToExerciseType({ category: 'other', activity: 'Badminton' })).toBe(2);
    expect(sessionToExerciseType({ category: 'other', activity: 'Swimming' })).toBe(74);
    expect(sessionToExerciseType({ category: 'other', activity: 'Pickleball' })).toBe(0);
    expect(sessionToExerciseType({ category: 'other', activity: 'UnknownSport' })).toBe(0);
  });

  it('maps staged and unstaged SleepSession records', () => {
    const staged = mapSleepSessionToSamples({
      startTime: '2026-12-23T15:00:00.000Z',
      endTime: '2026-12-23T23:00:00.000Z',
      metadata: { dataOrigin: 'com.sec.android.app.shealth' },
      stages: [
        { startTime: '2026-12-23T15:00:00.000Z', endTime: '2026-12-23T16:00:00.000Z', stage: 4 },
        { startTime: '2026-12-23T16:00:00.000Z', endTime: '2026-12-23T17:00:00.000Z', stage: 5 },
        { startTime: '2026-12-23T17:00:00.000Z', endTime: '2026-12-23T18:00:00.000Z', stage: 6 },
        { startTime: '2026-12-23T18:00:00.000Z', endTime: '2026-12-23T18:10:00.000Z', stage: 1 },
        { startTime: '2026-12-23T18:10:00.000Z', endTime: '2026-12-23T18:20:00.000Z', stage: 0 }, // UNKNOWN skipped
        { startTime: '2026-12-23T18:20:00.000Z', endTime: '2026-12-23T18:30:00.000Z', stage: 3 }, // OUT_OF_BED skipped
      ],
    });
    expect(staged.map((s) => s.value)).toEqual([
      SLEEP_VALUE.core,
      SLEEP_VALUE.deep,
      SLEEP_VALUE.rem,
      SLEEP_VALUE.awake,
    ]);
    expect(staged[0].source).toBe('Samsung Health');

    const unstaged = mapSleepSessionToSamples({
      startTime: '2026-12-23T15:00:00.000Z',
      endTime: '2026-12-23T22:00:00.000Z',
      metadata: { dataOrigin: 'com.whoop.android' },
    });
    expect(unstaged).toHaveLength(1);
    expect(unstaged[0].value).toBe(SLEEP_VALUE.asleep);
    expect(unstaged[0].source).toBe('WHOOP');
  });

  it('builds deterministic NutritionRecord and WeightRecord payloads', () => {
    const lunch = mapNutritionRecord(
      {
        id: 'meal:abc',
        dateKey: '2026-12-24',
        at: '2026-12-24T04:30:00.000Z', // 12:30 SGT → lunch (2)
        name: 'Chicken Rice',
        values: { kcal: 620, protein: 35, carbs: 70, fat: 20, fibre: 3, sugar: 4, sodium: 950 },
      },
      7,
    );
    expect(lunch).toMatchObject({
      recordType: 'Nutrition',
      mealType: 2,
      name: 'Chicken Rice',
      energy: { value: 620, unit: 'kilocalories' },
      protein: { value: 35, unit: 'grams' },
      totalCarbohydrate: { value: 70, unit: 'grams' },
      totalFat: { value: 20, unit: 'grams' },
      dietaryFiber: { value: 3, unit: 'grams' },
      sugar: { value: 4, unit: 'grams' },
      sodium: { value: 950, unit: 'milligrams' },
      metadata: {
        clientRecordId: 'otterlyfit:meal:abc',
        clientRecordVersion: 7,
        recordingMethod: 3,
      },
    });

    const weight = mapWeightRecord({ id: 'weight:2026-12-24', at: '2026-12-24T00:00:00.000Z' }, 71.2, 3);
    expect(weight).toEqual({
      recordType: 'Weight',
      time: '2026-12-24T00:00:00.000Z',
      weight: { value: 71.2, unit: 'kilograms' },
      metadata: {
        clientRecordId: 'otterlyfit:weight:2026-12-24',
        clientRecordVersion: 3,
        recordingMethod: 3,
      },
    });
  });

  it('buckets daily samples using SGT day, night, and halves rules', () => {
    expect(dayKeyForSample(new Date('2026-12-23T22:00:00+08:00'), 'night')).toEqual({ dateKey: '2026-12-24' });
    expect(dayKeyForSample(new Date('2026-12-24T07:00:00+08:00'), 'night')).toEqual({ dateKey: '2026-12-24' });
    expect(dayKeyForSample(new Date('2026-12-23T22:30:00+08:00'), 'halves')).toEqual({ dateKey: '2026-12-24', night: true });
    expect(dayKeyForSample(new Date('2026-12-24T06:00:00+08:00'), 'halves')).toEqual({ dateKey: '2026-12-24', night: true });
    expect(dayKeyForSample(new Date('2026-12-24T14:00:00+08:00'), 'halves')).toEqual({ dateKey: '2026-12-24', night: false });

    const avg = bucketDailySamples(
      [
        { time: new Date('2026-12-24T08:00:00+08:00'), value: 50, sourceId: 'a', source: 'Fitbit' },
        { time: new Date('2026-12-24T12:00:00+08:00'), value: 60, sourceId: 'a', source: 'Fitbit' },
      ],
      { take: 'average' },
    );
    expect(avg).toEqual([{ dateKey: '2026-12-24', value: 55, sourceId: 'a', source: 'Fitbit' }]);

    const latest = bucketDailySamples(
      [
        { time: new Date('2026-12-24T08:00:00+08:00'), value: 70.5, sourceId: 'a', source: 'Fitbit' },
        { time: new Date('2026-12-24T18:00:00+08:00'), value: 71.1, sourceId: 'a', source: 'Fitbit' },
      ],
      { take: 'latest' },
    );
    expect(latest[0].value).toBe(71.1);

    const sum = bucketDailySamples(
      [
        { time: new Date('2026-12-24T08:00:00+08:00'), value: 1200, sourceId: 'a', source: 'Fitbit' },
        { time: new Date('2026-12-24T18:00:00+08:00'), value: 800, sourceId: 'b', source: 'Samsung Health' },
      ],
      { take: 'sum' },
    );
    expect(sum).toEqual([{ dateKey: '2026-12-24', value: 2000, sourceId: 'all', source: 'Fitbit and Samsung Health' }]);
  });

  it('groups HeartRate records into 30-minute buckets per origin', () => {
    const buckets = bucketHeartRateHalfHours([
      {
        metadata: { dataOrigin: 'com.fitbit.FitbitMobile' },
        samples: [
          { time: '2026-12-24T00:05:00.000Z', beatsPerMinute: 60 },
          { time: '2026-12-24T00:25:00.000Z', beatsPerMinute: 70 },
          { time: '2026-12-24T00:35:00.000Z', beatsPerMinute: 80 },
        ],
      },
    ]);
    expect(buckets).toHaveLength(2);
    expect(buckets[0].value).toBe(65);
    expect(buckets[0].source).toBe('Fitbit');
    expect(buckets[1].value).toBe(80);
  });

  it('lists unsupported Health Connect metrics explicitly', () => {
    expect([...UNSUPPORTED_ANDROID_METRICS].sort()).toEqual(['exercise', 'hrRecovery', 'waist', 'walkingHr']);
  });
});

describe('FoodWriter Android whole-meal dispatch', () => {
  it('uses saveMeal and removeMeal when provided by FoodStore', async () => {
    const saveMeal = jest.fn(async () => undefined);
    const removeMeal = jest.fn(async (_entryId: string) => undefined);
    const save = jest.fn(async () => undefined);
    const store: FoodStore = {
      allowed: () => true,
      save,
      remove: jest.fn(async () => undefined),
      otherWeights: jest.fn(async () => []),
      saveMeal,
      removeMeal,
    };
    let savedLedger: Ledger = { written: {}, dirtyFrom: null };
    const ledgerStore: LedgerStore = {
      load: async () => ({ written: { ...savedLedger.written }, dirtyFrom: savedLedger.dirtyFrom }),
      save: async (next) => {
        savedLedger = { written: { ...next.written }, dirtyFrom: next.dirtyFrom };
      },
    };
    const writer = new FoodWriter(async () => store, ledgerStore);
    const meal: MealLog = {
      id: 'm1',
      dateKey: '2026-12-24',
      loggedAt: '2026-12-24T04:00:00.000Z',
      mealType: 'lunch',
      title: 'Ban Mian',
      items: [],
      totalCalories: 500,
      totalProteinG: 28,
      totalCarbsG: 62,
      totalFatG: 14,
      uncertaintyPct: 10,
      aiProvider: 'local_heuristic',
      aiModel: 'test',
    };

    await writer.sync({
      since: '2026-12-24',
      meals: async () => [meal],
      weights: async () => [],
      now: new Date('2026-12-24T05:00:00.000Z'),
    });
    expect(saveMeal).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();

    await writer.sync({
      since: '2026-12-24',
      meals: async () => [],
      weights: async () => [],
      now: new Date('2026-12-24T06:00:00.000Z'),
    });
    expect(removeMeal).toHaveBeenCalledWith('meal:m1');
  });
});

describe('healthAndroid decline handling', () => {
  it('distinguishes user declining Health Connect permissions from init failure', async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock('react-native-health-connect', () => ({
        initialize: jest.fn(async () => true),
        requestPermission: jest.fn(async () => []),
        getSdkStatus: jest.fn(async () => 3),
        SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
      }));
      const mod = require('../src/services/healthAndroid') as typeof import('../src/services/healthAndroid');
      expect(await mod.requestHealthAccessAndroid(false)).toBe(false);
      expect(mod.wasLastHealthAccessDeniedAndroid()).toBe(true);
    });
  });

  it('clears the declined flag when initialization fails', async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock('react-native-health-connect', () => ({
        initialize: jest.fn(async () => false),
        requestPermission: jest.fn(async () => []),
        getSdkStatus: jest.fn(async () => 1),
        SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
      }));
      const mod = require('../src/services/healthAndroid') as typeof import('../src/services/healthAndroid');
      expect(await mod.requestHealthAccessAndroid(false)).toBe(false);
      expect(mod.wasLastHealthAccessDeniedAndroid()).toBe(false);
    });
  });
});

describe('platformCopy on Android', () => {
  it('uses Android-native terms without Apple/iOS names', () => {
    expect(healthPlatformName()).toBe('Health Connect');
    expect(phoneLabel()).toBe('phone');
    expect(keystoreName()).toBe('Keystore');
    expect(openHealthAppLabel()).toBe('Open Health Connect');
    expect(biometricShortCopy()).not.toMatch(/Face ID|Touch ID/i);
    expect(vaultLockSubCopy()).not.toMatch(/Face ID|Touch ID/i);
    expect(vaultHeroSubtitleCopy()).not.toMatch(/Face ID|Touch ID|passcode/i);
    expect(vaultOnboardingCopy()).not.toMatch(/Face ID|Touch ID/i);
    expect(healthCardSubtitleCopy(true)).not.toMatch(/Apple Watch/i);
    expect(noPasscodeMessage()).not.toMatch(/iPhone|Face ID|Touch ID/i);
    expect(healthDevices().some((d) => d.name.includes('Galaxy Watch'))).toBe(true);
  });
});
