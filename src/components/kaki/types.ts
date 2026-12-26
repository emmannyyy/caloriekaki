/** What Kaki is doing. Each pose has its own body drawing. */
export type KakiPose =
  | 'idle'
  | 'wave'
  | 'cheer'
  | 'lift'
  | 'run'
  | 'eat'
  | 'think'
  | 'sleep'
  | 'float';

/** The face, separate from the pose. */
export type KakiMood = 'happy' | 'proud' | 'focused' | 'sleepy' | 'worried' | 'wow';

/** Kaki grows with the person's total active days and never shrinks back. */
export type KakiStage = 'pup' | 'paddler' | 'athlete' | 'champion' | 'legend';

/** Things Kaki can wear, unlocked by milestones, the clam shop, or bringing friends. */
export type KakiOutfit =
  | 'headband'
  | 'cap'
  | 'shades'
  | 'towel'
  | 'apron'
  | 'medal'
  | 'hoodie'
  | 'cape'
  | 'crown'
  | 'singlet'
  | 'bucket_hat'
  | 'batik'
  | 'hawker_tee'
  | 'raincoat'
  | 'buddy_scarf'
  | 'captain_cap';

/** Hand-held or wrist extras bought in Kaki's shop. */
export type KakiAccessory =
  | 'kopi_cup'
  | 'water_bottle'
  | 'kettlebell'
  | 'ezlink'
  | 'boba'
  | 'smartwatch';

/** Companion pets from Kaki's shop. `raft_pup` comes from bringing friends. */
export type KakiPet =
  | 'kingfisher'
  | 'baby_otter'
  | 'mynah'
  | 'hornbill'
  | 'community_cat'
  | 'raft_pup';

/** Singapore scenes behind Kaki, bought in Kaki's shop. */
export type KakiBackground =
  | 'void_deck'
  | 'hawker'
  | 'ecp'
  | 'mrt'
  | 'bukit_timah'
  | 'marina_bay';

/** Gentle aura based on the last 7 days — never body-shaming or calorie-deficit based. */
export type WeeklyVibe = 'radiant' | 'steady' | 'cozy' | 'rested';

export interface KakiProps {
  size: number;
  pose?: KakiPose;
  mood?: KakiMood;
  stage?: KakiStage;
  outfit?: KakiOutfit;
  accessory?: KakiAccessory;
  pet?: KakiPet;
  background?: KakiBackground;
  vibe?: WeeklyVibe;
  /** Head only, for avatars. The pose still sets the look, e.g. `think`. */
  face?: boolean;
  /** Gentle looping motion. Always off when the phone has Reduce Motion on. */
  animated?: boolean;
  /** Seconds of motion before Kaki settles into the still drawing, so an open screen costs nothing. */
  rest?: number;
  /** Drawn as a dark shape, for things not unlocked yet. */
  silhouette?: boolean;
}
