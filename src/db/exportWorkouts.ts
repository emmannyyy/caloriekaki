/**
 * Apple Health data stays on the phone, so it isn't in the file someone exports.
 * Workouts that only exist because Health had them are left out. One logged here
 * that a watch also measured keeps what was typed, without the watch's numbers.
 */
import { estimateWorkoutCalories } from '../services/workoutEngine';
import type { WorkoutLogStub, WorkoutSession } from '../types';

/** Only the length and kind go into it. A typical adult, since nobody's weight is in this file. */
const TYPICAL_KG = 70;

export function workoutForExport(workout: WorkoutLogStub): WorkoutLogStub[] {
  let envelope: { v?: number; session?: WorkoutSession };
  try {
    envelope = JSON.parse(workout.exercisesJson ?? '{}') as typeof envelope;
  } catch {
    return [workout];
  }
  const { session } = envelope;
  if (!session?.health) return [workout];
  if (session.health.imported) return [];
  const { health: _watch, runMetrics, ...typed } = session;
  const caloriesBurned = estimateWorkoutCalories(session.category, session.durationMin, TYPICAL_KG, 'moderate');
  const { avgHr: _measured, ...run } = runMetrics ?? {};
  return [{
    ...workout,
    caloriesBurned,
    exercisesJson: JSON.stringify({ ...envelope, session: { ...typed, caloriesBurned, ...(runMetrics ? { runMetrics: run } : {}) } }),
  }];
}
