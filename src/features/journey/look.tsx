import { createContext, useContext } from 'react';
import { Kaki, type KakiOutfit, type KakiProps, type KakiStage } from '../../components/kaki';

export interface JourneyContextValue {
  look: { stage: KakiStage; outfit: KakiOutfit | undefined };
  wear: (outfit: KakiOutfit | 'none') => void;
  openJourney: () => void;
  closeJourney: () => void;
  /** True only when reminders are wanted and the phone allows them. */
  remindersOn: boolean;
  setReminders: (on: boolean) => Promise<void>;
  /** A celebration is on screen or about to be. */
  celebrating: boolean;
}

export const JourneyContext = createContext<JourneyContextValue>({
  look: { stage: 'pup', outfit: undefined },
  wear: () => undefined,
  openJourney: () => undefined,
  closeJourney: () => undefined,
  remindersOn: false,
  setReminders: async () => undefined,
  celebrating: false,
});

export const useJourney = () => useContext(JourneyContext);

/** How this person's Kaki looks: grown to their stage, in the outfit they picked. */
export const useKakiLook = () => useJourney().look;

/** Kaki with that look already on. */
export function MyKaki(props: KakiProps) {
  const { stage, outfit } = useKakiLook();
  return <Kaki stage={stage} outfit={outfit} {...props} />;
}
