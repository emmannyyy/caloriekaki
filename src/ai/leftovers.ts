/**
 * Works out how much of a logged meal was left, by comparing a photo of the
 * leftovers with the meal. The AI only says what percentage of each dish is
 * still there, so the answer can take food off but never more than was logged.
 * Also used by the server, which sends its own copy of the prompt and shape.
 */
import type { MealItem } from '../types';
import { shareOf, withShare } from '../services/sharing';

export const LEFTOVERS_SYSTEM_PROMPT = `You compare a meal with what is left of it, for a calorie tracker. Return ONE JSON object and nothing else.

The LAST photo shows the leftovers. Any photos before it show the same meal before eating. The user message lists the logged items by number.

For every listed item give "leftPercent": how much of its EDIBLE food is still there, from 0 to 100, compared with the amount logged.
- Judge volume, not area: food gets spread out and stirred while eating.
- Bones, shells, skins, seeds, leaves for wrapping, skewers, paper, ice, empty bowls and smears of sauce are not food. Chicken eaten to the bone is 0.
- An item you can no longer see was eaten: 0. For soup and drinks judge the liquid still in the bowl or cup.
- Never above 100. If nothing was eaten, 100.

"sameMeal" is false when the last photo can't be what is left of this meal: a different dish, no plate, bowl or packaging at all, or not about food. An empty plate, bowl or wrapper from a finished meal is true, with every item 0.

JSON shape: {"sameMeal":true,"items":[{"n":1,"leftPercent":25}]}`;

export const LEFTOVERS_REPLY_SCHEMA = {
  name: 'leftovers',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['sameMeal', 'items'],
    properties: {
      sameMeal: { type: 'boolean' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['n', 'leftPercent'],
          properties: { n: { type: 'integer' }, leftPercent: { type: 'number' } },
        },
      },
    },
  },
};

export type LeftoverItem = Pick<MealItem, 'id' | 'name' | 'grams' | 'whole'>;

export function buildLeftoversPrompt(items: readonly LeftoverItem[], mealPhotos: number): string {
  const list = items.map((item, i) => `${i + 1}. ${item.name}, ${Math.round((item.whole ?? item).grams)} g`).join('\n');
  return [
    mealPhotos > 0 ? 'The last photo is what is left of the meal in the other photos.' : 'The photo is what is left of this meal. There is no photo from before.',
    `Logged items:\n${list}`,
    'Return only the JSON.',
  ].join('\n');
}

/** Share of each dish left, 0 to 1, by item id. Null when the photo isn't what's left of this meal. */
export type Leftovers = Record<string, number>;

/** Throws when the reply can't be read. A dish the AI skipped counts as eaten. */
export function readLeftovers(reply: unknown, items: readonly LeftoverItem[]): Leftovers | null {
  const answer = reply as { sameMeal?: unknown; items?: unknown } | null;
  if (typeof answer !== 'object' || answer === null || typeof answer.sameMeal !== 'boolean') throw new Error('unreadable');
  if (!answer.sameMeal) return null;
  if (!Array.isArray(answer.items)) throw new Error('unreadable');
  const left: Leftovers = Object.fromEntries(items.map((item) => [item.id, 0]));
  let read = 0;
  for (const row of answer.items as Array<{ n?: unknown; leftPercent?: unknown } | null>) {
    const item = items[Number(row?.n) - 1];
    const percent = Number(row?.leftPercent);
    if (!item || !Number.isFinite(percent)) continue;
    left[item.id] = Math.min(1, Math.max(0, percent / 100));
    read += 1;
  }
  if (read === 0 && items.length > 0) throw new Error('unreadable');
  return left;
}

/** What someone's part of a dish was before leftovers came off it. */
const partBefore = (item: MealItem): number => item.shareBeforeLeftovers ?? shareOf(item);

/**
 * Takes leftovers off a dish. Doing it again starts from the same place, so two
 * photos of one plate never count twice, and the result is never above what
 * they had or below nothing.
 */
export function withLeftovers(item: MealItem, left: number): MealItem {
  const before = partBefore(item);
  const kept = Math.min(1, Math.max(0, Number.isFinite(left) ? left : 0));
  const next = withShare(item, before * (1 - kept));
  return kept > 0 ? { ...next, shareBeforeLeftovers: before } : next;
}

/** Calories of a dish before any leftovers came off. */
export const caloriesBefore = (item: MealItem): number => withShare(item, partBefore(item)).calories;

/** Dishes that can have leftovers: not tweaks such as "less rice", and not ones they had none of. */
export const canHaveLeftovers = (item: MealItem): boolean =>
  !item.matchedFoodId?.startsWith('sg-mod-') && item.calories >= 0 && partBefore(item) > 0;

/** Takes leftovers off the whole meal. Tweaks like "less rice" shrink with the food they belong to. */
export function applyLeftovers(items: readonly MealItem[], left: Leftovers): MealItem[] {
  const foods = items.filter((item) => item.id in left);
  const before = foods.reduce((sum, item) => sum + caloriesBefore(item), 0);
  const kept = foods.reduce((sum, item) => sum + caloriesBefore(item) * left[item.id], 0);
  const overall = before > 0 ? kept / before : 0;
  return items.map((item) => withLeftovers(item, left[item.id] ?? (item.matchedFoodId?.startsWith('sg-mod-') ? overall : 0)));
}

/** Calories before and after, for showing the change. */
export function leftoversEffect(items: readonly MealItem[], left: Leftovers): { before: number; after: number } {
  const before = items.reduce((sum, item) => sum + caloriesBefore(item), 0);
  const after = applyLeftovers(items, left).reduce((sum, item) => sum + item.calories, 0);
  return { before: Math.round(before), after: Math.round(Math.min(before, after)) };
}
