/**
 * What Kaki says about the day, and what still fits in it. Pure functions so
 * the copy can never contradict the numbers shown next to it.
 */
import type { SgFoodItem } from '../types';
import { getFoodById } from './foodSearch';

export type DayMood = 'hungry' | 'cheering' | 'proud' | 'happy';

export interface DayState {
  mealsCount: number;
  caloriesEaten: number;
  caloriesGoal: number;
  proteinG: number;
  proteinGoalG: number;
  fatG: number;
  fatGoalG: number;
  hasWorkout: boolean;
  /** Singapore hour, 0-23. Omit when looking at another day. */
  hour?: number;
  /** A day that hasn't come yet. */
  future?: boolean;
}

const kcal = (value: number) => Math.round(value).toLocaleString('en-SG');

export function describeDay(
  day: DayState,
  options: { byHand?: boolean } = {},
): { mood: DayMood; line: string } {
  const left = Math.round(day.caloriesGoal - day.caloriesEaten);
  const proteinLeft = Math.round(day.proteinGoalG - day.proteinG);
  const past = day.hour === undefined;
  const byHand = Boolean(options.byHand);

  if (day.future) {
    return {
      mood: 'happy',
      line: day.mealsCount === 0 ? 'Planning ahead? Meals you add here count on that day.' : `Planned so far: ${kcal(day.caloriesEaten)} of ${kcal(day.caloriesGoal)} kcal.`,
    };
  }
  if (day.mealsCount === 0) {
    if (past) return { mood: 'happy', line: 'Nothing logged on this day.' };
    if (day.hasWorkout) {
      return {
        mood: 'proud',
        line: byHand ? 'Workout done! Now refuel. Add your next meal.' : 'Workout done! Now refuel. Snap your next meal.',
      };
    }
    if ((day.hour ?? 12) < 11) {
      return {
        mood: 'hungry',
        line: byHand ? 'Morning! Log your breakfast when you’re ready.' : 'Morning! Snap your breakfast and I’ll do the counting.',
      };
    }
    return {
      mood: 'hungry',
      line: byHand ? 'Nothing logged yet. Add a meal whenever you’re ready.' : 'Nothing logged yet. Snap your meal and I’ll count it.',
    };
  }

  if (left < -day.caloriesGoal * 0.05) {
    return {
      mood: 'happy',
      line: past
        ? `${kcal(-left)} kcal over that day. One day doesn’t decide the week.`
        : `${kcal(-left)} kcal over today. No stress, one day doesn’t decide the week.`,
    };
  }
  if (past) {
    return proteinLeft <= 0
      ? { mood: 'proud', line: 'Within your calories and protein goal hit. Solid day!' }
      : { mood: 'happy', line: `Within your calories, ${proteinLeft}g short on protein.` };
  }
  if (proteinLeft <= 0) {
    return { mood: 'proud', line: left > 80 ? `Protein goal hit! ${kcal(left)} kcal left to enjoy.` : 'Protein hit and calories on target. Shiok!' };
  }
  if (left <= day.caloriesGoal * 0.05) {
    return { mood: 'happy', line: `That’s about your calories for today. Protein is ${proteinLeft}g short, so aim higher tomorrow.` };
  }
  if (day.fatG > day.fatGoalG) {
    return { mood: 'cheering', line: `${kcal(left)} kcal left. Fat’s already over, so go soup or steamed next.` };
  }
  // Needing more than 1g of protein per 8 kcal left means protein has to lead.
  if (proteinLeft * 8 > left) {
    return { mood: 'cheering', line: `${kcal(left)} kcal left and ${proteinLeft}g protein to go. Go for something high in protein next.` };
  }
  return { mood: 'cheering', line: `${kcal(left)} kcal and ${proteinLeft}g protein to go. You’re pacing well.` };
}

/** Everyday, easy-to-find choices; ids are from the bundled food index. */
const MEAL_IDEAS = [
  'hpb_F03020025', // Sliced fish soup
  'hpb_F05060118', // Sliced fish beehoon soup
  'hpb_F05100133', // Steamed chicken rice
  'hpb_F05060086', // Mee soto
  'hpb_F05060121', // Soto ayam
  'hpb_F05010011', // Egg thosai
  'hpb_F05100130', // Sliced fish porridge
  'hpb_F05100020', // Chicken porridge
  'hpb_F05060011', // Beef noodle soup
  'hpb_F05060106', // Prawn noodle soup
  'hpb_F05100147', // Tuna poke bowl
  'hpb_F14080015', // Grilled chicken salad
  'chain_subway_roasted_chicken_6in',
  'chain_subway_chicken_teriyaki_6in',
  'chain_subway_turkey_6in',
];
const SNACK_IDEAS = [
  'hpb_D02030007', // Soy milk, no sugar
  'hpb_F01050017', // Tea leaf egg
  'hpb_F04010003', // Banana
  'hpb_F05020083', // Popiah
];

export interface MealIdea {
  food: SgFoodItem;
  /** Calories left after eating it. */
  leftAfter: number;
}

/**
 * Up to three foods that fit what is left. Favours protein when protein is
 * behind, and rotates daily so the list doesn't go stale.
 */
export function suggestWhatFits(day: DayState, dateKey: string, count = 3): MealIdea[] {
  const left = day.caloriesGoal - day.caloriesEaten;
  if (left < 60) return [];
  const proteinLeft = Math.max(0, day.proteinGoalG - day.proteinG);
  // Keep room for the meals still to come today.
  const hour = day.hour ?? 12;
  const mealsToCome = hour < 11 ? 3 : hour < 16 ? 2 : 1;
  const budget = mealsToCome === 1 ? left : Math.min(left, (left / mealsToCome) * 1.25);
  const seed = [...dateKey].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) >>> 0;

  const pool = (budget < 260 ? [...SNACK_IDEAS, ...MEAL_IDEAS] : MEAL_IDEAS)
    .map((id) => getFoodById(id))
    .filter((food): food is SgFoodItem => Boolean(food) && food!.calories <= budget);

  return pool
    .map((food, index) => {
      const proteinPerKcal = food.proteinG / Math.max(1, food.calories);
      const neededPerKcal = proteinLeft / Math.max(1, left);
      const proteinFit = Math.min(1, proteinPerKcal / Math.max(0.02, neededPerKcal));
      const fills = Math.min(1, food.calories / Math.max(1, budget * 0.75));
      const rotate = (((seed ^ (index * 2654435761)) >>> 0) % 1000) / 1000;
      return { food, score: proteinFit * 1.2 + fills * 0.8 + rotate * 0.7 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ food }) => ({ food, leftAfter: Math.round(left - food.calories) }));
}
