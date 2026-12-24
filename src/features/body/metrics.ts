/** Every body measure we show: what Apple calls it, how it is read, and what it means in plain words. */

export type MetricGroup = 'Heart' | 'Sleep' | 'Body' | 'Movement';

export type MetricId =
  | 'restingHr' | 'sleepHr' | 'hrv' | 'vo2' | 'walkingHr' | 'hrRecovery'
  | 'sleep' | 'breathing' | 'oxygen' | 'wristTemp'
  | 'weight' | 'bodyFat' | 'leanMass' | 'waist'
  | 'steps' | 'exercise' | 'activeEnergy';

export interface Metric {
  id: MetricId;
  group: MetricGroup;
  name: string;
  /** Shown after the number. Empty for sleep, which reads as hours and minutes. */
  unit: string;
  decimals: number;
  /** The usual range is rounded to this instead, for big numbers: -2 is the nearest hundred. */
  rangeDecimals?: number;
  /**
   * usual: compared with the person's own usual range.
   * trend: moves slowly, so it is compared with an earlier month instead.
   */
  compare: 'usual' | 'trend';
  /** Added up over the day, so today is not finished yet. */
  total?: boolean;
  /** The usual range is never narrower than this either side of the middle. */
  floor: number;
  /** Uneven spread (high values stretch further), so the range is worked out on a log scale. */
  log?: boolean;
  /** For trends: what is compared with what, and the smallest change worth mentioning. */
  trend?: { recentDays: number; from: number; to: number; min: number; least: number; ago: string };
  /** Hidden behind "more" so the page stays short. */
  extra?: boolean;
  /** One plain line under the name on the detail page. */
  what: string;
  moves: string;
}

const MONTH = { recentDays: 14, from: 21, to: 45, min: 2, ago: 'a month ago' };
const SEASON = { recentDays: 30, from: 60, to: 120, min: 3, ago: 'three months ago' };

export const METRICS: readonly Metric[] = [
  {
    id: 'restingHr', group: 'Heart', name: 'Resting heart rate', unit: 'bpm', decimals: 0, compare: 'usual', floor: 2,
    what: 'How many times your heart beats in a minute when you’re at rest. As people get fitter over months, it often drifts down.',
    moves: 'It tends to be higher after poor sleep, a hard session, alcohol, a hot night, stress or when you’re coming down with something.',
  },
  {
    // Only for devices that share heart rate all day but no resting value. Worked out here, so it never goes by Apple's name.
    id: 'sleepHr', group: 'Heart', name: 'Lowest heart rate asleep', unit: 'bpm', decimals: 0, compare: 'usual', floor: 2,
    what: 'The calmest half hour of your night: the lowest 30-minute average while you slept. We work it out from your device’s heart rate, and it isn’t the same as resting heart rate.',
    moves: 'It tends to be higher after a late meal, alcohol, a hard evening session, a hot room or when you’re coming down with something.',
  },
  {
    id: 'hrv', group: 'Heart', name: 'Heart rate variability', unit: 'ms', decimals: 0, compare: 'usual', floor: 4, log: true,
    what: 'HRV is the tiny difference in time between one heartbeat and the next. Everyone’s number is different, so only compare it with your own.',
    moves: 'It tends to drop after hard training, short sleep, alcohol or stress, and to rise when you’re rested. It jumps around from day to day, so the 7-day average says more than one reading.',
  },
  {
    id: 'vo2', group: 'Heart', name: 'Cardio fitness', unit: 'VO₂ max', decimals: 1, compare: 'trend', floor: 1,
    trend: { ...SEASON, least: 1 },
    what: 'An estimate of how much oxygen your body can use when you work hard. Higher means you can keep going at a faster pace.',
    moves: 'Regular runs, brisk walks and intervals tend to raise it over weeks and months. Watches that measure it work it out from outdoor walks, runs and hikes.',
  },
  {
    id: 'walkingHr', group: 'Heart', name: 'Walking heart rate', unit: 'bpm', decimals: 0, compare: 'usual', floor: 3, extra: true,
    what: 'Your average heart rate at a steady walk. If the same walk gets easier for you, this comes down.',
    moves: 'Heat, hills, walking faster and tired days push it up.',
  },
  {
    id: 'hrRecovery', group: 'Heart', name: 'Heart rate recovery', unit: 'bpm', decimals: 0, compare: 'trend', floor: 3, extra: true,
    trend: { ...SEASON, least: 3 },
    what: 'How far your heart rate falls in the first minute after a workout. A bigger drop means it settles faster.',
    moves: 'It depends on how hard you finished, so compare similar workouts. It often grows as you get fitter.',
  },
  {
    id: 'sleep', group: 'Sleep', name: 'Time asleep', unit: '', decimals: 0, compare: 'usual', floor: 30,
    what: 'Time asleep in your main sleep. Lying awake and naps are left out. The night counts for the day you woke up.',
    moves: 'Bedtime moves it more than anything. Late meals, late caffeine, alcohol and a warm room can cut it short.',
  },
  {
    id: 'breathing', group: 'Sleep', name: 'Breathing rate', unit: 'a min', decimals: 1, compare: 'usual', floor: 0.6, extra: true,
    what: 'Breaths a minute while you sleep. It usually stays very steady for one person.',
    moves: 'A blocked nose, a fever, altitude or alcohol can move it.',
  },
  {
    id: 'oxygen', group: 'Sleep', name: 'Blood oxygen', unit: '%', decimals: 0, compare: 'usual', floor: 1, extra: true,
    what: 'How much oxygen your blood is carrying, as a percentage. A watch or ring reading is a rough guide, not a medical test.',
    moves: 'A loose strap, cold hands, moving about and altitude all affect the reading.',
  },
  {
    id: 'wristTemp', group: 'Sleep', name: 'Wrist temperature', unit: '°C', decimals: 1, compare: 'usual', floor: 0.3, extra: true,
    what: 'Skin temperature at your wrist overnight. The change from your own usual matters, not the number itself.',
    moves: 'Room temperature, bedding, alcohol, a fever and the menstrual cycle all move it.',
  },
  {
    id: 'weight', group: 'Body', name: 'Weight', unit: 'kg', decimals: 1, compare: 'trend', floor: 0.3, trend: { ...MONTH, least: 0.3 },
    what: 'Your weigh-ins, from your scale or typed in here.',
    moves: 'Water, salt, carbs and time of day can shift it by a kilo or more overnight, so look at the line and not one reading.',
  },
  {
    id: 'bodyFat', group: 'Body', name: 'Body fat', unit: '%', decimals: 1, compare: 'trend', floor: 0.5, trend: { ...MONTH, least: 0.5 },
    what: 'An estimate of how much of your weight is fat. Home scales can be several points off, so watch the direction on the same scale.',
    moves: 'How much water you’ve had changes the reading. Measure at the same time of day.',
  },
  {
    id: 'leanMass', group: 'Body', name: 'Lean mass', unit: 'kg', decimals: 1, compare: 'trend', floor: 0.5, extra: true, trend: { ...MONTH, least: 0.5 },
    what: 'Everything in your weight that isn’t fat: muscle, bone, organs and water.',
    moves: 'Strength training and enough protein help you keep it. Water shifts the reading from day to day.',
  },
  {
    id: 'waist', group: 'Body', name: 'Waist', unit: 'cm', decimals: 1, compare: 'trend', floor: 1, extra: true, trend: { ...MONTH, least: 1 },
    what: 'Your waist measurement. It can change even when the scale doesn’t.',
    moves: 'Measure at the same spot, standing relaxed, before a meal.',
  },
  {
    id: 'steps', group: 'Movement', name: 'Steps', unit: '', decimals: 0, rangeDecimals: -2, compare: 'usual', total: true, floor: 1000,
    what: 'Steps from your phone and watch. When both counted the same walk, it’s counted once.',
    moves: 'The walk to the MRT, stairs and a stroll after lunch add up faster than you’d think.',
  },
  {
    id: 'exercise', group: 'Movement', name: 'Exercise', unit: 'min', decimals: 0, compare: 'usual', total: true, floor: 10,
    what: 'Minutes at a brisk walk or harder, as counted by your watch.',
    moves: 'Workouts count, and so does any walk quick enough to raise your heart rate.',
  },
  {
    id: 'activeEnergy', group: 'Movement', name: 'Active calories', unit: 'kcal', decimals: 0, rangeDecimals: -1, compare: 'usual', total: true, floor: 80, extra: true,
    what: 'Calories burned by moving, on top of what your body uses at rest. It’s an estimate.',
    moves: 'Your daily food target already allows for everyday movement, so there’s no need to eat these back.',
  },
];

export const metricById = (id: MetricId): Metric => METRICS.find((metric) => metric.id === id)!;

export const asHours = (minutes: number): string => {
  const whole = Math.round(minutes);
  return whole < 60 ? `${whole}m` : `${Math.floor(whole / 60)}h ${whole % 60}m`;
};

/** The number alone, rounded the way this measure is always rounded. */
export function formatValue(metric: Metric, value: number): string {
  if (metric.id === 'sleep') return asHours(value);
  if (metric.decimals === 0) return Math.round(value).toLocaleString('en-SG');
  return value.toFixed(metric.decimals);
}

/** The number with its unit, for a sentence. */
export function withUnit(metric: Metric, value: number): string {
  const text = formatValue(metric, value);
  if (metric.id === 'vo2' || !metric.unit) return text;
  return metric.unit === '%' ? `${text}%` : `${text} ${metric.unit}`;
}
