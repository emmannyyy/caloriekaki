/** Written form cues for every exercise: muscles, breathing, three steps and the common mistake. */
import clipGuides from './clipGuides.json';
import { clipIdFor, isClipOwner } from './exerciseClips';
import { EXERCISES } from './exercises';

type ClipGuide = { muscles: string; breathing: string; cues: string[]; mistake: string };

export type MotionPattern =
  | 'overhead_press'
  | 'bench_press'
  | 'squat'
  | 'deadlift'
  | 'row'
  | 'pull_up'
  | 'curl'
  | 'tricep'
  | 'lateral_raise'
  | 'lunge'
  | 'push_up'
  | 'sit_up'
  | 'plank'
  | 'run'
  | 'sled'
  | 'sled_pull'
  | 'ski_erg'
  | 'row_erg'
  | 'farmers_carry'
  | 'wall_ball'
  | 'burpee'
  | 'cycle'
  | 'generic_cue';

export interface ExerciseGuideData {
  pattern: MotionPattern;
  title: string;
  targetMuscles: string;
  breathingTip: string;
  cues: [string, string, string];
  commonMistake: string;
  showFigure?: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Pattern defaults & exercise mapping                                       */
/* -------------------------------------------------------------------------- */

const PATTERN_GUIDES: Record<MotionPattern, Omit<ExerciseGuideData, 'title'>> = {
  overhead_press: {
    pattern: 'overhead_press',
    targetMuscles: 'Shoulders, Upper Chest, Triceps',
    breathingTip: 'Breathe in before pressing, exhale smoothly as you lock out overhead.',
    cues: [
      'Start with hands just outside shoulders, elbows slightly forward under the weight.',
      'Brace your stomach and squeeze your glutes so your lower back stays flat.',
      'Press straight up over the middle of your feet and tuck your head gently through at the top.',
    ],
    commonMistake: 'Leaning way back and arching your lower back instead of pressing straight up.',
  },
  bench_press: {
    pattern: 'bench_press',
    targetMuscles: 'Chest, Front Shoulders, Triceps',
    breathingTip: 'Inhale as you lower to your chest, exhale strongly as you press up.',
    cues: [
      'Pinch your shoulder blades back into the bench and plant both feet firmly on the floor.',
      'Lower with control until your hands line up near mid-chest with elbows around 45 degrees.',
      'Drive up smoothly until arms are straight without losing shoulder tightness.',
    ],
    commonMistake: 'Flaring elbows straight out to the sides or bouncing the weight off your chest.',
  },
  squat: {
    pattern: 'squat',
    targetMuscles: 'Quads, Glutes, Core',
    breathingTip: 'Deep breath at the top to brace, hold on the way down, exhale standing up.',
    cues: [
      'Set feet shoulder-width apart with toes turned slightly outward.',
      'Sit your hips back and down while keeping your chest tall and knees tracking over toes.',
      'Push evenly through the whole foot until hips and knees stand tall at the top.',
    ],
    commonMistake: 'Letting knees cave inward or heels lift off the floor at the bottom.',
  },
  deadlift: {
    pattern: 'deadlift',
    targetMuscles: 'Hamstrings, Glutes, Back',
    breathingTip: 'Take a big brace before lifting, exhale gently only after standing tall.',
    cues: [
      'Keep the weight close over the middle of your feet with a flat, strong back.',
      'Push the floor away with your legs first before driving your hips forward.',
      'Lower smoothly by pushing your hips back first, letting the bar glide down your thighs.',
    ],
    commonMistake: 'Rounding your lower back or yanking the bar off the floor with bent arms.',
  },
  row: {
    pattern: 'row',
    targetMuscles: 'Upper Back, Lats, Rear Shoulders',
    breathingTip: 'Exhale as you pull elbows back, inhale as you lower to a full stretch.',
    cues: [
      'Hinge gently at the hips while keeping your spine neutral and chest proud.',
      'Lead with your elbows and pull toward your lower ribs or hip crease.',
      'Pause for a beat and squeeze your shoulder blades together before lowering slowly.',
    ],
    commonMistake: 'Swinging your torso up and down to heave the weight with momentum.',
  },
  pull_up: {
    pattern: 'pull_up',
    targetMuscles: 'Lats, Upper Back, Biceps',
    breathingTip: 'Exhale as you pull up toward the bar, inhale as you lower under control.',
    cues: [
      'Start from a tall hang with shoulders gently packed down away from your ears.',
      'Drive your elbows straight down toward your ribs to lift your chest toward the bar.',
      'Lower all the way down smoothly without dropping suddenly at the bottom.',
    ],
    commonMistake: 'Kipping your legs or stopping halfway down before arms straighten.',
  },
  curl: {
    pattern: 'curl',
    targetMuscles: 'Biceps, Forearms',
    breathingTip: 'Exhale while curling up, inhale slowly as you lower back down.',
    cues: [
      'Stand tall and pin your elbows comfortably beside your ribcage.',
      'Curl up smoothly by bending only at the elbow and squeeze at the top.',
      'Lower all the way down with control until your arms are nearly straight.',
    ],
    commonMistake: 'Swinging elbows forward or rocking your hips to lift heavier weight.',
  },
  tricep: {
    pattern: 'tricep',
    targetMuscles: 'Triceps',
    breathingTip: 'Exhale as you straighten your arms, inhale as you bend back up.',
    cues: [
      'Keep elbows tucked close and steady at your sides (or pointed up for overhead moves).',
      'Extend your forearms smoothly all the way to full lockout and squeeze.',
      'Control the return until your forearms feel a light stretch without letting elbows drift.',
    ],
    commonMistake: 'Letting your elbows flare or bob forward and back during every rep.',
  },
  lateral_raise: {
    pattern: 'lateral_raise',
    targetMuscles: 'Side Shoulders (Deltoids)',
    breathingTip: 'Exhale lifting arms out to the sides, inhale lowering with control.',
    cues: [
      'Stand tall with a slight bend in your elbows and dumbbells resting by your hips.',
      'Raise your arms slightly forward of your sides until hands reach shoulder height.',
      'Lower slowly for 2 seconds so your shoulders do the work, not gravity.',
    ],
    commonMistake: 'Shrugging your traps up toward your ears or swinging the weights above shoulder level.',
  },
  lunge: {
    pattern: 'lunge',
    targetMuscles: 'Quads, Glutes, Balance Core',
    breathingTip: 'Inhale as you lower smoothly, exhale pushing firmly back up through the front leg.',
    cues: [
      'Take a long, steady stance so your front knee stays roughly above your ankle.',
      'Drop your back knee straight toward the floor while keeping your chest upright.',
      'Drive through your entire front foot to stand tall and reset.',
    ],
    commonMistake: 'Taking too short a step, pushing your front knee way past the toes.',
  },
  push_up: {
    pattern: 'push_up',
    targetMuscles: 'Chest, Front Shoulders, Triceps, Core',
    breathingTip: 'Inhale as you lower your chest, exhale forcefully as you press the floor away.',
    cues: [
      'Hold one straight line from head to heels by squeezing your stomach and glutes.',
      'Lower your chest down until it hovers close to the floor with elbows angled ~45 degrees.',
      'Press strongly back up to full straight-arm lockout every single rep.',
    ],
    commonMistake: 'Letting your hips sag toward the mat or poking your chin down first.',
  },
  sit_up: {
    pattern: 'sit_up',
    targetMuscles: 'Abs, Hip Flexors, Core',
    breathingTip: 'Exhale steadily as you curl up, inhale softly as you lie back down.',
    cues: [
      'Keep your lower back controlled and hands resting lightly near your ears (never yank your neck).',
      'Curl your ribcage smoothly up toward your hips using your stomach muscles.',
      'Lower your shoulder blades back to the mat under control between reps.',
    ],
    commonMistake: 'Pulling forward on the back of your head or flopping flat down with zero control.',
  },
  plank: {
    pattern: 'plank',
    targetMuscles: 'Deep Core, Glutes, Shoulders',
    breathingTip: 'Take calm, shallow breaths in and out while keeping your belly gently braced.',
    cues: [
      'Stack elbows directly beneath your shoulders with forearms pressing into the mat.',
      'Tuck your tailbone slightly and squeeze your glutes and thighs tight.',
      'Keep your neck long by looking down between your wrists.',
    ],
    commonMistake: 'Dropping your hips low or hiking your bum up high into a triangle.',
  },
  run: {
    pattern: 'run',
    targetMuscles: 'Quads, Calves, Heart & Lungs',
    breathingTip: 'Keep a steady rhythmic breath — try 3 steps in, 2–3 steps out for easy runs.',
    cues: [
      'Run tall with relaxed shoulders and a gentle forward lean from your ankles.',
      'Swing bent arms straight forward and back rather than crossing your chest.',
      'Take quick, light steps landing softly right underneath your hips.',
    ],
    commonMistake: 'Overstriding way out in front of your body with stiff, raised shoulders.',
  },
  sled: {
    pattern: 'sled',
    targetMuscles: 'Quads, Glutes, Calves, Core',
    breathingTip: 'Short, steady powerful breaths — avoid holding your breath for the whole lane.',
    cues: [
      'Lock your arms straight against the poles with a firm grip.',
      'Keep hips low and spine straight so your legs drive horizontally forward.',
      'Take crisp, steady marching steps without rushing into choppy slips.',
    ],
    commonMistake: 'Standing too upright and wasting arm strength instead of driving with the legs.',
  },
  sled_pull: {
    pattern: 'sled_pull',
    targetMuscles: 'Back, Glutes, Hamstrings, Grip & Core',
    breathingTip: 'Exhale forcefully on each pull while keeping a steady rhythm.',
    cues: [
      'Sit your hips back into a low athletic stance with heels planted firmly.',
      'Pull the rope hand-over-hand smoothly toward your hips using back and legs together.',
      'Walk backward in short controlled steps to keep tension on the sled line.',
    ],
    commonMistake: 'Standing straight up and pulling only with your biceps instead of leaning back.',
  },
  ski_erg: {
    pattern: 'ski_erg',
    targetMuscles: 'Lats, Core, Triceps, Cardio',
    breathingTip: 'Exhale sharply as you drive the handles down, inhale as your arms float back up.',
    cues: [
      'Stand tall about an arm’s length from the handles with soft knees.',
      'Hinge slightly at the hips and pull both handles down past your thighs with straight arms.',
      'Stand back up tall and let the handles return overhead with control before the next pull.',
    ],
    commonMistake: 'Squatting deep every stroke or pulling solely with bent arms instead of your core and lats.',
  },
  row_erg: {
    pattern: 'row_erg',
    targetMuscles: 'Legs, Back, Core, Arms & Cardio',
    breathingTip: 'Exhale as you drive back and finish at your ribs, inhale slowly on the slide forward.',
    cues: [
      'Start with shins vertical, arms long, and a flat strong torso lean.',
      'Drive hard with your legs first, lean slightly back, then pull the handle to your lower ribs.',
      'Return in reverse order: arms straighten first, hinge forward, then bend knees to slide in.',
    ],
    commonMistake: 'Bending your arms too early or rushing straight back up the slide before catching your breath.',
  },
  farmers_carry: {
    pattern: 'farmers_carry',
    targetMuscles: 'Grip, Forearms, Upper Back, Core, Legs',
    breathingTip: 'Take quick, calm shallow breaths behind a gently braced stomach.',
    cues: [
      'Pick up both weights with a flat back and pack your shoulders gently down and back.',
      'Walk tall with eyes forward, keeping the weights steady just outside your hips.',
      'Take brisk, even steps with zero side-to-side waddling.',
    ],
    commonMistake: 'Hunching shoulders up toward your ears or letting the weights swing into your legs.',
  },
  wall_ball: {
    pattern: 'wall_ball',
    targetMuscles: 'Quads, Glutes, Shoulders, Core & Cardio',
    breathingTip: 'Inhale as you squat with the ball, exhale strongly as you drive up and throw.',
    cues: [
      'Hold the ball close to your chest with elbows tucked and stand an arm’s length from the wall.',
      'Squat until your hips drop below your knees while keeping your chest proud.',
      'Drive up explosively through your legs and toss the ball smoothly to the wall target, then catch low into the next rep.',
    ],
    commonMistake: 'Standing too far from the wall or muscling the throw purely with your arms.',
  },
  burpee: {
    pattern: 'burpee',
    targetMuscles: 'Full Body, Chest, Legs, Cardio',
    breathingTip: 'Exhale dropping down and again on the jump — stay calm and rhythmic.',
    cues: [
      'Plant hands shoulder-width, step or hop feet back smoothly to a flat plank.',
      'Lower chest cleanly to the floor, then snap your hips up and feet flat near your hands.',
      'Finish with a controlled jump reaching tall before resetting straight into the next rep.',
    ],
    commonMistake: 'Sprinting the first few reps until breathing breaks down or sagging hips at the bottom.',
  },
  cycle: {
    pattern: 'cycle',
    targetMuscles: 'Quads, Hamstrings, Calves, Cardio',
    breathingTip: 'Steady nasal-to-mouth rhythm matching your cadence during climbs and sprints.',
    cues: [
      'Set seat height so your knee stays slightly bent at the very bottom of the pedal stroke.',
      'Rest hands lightly on the handlebars with relaxed elbows and shoulders down.',
      'Push down smoothly AND pull up lightly to spin even circles.',
    ],
    commonMistake: 'Bouncing up and down in the saddle or gripping the bars too tightly.',
  },
  generic_cue: {
    pattern: 'generic_cue',
    targetMuscles: 'Target Muscle Group',
    breathingTip: 'Exhale smoothly on the effort phase and inhale on the controlled return.',
    cues: [
      'Set up in a stable, balanced position with your core gently braced.',
      'Move smoothly through your full comfortable range without swinging or bouncing.',
      'Pause briefly at the peak squeeze, then lower slowly under full control.',
    ],
    commonMistake: 'Rushing reps with momentum instead of feeling the target muscle work.',
    showFigure: false,
  },
};

const SPECIFIC_CUE_OVERRIDES: Array<{
  match: string[];
  targetMuscles: string;
  breathingTip: string;
  cues: [string, string, string];
  commonMistake: string;
}> = [
  {
    match: ['hip thrust'],
    targetMuscles: 'Glutes, Hamstrings, Core',
    breathingTip: 'Inhale as your hips lower, exhale and brace hard as you lock out at the top.',
    cues: [
      'Rest upper back on the bench with shins vertical at the top of the lift.',
      'Tuck your chin slightly and keep ribs down while driving through your heels.',
      'Squeeze your glutes hard for 1 second at full hip extension, then lower smoothly.',
    ],
    commonMistake: 'Arching your lower back to push the weight higher instead of squeezing your glutes.',
  },
  {
    match: ['calf raise'],
    targetMuscles: 'Calves (Gastrocnemius & Soleus)',
    breathingTip: 'Exhale rising onto the balls of your feet, inhale as you lower to a full stretch.',
    cues: [
      'Place the balls of your feet squarely on the edge with ankles aligned straight.',
      'Lower slowly into a comfortable heel stretch at the bottom with zero bouncing.',
      'Press all the way up through your big toes and pause for a beat at the peak.',
    ],
    commonMistake: 'Bouncing quickly at the bottom and cutting the top range short.',
  },
  {
    match: ['leg extension'],
    targetMuscles: 'Quads (Front Thighs)',
    breathingTip: 'Exhale as you straighten your legs, inhale slowly while bending back down.',
    cues: [
      'Align the machine pivot with your knee joint and keep the pad just above your ankles.',
      'Grip the side handles firmly so your hips stay glued down into the seat.',
      'Extend smoothly to full straight legs, squeeze the quads for a beat, and lower slowly.',
    ],
    commonMistake: 'Kicking the pad up with momentum or letting your bum lift off the seat.',
  },
  {
    match: ['leg curl'],
    targetMuscles: 'Hamstrings (Back Thighs)',
    breathingTip: 'Exhale while curling your heels toward your glutes, inhale on the slow return.',
    cues: [
      'Keep the pad positioned just above your heels and lock your hips flat against the pad.',
      'Curl smoothly through your full range by bending only at the knees.',
      'Lower slowly over 2–3 seconds to keep steady tension on your hamstrings.',
    ],
    commonMistake: 'Lifting your hips off the pad or letting the weight stack slam between reps.',
  },
];

function resolvePattern(name: string, id: string, muscleGroup?: string): MotionPattern {
  const hay = `${id} ${name}`.toLowerCase();

  // Specific rules first to prevent generic collisions
  if (hay.includes('bulgarian') || hay.includes('lunge') || hay.includes('split squat')) {
    return 'lunge';
  }
  if (
    hay.includes('leg curl') ||
    hay.includes('leg extension') ||
    hay.includes('hip thrust') ||
    hay.includes('calf raise')
  ) {
    return 'generic_cue';
  }
  if (hay.includes('skierg') || hay.includes('ski erg')) {
    return 'ski_erg';
  }
  if (
    hay.includes('hyrox-rowing') ||
    hay.includes('rowerg') ||
    hay.includes('row erg') ||
    hay.includes('rowing') ||
    hay.includes('indoor row') ||
    hay.includes('1000 m row')
  ) {
    return 'row_erg';
  }
  if (
    hay.includes('farmers carry') ||
    hay.includes("farmer's carry") ||
    hay.includes('farmer carry') ||
    hay.includes('carry')
  ) {
    return 'farmers_carry';
  }
  if (hay.includes('wall ball')) {
    return 'wall_ball';
  }
  if (hay.includes('sled pull') || hay.includes('hyrox-sled-pull')) {
    return 'sled_pull';
  }
  if (hay.includes('push-up') || hay.includes('pushup') || hay.includes('chest dip')) {
    return 'push_up';
  }
  if (
    hay.includes('tricep') ||
    hay.includes('skull crusher') ||
    hay.includes('pushdown') ||
    hay.includes('close-grip bench')
  ) {
    return 'tricep';
  }
  if (hay.includes('sled')) {
    return 'sled';
  }
  if (
    hay.includes('sit-up') ||
    hay.includes('situp') ||
    hay.includes('crunch') ||
    hay.includes('leg raise') ||
    hay.includes('knee raise') ||
    hay.includes('dead bug') ||
    hay.includes('russian twist') ||
    hay.includes('core conditioning')
  ) {
    return 'sit_up';
  }
  if (hay.includes('spin') || hay.includes('rhythm ride') || hay.includes('cycl') || hay.includes('bike')) {
    return 'cycle';
  }
  if (hay.includes('bft-strength') || hay.includes('bft strength') || hay.includes('bft-pump') || hay.includes('bft pump') || hay.includes('f45-strength') || hay.includes('f45 strength')) {
    return 'squat';
  }
  if (
    hay.includes('burpee') ||
    hay.includes('bft-') ||
    hay.includes('bft ') ||
    hay.includes('f45-') ||
    hay.includes('f45 ') ||
    hay.includes('revel hiit') ||
    hay.includes('strength & sweat') ||
    hay.includes('hyrox-full-sim') ||
    hay.includes('hyrox-half-sim') ||
    hay.includes('full hyrox') ||
    hay.includes('half hyrox')
  ) {
    return 'burpee';
  }
  if (hay.includes('mountain climber') || hay.includes('plank') || hay.includes('hollow body') || hay.includes('ab wheel') || hay.includes('pallof')) {
    return 'plank';
  }
  if (
    hay.includes('lateral raise') ||
    hay.includes('front raise') ||
    hay.includes('rear delt') ||
    hay.includes('shrug')
  ) {
    return 'lateral_raise';
  }
  if (
    hay.includes('overhead press') ||
    hay.includes('shoulder press') ||
    hay.includes('arnold press') ||
    hay.includes('clean & press') ||
    hay.includes('power clean') ||
    hay.includes('turkish get-up') ||
    hay.includes('thruster')
  ) {
    return 'overhead_press';
  }
  if (
    hay.includes('bench') ||
    hay.includes('chest press') ||
    hay.includes('chest fly') ||
    hay.includes('dumbbell fly') ||
    hay.includes('cable crossover') ||
    hay.includes('cable fly') ||
    hay.includes('pec deck') ||
    hay.includes('landmine press')
  ) {
    return 'bench_press';
  }
  if (hay.includes('pull-up') || hay.includes('pullup') || hay.includes('chin-up') || hay.includes('pulldown')) {
    return 'pull_up';
  }
  if (hay.includes('deadlift') || hay.includes('kettlebell swing') || hay.includes('rdl')) {
    return 'deadlift';
  }
  if (hay.includes('row') || hay.includes('face pull')) {
    return 'row';
  }
  if (hay.includes('curl')) {
    return 'curl';
  }
  if (hay.includes('squat') || hay.includes('leg press')) {
    return 'squat';
  }
  if (
    hay.includes('run') ||
    hay.includes('marathon') ||
    hay.includes('5k') ||
    hay.includes('10k') ||
    hay.includes('2.4km') ||
    hay.includes('400m') ||
    hay.includes('hill repeat') ||
    hay.includes('fartlek')
  ) {
    return 'run';
  }

  // Fallback by muscle group
  const mg = (muscleGroup ?? '').toLowerCase();
  if (mg.includes('chest')) return 'bench_press';
  if (mg.includes('back') || mg.includes('lat')) return 'row';
  if (mg.includes('shoulder') || mg.includes('trap')) return 'overhead_press';
  if (mg.includes('bicep') || mg.includes('forearm')) return 'curl';
  if (mg.includes('tricep')) return 'tricep';
  if (mg.includes('core') || mg.includes('ab')) return 'plank';
  if (mg.includes('leg') || mg.includes('glute') || mg.includes('calf') || mg.includes('quad')) return 'squat';
  if (mg.includes('posterior')) return 'deadlift';
  if (mg.includes('cardio')) return 'run';

  return 'squat';
}

/** Labels used on the HYROX and IPPT screens that aren't exercise names. */
export const GUIDE_ALIASES: Record<string, string> = {
  running: 'run-easy',
  '2.4km run': 'ippt-2400m-time-trial',
  'push-ups': 'gym-push-up',
  'sit-ups': 'gym-sit-up',
  skierg: 'hyrox-skierg',
  'sled push': 'hyrox-sled-push',
  'sled pull': 'hyrox-sled-pull',
  'burpee broad jumps': 'hyrox-burpee-broad-jumps',
  rowing: 'hyrox-rowing',
  'farmers carry': 'hyrox-farmers-carry',
  'sandbag lunges': 'hyrox-sandbag-lunges',
  'wall balls': 'hyrox-wall-balls',
};

export function findExerciseId(nameOrId: string): string {
  const label = nameOrId.trim().toLowerCase();
  const wanted = GUIDE_ALIASES[label] ?? label;
  return EXERCISES.find((item) => item.id.toLowerCase() === wanted || item.name.toLowerCase() === wanted)?.id ?? wanted;
}

export function getExerciseGuide(
  exerciseNameOrId: string,
  muscleGroup?: string,
): ExerciseGuideData {
  const normalized = (exerciseNameOrId ?? '').trim().toLowerCase();
  const matched = EXERCISES.find(
    (ex) => ex.id.toLowerCase() === normalized || ex.name.toLowerCase() === normalized,
  );

  const title = matched?.name ?? (exerciseNameOrId?.trim() || 'Exercise Guide');
  const resolvedMuscle = muscleGroup ?? matched?.muscleGroup;
  const pattern = resolvePattern(title, matched?.id ?? normalized, resolvedMuscle);
  const base = PATTERN_GUIDES[pattern];

  // Steps written for the exact movement in the clip beat the general ones below.
  // Variations (a hammer curl, say) borrow the clip but not its words.
  const exerciseId = matched?.id ?? findExerciseId(normalized);
  const clipId = isClipOwner(exerciseId) ? clipIdFor(exerciseId) : undefined;
  const written = clipId ? (clipGuides as Record<string, ClipGuide>)[clipId] : undefined;
  if (written) {
    return {
      pattern,
      title,
      targetMuscles: written.muscles,
      breathingTip: written.breathing,
      cues: written.cues as [string, string, string],
      commonMistake: written.mistake,
    };
  }

  if (pattern === 'generic_cue') {
    const hay = `${matched?.id ?? normalized} ${title}`.toLowerCase();
    const override = SPECIFIC_CUE_OVERRIDES.find((entry) =>
      entry.match.some((kw) => hay.includes(kw)),
    );
    if (override) {
      return {
        pattern: 'generic_cue',
        title,
        targetMuscles: override.targetMuscles,
        breathingTip: override.breathingTip,
        cues: override.cues,
        commonMistake: override.commonMistake,
        showFigure: false,
      };
    }
    return {
      pattern: 'generic_cue',
      title,
      targetMuscles: resolvedMuscle || base.targetMuscles,
      breathingTip: base.breathingTip,
      cues: matched?.cues ? [matched.cues, base.cues[1], base.cues[2]] : base.cues,
      commonMistake: base.commonMistake,
      showFigure: false,
    };
  }

  // If the exercise library has a crisp custom cue, weave it naturally into cue #1
  if (matched?.cues) {
    return {
      pattern,
      title,
      targetMuscles: resolvedMuscle && resolvedMuscle !== 'Full Body'
        ? `${resolvedMuscle} — ${base.targetMuscles}`
        : base.targetMuscles,
      breathingTip: base.breathingTip,
      cues: [matched.cues, base.cues[1], base.cues[2]],
      commonMistake: base.commonMistake,
      showFigure: true,
    };
  }

  return {
    title,
    ...base,
    showFigure: base.showFigure ?? true,
  };
}
