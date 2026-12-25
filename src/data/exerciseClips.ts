import { exerciseClipAssets, type ClipFiles } from './exerciseClipAssets';

/** Which clip shows each exercise. Close variations share one when the movement looks the same. */
const CLIPS: Record<string, string[]> = {
  'bench-press': ['gym-barbell-bench-press', 'gym-decline-barbell-bench-press', 'gym-close-grip-bench-press'],
  'incline-press': ['gym-incline-barbell-bench-press', 'gym-incline-dumbbell-press'],
  'dumbbell-bench-press': ['gym-dumbbell-bench-press'],
  'chest-fly': ['gym-dumbbell-fly'],
  'cable-crossover': ['gym-cable-crossover', 'gym-low-to-high-cable-fly'],
  'machine-chest-press': ['gym-machine-chest-press'],
  'pec-deck': ['gym-pec-deck'],
  'push-up': ['gym-push-up', 'gym-diamond-push-up', 'ippt-pushup-60s', 'ippt-pushup-pyramid'],
  dip: ['gym-chest-dip', 'gym-triceps-dip'],
  'landmine-press': ['gym-landmine-press'],
  deadlift: ['gym-deadlift'],
  'romanian-deadlift': ['gym-romanian-deadlift'],
  'barbell-row': ['gym-barbell-row', 'gym-pendlay-row', 'gym-t-bar-row'],
  'dumbbell-row': ['gym-one-arm-dumbbell-row'],
  'chest-supported-row': ['gym-chest-supported-row'],
  'pull-up': ['gym-pull-up', 'gym-chin-up'],
  'lat-pulldown': ['gym-lat-pulldown', 'gym-close-grip-pulldown'],
  'seated-cable-row': ['gym-seated-cable-row'],
  'straight-arm-pulldown': ['gym-straight-arm-pulldown'],
  'inverted-row': ['gym-inverted-row'],
  'back-squat': ['gym-back-squat', 'bft-strength', 'bft-pump', 'f45-strength'],
  'front-squat': ['gym-front-squat'],
  'goblet-squat': ['gym-goblet-squat', 'bft-balanced', 'bft-8wl'],
  'split-squat': ['gym-bulgarian-split-squat'],
  'walking-lunge': ['gym-walking-lunge'],
  'sandbag-lunge': ['hyrox-sandbag-lunges'],
  'leg-press': ['gym-leg-press'],
  'hack-squat': ['gym-hack-squat'],
  'leg-extension': ['gym-leg-extension'],
  'lying-leg-curl': ['gym-lying-leg-curl'],
  'seated-leg-curl': ['gym-seated-leg-curl'],
  'hip-thrust': ['gym-hip-thrust'],
  'standing-calf-raise': ['gym-standing-calf-raise'],
  'seated-calf-raise': ['gym-seated-calf-raise'],
  'overhead-press': ['gym-overhead-press'],
  'seated-shoulder-press': ['gym-seated-dumbbell-press', 'gym-arnold-press', 'gym-machine-shoulder-press'],
  'lateral-raise': ['gym-lateral-raise', 'gym-cable-lateral-raise'],
  'front-raise': ['gym-front-raise'],
  'rear-delt-fly': ['gym-rear-delt-fly'],
  'face-pull': ['gym-face-pull'],
  'upright-row': ['gym-upright-row'],
  shrug: ['gym-barbell-shrug'],
  'barbell-curl': ['gym-barbell-curl', 'gym-ez-bar-curl'],
  'dumbbell-curl': ['gym-dumbbell-curl', 'gym-hammer-curl', 'gym-incline-dumbbell-curl'],
  'preacher-curl': ['gym-preacher-curl'],
  'cable-curl': ['gym-cable-curl'],
  'skull-crusher': ['gym-skull-crusher'],
  'triceps-pushdown': ['gym-triceps-pushdown'],
  'overhead-triceps-extension': ['gym-overhead-triceps-extension'],
  'wrist-curl': ['gym-wrist-curl'],
  plank: ['gym-plank'],
  'side-plank': ['gym-side-plank'],
  'hanging-leg-raise': ['gym-hanging-leg-raise', 'gym-hanging-knee-raise'],
  'cable-crunch': ['gym-cable-crunch'],
  'ab-wheel': ['gym-ab-wheel-rollout'],
  'russian-twist': ['gym-russian-twist'],
  'dead-bug': ['gym-dead-bug'],
  'bicycle-crunch': ['gym-bicycle-crunch'],
  'sit-up': ['gym-sit-up', 'ippt-situp-60s', 'ippt-core-conditioning'],
  'pallof-press': ['gym-pallof-press'],
  'hollow-hold': ['gym-hollow-body-hold'],
  'mountain-climber': ['gym-mountain-climber', 'bft-cardio-u', 'bft-hyper', 'revel-hiit', 'f45-cardio'],
  'kettlebell-swing': ['gym-kettlebell-swing', 'bft-power', 'bft-shred', 'f45-hybrid'],
  'turkish-get-up': ['gym-turkish-get-up'],
  'kettlebell-clean-press': ['gym-kettlebell-clean-press'],
  'power-clean': ['gym-power-clean'],
  thruster: ['gym-dumbbell-thruster', 'revel-strength-sweat'],
  running: [
    'run-easy', 'run-tempo', 'run-400m-track-intervals', 'run-threshold', 'run-long', 'run-5k-time-trial', 'run-10k-race',
    'run-half-marathon', 'run-full-marathon', 'run-treadmill-incline', 'run-fartlek', 'run-hill-repeats', 'hyrox-run-1km',
    'hyrox-full-sim', 'hyrox-half-sim', 'ippt-2400m-time-trial', 'ippt-400m-repeats', 'bft-cardio-summit',
  ],
  'sled-push': ['hyrox-sled-push'],
  'sled-pull': ['hyrox-sled-pull'],
  'ski-erg': ['hyrox-skierg'],
  'row-erg': ['hyrox-rowing'],
  'farmers-carry': ['hyrox-farmers-carry'],
  'wall-ball': ['hyrox-wall-balls'],
  'burpee-broad-jump': ['hyrox-burpee-broad-jumps'],
  cycling: ['revel-spin', 'revel-rhythm-ride'],
};

export const CLIP_IDS = Object.keys(CLIPS);

const CLIP_BY_EXERCISE = new Map(CLIP_IDS.flatMap((clip) => CLIPS[clip].map((id) => [id, clip] as const)));

export function clipIdFor(exerciseId: string): string | undefined {
  return CLIP_BY_EXERCISE.get(exerciseId);
}

/** True for the exact movement the clip shows, false for a variation that borrows it. */
export function isClipOwner(exerciseId: string): boolean {
  const clip = clipIdFor(exerciseId);
  return clip !== undefined && CLIPS[clip][0] === exerciseId;
}

export type ClipBody = 'man' | 'woman';

/** The clip and its still picture, or null when there isn't one. */
export function clipFor(exerciseId: string, body: ClipBody): ClipFiles | null {
  const clip = clipIdFor(exerciseId);
  return (clip && exerciseClipAssets[clip]?.[body]) || null;
}
