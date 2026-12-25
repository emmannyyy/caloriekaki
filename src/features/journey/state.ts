/** The few choices about the journey that can't be worked out from the logs. */
import type { KakiAccessory, KakiBackground, KakiOutfit, KakiPet } from '../../components/kaki/types';
import { achievementsOf, isOutfitUnlocked, type Journey } from './engine';
import { findShopItem, isItemUnlocked, SHOP_ACCESSORY_KEYS, SHOP_BACKGROUND_KEYS, SHOP_OUTFIT_KEYS, SHOP_PET_KEYS } from './shop';

export interface JourneyState {
  v: 1;
  /** Achievement ids already shown, so each is celebrated once. */
  celebrated: string[];
  outfit: KakiOutfit | 'none';
  accessory?: KakiAccessory | 'none';
  pet?: KakiPet | 'none';
  background?: KakiBackground | 'none';
  /** True once pre-existing badge ids were marked seen on upgrade so they don't replay. */
  badgesSeeded?: boolean;
  /** Missing until chosen; then it follows the meal reminders. */
  reminders?: boolean;
  /** The evening reminder was already offered. */
  askedReminders?: boolean;
}

/** What someone has already reached is taken as seen, so an update never replays it. */
export function firstState(journey: Journey, badgeIds: readonly string[] = []): JourneyState {
  return {
    v: 1,
    celebrated: [...achievementsOf(journey), ...badgeIds],
    outfit: 'none',
    badgesSeeded: true,
  };
}

/** Reads saved or imported data; null when it isn't usable. */
export function parseJourneyState(value: unknown): JourneyState | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<JourneyState>;
  if (!Array.isArray(raw.celebrated)) return null;
  const outfit = raw.outfit === 'none' || SHOP_OUTFIT_KEYS.includes(raw.outfit as KakiOutfit) ? raw.outfit! : 'none';
  const accessory = raw.accessory === 'none' || SHOP_ACCESSORY_KEYS.includes(raw.accessory as KakiAccessory) ? raw.accessory : undefined;
  const pet = raw.pet === 'none' || SHOP_PET_KEYS.includes(raw.pet as KakiPet) ? raw.pet : undefined;
  const background = raw.background === 'none' || SHOP_BACKGROUND_KEYS.includes(raw.background as KakiBackground) ? raw.background : undefined;
  return {
    v: 1,
    celebrated: raw.celebrated.filter((id): id is string => typeof id === 'string'),
    outfit,
    ...(accessory !== undefined ? { accessory } : {}),
    ...(pet !== undefined ? { pet } : {}),
    ...(background !== undefined ? { background } : {}),
    ...(raw.badgesSeeded === true ? { badgesSeeded: true } : {}),
    ...(typeof raw.reminders === 'boolean' ? { reminders: raw.reminders } : {}),
    ...(raw.askedReminders === true ? { askedReminders: true } : {}),
  };
}

export const newAchievements = (
  state: JourneyState,
  journey: Journey,
  badgeIds: readonly string[] = [],
): string[] => {
  const all = [...achievementsOf(journey), ...badgeIds];
  return all.filter((id) => !state.celebrated.includes(id));
};

/** The outfit on show. An outfit locked again by deleted logs comes back with them. */
export function wornOutfit(
  state: JourneyState | null,
  journey: Journey | null,
  ownedIds: ReadonlySet<string> = new Set(),
  inviteOutfitUnlocked = false,
): KakiOutfit | undefined {
  const outfit = state?.outfit ?? 'none';
  if (outfit === 'none') return undefined;
  const item = findShopItem(`outfit:${outfit}`);
  if (item) {
    return isItemUnlocked(item, { journey, ownedIds, inviteOutfitUnlocked }) ? outfit : undefined;
  }
  return journey && isOutfitUnlocked(outfit, journey) ? outfit : undefined;
}

export function wornLook(
  state: JourneyState | null,
  journey: Journey | null,
  ownedIds: ReadonlySet<string>,
  inviteOutfitUnlocked: boolean,
): {
  outfit: KakiOutfit | undefined;
  accessory: KakiAccessory | undefined;
  pet: KakiPet | undefined;
  background: KakiBackground | undefined;
} {
  const outfit = wornOutfit(state, journey, ownedIds, inviteOutfitUnlocked);
  const accessory =
    state?.accessory && state.accessory !== 'none' && ownedIds.has(`accessory:${state.accessory}`)
      ? state.accessory
      : undefined;
  const pet =
    state?.pet && state.pet !== 'none' && ownedIds.has(`pet:${state.pet}`)
      ? state.pet
      : undefined;
  const background =
    state?.background && state.background !== 'none' && ownedIds.has(`background:${state.background}`)
      ? state.background
      : undefined;
  return { outfit, accessory, pet, background };
}
