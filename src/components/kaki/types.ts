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

/** Things Kaki can wear, unlocked by milestones. */
export type KakiOutfit =
  | 'headband'
  | 'cap'
  | 'shades'
  | 'towel'
  | 'apron'
  | 'medal'
  | 'hoodie'
  | 'cape'
  | 'crown';

export interface KakiProps {
  size: number;
  pose?: KakiPose;
  mood?: KakiMood;
  stage?: KakiStage;
  outfit?: KakiOutfit;
  /** Head only, for avatars. The pose still sets the look, e.g. `think`. */
  face?: boolean;
  /** Gentle looping motion. Always off when the phone has Reduce Motion on. */
  animated?: boolean;
  /** Seconds of motion before Kaki settles into the still drawing, so an open screen costs nothing. */
  rest?: number;
  /** Drawn as a dark shape, for things not unlocked yet. */
  silhouette?: boolean;
}
