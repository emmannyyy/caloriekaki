/**
 * Unified Kaki Shop catalog across outfits, accessories, companion pets, and
 * Singapore backgrounds.
 *
 * Streak outfits remain unlocked purely by active days / best streak so streaks
 * keep their meaning. `buddy_scarf` unlocks exclusively through verified invites,
 * and so do the two `friends` items, which need more of them.
 */
import type {
  KakiAccessory,
  KakiBackground,
  KakiOutfit,
  KakiPet,
} from '../../components/kaki/types';
import type { ClamLedgerEntry } from '../../types';
import { isOutfitUnlocked, OUTFITS, unlockText, type Journey } from './engine';

export type ShopSlot = 'outfit' | 'accessory' | 'pet' | 'background';
export type ShopSource = 'streak' | 'shop' | 'invite' | 'friends';

export interface ShopItem {
  id: string;
  slot: ShopSlot;
  key: KakiOutfit | KakiAccessory | KakiPet | KakiBackground;
  name: string;
  shortDesc: string;
  source: ShopSource;
  price: number;
  streakText?: string;
  /** Friends who have to finish their days first. Only for `friends` items. */
  friends?: number;
}

const STREAK_DESCS: Record<string, string> = {
  headband: 'Starter training band',
  towel: 'Fresh off the track',
  cap: 'Morning run ready',
  shades: 'Cool under SG sun',
  apron: 'Hawker stall chef',
  medal: 'Earned every rep',
  hoodie: 'Air-con MRT comfy',
  cape: 'Hero of the river',
  crown: 'Legend of the holt',
};

const STREAK_ITEMS: ShopItem[] = OUTFITS.map((entry) => ({
  id: `outfit:${entry.id}`,
  slot: 'outfit',
  key: entry.id,
  name: entry.name,
  shortDesc: STREAK_DESCS[entry.id] ?? unlockText(entry),
  source: 'streak',
  price: 0,
  streakText: entry.at === 0 ? 'Included' : unlockText(entry),
}));

export const SHOP_ITEMS: ReadonlyArray<ShopItem> = [
  ...STREAK_ITEMS,
  // Shop outfits
  { id: 'outfit:singlet', slot: 'outfit', key: 'singlet', name: 'PT Singlet', shortDesc: 'Classic olive training singlet', source: 'shop', price: 25 },
  { id: 'outfit:bucket_hat', slot: 'outfit', key: 'bucket_hat', name: 'Bucket Hat', shortDesc: 'Shade for midday walks', source: 'shop', price: 28 },
  { id: 'outfit:hawker_tee', slot: 'outfit', key: 'hawker_tee', name: 'Kopitiam Tee', shortDesc: 'Cream tee with kopi emblem', source: 'shop', price: 35 },
  { id: 'outfit:batik', slot: 'outfit', key: 'batik', name: 'Batik Shirt', shortDesc: 'Weekend heritage print', source: 'shop', price: 42 },
  { id: 'outfit:raincoat', slot: 'outfit', key: 'raincoat', name: 'Raincoat', shortDesc: 'Monsoon-proof yellow coat', source: 'shop', price: 50 },
  // Invite-only outfit
  { id: 'outfit:buddy_scarf', slot: 'outfit', key: 'buddy_scarf', name: 'Squad Scarf', shortDesc: 'Invite 1 friend (3 active days)', source: 'invite', price: 0 },
  { id: 'outfit:captain_cap', slot: 'outfit', key: 'captain_cap', name: 'Captain’s Cap', shortDesc: 'Gold, for a crew of 15 friends', source: 'friends', price: 0, friends: 15 },

  // Accessories
  { id: 'accessory:kopi_cup', slot: 'accessory', key: 'kopi_cup', name: 'Kopi Cup', shortDesc: 'Morning fuel in hand', source: 'shop', price: 15 },
  { id: 'accessory:water_bottle', slot: 'accessory', key: 'water_bottle', name: 'Water Bottle', shortDesc: 'Always hydrated, lah', source: 'shop', price: 18 },
  { id: 'accessory:ezlink', slot: 'accessory', key: 'ezlink', name: 'EZ-Link Card', shortDesc: 'Beep and go anywhere', source: 'shop', price: 20 },
  { id: 'accessory:kettlebell', slot: 'accessory', key: 'kettlebell', name: 'Kettlebell', shortDesc: 'Ready for a quick swing', source: 'shop', price: 22 },
  { id: 'accessory:smartwatch', slot: 'accessory', key: 'smartwatch', name: 'Fitness Watch', shortDesc: 'Tracks every step', source: 'shop', price: 24 },
  { id: 'accessory:boba', slot: 'accessory', key: 'boba', name: 'Boba Cup', shortDesc: 'Siu dai treat time', source: 'shop', price: 26 },

  // Companion pets
  { id: 'pet:mynah', slot: 'pet', key: 'mynah', name: 'Javan Mynah', shortDesc: 'Hawker centre regular', source: 'shop', price: 40 },
  { id: 'pet:kingfisher', slot: 'pet', key: 'kingfisher', name: 'Kingfisher', shortDesc: 'Bright riverside buddy', source: 'shop', price: 45 },
  { id: 'pet:community_cat', slot: 'pet', key: 'community_cat', name: 'Void Deck Cat', shortDesc: 'Chill neighbourhood ginger', source: 'shop', price: 55 },
  { id: 'pet:baby_otter', slot: 'pet', key: 'baby_otter', name: 'Baby Otter', shortDesc: 'Lil river sidekick', source: 'shop', price: 60 },
  { id: 'pet:hornbill', slot: 'pet', key: 'hornbill', name: 'Hornbill', shortDesc: 'Rare treetop visitor', source: 'shop', price: 75 },
  { id: 'pet:raft_pup', slot: 'pet', key: 'raft_pup', name: 'Raft Pup', shortDesc: 'Joins you at 5 friends', source: 'friends', price: 0, friends: 5 },

  // Singapore backgrounds
  { id: 'background:void_deck', slot: 'background', key: 'void_deck', name: 'Void Deck', shortDesc: 'HDB chess table & breeze', source: 'shop', price: 30 },
  { id: 'background:hawker', slot: 'background', key: 'hawker', name: 'Hawker Centre', shortDesc: 'Warm stalls & hanging lamps', source: 'shop', price: 35 },
  { id: 'background:ecp', slot: 'background', key: 'ecp', name: 'East Coast Park', shortDesc: 'Golden sunset by the sea', source: 'shop', price: 40 },
  { id: 'background:mrt', slot: 'background', key: 'mrt', name: 'MRT Platform', shortDesc: 'Late-evening train arrival', source: 'shop', price: 45 },
  { id: 'background:bukit_timah', slot: 'background', key: 'bukit_timah', name: 'Bukit Timah', shortDesc: 'Misty jungle trail hike', source: 'shop', price: 50 },
  { id: 'background:marina_bay', slot: 'background', key: 'marina_bay', name: 'Marina Bay', shortDesc: 'City lights at night', source: 'shop', price: 65 },
];

export const SHOP_OUTFIT_KEYS = SHOP_ITEMS.filter((i) => i.slot === 'outfit').map((i) => i.key as KakiOutfit);
export const SHOP_ACCESSORY_KEYS = SHOP_ITEMS.filter((i) => i.slot === 'accessory').map((i) => i.key as KakiAccessory);
export const SHOP_PET_KEYS = SHOP_ITEMS.filter((i) => i.slot === 'pet').map((i) => i.key as KakiPet);
export const SHOP_BACKGROUND_KEYS = SHOP_ITEMS.filter((i) => i.slot === 'background').map((i) => i.key as KakiBackground);

export function shopItemsBySlot(slot: ShopSlot): ShopItem[] {
  return SHOP_ITEMS.filter((item) => item.slot === slot);
}

export function findShopItem(itemId: string): ShopItem | undefined {
  return SHOP_ITEMS.find((item) => item.id === itemId);
}

/** Items with a net positive spend in the SQLite ledger remain owned forever. */
export function ownedItemIdsFromLedger(ledger: readonly ClamLedgerEntry[]): Set<string> {
  const net = new Map<string, number>();
  for (const entry of ledger) {
    const delta = entry.kind === 'spend' ? 1 : -1;
    net.set(entry.itemId, (net.get(entry.itemId) ?? 0) + delta);
  }
  const owned = new Set<string>();
  for (const [itemId, count] of net.entries()) {
    if (count > 0) owned.add(itemId);
  }
  return owned;
}

export function isItemUnlocked(
  item: ShopItem,
  ctx: {
    journey: Journey | null;
    ownedIds: ReadonlySet<string>;
    inviteOutfitUnlocked: boolean;
    /** From the server, like the scarf. */
    qualifiedFriends?: number;
  },
): boolean {
  if (item.source === 'streak') {
    return ctx.journey ? isOutfitUnlocked(item.key as KakiOutfit, ctx.journey) : item.key === 'headband';
  }
  if (item.source === 'invite') {
    return ctx.inviteOutfitUnlocked;
  }
  if (item.source === 'friends') {
    return (ctx.qualifiedFriends ?? 0) >= (item.friends ?? Infinity);
  }
  return ctx.ownedIds.has(item.id);
}
