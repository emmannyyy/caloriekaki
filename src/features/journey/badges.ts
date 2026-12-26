/**
 * Expanded badge catalog & pure evaluation from logged history.
 *
 * Badges are derived directly from meals, workouts, and habits (never stored
 * counters), so backfills, edits, and deletions always stay exact. The Friends
 * ones come from the server's count of friends and the days a picture was shared.
 */
import type { DailyGoals, Habit, HabitLog, MealLog, WorkoutSession } from '../../types';
import { MILESTONES, toDay, type Journey } from './engine';

export type BadgeGroup = 'logging' | 'food' | 'training' | 'streaks' | 'singapore' | 'friends';

export const BADGE_GROUPS: ReadonlyArray<{ id: BadgeGroup; label: string }> = [
  { id: 'logging', label: 'Logging' },
  { id: 'food', label: 'Food' },
  { id: 'training', label: 'Training' },
  { id: 'streaks', label: 'Streaks' },
  { id: 'singapore', label: 'Singapore' },
  { id: 'friends', label: 'Friends' },
];

export type NonStreakBadgeId =
  | 'first_snap'
  | 'ten_meals'
  | 'fifty_meals'
  | 'hundred_meals'
  | 'protein_day'
  | 'protein_week'
  | 'water_week'
  | 'full_day_trio'
  | 'first_workout'
  | 'first_run'
  | 'first_ippt'
  | 'hyrox_set'
  | 'weekend_warrior'
  | 'hawker_explorer'
  | 'kopi_siu_dai_week'
  | 'kopitiam_morning'
  | 'cai_fan_pro'
  | 'raft_starter'
  | 'good_company'
  | 'full_raft'
  | 'otter_colony'
  | 'show_and_tell'
  | 'storyteller';

export interface BadgeDef {
  id: NonStreakBadgeId;
  group: Exclude<BadgeGroup, 'streaks'>;
  name: string;
  description: string;
  target: number;
  clams: number;
  accent: string;
  /** For the Friends group: friends who finished their days, or days a picture was shared. */
  counts?: 'friends' | 'shares';
}

export const BADGE_DEFS: ReadonlyArray<BadgeDef> = [
  // Logging
  { id: 'first_snap', group: 'logging', name: 'First Snap', description: 'Log your first meal photo', target: 1, clams: 8, accent: '#E05224' },
  { id: 'ten_meals', group: 'logging', name: 'Getting Going', description: 'Log 10 meals in total', target: 10, clams: 8, accent: '#EA5F2C' },
  { id: 'fifty_meals', group: 'logging', name: 'Steady Hands', description: 'Log 50 meals in total', target: 50, clams: 15, accent: '#1D4ED8' },
  { id: 'hundred_meals', group: 'logging', name: 'Century Club', description: 'Log 100 meals in total', target: 100, clams: 25, accent: '#D97706' },

  // Food
  { id: 'protein_day', group: 'food', name: 'Protein Win', description: 'Hit your protein goal on a day', target: 1, clams: 8, accent: '#16803C' },
  { id: 'protein_week', group: 'food', name: 'Protein Week', description: 'Hit protein 5 days in any 7-day stretch', target: 5, clams: 15, accent: '#15803D' },
  { id: 'water_week', group: 'food', name: 'Hydrated Week', description: 'Hit your water goal 5 days in a week', target: 5, clams: 15, accent: '#0284C7' },
  { id: 'full_day_trio', group: 'food', name: 'Full Trio', description: 'Log breakfast, lunch & dinner in one day', target: 1, clams: 8, accent: '#B45309' },

  // Training
  { id: 'first_workout', group: 'training', name: 'First Session', description: 'Log any workout or run', target: 1, clams: 8, accent: '#E05224' },
  { id: 'first_run', group: 'training', name: 'First Run', description: 'Log your first running session', target: 1, clams: 10, accent: '#2563EB' },
  { id: 'first_ippt', group: 'training', name: 'IPPT Logged', description: 'Record an IPPT session or score', target: 1, clams: 15, accent: '#15803D' },
  { id: 'hyrox_set', group: 'training', name: 'HYROX Grit', description: 'Complete a HYROX set or 4+ stations', target: 1, clams: 15, accent: '#B83B14' },
  { id: 'weekend_warrior', group: 'training', name: 'Weekend Warrior', description: 'Train on both Sat & Sun in one weekend', target: 1, clams: 15, accent: '#7C3AED' },

  // Singapore
  { id: 'hawker_explorer', group: 'singapore', name: 'Hawker Explorer', description: 'Log 10 different local SG dishes', target: 10, clams: 20, accent: '#D97706' },
  { id: 'kopi_siu_dai_week', group: 'singapore', name: 'Kopi Siu Dai Week', description: 'Kosong, siu dai or zero-sugar 5 days in a week', target: 5, clams: 15, accent: '#0F766E' },
  { id: 'kopitiam_morning', group: 'singapore', name: 'Kopitiam Morning', description: 'Log 5 SG breakfasts', target: 5, clams: 12, accent: '#92400E' },
  { id: 'cai_fan_pro', group: 'singapore', name: 'Cai Fan Pro', description: 'Log 5 cai fan or nasi padang meals', target: 5, clams: 12, accent: '#16803C' },

  // Friends
  { id: 'raft_starter', group: 'friends', name: 'Raft Starter', description: '1 friend joined with your code', target: 1, clams: 10, accent: '#0284C7', counts: 'friends' },
  { id: 'good_company', group: 'friends', name: 'Good Company', description: '3 friends joined with your code', target: 3, clams: 15, accent: '#0F766E', counts: 'friends' },
  { id: 'full_raft', group: 'friends', name: 'Full Raft', description: '5 friends joined, and a Raft Pup for Kaki', target: 5, clams: 20, accent: '#1D4ED8', counts: 'friends' },
  { id: 'otter_colony', group: 'friends', name: 'Otter Colony', description: '15 friends joined, and a gold cap for Kaki', target: 15, clams: 25, accent: '#D97706', counts: 'friends' },
  { id: 'show_and_tell', group: 'friends', name: 'Show and Tell', description: 'Share a day card, recap or badge picture', target: 1, clams: 8, accent: '#E05224', counts: 'shares' },
  { id: 'storyteller', group: 'friends', name: 'Storyteller', description: 'Share a picture on 10 different days', target: 10, clams: 15, accent: '#7C3AED', counts: 'shares' },
];

export const isFriendBadge = (achievementId: string): boolean => badgeDefById(achievementId)?.counts === 'friends';

export interface BadgeProgress extends BadgeDef {
  current: number;
  earned: boolean;
}

export interface StreakBadgeProgress {
  id: string;
  group: 'streaks';
  days: (typeof MILESTONES)[number];
  name: string;
  description: string;
  current: number;
  target: number;
  earned: boolean;
}

export interface BadgeEvaluationInput {
  meals: readonly MealLog[];
  workouts: readonly WorkoutSession[];
  habitLogs: readonly HabitLog[];
  habits: readonly Habit[];
  goals: Pick<DailyGoals, 'proteinG'>;
  journey: Pick<Journey, 'best'>;
  todayDateKey: string;
  /** Friends who finished their days, from the server. */
  qualifiedFriends?: number;
  /** Days a picture was shared. */
  shareDays?: number;
  /** False on phones that can't tell, where the sharing badges would never be earned. */
  countsShares?: boolean;
}

export interface BadgeEvaluation {
  badges: BadgeProgress[];
  earnedIds: string[];
  earnedClams: number;
}

const HAWKER_PATTERN =
  /\b(chicken rice|char kway teow|ckt|laksa|bak chor mee|bcm|hokkien mee|nasi lemak|nasi padang|roti prata|prata|thosai|idli|biryani|briyani|briani|satay|popiah|yong tau foo|ytf|fishball noodles?|wanton mee|ban mian|mee rebus|mee soto|mee siam|prawn mee|prawn noodles?|lor mee|kway chap|cai fan|cai png|economy rice|mixed veg rice|fish soup|sliced fish|bak kut teh|bkt|carrot cake|chai tow kway|chwee kueh|kaya toast|char siew|siew yoke|roast duck|roast pork|duck rice|curry puff|otah|tau huay|oyster omelette|or luak|economical beehoon|bee hoon|soto ayam|porridge|hor fun|claypot|maggi goreng|nasi goreng|mee goreng|murtabak|sup tulang|rojak|kacang|chendol|ice kachang|min jiang kueh|you tiao|hum chim peng|wu xiang|ngo hiang|goreng pisang)\b/i;

const KOPI_SIU_DAI_PATTERN =
  /\b(kosong|siu dai|siew dai|no sugar|zero sugar|sugar[- ]?free|unsweetened|plain water|kopi o\b|teh o\b)\b/i;

const SG_BREAKFAST_PATTERN =
  /\b(kaya toast|soft[- ]?boiled egg|half[- ]?boiled egg|kopi|teh|chwee kueh|economical beehoon|economic beehoon|bee hoon|roti prata|prata|thosai|idli|nasi lemak|porridge|you tiao|chee cheong fun|carrot cake|chai tow kway|pau|dim sum|lotus leaf|soya bean|soy milk|min jiang kueh)\b/i;

const CAI_FAN_PATTERN =
  /\b(cai fan|cai png|caifan|economy rice|economic rice|mixed veg rice|mixed rice|nasi padang|chap chye png)\b/i;

const isWaterHabit = (habit: Habit) => /water|hydrat/i.test(`${habit.name} ${habit.id}`);
const isKosongHabit = (habit: Habit) => /kosong|no[- ]?sugar|sugary|zero[- ]?sugar/i.test(`${habit.name} ${habit.id}`);

function normalizeDishName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Dishes {
  sgBreakfast: boolean;
  caiFan: boolean;
  kopiLight: boolean;
  hawker: string[];
}

const dishesByName = new Map<string, Dishes>();

/** What a meal's names count towards. Kept, because every change re-checks the whole history. */
function dishesIn(texts: string[]): Dishes {
  const key = texts.join('\n');
  let found = dishesByName.get(key);
  if (!found) {
    if (dishesByName.size >= 10_000) dishesByName.clear();
    const combined = texts.join(' | ');
    found = {
      sgBreakfast: SG_BREAKFAST_PATTERN.test(combined),
      caiFan: CAI_FAN_PATTERN.test(combined),
      kopiLight: KOPI_SIU_DAI_PATTERN.test(combined),
      hawker: texts.filter((text) => HAWKER_PATTERN.test(text)).map(normalizeDishName).filter((name) => name.length >= 3),
    };
    dishesByName.set(key, found);
  }
  return found;
}

/** Max number of distinct day numbers falling inside any 7-day rolling window. */
function maxInSevenDayWindow(daySet: ReadonlySet<number>): number {
  const days = [...daySet].sort((a, b) => a - b);
  let best = 0;
  let left = 0;
  for (let right = 0; right < days.length; right += 1) {
    while (days[right] - days[left] > 6) left += 1;
    const count = right - left + 1;
    if (count > best) best = count;
  }
  return best;
}

/** Day 0 (1970-01-01) was Thursday. Monday = 0, Saturday = 5, Sunday = 6. */
const weekdayOf = (day: number): number => (((day + 3) % 7) + 7) % 7;

export function isBadgeAchievementId(id: string): boolean {
  return id.startsWith('badge-');
}

export function badgeDefById(id: string): BadgeDef | undefined {
  const raw = id.startsWith('badge-') ? id.slice(6) : id;
  return BADGE_DEFS.find((def) => def.id === raw);
}

export function computeBadges(input: BadgeEvaluationInput): BadgeEvaluation {
  const today = toDay(input.todayDateKey);
  const validDay = (dateKey: string): number | null => {
    if (today === null) return null;
    const day = toDay(dateKey);
    return day !== null && day <= today ? day : null;
  };

  let mealCount = 0;
  let photoMeals = 0;
  let sgBreakfastCount = 0;
  let caiFanCount = 0;
  const hawkerDishes = new Set<string>();
  const proteinByDay = new Map<number, number>();
  const mealTypesByDay = new Map<number, Set<string>>();
  const kopiLightDays = new Set<number>();

  for (const meal of input.meals) {
    const day = validDay(meal.dateKey);
    if (day === null) continue;
    mealCount += 1;
    if (meal.photoUri || (Array.isArray(meal.photoUris) && meal.photoUris.length > 0)) {
      photoMeals += 1;
    }

    proteinByDay.set(day, (proteinByDay.get(day) ?? 0) + (Number.isFinite(meal.totalProteinG) ? meal.totalProteinG : 0));

    let types = mealTypesByDay.get(day);
    if (!types) {
      types = new Set<string>();
      mealTypesByDay.set(day, types);
    }
    types.add(meal.mealType);

    const dishes = dishesIn([meal.title, ...(meal.items ?? []).map((item) => item.name)]);
    if (meal.mealType === 'breakfast' && dishes.sgBreakfast) sgBreakfastCount += 1;
    if (dishes.caiFan) caiFanCount += 1;
    if (dishes.kopiLight) kopiLightDays.add(day);
    for (const name of dishes.hawker) hawkerDishes.add(name);
  }

  const proteinGoal = Number.isFinite(input.goals.proteinG) ? input.goals.proteinG : 0;
  const proteinHitDays = new Set<number>();
  if (proteinGoal > 0) {
    for (const [day, grams] of proteinByDay.entries()) {
      if (grams >= proteinGoal) proteinHitDays.add(day);
    }
  }

  let hasFullTrio = false;
  for (const types of mealTypesByDay.values()) {
    if (types.has('breakfast') && types.has('lunch') && types.has('dinner')) {
      hasFullTrio = true;
      break;
    }
  }

  const waterHabitMap = new Map<string, number>();
  const kosongHabitMap = new Map<string, number>();
  for (const habit of input.habits) {
    if (habit.archived) continue;
    const target = Math.max(1, habit.targetCount);
    if (isWaterHabit(habit)) waterHabitMap.set(habit.id, target);
    if (isKosongHabit(habit)) kosongHabitMap.set(habit.id, target);
  }
  const waterHitDays = new Set<number>();
  for (const log of input.habitLogs) {
    const day = validDay(log.dateKey);
    if (day === null) continue;
    const waterTarget = waterHabitMap.get(log.habitId);
    if (waterTarget !== undefined && log.count >= waterTarget) {
      waterHitDays.add(day);
    }
    const kosongTarget = kosongHabitMap.get(log.habitId);
    if (kosongTarget !== undefined && log.count >= kosongTarget) {
      kopiLightDays.add(day);
    }
  }

  let workoutCount = 0;
  let hasRun = false;
  let hasIppt = false;
  let hasHyrox = false;
  const workoutDays = new Set<number>();
  for (const workout of input.workouts) {
    const day = validDay(workout.dateKey);
    if (day === null) continue;
    workoutCount += 1;
    workoutDays.add(day);
    if (workout.category === 'running' || Boolean(workout.runMetrics)) hasRun = true;
    if (workout.category === 'ippt' || Boolean(workout.ipptResult)) hasIppt = true;
    const completedHyroxSplits = (workout.hyroxSplits ?? []).filter((split) => split.completed).length;
    if (workout.category === 'hyrox' || completedHyroxSplits >= 4) hasHyrox = true;
  }

  let hasWeekendWarrior = false;
  for (const day of workoutDays) {
    if (weekdayOf(day) === 5 && workoutDays.has(day + 1)) {
      hasWeekendWarrior = true;
      break;
    }
  }

  const bestProteinWeek = maxInSevenDayWindow(proteinHitDays);
  const bestWaterWeek = maxInSevenDayWindow(waterHitDays);
  const bestKopiWeek = maxInSevenDayWindow(kopiLightDays);

  const friends = input.qualifiedFriends ?? 0;
  const shareDays = input.shareDays ?? 0;
  const progressMap: Record<NonStreakBadgeId, number> = {
    first_snap: photoMeals,
    ten_meals: mealCount,
    fifty_meals: mealCount,
    hundred_meals: mealCount,
    protein_day: proteinHitDays.size,
    protein_week: bestProteinWeek,
    water_week: bestWaterWeek,
    full_day_trio: hasFullTrio ? 1 : 0,
    first_workout: workoutCount,
    first_run: hasRun ? 1 : 0,
    first_ippt: hasIppt ? 1 : 0,
    hyrox_set: hasHyrox ? 1 : 0,
    weekend_warrior: hasWeekendWarrior ? 1 : 0,
    hawker_explorer: hawkerDishes.size,
    kopi_siu_dai_week: bestKopiWeek,
    kopitiam_morning: sgBreakfastCount,
    cai_fan_pro: caiFanCount,
    raft_starter: friends,
    good_company: friends,
    full_raft: friends,
    otter_colony: friends,
    show_and_tell: shareDays,
    storyteller: shareDays,
  };

  const shown = BADGE_DEFS.filter((def) => def.counts !== 'shares' || input.countsShares !== false || shareDays >= def.target);
  const badges: BadgeProgress[] = shown.map((def) => {
    const raw = progressMap[def.id];
    const current = Math.min(def.target, raw);
    return {
      ...def,
      current,
      earned: raw >= def.target,
    };
  });

  const earnedBadges = badges.filter((badge) => badge.earned);
  return {
    badges,
    earnedIds: earnedBadges.map((badge) => `badge-${badge.id}`),
    earnedClams: earnedBadges.reduce((sum, badge) => sum + badge.clams, 0),
  };
}
