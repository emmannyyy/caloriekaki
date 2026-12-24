import type { WorkoutSession } from '../types';

/** The workouts Kaki may be told about. Apple Health data stays on the phone, so anything linked to it is left out. */
export function workoutsForCoach(sessions: readonly WorkoutSession[], dateKey: string) {
  return sessions
    .filter((entry) => entry.dateKey === dateKey && !entry.health)
    .map(({ id, title, durationMin, caloriesBurned }) => ({ id, title, durationMin, caloriesBurned }));
}
