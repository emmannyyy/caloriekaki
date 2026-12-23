import type { FitnessGoalType } from '../types';

/** A sensible first target for a goal. Follows the weight typed in until the person sets their own. */
export function defaultTargetWeight(goal: FitnessGoalType, currentKg: number): number {
  const half = (value: number) => Math.round(value * 2) / 2;
  if (goal === 'lose_fat') return Math.max(35, half(currentKg - 5));
  if (goal === 'recomp') return Math.max(35, half(currentKg - 1));
  if (goal === 'lean_bulk') return Math.min(220, half(currentKg + 4));
  return currentKg;
}

/** Why a goal and target weight can't both be right, or null when they agree. */
export function targetProblem(goal: FitnessGoalType, currentKg: number, targetKg: number): string | null {
  if (goal === 'lose_fat' && targetKg >= currentKg) {
    return `To lose fat, pick a target below your ${currentKg.toFixed(1)} kg, or choose another goal.`;
  }
  if (goal === 'lean_bulk' && targetKg <= currentKg) {
    return `To build muscle, pick a target above your ${currentKg.toFixed(1)} kg, or choose another goal.`;
  }
  return null;
}

/** Reads a typed goal: kept as it was when empty, and held to a sane range otherwise. */
export function readGoalNumber(typed: string, current: number, min: number, max: number): number {
  const value = Number.parseInt(typed, 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : current;
}
