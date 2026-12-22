// Written by scripts/build_exercise_clips.mjs. Don't edit by hand.
export interface ClipFiles {
  clip: number;
  still: number;
}

export const exerciseClipAssets: Record<string, { man: ClipFiles; woman: ClipFiles } | undefined> = {
  'ab-wheel': {
    man: { clip: require('../../assets/exercises/ab-wheel-man.webp'), still: require('../../assets/exercises/ab-wheel-man.still.webp') },
    woman: { clip: require('../../assets/exercises/ab-wheel-woman.webp'), still: require('../../assets/exercises/ab-wheel-woman.still.webp') },
  },
  'back-squat': {
    man: { clip: require('../../assets/exercises/back-squat-man.webp'), still: require('../../assets/exercises/back-squat-man.still.webp') },
    woman: { clip: require('../../assets/exercises/back-squat-woman.webp'), still: require('../../assets/exercises/back-squat-woman.still.webp') },
  },
  'barbell-curl': {
    man: { clip: require('../../assets/exercises/barbell-curl-man.webp'), still: require('../../assets/exercises/barbell-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/barbell-curl-woman.webp'), still: require('../../assets/exercises/barbell-curl-woman.still.webp') },
  },
  'barbell-row': {
    man: { clip: require('../../assets/exercises/barbell-row-man.webp'), still: require('../../assets/exercises/barbell-row-man.still.webp') },
    woman: { clip: require('../../assets/exercises/barbell-row-woman.webp'), still: require('../../assets/exercises/barbell-row-woman.still.webp') },
  },
  'bench-press': {
    man: { clip: require('../../assets/exercises/bench-press-man.webp'), still: require('../../assets/exercises/bench-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/bench-press-woman.webp'), still: require('../../assets/exercises/bench-press-woman.still.webp') },
  },
  'bicycle-crunch': {
    man: { clip: require('../../assets/exercises/bicycle-crunch-man.webp'), still: require('../../assets/exercises/bicycle-crunch-man.still.webp') },
    woman: { clip: require('../../assets/exercises/bicycle-crunch-woman.webp'), still: require('../../assets/exercises/bicycle-crunch-woman.still.webp') },
  },
  'burpee-broad-jump': {
    man: { clip: require('../../assets/exercises/burpee-broad-jump-man.webp'), still: require('../../assets/exercises/burpee-broad-jump-man.still.webp') },
    woman: { clip: require('../../assets/exercises/burpee-broad-jump-woman.webp'), still: require('../../assets/exercises/burpee-broad-jump-woman.still.webp') },
  },
  'cable-crossover': {
    man: { clip: require('../../assets/exercises/cable-crossover-man.webp'), still: require('../../assets/exercises/cable-crossover-man.still.webp') },
    woman: { clip: require('../../assets/exercises/cable-crossover-woman.webp'), still: require('../../assets/exercises/cable-crossover-woman.still.webp') },
  },
  'cable-crunch': {
    man: { clip: require('../../assets/exercises/cable-crunch-man.webp'), still: require('../../assets/exercises/cable-crunch-man.still.webp') },
    woman: { clip: require('../../assets/exercises/cable-crunch-woman.webp'), still: require('../../assets/exercises/cable-crunch-woman.still.webp') },
  },
  'cable-curl': {
    man: { clip: require('../../assets/exercises/cable-curl-man.webp'), still: require('../../assets/exercises/cable-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/cable-curl-woman.webp'), still: require('../../assets/exercises/cable-curl-woman.still.webp') },
  },
  'chest-fly': {
    man: { clip: require('../../assets/exercises/chest-fly-man.webp'), still: require('../../assets/exercises/chest-fly-man.still.webp') },
    woman: { clip: require('../../assets/exercises/chest-fly-woman.webp'), still: require('../../assets/exercises/chest-fly-woman.still.webp') },
  },
  'chest-supported-row': {
    man: { clip: require('../../assets/exercises/chest-supported-row-man.webp'), still: require('../../assets/exercises/chest-supported-row-man.still.webp') },
    woman: { clip: require('../../assets/exercises/chest-supported-row-woman.webp'), still: require('../../assets/exercises/chest-supported-row-woman.still.webp') },
  },
  'cycling': {
    man: { clip: require('../../assets/exercises/cycling-man.webp'), still: require('../../assets/exercises/cycling-man.still.webp') },
    woman: { clip: require('../../assets/exercises/cycling-woman.webp'), still: require('../../assets/exercises/cycling-woman.still.webp') },
  },
  'dead-bug': {
    man: { clip: require('../../assets/exercises/dead-bug-man.webp'), still: require('../../assets/exercises/dead-bug-man.still.webp') },
    woman: { clip: require('../../assets/exercises/dead-bug-woman.webp'), still: require('../../assets/exercises/dead-bug-woman.still.webp') },
  },
  'deadlift': {
    man: { clip: require('../../assets/exercises/deadlift-man.webp'), still: require('../../assets/exercises/deadlift-man.still.webp') },
    woman: { clip: require('../../assets/exercises/deadlift-woman.webp'), still: require('../../assets/exercises/deadlift-woman.still.webp') },
  },
  'dip': {
    man: { clip: require('../../assets/exercises/dip-man.webp'), still: require('../../assets/exercises/dip-man.still.webp') },
    woman: { clip: require('../../assets/exercises/dip-woman.webp'), still: require('../../assets/exercises/dip-woman.still.webp') },
  },
  'dumbbell-bench-press': {
    man: { clip: require('../../assets/exercises/dumbbell-bench-press-man.webp'), still: require('../../assets/exercises/dumbbell-bench-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/dumbbell-bench-press-woman.webp'), still: require('../../assets/exercises/dumbbell-bench-press-woman.still.webp') },
  },
  'dumbbell-curl': {
    man: { clip: require('../../assets/exercises/dumbbell-curl-man.webp'), still: require('../../assets/exercises/dumbbell-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/dumbbell-curl-woman.webp'), still: require('../../assets/exercises/dumbbell-curl-woman.still.webp') },
  },
  'dumbbell-row': {
    man: { clip: require('../../assets/exercises/dumbbell-row-man.webp'), still: require('../../assets/exercises/dumbbell-row-man.still.webp') },
    woman: { clip: require('../../assets/exercises/dumbbell-row-woman.webp'), still: require('../../assets/exercises/dumbbell-row-woman.still.webp') },
  },
  'face-pull': {
    man: { clip: require('../../assets/exercises/face-pull-man.webp'), still: require('../../assets/exercises/face-pull-man.still.webp') },
    woman: { clip: require('../../assets/exercises/face-pull-woman.webp'), still: require('../../assets/exercises/face-pull-woman.still.webp') },
  },
  'farmers-carry': {
    man: { clip: require('../../assets/exercises/farmers-carry-man.webp'), still: require('../../assets/exercises/farmers-carry-man.still.webp') },
    woman: { clip: require('../../assets/exercises/farmers-carry-woman.webp'), still: require('../../assets/exercises/farmers-carry-woman.still.webp') },
  },
  'front-raise': {
    man: { clip: require('../../assets/exercises/front-raise-man.webp'), still: require('../../assets/exercises/front-raise-man.still.webp') },
    woman: { clip: require('../../assets/exercises/front-raise-woman.webp'), still: require('../../assets/exercises/front-raise-woman.still.webp') },
  },
  'front-squat': {
    man: { clip: require('../../assets/exercises/front-squat-man.webp'), still: require('../../assets/exercises/front-squat-man.still.webp') },
    woman: { clip: require('../../assets/exercises/front-squat-woman.webp'), still: require('../../assets/exercises/front-squat-woman.still.webp') },
  },
  'goblet-squat': {
    man: { clip: require('../../assets/exercises/goblet-squat-man.webp'), still: require('../../assets/exercises/goblet-squat-man.still.webp') },
    woman: { clip: require('../../assets/exercises/goblet-squat-woman.webp'), still: require('../../assets/exercises/goblet-squat-woman.still.webp') },
  },
  'hack-squat': {
    man: { clip: require('../../assets/exercises/hack-squat-man.webp'), still: require('../../assets/exercises/hack-squat-man.still.webp') },
    woman: { clip: require('../../assets/exercises/hack-squat-woman.webp'), still: require('../../assets/exercises/hack-squat-woman.still.webp') },
  },
  'hanging-leg-raise': {
    man: { clip: require('../../assets/exercises/hanging-leg-raise-man.webp'), still: require('../../assets/exercises/hanging-leg-raise-man.still.webp') },
    woman: { clip: require('../../assets/exercises/hanging-leg-raise-woman.webp'), still: require('../../assets/exercises/hanging-leg-raise-woman.still.webp') },
  },
  'hip-thrust': {
    man: { clip: require('../../assets/exercises/hip-thrust-man.webp'), still: require('../../assets/exercises/hip-thrust-man.still.webp') },
    woman: { clip: require('../../assets/exercises/hip-thrust-woman.webp'), still: require('../../assets/exercises/hip-thrust-woman.still.webp') },
  },
  'hollow-hold': {
    man: { clip: require('../../assets/exercises/hollow-hold-man.webp'), still: require('../../assets/exercises/hollow-hold-man.still.webp') },
    woman: { clip: require('../../assets/exercises/hollow-hold-woman.webp'), still: require('../../assets/exercises/hollow-hold-woman.still.webp') },
  },
  'incline-press': {
    man: { clip: require('../../assets/exercises/incline-press-man.webp'), still: require('../../assets/exercises/incline-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/incline-press-woman.webp'), still: require('../../assets/exercises/incline-press-woman.still.webp') },
  },
  'inverted-row': {
    man: { clip: require('../../assets/exercises/inverted-row-man.webp'), still: require('../../assets/exercises/inverted-row-man.still.webp') },
    woman: { clip: require('../../assets/exercises/inverted-row-woman.webp'), still: require('../../assets/exercises/inverted-row-woman.still.webp') },
  },
  'kettlebell-clean-press': {
    man: { clip: require('../../assets/exercises/kettlebell-clean-press-man.webp'), still: require('../../assets/exercises/kettlebell-clean-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/kettlebell-clean-press-woman.webp'), still: require('../../assets/exercises/kettlebell-clean-press-woman.still.webp') },
  },
  'kettlebell-swing': {
    man: { clip: require('../../assets/exercises/kettlebell-swing-man.webp'), still: require('../../assets/exercises/kettlebell-swing-man.still.webp') },
    woman: { clip: require('../../assets/exercises/kettlebell-swing-woman.webp'), still: require('../../assets/exercises/kettlebell-swing-woman.still.webp') },
  },
  'landmine-press': {
    man: { clip: require('../../assets/exercises/landmine-press-man.webp'), still: require('../../assets/exercises/landmine-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/landmine-press-woman.webp'), still: require('../../assets/exercises/landmine-press-woman.still.webp') },
  },
  'lat-pulldown': {
    man: { clip: require('../../assets/exercises/lat-pulldown-man.webp'), still: require('../../assets/exercises/lat-pulldown-man.still.webp') },
    woman: { clip: require('../../assets/exercises/lat-pulldown-woman.webp'), still: require('../../assets/exercises/lat-pulldown-woman.still.webp') },
  },
  'lateral-raise': {
    man: { clip: require('../../assets/exercises/lateral-raise-man.webp'), still: require('../../assets/exercises/lateral-raise-man.still.webp') },
    woman: { clip: require('../../assets/exercises/lateral-raise-woman.webp'), still: require('../../assets/exercises/lateral-raise-woman.still.webp') },
  },
  'leg-extension': {
    man: { clip: require('../../assets/exercises/leg-extension-man.webp'), still: require('../../assets/exercises/leg-extension-man.still.webp') },
    woman: { clip: require('../../assets/exercises/leg-extension-woman.webp'), still: require('../../assets/exercises/leg-extension-woman.still.webp') },
  },
  'leg-press': {
    man: { clip: require('../../assets/exercises/leg-press-man.webp'), still: require('../../assets/exercises/leg-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/leg-press-woman.webp'), still: require('../../assets/exercises/leg-press-woman.still.webp') },
  },
  'lying-leg-curl': {
    man: { clip: require('../../assets/exercises/lying-leg-curl-man.webp'), still: require('../../assets/exercises/lying-leg-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/lying-leg-curl-woman.webp'), still: require('../../assets/exercises/lying-leg-curl-woman.still.webp') },
  },
  'machine-chest-press': {
    man: { clip: require('../../assets/exercises/machine-chest-press-man.webp'), still: require('../../assets/exercises/machine-chest-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/machine-chest-press-woman.webp'), still: require('../../assets/exercises/machine-chest-press-woman.still.webp') },
  },
  'mountain-climber': {
    man: { clip: require('../../assets/exercises/mountain-climber-man.webp'), still: require('../../assets/exercises/mountain-climber-man.still.webp') },
    woman: { clip: require('../../assets/exercises/mountain-climber-woman.webp'), still: require('../../assets/exercises/mountain-climber-woman.still.webp') },
  },
  'overhead-press': {
    man: { clip: require('../../assets/exercises/overhead-press-man.webp'), still: require('../../assets/exercises/overhead-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/overhead-press-woman.webp'), still: require('../../assets/exercises/overhead-press-woman.still.webp') },
  },
  'overhead-triceps-extension': {
    man: { clip: require('../../assets/exercises/overhead-triceps-extension-man.webp'), still: require('../../assets/exercises/overhead-triceps-extension-man.still.webp') },
    woman: { clip: require('../../assets/exercises/overhead-triceps-extension-woman.webp'), still: require('../../assets/exercises/overhead-triceps-extension-woman.still.webp') },
  },
  'pallof-press': {
    man: { clip: require('../../assets/exercises/pallof-press-man.webp'), still: require('../../assets/exercises/pallof-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/pallof-press-woman.webp'), still: require('../../assets/exercises/pallof-press-woman.still.webp') },
  },
  'pec-deck': {
    man: { clip: require('../../assets/exercises/pec-deck-man.webp'), still: require('../../assets/exercises/pec-deck-man.still.webp') },
    woman: { clip: require('../../assets/exercises/pec-deck-woman.webp'), still: require('../../assets/exercises/pec-deck-woman.still.webp') },
  },
  'plank': {
    man: { clip: require('../../assets/exercises/plank-man.webp'), still: require('../../assets/exercises/plank-man.still.webp') },
    woman: { clip: require('../../assets/exercises/plank-woman.webp'), still: require('../../assets/exercises/plank-woman.still.webp') },
  },
  'power-clean': {
    man: { clip: require('../../assets/exercises/power-clean-man.webp'), still: require('../../assets/exercises/power-clean-man.still.webp') },
    woman: { clip: require('../../assets/exercises/power-clean-woman.webp'), still: require('../../assets/exercises/power-clean-woman.still.webp') },
  },
  'preacher-curl': {
    man: { clip: require('../../assets/exercises/preacher-curl-man.webp'), still: require('../../assets/exercises/preacher-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/preacher-curl-woman.webp'), still: require('../../assets/exercises/preacher-curl-woman.still.webp') },
  },
  'pull-up': {
    man: { clip: require('../../assets/exercises/pull-up-man.webp'), still: require('../../assets/exercises/pull-up-man.still.webp') },
    woman: { clip: require('../../assets/exercises/pull-up-woman.webp'), still: require('../../assets/exercises/pull-up-woman.still.webp') },
  },
  'push-up': {
    man: { clip: require('../../assets/exercises/push-up-man.webp'), still: require('../../assets/exercises/push-up-man.still.webp') },
    woman: { clip: require('../../assets/exercises/push-up-woman.webp'), still: require('../../assets/exercises/push-up-woman.still.webp') },
  },
  'rear-delt-fly': {
    man: { clip: require('../../assets/exercises/rear-delt-fly-man.webp'), still: require('../../assets/exercises/rear-delt-fly-man.still.webp') },
    woman: { clip: require('../../assets/exercises/rear-delt-fly-woman.webp'), still: require('../../assets/exercises/rear-delt-fly-woman.still.webp') },
  },
  'romanian-deadlift': {
    man: { clip: require('../../assets/exercises/romanian-deadlift-man.webp'), still: require('../../assets/exercises/romanian-deadlift-man.still.webp') },
    woman: { clip: require('../../assets/exercises/romanian-deadlift-woman.webp'), still: require('../../assets/exercises/romanian-deadlift-woman.still.webp') },
  },
  'row-erg': {
    man: { clip: require('../../assets/exercises/row-erg-man.webp'), still: require('../../assets/exercises/row-erg-man.still.webp') },
    woman: { clip: require('../../assets/exercises/row-erg-woman.webp'), still: require('../../assets/exercises/row-erg-woman.still.webp') },
  },
  'running': {
    man: { clip: require('../../assets/exercises/running-man.webp'), still: require('../../assets/exercises/running-man.still.webp') },
    woman: { clip: require('../../assets/exercises/running-woman.webp'), still: require('../../assets/exercises/running-woman.still.webp') },
  },
  'russian-twist': {
    man: { clip: require('../../assets/exercises/russian-twist-man.webp'), still: require('../../assets/exercises/russian-twist-man.still.webp') },
    woman: { clip: require('../../assets/exercises/russian-twist-woman.webp'), still: require('../../assets/exercises/russian-twist-woman.still.webp') },
  },
  'sandbag-lunge': {
    man: { clip: require('../../assets/exercises/sandbag-lunge-man.webp'), still: require('../../assets/exercises/sandbag-lunge-man.still.webp') },
    woman: { clip: require('../../assets/exercises/sandbag-lunge-woman.webp'), still: require('../../assets/exercises/sandbag-lunge-woman.still.webp') },
  },
  'seated-cable-row': {
    man: { clip: require('../../assets/exercises/seated-cable-row-man.webp'), still: require('../../assets/exercises/seated-cable-row-man.still.webp') },
    woman: { clip: require('../../assets/exercises/seated-cable-row-woman.webp'), still: require('../../assets/exercises/seated-cable-row-woman.still.webp') },
  },
  'seated-calf-raise': {
    man: { clip: require('../../assets/exercises/seated-calf-raise-man.webp'), still: require('../../assets/exercises/seated-calf-raise-man.still.webp') },
    woman: { clip: require('../../assets/exercises/seated-calf-raise-woman.webp'), still: require('../../assets/exercises/seated-calf-raise-woman.still.webp') },
  },
  'seated-leg-curl': {
    man: { clip: require('../../assets/exercises/seated-leg-curl-man.webp'), still: require('../../assets/exercises/seated-leg-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/seated-leg-curl-woman.webp'), still: require('../../assets/exercises/seated-leg-curl-woman.still.webp') },
  },
  'seated-shoulder-press': {
    man: { clip: require('../../assets/exercises/seated-shoulder-press-man.webp'), still: require('../../assets/exercises/seated-shoulder-press-man.still.webp') },
    woman: { clip: require('../../assets/exercises/seated-shoulder-press-woman.webp'), still: require('../../assets/exercises/seated-shoulder-press-woman.still.webp') },
  },
  'shrug': {
    man: { clip: require('../../assets/exercises/shrug-man.webp'), still: require('../../assets/exercises/shrug-man.still.webp') },
    woman: { clip: require('../../assets/exercises/shrug-woman.webp'), still: require('../../assets/exercises/shrug-woman.still.webp') },
  },
  'side-plank': {
    man: { clip: require('../../assets/exercises/side-plank-man.webp'), still: require('../../assets/exercises/side-plank-man.still.webp') },
    woman: { clip: require('../../assets/exercises/side-plank-woman.webp'), still: require('../../assets/exercises/side-plank-woman.still.webp') },
  },
  'sit-up': {
    man: { clip: require('../../assets/exercises/sit-up-man.webp'), still: require('../../assets/exercises/sit-up-man.still.webp') },
    woman: { clip: require('../../assets/exercises/sit-up-woman.webp'), still: require('../../assets/exercises/sit-up-woman.still.webp') },
  },
  'ski-erg': {
    man: { clip: require('../../assets/exercises/ski-erg-man.webp'), still: require('../../assets/exercises/ski-erg-man.still.webp') },
    woman: { clip: require('../../assets/exercises/ski-erg-woman.webp'), still: require('../../assets/exercises/ski-erg-woman.still.webp') },
  },
  'skull-crusher': {
    man: { clip: require('../../assets/exercises/skull-crusher-man.webp'), still: require('../../assets/exercises/skull-crusher-man.still.webp') },
    woman: { clip: require('../../assets/exercises/skull-crusher-woman.webp'), still: require('../../assets/exercises/skull-crusher-woman.still.webp') },
  },
  'sled-pull': {
    man: { clip: require('../../assets/exercises/sled-pull-man.webp'), still: require('../../assets/exercises/sled-pull-man.still.webp') },
    woman: { clip: require('../../assets/exercises/sled-pull-woman.webp'), still: require('../../assets/exercises/sled-pull-woman.still.webp') },
  },
  'sled-push': {
    man: { clip: require('../../assets/exercises/sled-push-man.webp'), still: require('../../assets/exercises/sled-push-man.still.webp') },
    woman: { clip: require('../../assets/exercises/sled-push-woman.webp'), still: require('../../assets/exercises/sled-push-woman.still.webp') },
  },
  'split-squat': {
    man: { clip: require('../../assets/exercises/split-squat-man.webp'), still: require('../../assets/exercises/split-squat-man.still.webp') },
    woman: { clip: require('../../assets/exercises/split-squat-woman.webp'), still: require('../../assets/exercises/split-squat-woman.still.webp') },
  },
  'standing-calf-raise': {
    man: { clip: require('../../assets/exercises/standing-calf-raise-man.webp'), still: require('../../assets/exercises/standing-calf-raise-man.still.webp') },
    woman: { clip: require('../../assets/exercises/standing-calf-raise-woman.webp'), still: require('../../assets/exercises/standing-calf-raise-woman.still.webp') },
  },
  'straight-arm-pulldown': {
    man: { clip: require('../../assets/exercises/straight-arm-pulldown-man.webp'), still: require('../../assets/exercises/straight-arm-pulldown-man.still.webp') },
    woman: { clip: require('../../assets/exercises/straight-arm-pulldown-woman.webp'), still: require('../../assets/exercises/straight-arm-pulldown-woman.still.webp') },
  },
  'thruster': {
    man: { clip: require('../../assets/exercises/thruster-man.webp'), still: require('../../assets/exercises/thruster-man.still.webp') },
    woman: { clip: require('../../assets/exercises/thruster-woman.webp'), still: require('../../assets/exercises/thruster-woman.still.webp') },
  },
  'triceps-pushdown': {
    man: { clip: require('../../assets/exercises/triceps-pushdown-man.webp'), still: require('../../assets/exercises/triceps-pushdown-man.still.webp') },
    woman: { clip: require('../../assets/exercises/triceps-pushdown-woman.webp'), still: require('../../assets/exercises/triceps-pushdown-woman.still.webp') },
  },
  'turkish-get-up': {
    man: { clip: require('../../assets/exercises/turkish-get-up-man.webp'), still: require('../../assets/exercises/turkish-get-up-man.still.webp') },
    woman: { clip: require('../../assets/exercises/turkish-get-up-woman.webp'), still: require('../../assets/exercises/turkish-get-up-woman.still.webp') },
  },
  'upright-row': {
    man: { clip: require('../../assets/exercises/upright-row-man.webp'), still: require('../../assets/exercises/upright-row-man.still.webp') },
    woman: { clip: require('../../assets/exercises/upright-row-woman.webp'), still: require('../../assets/exercises/upright-row-woman.still.webp') },
  },
  'walking-lunge': {
    man: { clip: require('../../assets/exercises/walking-lunge-man.webp'), still: require('../../assets/exercises/walking-lunge-man.still.webp') },
    woman: { clip: require('../../assets/exercises/walking-lunge-woman.webp'), still: require('../../assets/exercises/walking-lunge-woman.still.webp') },
  },
  'wall-ball': {
    man: { clip: require('../../assets/exercises/wall-ball-man.webp'), still: require('../../assets/exercises/wall-ball-man.still.webp') },
    woman: { clip: require('../../assets/exercises/wall-ball-woman.webp'), still: require('../../assets/exercises/wall-ball-woman.still.webp') },
  },
  'wrist-curl': {
    man: { clip: require('../../assets/exercises/wrist-curl-man.webp'), still: require('../../assets/exercises/wrist-curl-man.still.webp') },
    woman: { clip: require('../../assets/exercises/wrist-curl-woman.webp'), still: require('../../assets/exercises/wrist-curl-woman.still.webp') },
  },
};
