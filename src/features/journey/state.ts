/** The few choices about the journey that can't be worked out from the logs. */
import type { KakiOutfit } from '../../components/kaki/types';
import { achievementsOf, isOutfitUnlocked, OUTFITS, type Journey } from './engine';

export interface JourneyState {
  v: 1;
  /** Achievement ids already shown, so each is celebrated once. */
  celebrated: string[];
  outfit: KakiOutfit | 'none';
  /** Missing until chosen; then it follows the meal reminders. */
  reminders?: boolean;
  /** The evening reminder was already offered. */
  askedReminders?: boolean;
}

/** What someone has already reached is taken as seen, so an update never replays it. */
export function firstState(journey: Journey): JourneyState {
  return { v: 1, celebrated: achievementsOf(journey), outfit: 'none' };
}

/** Reads saved or imported data; null when it isn't usable. */
export function parseJourneyState(value: unknown): JourneyState | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<JourneyState>;
  if (!Array.isArray(raw.celebrated)) return null;
  return {
    v: 1,
    celebrated: raw.celebrated.filter((id): id is string => typeof id === 'string'),
    outfit: raw.outfit === 'none' || OUTFITS.some((entry) => entry.id === raw.outfit) ? raw.outfit! : 'none',
    ...(typeof raw.reminders === 'boolean' ? { reminders: raw.reminders } : {}),
    ...(raw.askedReminders === true ? { askedReminders: true } : {}),
  };
}

export const newAchievements = (state: JourneyState, journey: Journey): string[] =>
  achievementsOf(journey).filter((id) => !state.celebrated.includes(id));

/** The outfit on show. An outfit locked again by deleted logs comes back with them. */
export function wornOutfit(state: JourneyState | null, journey: Journey | null): KakiOutfit | undefined {
  const outfit = state?.outfit ?? 'none';
  // With nothing picked, Kaki wears the gear of the current stage.
  return outfit !== 'none' && journey && isOutfitUnlocked(outfit, journey) ? outfit : undefined;
}
