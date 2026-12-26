import { ACTIVITIES, findActivity, POPULAR_SPORTS, sportsToOffer } from '../src/data/activities';
import { calculateBiometricPlan } from '../src/services/biometrics';
import { buildFallbackOnboardingPlan } from '../src/services/cloudSession';
import { getQuickLogDefaults, orderActivitiesByRecent } from '../src/services/dayLog';
import { sessionToExerciseType } from '../src/services/healthConnectMapper';
import type { UserBiometrics } from '../src/types';

const person: UserBiometrics = {
  sex: 'female', age: 27, heightCm: 162, currentWeightKg: 56, targetWeightKg: 54, activityLevel: 'moderate', goalType: 'lose_fat',
  weeklyRateKg: -0.25, trainingStyles: [], sports: ['Tennis', 'Pilates'], eatBackWorkouts: false,
  sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: false }, bmrKcal: 1250, tdeeKcal: 1940,
};

describe('sports in the plan', () => {
  it('offers tennis and pilates straight away, and everything else after one tap', () => {
    expect(sportsToOffer([], false)).toEqual(expect.arrayContaining(['Tennis', 'Pilates', 'Badminton']));
    const all = sportsToOffer(['Golf'], true);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(ACTIVITIES.map((item) => item.name).sort());
  });

  it('keeps a chosen sport in view even when it is not a popular one', () => {
    expect(sportsToOffer(['Golf'], false)).toContain('Golf');
  });

  it('every sport is known, and no word means two of them', () => {
    for (const name of POPULAR_SPORTS) expect(findActivity(name)?.name).toBe(name);
    const words = ACTIVITIES.flatMap((item) => [item.name.toLowerCase(), ...(item.aliases ?? [])]);
    expect(words.filter((word, i) => words.indexOf(word) !== i)).toEqual([]);
    expect(findActivity('ping pong')?.name).toBe('Table tennis');
  });

  it('mentions them in the plan, and works for plans made before sports', () => {
    expect(buildFallbackOnboardingPlan(person).dailyStrategy.join(' ')).toContain('your tennis and pilates sessions');
    const { sports: _sports, ...older } = person;
    expect(buildFallbackOnboardingPlan({ ...older, trainingStyles: ['gym'] }).dailyStrategy.join(' ')).toMatch(/Anchor your week/);
    expect(calculateBiometricPlan(older).goals.waterMl).toBeLessThanOrEqual(calculateBiometricPlan(person).goals.waterMl!);
  });

  it('puts them first when logging exercise', () => {
    expect(orderActivitiesByRecent([], undefined, person.sports).slice(0, 2).map((item) => item.name)).toEqual(['Tennis', 'Pilates']);
    expect(orderActivitiesByRecent([], undefined, person.sports)).toHaveLength(ACTIVITIES.length);
    expect(getQuickLogDefaults([], 56, undefined, person.sports).activity.name).toBe('Tennis');
    expect(getQuickLogDefaults([], 56).activity.name).toBe('Walk');
  });

  it('names new sports properly in Health Connect', () => {
    expect(sessionToExerciseType({ category: 'other', activity: 'Table tennis' })).toBe(75);
  });
});
