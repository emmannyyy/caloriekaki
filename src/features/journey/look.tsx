import { createContext, useContext } from 'react';
import {
  Kaki,
  type KakiAccessory,
  type KakiBackground,
  type KakiOutfit,
  type KakiPet,
  type KakiProps,
  type KakiStage,
  type WeeklyVibe,
} from '../../components/kaki';
import type { ReferralCache } from '../../types';
import type { BadgeEvaluation } from './badges';
import type { ClamSummary } from './clams';
import type { ShopSlot } from './shop';
import type { WeeklyVibeResult } from './weeklyVibe';

export type JourneyTab = 'journey' | 'shop' | 'badges' | 'recap' | 'invite';
export type RecapCardFormat = '4:5' | '9:16';

export interface KakiLook {
  stage: KakiStage;
  outfit: KakiOutfit | undefined;
  accessory: KakiAccessory | undefined;
  pet: KakiPet | undefined;
  background: KakiBackground | undefined;
  vibe: WeeklyVibe;
}

export interface JourneyContextValue {
  look: KakiLook;
  wear: (outfit: KakiOutfit | 'none') => void;
  equip: (slot: ShopSlot, key: string | 'none') => void;
  buyItem: (itemId: string) => Promise<boolean>;
  clams: ClamSummary;
  badges: BadgeEvaluation;
  weeklyVibe: WeeklyVibeResult;
  ownedItemIds: ReadonlySet<string>;
  referralStatus: ReferralCache | null;
  refreshReferrals: (ensureSession?: boolean) => Promise<ReferralCache | null>;
  applyInviteCode: (rawCode: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  /** Asks first, then starts a free month and refreshes the plan. */
  startMonth: () => void;
  startingMonth: boolean;
  /** They have Pro some other way, so free months wait. */
  hasOtherPlan: boolean;
  /** Call when the phone says a picture was shared. Counts once a day. */
  noteShared: () => void;
  friendCard: { due: boolean; markShown: () => void; hide: () => void };
  sheetOpen: boolean;
  openJourney: (tab?: JourneyTab, options?: { recapFormat?: RecapCardFormat }) => void;
  closeJourney: () => void;
  /** True only when reminders are wanted and the phone allows them. */
  remindersOn: boolean;
  setReminders: (on: boolean) => Promise<void>;
  /** A celebration is on screen or about to be. */
  celebrating: boolean;
}

const EMPTY_CLAMS: ClamSummary = {
  earned: 0,
  spent: 0,
  balance: 0,
  todayEarned: 0,
  breakdown: { meals: 0, protein: 0, water: 0, workouts: 0, streaks: 0, badges: 0, referrals: 0 },
};

const EMPTY_BADGES: BadgeEvaluation = { badges: [], earnedIds: [], earnedClams: 0 };
const EMPTY_VIBE: WeeklyVibeResult = {
  vibe: 'cozy',
  activeDays: 0,
  workoutDays: 0,
  proteinDays: 0,
  badgeLabel: 'Cosy',
  shortLine: 'Whenever you’re ready, Kaki’s here.',
};
const EMPTY_OWNED: ReadonlySet<string> = new Set();

export const JourneyContext = createContext<JourneyContextValue>({
  look: { stage: 'pup', outfit: undefined, accessory: undefined, pet: undefined, background: undefined, vibe: 'cozy' },
  wear: () => undefined,
  equip: () => undefined,
  buyItem: async () => false,
  clams: EMPTY_CLAMS,
  badges: EMPTY_BADGES,
  weeklyVibe: EMPTY_VIBE,
  ownedItemIds: EMPTY_OWNED,
  referralStatus: null,
  refreshReferrals: async () => null,
  applyInviteCode: async () => ({ ok: false, message: 'Unavailable' }),
  startMonth: () => undefined,
  startingMonth: false,
  hasOtherPlan: false,
  noteShared: () => undefined,
  friendCard: { due: false, markShown: () => undefined, hide: () => undefined },
  sheetOpen: false,
  openJourney: () => undefined,
  closeJourney: () => undefined,
  remindersOn: false,
  setReminders: async () => undefined,
  celebrating: false,
});

export const useJourney = () => useContext(JourneyContext);

/** How this person's Kaki looks: grown to their stage, with equipped outfit, gear, pet, scene & weekly vibe. */
export const useKakiLook = () => useJourney().look;

/** Kaki with that look already on. Pass `bare` to omit pet/background in compact spots. */
export function MyKaki({ bare = false, ...props }: KakiProps & { bare?: boolean }) {
  const { stage, outfit, accessory, pet, background, vibe } = useKakiLook();
  return (
    <Kaki
      stage={stage}
      outfit={outfit}
      accessory={bare ? undefined : accessory}
      pet={bare ? undefined : pet}
      background={bare ? undefined : background}
      vibe={bare ? undefined : vibe}
      {...props}
    />
  );
}
