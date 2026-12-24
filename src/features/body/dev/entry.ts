/**
 * Opens the app with a made-up person, for looking at the Body and run screens in the
 * simulator. Bundle this file instead of index.ts:
 *   npx expo export:embed --platform ios --dev false --entry-file src/features/body/dev/entry.ts ...
 * Then switch people with otterlyfit://train?sample=garmin (see PROFILES), and
 * otterlyfit://train?narrow=1 squeezes the app to iPhone SE width.
 */
import { registerRootComponent } from 'expo';
import { createElement, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import App from '../../../../App';
import { addDaysToDateKey, ExpoSqliteRepository, getSgtDateKey } from '../../../db/repository';
import { ExpoSqliteWorkoutRepo } from '../../../db/workoutRepo';
import { listWeightLogs, upsertWeightLog } from '../../../services/adaptiveTdee';
import { updateTrainStore } from '../../../services/trainStore';
import type { MealLog, WorkoutSession } from '../../../types';
import { saveRunRecording } from '../../running/storage/runRecordings';
import { setBodyReader } from '../reader';
import { body } from '../store';
import { sampleRuns } from './runs';
import { PROFILES, sampleReader } from './samples';

setBodyReader(sampleReader('watch'));

function pick(url: string | null | undefined): void {
  const name = PROFILES.find((profile) => url?.includes(`sample=${profile}`));
  if (!name) return;
  setBodyReader(sampleReader(name));
  body.clear();
  void body.openFull();
}

/** Four weeks of food, weigh-ins and workouts, so "This week" has something to say. */
async function seedLog(): Promise<void> {
  const today = getSgtDateKey();
  const meals = new ExpoSqliteRepository('caloriekaki.db');
  const workouts = new ExpoSqliteWorkoutRepo(undefined, 'caloriekaki.db');
  for (let ago = 1; ago <= 34; ago += 1) {
    const day = addDaysToDateKey(today, -ago);
    const protein = 95 + ((ago * 37) % 60);
    const calories = 1750 + ((ago * 53) % 400);
    if (ago <= 28 && ago % 6 !== 0) {
      await meals.saveMeal({
        id: `sample-day-${day}`, loggedAt: `${day}T12:30:00+08:00`, dateKey: day, mealType: 'lunch', title: 'Sample day', totalCalories: calories,
        totalProteinG: protein, totalCarbsG: 210, totalFatG: 60, uncertaintyPct: 10, aiProvider: 'local_heuristic', aiModel: 'sample', items: [],
      } as MealLog);
    }
    if (ago % 2 === 1) {
      await workouts.saveWorkoutSession({
        id: `sample-workout-${day}`, loggedAt: `${day}T19:00:00+08:00`, dateKey: day, category: 'gym', title: 'Strength', durationMin: 48,
        caloriesBurned: 260, xpEarned: 40, exercises: [],
      } as WorkoutSession);
    }
  }
  for (const { run, session } of sampleRuns()) {
    await saveRunRecording(run);
    await workouts.saveWorkoutSession(session);
  }
  if ((await listWeightLogs()).length === 0) for (let ago = 27; ago >= 0; ago -= 3) await upsertWeightLog(71.4 + ago * 0.04, addDaysToDateKey(today, -ago), 'health');
}

void updateTrainStore((store) => ({ health: { ...store.health, connected: true, lastSync: store.health.lastSync ?? Date.now() } }));
void seedLog().catch(() => undefined);
void Linking.getInitialURL().then(pick);
Linking.addEventListener('url', ({ url }) => pick(url));

function Frame() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => url.includes('narrow=') && setNarrow(url.includes('narrow=1')));
    return () => sub.remove();
  }, []);
  return createElement(View, { style: { flex: 1, alignSelf: 'center', width: narrow ? 320 : '100%' } }, createElement(App));
}
registerRootComponent(Frame);
