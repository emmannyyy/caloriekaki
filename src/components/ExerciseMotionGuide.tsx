import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  Ellipse,
  G,
  Line,
  Path,
  Rect,
} from 'react-native-svg';
import { EXERCISES } from '../data/exercises';
import { colors, radii, shadows, spacing } from '../theme/tokens';
import { DumbbellIcon, XIcon } from './AppIcons';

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
  if (hay.includes('bft-strength') || hay.includes('bft strength') || hay.includes('bft-pump') || hay.includes('bft pump')) {
    return 'squat';
  }
  if (
    hay.includes('burpee') ||
    hay.includes('bft-') ||
    hay.includes('bft ') ||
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

/* -------------------------------------------------------------------------- */
/*  SVG Pose Renderer (2-Phase crisp silhouette + ghost + muscle zone)        */
/* -------------------------------------------------------------------------- */

const INK = colors.ink; // '#141311'
const BACK_LIMB = '#57534E';
const GHOST = '#CFC7BA';
const ACTIVE = colors.primary; // '#E05224'
const EQUIP = '#44403C';
const GROUND = '#DED7CB';

function MuscleGlow({ cx, cy, rx = 11, ry = 11, rotation = 0 }: {
  cx: number;
  cy: number;
  rx?: number;
  ry?: number;
  rotation?: number;
}) {
  return (
    <G transform={rotation ? `rotate(${rotation}, ${cx}, ${cy})` : undefined}>
      <Ellipse cx={cx} cy={cy} rx={rx * 1.45} ry={ry * 1.45} fill={ACTIVE} opacity={0.14} />
      <Ellipse cx={cx} cy={cy} rx={rx * 0.9} ry={ry * 0.9} fill={ACTIVE} opacity={0.34} />
      <Circle cx={cx} cy={cy} r={Math.min(rx, ry) * 0.4} fill={ACTIVE} opacity={0.78} />
    </G>
  );
}

function BarbellEnd({ cx, cy, r = 10 }: { cx: number; cy: number; r?: number }) {
  return (
    <G>
      <Circle cx={cx} cy={cy} r={r} fill={EQUIP} stroke="#FFFFFF" strokeWidth={1.2} />
      <Circle cx={cx} cy={cy} r={r * 0.42} fill="#8A847C" />
    </G>
  );
}

function FrontBarbell({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  return (
    <G>
      <Line x1={x1 - 8} y1={y} x2={x2 + 8} y2={y} stroke={EQUIP} strokeWidth={3.5} strokeLinecap="round" />
      <Rect x={x1 - 12} y={y - 10} width={5.5} height={20} rx={2} fill={EQUIP} />
      <Rect x={x1 - 17} y={y - 7.5} width={4} height={15} rx={1.5} fill={ACTIVE} />
      <Rect x={x2 + 6.5} y={y - 10} width={5.5} height={20} rx={2} fill={EQUIP} />
      <Rect x={x2 + 13} y={y - 7.5} width={4} height={15} rx={1.5} fill={ACTIVE} />
    </G>
  );
}

function Dumbbell({ cx, cy, r = 4.5 }: { cx: number; cy: number; r?: number }) {
  return (
    <G>
      <Rect x={cx - r - 2} y={cy - r} width={r * 2 + 4} height={r * 2} rx={2.5} fill={EQUIP} />
      <Circle cx={cx} cy={cy} r={r * 0.42} fill={ACTIVE} />
    </G>
  );
}

function ArrowPath({ d }: { d: string }) {
  return (
    <Path
      d={d}
      stroke={ACTIVE}
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}

/** Static background ground/equipment + dashed Start ghost + directional motion arrow */
function renderStaticLayer(pattern: MotionPattern) {
  const ground = <Line x1={18} y1={142} x2={182} y2={142} stroke={GROUND} strokeWidth={2} strokeLinecap="round" />;

  switch (pattern) {
    case 'overhead_press':
      return (
        <G>
          {ground}
          {/* Ghost bar at start collarbone level */}
          <Line x1={52} y1={66} x2={148} y2={66} stroke={GHOST} strokeWidth={3} strokeDasharray="5 4" />
          {/* Ghost arms bent */}
          <Path d="M 86 64 L 68 78 L 66 66" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <Path d="M 114 64 L 132 78 L 134 66" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 42 62 V 28 M 36 34 L 42 27 L 48 34" />
          <ArrowPath d="M 158 62 V 28 M 152 34 L 158 27 L 164 34" />
        </G>
      );

    case 'bench_press':
      return (
        <G>
          {ground}
          {/* Flat bench */}
          <Rect x={42} y={102} width={96} height={7} rx={3} fill="#D5CEC2" />
          <Rect x={52} y={109} width={6} height={33} rx={2} fill="#B8B0A3" />
          <Rect x={122} y={109} width={6} height={33} rx={2} fill="#B8B0A3" />
          {/* Ghost lowered bar */}
          <Line x1={68} y1={84} x2={88} y2={84} stroke={GHOST} strokeWidth={3} strokeDasharray="4 4" />
          <Circle cx={78} cy={84} r={7} stroke={GHOST} strokeWidth={2.5} strokeDasharray="4 3" fill="none" />
          <ArrowPath d="M 102 82 V 42 M 96 48 L 102 41 L 108 48" />
        </G>
      );

    case 'squat':
      return (
        <G>
          {ground}
          {/* Ghost upright start posture */}
          <Circle cx={102} cy={38} r={9} stroke={GHOST} strokeWidth={2.5} strokeDasharray="4 3" fill="none" />
          <Path d="M 100 49 L 97 86 L 98 114 L 96 140" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 60 66 Q 52 92 62 110 M 55 106 L 62 111 L 66 102" />
        </G>
      );

    case 'deadlift':
      return (
        <G>
          {ground}
          {/* Ghost bottom hinge start */}
          <Path d="M 122 68 L 108 76 L 64 96 L 106 112 L 96 140" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <Circle cx={112} cy={128} r={11} stroke={GHOST} strokeWidth={2.5} strokeDasharray="4 3" fill="none" />
          <ArrowPath d="M 142 122 V 82 M 136 88 L 142 81 L 148 88" />
        </G>
      );

    case 'row':
      return (
        <G>
          {ground}
          {/* Ghost hanging arm */}
          <Path d="M 112 72 L 112 112" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeDasharray="4 4" />
          <Circle cx={112} cy={116} r={7} stroke={GHOST} strokeWidth={2.2} strokeDasharray="3 3" fill="none" />
          <ArrowPath d="M 134 110 Q 134 90 124 79 M 122 86 L 123 78 L 131 80" />
        </G>
      );

    case 'pull_up':
      return (
        <G>
          {/* Overhead pull-up bar */}
          <Line x1={40} y1={22} x2={160} y2={22} stroke={EQUIP} strokeWidth={5} strokeLinecap="round" />
          <Line x1={52} y1={22} x2={52} y2={10} stroke="#A8A29E" strokeWidth={3} strokeLinecap="round" />
          <Line x1={148} y1={22} x2={148} y2={10} stroke="#A8A29E" strokeWidth={3} strokeLinecap="round" />
          {/* Ghost dead-hang silhouette */}
          <Path d="M 70 24 L 84 62 M 130 24 L 116 62 M 100 66 V 104 L 93 136 M 100 104 L 107 136" stroke={GHOST} strokeWidth={4.5} strokeLinecap="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 150 96 V 54 M 144 60 L 150 53 L 156 60" />
        </G>
      );

    case 'curl':
      return (
        <G>
          {ground}
          {/* Ghost lowered arm */}
          <Path d="M 98 56 L 98 84 L 106 110" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 122 108 Q 136 86 122 64 M 120 71 L 122 63 L 129 66" />
        </G>
      );

    case 'tricep':
      return (
        <G>
          {ground}
          {/* Cable tower top-right anchor */}
          <Line x1={148} y1={14} x2={148} y2={142} stroke="#D5CEC2" strokeWidth={4} strokeLinecap="round" />
          <Line x1={124} y1={18} x2={156} y2={18} stroke={EQUIP} strokeWidth={4} strokeLinecap="round" />
          {/* Ghost bent-up start */}
          <Path d="M 96 56 L 98 82 L 122 64" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 134 68 Q 140 88 128 106 M 127 98 L 128 106 L 136 103" />
        </G>
      );

    case 'lateral_raise':
      return (
        <G>
          {ground}
          {/* Ghost resting arms at sides */}
          <Path d="M 85 58 L 78 96 M 115 58 L 122 96" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeDasharray="4 4" />
          <ArrowPath d="M 64 94 Q 44 82 40 62 M 35 69 L 40 61 L 47 67" />
          <ArrowPath d="M 136 94 Q 156 82 160 62 M 153 67 L 160 61 L 165 69" />
        </G>
      );

    case 'lunge':
      return (
        <G>
          {ground}
          {/* Ghost upright split stance */}
          <Path d="M 94 64 L 94 92 L 124 114 L 128 140 M 94 92 L 68 116 L 60 140" stroke={GHOST} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 48 76 V 110 M 42 104 L 48 111 L 54 104" />
        </G>
      );

    case 'push_up':
      return (
        <G>
          {ground}
          {/* Ghost top plank */}
          <Path d="M 44 138 L 90 116 L 134 94 L 136 138" stroke={GHOST} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 164 94 V 126 M 158 120 L 164 127 L 170 120" />
        </G>
      );

    case 'sit_up':
      return (
        <G>
          {/* Exercise mat */}
          <Rect x={24} y={138} width={152} height={6} rx={3} fill="#D5CEC2" />
          {/* Ghost lying flat */}
          <Circle cx={40} cy={124} r={8.5} stroke={GHOST} strokeWidth={2.5} strokeDasharray="4 3" fill="none" />
          <Path d="M 52 128 L 98 130" stroke={GHOST} strokeWidth={5} strokeLinecap="round" strokeDasharray="4 4" />
          <ArrowPath d="M 42 106 Q 58 72 90 66 M 83 62 L 91 66 L 85 73" />
        </G>
      );

    case 'plank':
      return (
        <G>
          {/* Exercise mat */}
          <Rect x={24} y={138} width={152} height={6} rx={3} fill="#D5CEC2" />
          {/* Alignment laser dashed line */}
          <Line x1={38} y1={134} x2={140} y2={92} stroke={ACTIVE} strokeWidth={1.6} strokeDasharray="4 4" opacity={0.45} />
          {/* Brace arrows keeping hips straight */}
          <ArrowPath d="M 92 78 V 98 M 87 93 L 92 99 L 97 93" />
          <ArrowPath d="M 92 135 V 122 M 87 127 L 92 121 L 97 127" />
        </G>
      );

    case 'run':
      return (
        <G>
          {ground}
          {/* Speed motion lines */}
          <Line x1={26} y1={66} x2={52} y2={66} stroke={GHOST} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={18} y1={82} x2={44} y2={82} stroke={GHOST} strokeWidth={2.5} strokeLinecap="round" />
          <ArrowPath d="M 134 52 H 170 M 164 46 L 171 52 L 164 58" />
        </G>
      );

    case 'sled':
      return (
        <G>
          {ground}
          {/* Ghost sled start position */}
          <Rect x={120} y={132} width={38} height={8} rx={2} stroke={GHOST} strokeWidth={2} strokeDasharray="4 3" fill="none" />
          <ArrowPath d="M 52 54 H 96 M 90 48 L 97 54 L 90 60" />
        </G>
      );

    case 'sled_pull':
      return (
        <G>
          {ground}
          {/* Ghost sled ahead on right */}
          <Rect x={136} y={132} width={38} height={8} rx={2} stroke={GHOST} strokeWidth={2} strokeDasharray="4 3" fill="none" />
          {/* Pull direction arrow (left) */}
          <ArrowPath d="M 118 52 H 74 M 80 46 L 73 52 L 80 58" />
        </G>
      );

    case 'ski_erg':
      return (
        <G>
          {ground}
          {/* SkiErg vertical tower & top flywheel */}
          <Rect x={144} y={24} width={10} height={118} rx={3} fill={EQUIP} />
          <Rect x={132} y={134} width={34} height={8} rx={2} fill="#8A847C" />
          <Circle cx={142} cy={46} r={14} stroke={EQUIP} strokeWidth={3.5} fill="#F3EFE8" />
          <Circle cx={142} cy={46} r={4.5} fill={ACTIVE} />
          {/* Ghost overhead reach */}
          <Path d="M 88 58 L 114 28" stroke={GHOST} strokeWidth={4.5} strokeLinecap="round" strokeDasharray="4 4" />
          {/* Downward pull arrow */}
          <ArrowPath d="M 122 44 Q 118 76 98 98 M 98 90 L 97 99 L 106 96" />
        </G>
      );

    case 'row_erg':
      return (
        <G>
          {ground}
          {/* Erg rail & flywheel */}
          <Line x1={42} y1={122} x2={148} y2={122} stroke={EQUIP} strokeWidth={5} strokeLinecap="round" />
          <Line x1={48} y1={122} x2={48} y2={142} stroke={EQUIP} strokeWidth={4} strokeLinecap="round" />
          <Line x1={142} y1={122} x2={142} y2={142} stroke={EQUIP} strokeWidth={4} strokeLinecap="round" />
          {/* Flywheel housing */}
          <Circle cx={154} cy={98} r={18} stroke={EQUIP} strokeWidth={3.5} fill="#F3EFE8" />
          <Circle cx={154} cy={98} r={5} fill={ACTIVE} />
          <Line x1={142} y1={122} x2={152} y2={106} stroke={EQUIP} strokeWidth={4} strokeLinecap="round" />
          {/* Footplate */}
          <Line x1={124} y1={122} x2={132} y2={104} stroke="#8A847C" strokeWidth={4} strokeLinecap="round" />
          {/* Drive direction arrow (left) */}
          <ArrowPath d="M 118 46 H 80 M 86 40 L 79 46 L 86 52" />
        </G>
      );

    case 'farmers_carry':
      return (
        <G>
          {ground}
          {/* Motion lines behind walker */}
          <Line x1={26} y1={66} x2={52} y2={66} stroke={GHOST} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={20} y1={82} x2={44} y2={82} stroke={GHOST} strokeWidth={2.5} strokeLinecap="round" />
          <ArrowPath d="M 134 52 H 170 M 164 46 L 171 52 L 164 58" />
        </G>
      );

    case 'wall_ball':
      return (
        <G>
          {ground}
          {/* Wall & target ring */}
          <Rect x={166} y={10} width={14} height={132} rx={2} fill="#D5CEC2" />
          <Circle cx={166} cy={32} r={8} stroke={ACTIVE} strokeWidth={3} fill="none" />
          {/* Ghost ball path */}
          <Path d="M 96 64 Q 124 34 156 32" stroke={GHOST} strokeWidth={2.5} strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 118 52 Q 134 36 150 32 M 143 29 L 151 32 L 146 39" />
        </G>
      );

    case 'burpee':
      return (
        <G>
          {ground}
          {/* Ghost low plank */}
          <Path d="M 38 136 L 80 124 L 124 114 L 130 138" stroke={GHOST} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" fill="none" />
          <ArrowPath d="M 148 112 Q 156 76 136 42 M 134 50 L 135 41 L 144 45" />
        </G>
      );

    case 'cycle':
      return (
        <G>
          {ground}
          {/* Spin bike frame */}
          <Circle cx={136} cy={116} r={22} stroke={EQUIP} strokeWidth={3.5} fill="#F3EFE8" />
          <Circle cx={136} cy={116} r={5} fill={ACTIVE} />
          <Line x1={68} y1={138} x2={152} y2={138} stroke={EQUIP} strokeWidth={4} strokeLinecap="round" />
          <Path d="M 76 138 L 92 108 L 136 116 M 92 108 L 80 86 M 136 116 L 126 74 L 144 72" stroke={EQUIP} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Saddle */}
          <Line x1={68} y1={86} x2={90} y2={86} stroke={INK} strokeWidth={5} strokeLinecap="round" />
          {/* Pedal rotation arrow */}
          <ArrowPath d="M 96 102 A 14 14 0 0 1 110 116 M 106 111 L 110 117 L 115 111" />
        </G>
      );

    default:
      return ground;
  }
}

/** Phase A = Start posture, Phase B = Peak/Finish posture */
function renderFigurePhase(pattern: MotionPattern, phase: 'start' | 'peak') {
  const isPeak = phase === 'peak';

  switch (pattern) {
    case 'overhead_press': {
      const barY = isPeak ? 24 : 66;
      const elbowY = isPeak ? 42 : 78;
      const elbowX = isPeak ? 74 : 68;
      const wristX = isPeak ? 72 : 66;
      return (
        <G>
          <MuscleGlow cx={84} cy={58} rx={9} ry={8} />
          <MuscleGlow cx={116} cy={58} rx={9} ry={8} />
          {/* Legs */}
          <Path d="M 92 98 L 89 140 M 108 98 L 111 140" stroke={INK} strokeWidth={7} strokeLinecap="round" />
          {/* Torso */}
          <Rect x={86} y={54} width={28} height={46} rx={10} fill={INK} />
          {/* Head */}
          <Circle cx={100} cy={38} r={9.5} fill={INK} />
          {/* Arms */}
          <Path d={`M 86 60 L ${elbowX} ${elbowY} L ${wristX} ${barY}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d={`M 114 60 L ${200 - elbowX} ${elbowY} L ${200 - wristX} ${barY}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <FrontBarbell x1={62} x2={138} y={barY} />
        </G>
      );
    }

    case 'bench_press': {
      const barY = isPeak ? 38 : 84;
      const elbowX = isPeak ? 76 : 64;
      const elbowY = isPeak ? 66 : 108;
      return (
        <G>
          <MuscleGlow cx={84} cy={88} rx={12} ry={8} />
          {/* Back leg */}
          <Path d="M 122 96 L 146 108 L 154 140" stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso & head flat on bench */}
          <Circle cx={54} cy={89} r={9.5} fill={INK} />
          <Path d="M 68 95 L 122 95" stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Front leg */}
          <Path d="M 120 96 L 144 108 L 148 140" stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Arm pressing barbell */}
          <Path d={`M 78 94 L ${elbowX} ${elbowY} L 78 ${barY}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <BarbellEnd cx={78} cy={barY} r={10} />
        </G>
      );
    }

    case 'squat': {
      const head = isPeak ? [112, 58] : [102, 34];
      const sh = isPeak ? [96, 70] : [98, 52];
      const hip = isPeak ? [66, 102] : [96, 90];
      const knee = isPeak ? [112, 104] : [100, 114];
      return (
        <G>
          <MuscleGlow cx={isPeak ? 90 : 98} cy={isPeak ? 105 : 104} rx={12} ry={10} />
          {/* Back leg */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${knee[0] - 5} ${knee[1]} L 92 140`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hip[0]} ${hip[1]}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Front leg */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${knee[0]} ${knee[1]} L 98 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9.5} fill={INK} />
          {/* Arm holding bar on back */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${sh[0] - 10} ${sh[1] + 10} L ${sh[0] - 4} ${sh[1] - 4}`} stroke={INK} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <BarbellEnd cx={sh[0] - 5} cy={sh[1] - 6} r={9.5} />
        </G>
      );
    }

    case 'deadlift': {
      const head = isPeak ? [100, 34] : [126, 66];
      const sh = isPeak ? [96, 54] : [112, 74];
      const hip = isPeak ? [96, 90] : [64, 94];
      const knee = isPeak ? [98, 114] : [104, 112];
      const bar = isPeak ? [110, 92] : [112, 128];
      return (
        <G>
          <MuscleGlow cx={isPeak ? 86 : 82} cy={isPeak ? 104 : 84} rx={12} ry={9} rotation={isPeak ? 0 : -25} />
          {/* Legs */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${knee[0]} ${knee[1]} L 98 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hip[0]} ${hip[1]}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9.5} fill={INK} />
          {/* Straight arms to bar */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${bar[0]} ${bar[1]}`} stroke={INK} strokeWidth={6} strokeLinecap="round" />
          <BarbellEnd cx={bar[0]} cy={bar[1]} r={12} />
        </G>
      );
    }

    case 'row': {
      const elbow = isPeak ? [88, 66] : [112, 92];
      const wrist = isPeak ? [96, 86] : [112, 114];
      return (
        <G>
          <MuscleGlow cx={90} cy={72} rx={13} ry={8} rotation={-22} />
          {/* Legs */}
          <Path d="M 68 92 L 88 114 L 96 140" stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Hinged torso */}
          <Path d="M 110 70 L 68 92" stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={128} cy={62} r={9.5} fill={INK} />
          {/* Pulling arm */}
          <Path d={`M 108 72 L ${elbow[0]} ${elbow[1]} L ${wrist[0]} ${wrist[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <BarbellEnd cx={wrist[0]} cy={wrist[1]} r={8.5} />
        </G>
      );
    }

    case 'pull_up': {
      const headY = isPeak ? 19 : 56;
      const bodyTop = isPeak ? 34 : 70;
      const bodyBot = isPeak ? 74 : 108;
      const elbowY = isPeak ? 48 : 42;
      const elbowX = isPeak ? 66 : 76;
      return (
        <G>
          <MuscleGlow cx={87} cy={bodyTop + 14} rx={8} ry={13} />
          <MuscleGlow cx={113} cy={bodyTop + 14} rx={8} ry={13} />
          {/* Arms holding bar */}
          <Path d={`M 70 22 L ${elbowX} ${elbowY} L 87 ${bodyTop + 6}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d={`M 130 22 L ${200 - elbowX} ${elbowY} L 113 ${bodyTop + 6}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Rect x={86} y={bodyTop} width={28} height={bodyBot - bodyTop} rx={10} fill={INK} />
          {/* Legs */}
          <Path d={`M 93 ${bodyBot} L 91 ${bodyBot + 32} M 107 ${bodyBot} L 109 ${bodyBot + 32}`} stroke={INK} strokeWidth={7} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={100} cy={headY} r={9.5} fill={INK} />
        </G>
      );
    }

    case 'curl': {
      const wrist = isPeak ? [114, 62] : [106, 110];
      return (
        <G>
          <MuscleGlow cx={102} cy={72} rx={7} ry={10} />
          {/* Standing body */}
          <Path d="M 96 94 L 96 140" stroke={INK} strokeWidth={7.5} strokeLinecap="round" />
          <Path d="M 96 54 L 96 94" stroke={INK} strokeWidth={11.5} strokeLinecap="round" />
          <Circle cx={98} cy={36} r={9.5} fill={INK} />
          {/* Pinned upper arm + curling forearm */}
          <Path d={`M 97 56 L 98 84 L ${wrist[0]} ${wrist[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Dumbbell cx={wrist[0]} cy={wrist[1]} r={5.5} />
        </G>
      );
    }

    case 'tricep': {
      const wrist = isPeak ? [114, 108] : [122, 64];
      return (
        <G>
          <MuscleGlow cx={91} cy={72} rx={6.5} ry={10} />
          {/* Cable rope line to handle */}
          <Line x1={128} y1={18} x2={wrist[0]} y2={wrist[1]} stroke="#8A847C" strokeWidth={2.2} />
          {/* Standing body */}
          <Path d="M 94 94 L 92 140" stroke={INK} strokeWidth={7.5} strokeLinecap="round" />
          <Path d="M 96 54 L 94 94" stroke={INK} strokeWidth={11.5} strokeLinecap="round" />
          <Circle cx={98} cy={36} r={9.5} fill={INK} />
          {/* Pinned elbow extending downward */}
          <Path d={`M 96 56 L 98 82 L ${wrist[0]} ${wrist[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Rect x={wrist[0] - 6} y={wrist[1] - 2.5} width={12} height={5} rx={2.5} fill={ACTIVE} />
        </G>
      );
    }

    case 'lateral_raise': {
      const wristX = isPeak ? 42 : 76;
      const wristY = isPeak ? 58 : 96;
      const elbowX = isPeak ? 64 : 80;
      const elbowY = isPeak ? 60 : 78;
      return (
        <G>
          <MuscleGlow cx={84} cy={58} rx={9} ry={7.5} />
          <MuscleGlow cx={116} cy={58} rx={9} ry={7.5} />
          {/* Legs */}
          <Path d="M 92 98 L 90 140 M 108 98 L 110 140" stroke={INK} strokeWidth={7} strokeLinecap="round" />
          {/* Torso */}
          <Rect x={86} y={54} width={28} height={46} rx={10} fill={INK} />
          {/* Head */}
          <Circle cx={100} cy={36} r={9.5} fill={INK} />
          {/* Arms raising wide */}
          <Path d={`M 86 60 L ${elbowX} ${elbowY} L ${wristX} ${wristY}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d={`M 114 60 L ${200 - elbowX} ${elbowY} L ${200 - wristX} ${wristY}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Dumbbell cx={wristX} cy={wristY} r={5} />
          <Dumbbell cx={200 - wristX} cy={wristY} r={5} />
        </G>
      );
    }

    case 'lunge': {
      const hipY = isPeak ? 106 : 90;
      const shY = isPeak ? 70 : 54;
      const headY = isPeak ? 52 : 36;
      const backKnee = isPeak ? [70, 134] : [68, 114];
      const frontKnee = isPeak ? [128, 108] : [122, 114];
      return (
        <G>
          <MuscleGlow cx={112} cy={isPeak ? 108 : 102} rx={11} ry={9} />
          {/* Back leg */}
          <Path d={`M 94 ${hipY} L ${backKnee[0]} ${backKnee[1]} L 54 140`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Path d={`M 94 ${shY} L 94 ${hipY}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Front leg */}
          <Path d={`M 94 ${hipY} L ${frontKnee[0]} ${frontKnee[1]} L 128 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Head */}
          <Circle cx={94} cy={headY} r={9.5} fill={INK} />
          {/* Arm holding dumbbell at side */}
          <Path d={`M 94 ${shY + 4} L 96 ${hipY + 8}`} stroke={INK} strokeWidth={5.5} strokeLinecap="round" />
          <Dumbbell cx={96} cy={hipY + 11} r={4.5} />
        </G>
      );
    }

    case 'push_up': {
      const sh = isPeak ? [132, 126] : [132, 92];
      const hip = isPeak ? [88, 130] : [88, 114];
      const head = isPeak ? [150, 120] : [148, 82];
      const elbow = isPeak ? [116, 114] : [134, 116];
      return (
        <G>
          <MuscleGlow cx={sh[0] - 6} cy={sh[1] + 5} rx={10} ry={7} />
          {/* Rigid body plank */}
          <Path d={`M 42 138 L ${hip[0]} ${hip[1]} L ${sh[0]} ${sh[1]}`} stroke={INK} strokeWidth={10.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9} fill={INK} />
          {/* Arm */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${elbow[0]} ${elbow[1]} L 136 139`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </G>
      );
    }

    case 'sit_up': {
      const sh = isPeak ? [90, 82] : [52, 126];
      const head = isPeak ? [102, 68] : [38, 122];
      const elbow = isPeak ? [110, 74] : [48, 114];
      return (
        <G>
          <MuscleGlow cx={isPeak ? 94 : 76} cy={isPeak ? 106 : 126} rx={12} ry={8} />
          {/* Bent legs resting on mat */}
          <Path d="M 98 128 L 130 98 L 154 136" stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso curling up */}
          <Path d={`M ${sh[0]} ${sh[1]} L 98 128`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9} fill={INK} />
          {/* Arm bent behind ears */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${elbow[0]} ${elbow[1]} L ${head[0] - 4} ${head[1] + 2}`} stroke={INK} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </G>
      );
    }

    case 'plank': {
      const braceRx = isPeak ? 14 : 11;
      return (
        <G>
          <MuscleGlow cx={92} cy={115} rx={braceRx} ry={8} rotation={-21} />
          {/* Straight body plank on forearms */}
          <Path d="M 42 135 L 88 117 L 134 99" stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head neutral */}
          <Circle cx={152} cy={92} r={9} fill={INK} />
          {/* Forearm resting flat on mat */}
          <Path d="M 134 99 L 132 134 L 156 134" stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </G>
      );
    }

    case 'run': {
      const frontKnee = isPeak ? [116, 102] : [114, 108];
      const frontFoot = isPeak ? [132, 134] : [126, 138];
      const backKnee = isPeak ? [76, 114] : [78, 108];
      const backFoot = isPeak ? [54, 132] : [58, 128];
      const frontArm = isPeak ? [116, 76] : [112, 82];
      const backArm = isPeak ? [72, 86] : [76, 76];
      return (
        <G>
          <MuscleGlow cx={isPeak ? 106 : 86} cy={112} rx={9} ry={11} />
          {/* Back arm & leg */}
          <Path d={`M 98 62 L ${backArm[0]} ${backArm[1]} L ${backArm[0] - 8} ${backArm[1] - 10}`} stroke={BACK_LIMB} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d={`M 92 92 L ${backKnee[0]} ${backKnee[1]} L ${backFoot[0]} ${backFoot[1]}`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso forward lean */}
          <Path d="M 102 58 L 90 92" stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={110} cy={42} r={9.5} fill={INK} />
          {/* Front leg & arm */}
          <Path d={`M 92 92 L ${frontKnee[0]} ${frontKnee[1]} L ${frontFoot[0]} ${frontFoot[1]}`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d={`M 102 62 L ${frontArm[0]} ${frontArm[1]} L ${frontArm[0] + 10} ${frontArm[1] - 12}`} stroke={INK} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </G>
      );
    }

    case 'sled': {
      const shift = isPeak ? 14 : 0;
      return (
        <G>
          <MuscleGlow cx={56 + shift} cy={114} rx={11} ry={9} />
          {/* Heavy loaded sled */}
          <Rect x={122 + shift} y={132} width={44} height={8} rx={2.5} fill={EQUIP} />
          <Rect x={138 + shift} y={114} width={22} height={18} rx={2} fill={ACTIVE} />
          <Rect x={141 + shift} y={102} width={16} height={12} rx={2} fill={EQUIP} />
          <Line x1={128 + shift} y1={76} x2={128 + shift} y2={132} stroke={EQUIP} strokeWidth={5} strokeLinecap="round" />
          {/* Back driving leg */}
          <Path d={`M ${60 + shift} 96 L ${44 + shift} 118 L ${32 + shift} 140`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Front driving leg */}
          <Path d={`M ${60 + shift} 96 L ${82 + shift} 118 L ${74 + shift} 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Driving torso */}
          <Path d={`M ${94 + shift} 78 L ${60 + shift} 96`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={108 + shift} cy={66} r={9} fill={INK} />
          {/* Locked arms pushing pole */}
          <Path d={`M ${94 + shift} 78 L ${128 + shift} 84`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
        </G>
      );
    }

    case 'sled_pull': {
      const sledShift = isPeak ? -10 : 0;
      const hipX = isPeak ? 48 : 54;
      const shX = isPeak ? 34 : 44;
      const shY = isPeak ? 74 : 68;
      const frontHand = isPeak ? [56, 86] : [88, 86];
      const backHand = isPeak ? [88, 86] : [56, 86];
      return (
        <G>
          <MuscleGlow cx={shX + 4} cy={shY + 12} rx={10} ry={9} rotation={-18} />
          <MuscleGlow cx={hipX + 2} cy={104} rx={10} ry={8} />
          {/* Loaded sled on right */}
          <Rect x={136 + sledShift} y={132} width={44} height={8} rx={2.5} fill={EQUIP} />
          <Rect x={148 + sledShift} y={112} width={24} height={20} rx={2} fill={ACTIVE} />
          <Rect x={152 + sledShift} y={100} width={16} height={12} rx={2} fill={EQUIP} />
          {/* Taut pull rope */}
          <Line x1={52} y1={86} x2={136 + sledShift} y2={126} stroke="#8A847C" strokeWidth={3.2} strokeLinecap="round" />
          {/* Back leg */}
          <Path d={`M ${hipX} 102 L ${hipX + 16} 118 L ${hipX + 22} 140`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Front leg */}
          <Path d={`M ${hipX} 102 L ${hipX + 26} 114 L ${hipX + 36} 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Leaning back torso */}
          <Path d={`M ${shX} ${shY} L ${hipX} 102`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={shX - 2} cy={shY - 17} r={9} fill={INK} />
          {/* Alternating hand-over-hand pulling arms */}
          <Path d={`M ${shX} ${shY} L ${backHand[0]} ${backHand[1]}`} stroke={BACK_LIMB} strokeWidth={6} strokeLinecap="round" />
          <Path d={`M ${shX} ${shY} L ${frontHand[0]} ${frontHand[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
          {/* Rope slack loop behind */}
          <Path d={`M 52 86 Q 36 108 18 136`} stroke="#8A847C" strokeWidth={2.5} strokeDasharray="3 3" fill="none" />
        </G>
      );
    }

    case 'ski_erg': {
      const sh = isPeak ? [98, 72] : [86, 56];
      const hip = isPeak ? [74, 102] : [86, 94];
      const head = isPeak ? [110, 56] : [88, 38];
      const hand = isPeak ? [82, 114] : [116, 26];
      return (
        <G>
          <MuscleGlow cx={sh[0] - 4} cy={sh[1] + 14} rx={10} ry={12} />
          {/* Cable rope line */}
          <Line x1={134} y1={34} x2={hand[0]} y2={hand[1]} stroke="#8A847C" strokeWidth={2.4} />
          {/* Back leg */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${isPeak ? 90 : 88} 120 L 82 140`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Front leg */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${isPeak ? 98 : 94} 120 L 92 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hip[0]} ${hip[1]}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9.5} fill={INK} />
          {/* Double-arm downward pull */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hand[0]} ${hand[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
          {/* Handle */}
          <Rect x={hand[0] - 4} y={hand[1] - 4} width={8} height={8} rx={2} fill={ACTIVE} />
        </G>
      );
    }

    case 'row_erg': {
      const seatX = isPeak ? 66 : 100;
      const hip = [seatX, 108];
      const sh = isPeak ? [50, 74] : [108, 76];
      const head = isPeak ? [46, 56] : [114, 58];
      const knee = isPeak ? [98, 108] : [118, 86];
      const elbow = isPeak ? [42, 88] : [120, 88];
      const hand = isPeak ? [72, 88] : [132, 92];
      return (
        <G>
          <MuscleGlow cx={isPeak ? 58 : 106} cy={isPeak ? 82 : 104} rx={11} ry={9} />
          {/* Seat */}
          <Rect x={seatX - 10} y={114} width={20} height={6} rx={2} fill={EQUIP} />
          {/* Chain / strap to flywheel */}
          <Line x1={hand[0]} y1={hand[1]} x2={146} y2={96} stroke="#8A847C" strokeWidth={2.4} />
          {/* Legs driving from footplate */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${knee[0]} ${knee[1]} L 128 112`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hip[0]} ${hip[1]}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9} fill={INK} />
          {/* Arms pulling handle */}
          <Path
            d={isPeak ? `M ${sh[0]} ${sh[1]} L ${elbow[0]} ${elbow[1]} L ${hand[0]} ${hand[1]}` : `M ${sh[0]} ${sh[1]} L ${hand[0]} ${hand[1]}`}
            stroke={INK}
            strokeWidth={6.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <Rect x={hand[0] - 2} y={hand[1] - 5} width={5} height={10} rx={2} fill={ACTIVE} />
        </G>
      );
    }

    case 'farmers_carry': {
      const frontFoot = isPeak ? [118, 140] : [82, 140];
      const backFoot = isPeak ? [82, 140] : [118, 140];
      const frontKnee = isPeak ? [110, 114] : [90, 114];
      const backKnee = isPeak ? [90, 114] : [110, 114];
      return (
        <G>
          <MuscleGlow cx={94} cy={62} rx={8} ry={8} />
          <MuscleGlow cx={98} cy={100} rx={8} ry={9} />
          {/* Back leg */}
          <Path d={`M 96 92 L ${backKnee[0]} ${backKnee[1]} L ${backFoot[0]} ${backFoot[1]}`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Back arm + kettlebell */}
          <Path d="M 92 60 L 82 96" stroke={BACK_LIMB} strokeWidth={5.5} strokeLinecap="round" />
          <Circle cx={82} cy={106} r={7.5} fill={BACK_LIMB} />
          <Rect x={77} y={96} width={10} height={4} rx={2} fill={EQUIP} />
          {/* Tall braced torso */}
          <Path d="M 96 54 L 96 92" stroke={INK} strokeWidth={12} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={98} cy={36} r={9.5} fill={INK} />
          {/* Front leg */}
          <Path d={`M 96 92 L ${frontKnee[0]} ${frontKnee[1]} L ${frontFoot[0]} ${frontFoot[1]}`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Front arm + heavy kettlebell */}
          <Path d="M 100 60 L 106 96" stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
          <Rect x={100} y={95} width={12} height={4.5} rx={2} fill={EQUIP} />
          <Circle cx={106} cy={107} r={8.5} fill={ACTIVE} stroke={EQUIP} strokeWidth={1.6} />
        </G>
      );
    }

    case 'wall_ball': {
      const head = isPeak ? [96, 36] : [100, 62];
      const sh = isPeak ? [94, 54] : [92, 74];
      const hip = isPeak ? [94, 90] : [64, 102];
      const knee = isPeak ? [98, 116] : [108, 104];
      const hand = isPeak ? [118, 28] : [114, 72];
      const ball = isPeak ? [154, 32] : [120, 68];
      return (
        <G>
          <MuscleGlow cx={isPeak ? 98 : 88} cy={isPeak ? 58 : 104} rx={12} ry={10} />
          {/* Back leg */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${knee[0] - 5} ${knee[1]} L 88 140`} stroke={BACK_LIMB} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Torso */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hip[0]} ${hip[1]}`} stroke={INK} strokeWidth={11} strokeLinecap="round" />
          {/* Front leg */}
          <Path d={`M ${hip[0]} ${hip[1]} L ${knee[0]} ${knee[1]} L 96 140`} stroke={INK} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Head */}
          <Circle cx={head[0]} cy={head[1]} r={9.5} fill={INK} />
          {/* Arms holding or launching ball */}
          <Path d={`M ${sh[0]} ${sh[1]} L ${hand[0]} ${hand[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
          {/* Medicine ball */}
          <Circle cx={ball[0]} cy={ball[1]} r={9.5} fill={ACTIVE} stroke={EQUIP} strokeWidth={1.6} />
        </G>
      );
    }

    case 'burpee': {
      if (!isPeak) {
        return (
          <G>
            <MuscleGlow cx={102} cy={124} rx={14} ry={8} />
            <Path d="M 38 136 L 80 124 L 122 114" stroke={INK} strokeWidth={10.5} strokeLinecap="round" />
            <Circle cx={138} cy={106} r={8.5} fill={INK} />
            <Path d="M 122 114 L 126 138" stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
          </G>
        );
      }
      return (
        <G>
          <MuscleGlow cx={100} cy={76} rx={14} ry={14} />
          {/* Explosive mid-air jump */}
          <Path d="M 96 90 L 90 112 L 82 122 M 104 90 L 110 112 L 116 122" stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d="M 100 54 L 100 90" stroke={INK} strokeWidth={11} strokeLinecap="round" />
          <Circle cx={100} cy={38} r={9} fill={INK} />
          <Path d="M 98 56 L 84 22 M 102 56 L 116 22" stroke={INK} strokeWidth={6} strokeLinecap="round" />
        </G>
      );
    }

    case 'cycle': {
      const frontKnee = isPeak ? [112, 92] : [104, 108];
      const frontFoot = isPeak ? [108, 128] : [96, 118];
      const backKnee = isPeak ? [102, 108] : [114, 92];
      const backFoot = isPeak ? [96, 118] : [108, 128];
      return (
        <G>
          <MuscleGlow cx={102} cy={102} rx={11} ry={9} />
          {/* Back leg */}
          <Path d={`M 82 86 L ${backKnee[0]} ${backKnee[1]} L ${backFoot[0]} ${backFoot[1]}`} stroke={BACK_LIMB} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Leaning rider torso */}
          <Path d="M 106 58 L 82 86" stroke={INK} strokeWidth={10.5} strokeLinecap="round" />
          {/* Head */}
          <Circle cx={116} cy={42} r={9} fill={INK} />
          {/* Arm on handlebars */}
          <Path d="M 106 60 L 122 68 L 136 72" stroke={INK} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {/* Front leg driving pedal */}
          <Path d={`M 82 86 L ${frontKnee[0]} ${frontKnee[1]} L ${frontFoot[0]} ${frontFoot[1]}`} stroke={INK} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </G>
      );
    }

    default:
      return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  Public <ExerciseMotionSvg />                                              */
/* -------------------------------------------------------------------------- */

export interface ExerciseMotionSvgProps {
  pattern: MotionPattern;
  size?: number;
  animated?: boolean;
  onPhaseChange?: (phase: 'start' | 'peak') => void;
  style?: StyleProp<ViewStyle>;
}

export function ExerciseMotionSvg({
  pattern,
  size = 180,
  animated = true,
  onPhaseChange,
  style,
}: ExerciseMotionSvgProps) {
  const height = Math.round(size * 0.8);
  const crossfade = useRef(new Animated.Value(0)).current;
  const phaseRef = useRef<'start' | 'peak'>('start');

  useEffect(() => {
    if (!animated) {
      crossfade.setValue(0);
      phaseRef.current = 'start';
      onPhaseChange?.('start');
      return;
    }

    const listenerId = crossfade.addListener(({ value }) => {
      const nextPhase: 'start' | 'peak' = value >= 0.5 ? 'peak' : 'start';
      if (nextPhase !== phaseRef.current) {
        phaseRef.current = nextPhase;
        onPhaseChange?.(nextPhase);
      }
    });

    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(520),
        Animated.timing(crossfade, {
          toValue: 1,
          duration: 640,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.delay(680),
        Animated.timing(crossfade, {
          toValue: 0,
          duration: 640,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();

    return () => {
      loop.stop();
      crossfade.removeListener(listenerId);
    };
  }, [animated, crossfade, onPhaseChange, pattern]);

  const startOpacity = crossfade.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });

  const peakOpacity = crossfade.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <View style={[styles.svgStage, { width: size, height }, style]}>
      {/* Static layer: ground, equipment, ghost start posture, curved motion arrow */}
      <Svg
        width={size}
        height={height}
        viewBox="0 0 200 160"
        style={StyleSheet.absoluteFill}
        preserveAspectRatio="xMidYMid meet"
      >
        {renderStaticLayer(pattern)}
      </Svg>

      {/* Phase A: Start */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { opacity: startOpacity }]}
      >
        <Svg
          width={size}
          height={height}
          viewBox="0 0 200 160"
          preserveAspectRatio="xMidYMid meet"
        >
          {renderFigurePhase(pattern, 'start')}
        </Svg>
      </Animated.View>

      {/* Phase B: Peak */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { opacity: peakOpacity }]}
      >
        <Svg
          width={size}
          height={height}
          viewBox="0 0 200 160"
          preserveAspectRatio="xMidYMid meet"
        >
          {renderFigurePhase(pattern, 'peak')}
        </Svg>
      </Animated.View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Form Guide Sheet Modal                                                    */
/* -------------------------------------------------------------------------- */

export interface ExerciseGuideModalProps {
  visible: boolean;
  exerciseName: string;
  muscleGroup?: string;
  equipment?: string;
  onClose: () => void;
}

function formatEquipment(equipment?: string): string | null {
  if (!equipment) return null;
  return equipment.charAt(0).toUpperCase() + equipment.slice(1);
}

export function ExerciseGuideModal({
  visible,
  exerciseName,
  muscleGroup,
  equipment,
  onClose,
}: ExerciseGuideModalProps) {
  const guide = getExerciseGuide(exerciseName, muscleGroup);
  const [phase, setPhase] = useState<'start' | 'peak'>('start');
  const equipmentLabel = formatEquipment(equipment);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <View style={styles.modalSheet}>
          <View style={styles.dragHandle} />

          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderText}>
              <Text style={styles.modalLabel}>FORM & MOTION GUIDE</Text>
              <Text style={styles.modalTitle} numberOfLines={2}>
                {guide.title}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close exercise guide"
              hitSlop={10}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && { opacity: 0.7 },
              ]}
            >
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.modalScrollContent}
          >
            {/* Hero animated motion stage OR clean muscle-target card */}
            {guide.showFigure !== false ? (
              <View style={styles.heroMotionCard}>
                <View style={styles.phaseToggleRow}>
                  <View
                    style={[
                      styles.phasePill,
                      phase === 'start' && styles.phasePillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.phasePillText,
                        phase === 'start' && styles.phasePillTextActive,
                      ]}
                    >
                      1 · Start
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.phasePill,
                      phase === 'peak' && styles.phasePillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.phasePillText,
                        phase === 'peak' && styles.phasePillTextActive,
                      ]}
                    >
                      2 · Peak
                    </Text>
                  </View>
                </View>

                <ExerciseMotionSvg
                  pattern={guide.pattern}
                  size={230}
                  animated={visible}
                  onPhaseChange={setPhase}
                />

                <View style={styles.legendRow}>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: colors.primary }]} />
                    <Text style={styles.legendText}>Active muscle</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDash]} />
                    <Text style={styles.legendText}>Start posture</Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.muscleHeroCard}>
                <View style={styles.muscleHeroIconWrap}>
                  <DumbbellIcon size={24} color={colors.primaryDark} />
                </View>
                <Text style={styles.muscleHeroLabel}>TARGET MUSCLES</Text>
                <Text style={styles.muscleHeroTitle}>{guide.targetMuscles}</Text>
                <Text style={styles.muscleHeroSub}>
                  Follow the 3 form cues below for smooth, controlled reps.
                </Text>
              </View>
            )}

            {/* Target muscles & equipment pills */}
            <View style={styles.metaPillsRow}>
              <View style={styles.musclePill}>
                <View style={styles.muscleDot} />
                <Text style={styles.musclePillText}>{guide.targetMuscles}</Text>
              </View>
              {equipmentLabel && (
                <View style={styles.equipmentPill}>
                  <DumbbellIcon size={13} color={colors.inkSecondary} />
                  <Text style={styles.equipmentPillText}>{equipmentLabel}</Text>
                </View>
              )}
            </View>

            {/* Breathing cue */}
            <View style={styles.breathingCard}>
              <Text style={styles.breathingLabel}>BREATHING</Text>
              <Text style={styles.breathingText}>{guide.breathingTip}</Text>
            </View>

            {/* 3 crisp form cues */}
            <View style={styles.cuesCard}>
              <Text style={styles.sectionHeading}>How to do it</Text>
              <View style={styles.cuesList}>
                {guide.cues.map((cue, idx) => (
                  <View key={idx} style={styles.cueRow}>
                    <View style={styles.cueIndexCircle}>
                      <Text style={styles.cueIndexText}>{idx + 1}</Text>
                    </View>
                    <Text style={styles.cueText}>{cue}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Watch out for */}
            <View style={styles.mistakeCard}>
              <Text style={styles.mistakeLabel}>WATCH OUT FOR</Text>
              <Text style={styles.mistakeText}>{guide.commonMistake}</Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  svgStage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Modal sheet
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '89%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  dragHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  modalHeaderText: {
    flex: 1,
  },
  modalLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.primary,
    marginBottom: 2,
  },
  modalTitle: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.ink,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScrollContent: {
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },

  // Hero SVG card
  heroMotionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadows.soft,
  },
  muscleHeroCard: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    gap: 6,
  },
  muscleHeroIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  muscleHeroLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.85,
    color: colors.primaryDark,
  },
  muscleHeroTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  muscleHeroSub: {
    fontSize: 12.5,
    lineHeight: 17.5,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  phaseToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    padding: 3,
  },
  phasePill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  phasePillActive: {
    backgroundColor: colors.ink,
  },
  phasePillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  phasePillTextActive: {
    color: colors.inkInverse,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    marginTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendDash: {
    width: 14,
    height: 0,
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: GHOST,
  },
  legendText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
  },

  // Meta pills
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  musclePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  muscleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  musclePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  equipmentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  equipmentPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },

  // Breathing card
  breathingCard: {
    backgroundColor: colors.proteinSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    gap: 3,
  },
  breathingLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.protein,
  },
  breathingText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: colors.ink,
  },

  // Form cues list
  cuesCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  sectionHeading: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
  },
  cuesList: {
    gap: spacing.sm,
  },
  cueRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  cueIndexCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  cueIndexText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.ink,
  },
  cueText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.inkSecondary,
  },

  // Mistake callout
  mistakeCard: {
    backgroundColor: colors.carbsSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.carbsBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    gap: 3,
  },
  mistakeLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.carbsDark,
  },
  mistakeText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: colors.ink,
  },
});
