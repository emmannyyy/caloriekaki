/**
 * Photo-scan core: a compact "look, measure, name" contract for the vision
 * model, plus on-device fusion with the Singapore food database.
 *
 * The model is only asked for what a photo can show: what the food is, how many
 * grams are there, how energy-dense it looks. It never sees database serving
 * sizes, so it is never asked to express portions relative to them. The app
 * converts grams to calories with HPB / chain nutrition per gram.
 */
import type { FoodSource, MealItem, MealType, SgFoodItem } from '../types';
import { formatSourceLabel, type ToolDependencies } from './tools';
import { drinkBrandIn, drinkForMl, findPackagedDrink, isPackagedDrink, type DrinkMatch } from '../services/packagedDrinks';

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round1 = (value: number) => Math.round(value * 10) / 10;
const num = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Number.parseFloat(value) : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};
const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export const VISION_SCAN_SYSTEM_PROMPT = `You measure meals from photos for a Singapore calorie tracker. Return ONE JSON object and nothing else.

Work in this order:
1. SCALE. Find something of known size: dinner plate 26 cm, side plate 18 cm, hawker melamine plate 24 cm, noodle bowl 18 cm, rice bowl 11 cm, dessert spoon 18 cm, fork 19 cm, chopsticks 23 cm, kopi cup 8 cm, soft drink can 12 cm tall, hand 18 cm.
2. ITEMS. List each food and drink that is really visible. A named one-plate dish (chicken rice, laksa, nasi lemak, bak chor mee) is ONE item: never also list its rice, noodles, egg or sauce. Side bowls, drinks and separate pieces (curry beside prata, you tiao beside bak kut teh, two different pratas) are their own items. Cai fan, salad bars, buffet plates and Western plates are several items: list each separately, and give calorie-dense extras (nuts, cheese, bacon, dressing, mayonnaise, fried toppings, oil) their own item when visible. Never list food that you cannot see.
   For a family-style or zi char table, list every shared dish with the full amount on the table.
3. GRAMS. For each item estimate area covered (cm2) x average depth (cm) x density, and give edible cooked grams excluding bones and shells. For soups include the soup. Guides: cooked rice 0.8 g/cm3, meat 1.0, leafy salad 0.15-0.25, fries 0.35, bread 0.3, 1 rice bowl 160 g, 1 egg 50 g, 1 chicken drumstick 60 g edible, palm-sized meat 100 g, 1 cup leafy salad 30 g. Leaves are light and nuts, meat and cheese are heavy.
4. ENERGY. kcal and macros per 100 g as cooked and served, including absorbed oil, sauce and coconut milk. Guides per 100 g: white rice 130, stir-fried greens 70, steamed fish 110, lean chicken 165, chicken with skin 230, deep-fried meat 270, pizza 270, char kway teow 200, nuts 600, plain leaves 20, clear noodle soup 65, laksa 90.

JSON shape:
{"title":"meal name in 2 to 5 words","scale":"object used and its size","items":[{"name":"what a Singaporean would call it","search":["generic database name","second wording"],"kind":"dish|component|drink","grams":320,"portion":1.0,"kcal100":180,"protein100":7,"carbs100":22,"fat100":7,"confidence":0.8,"maybe":["other likely identity"]}]}

- "kind": "dish" is a complete named meal served on one plate or bowl; "component" is one food within a plate; "drink" is a drink.
- "portion": size against a normal single serving of that food (0.5 half, 1 normal, 1.5 large).
- "search": plain dish names such as "Char kway teow", "Steamed chicken rice", "Kopi C siu dai". No brand unless visible.
- "confidence": how sure you are what the food is, 0 to 1.
- "maybe": at most 2 alternatives, only when a different identity would change the calories (sugared or not, fried or steamed, chicken or pork). Otherwise [].
- If the user names the food or the amount, trust them over the photo.
- Only count food someone is having or about to have. In a photo of a person, pet, place, screen or thing, an unopened packet, bottle or shop display in the background is not a meal.
- If there is no food or drink, return {"title":"","scale":"","items":[]}.`;

const text = { type: 'string' };
const number = { type: 'number' };
const textList = { type: 'array', items: text };
const ITEM_FIELDS = {
  name: text, search: textList, kind: { type: 'string', enum: ['dish', 'component', 'drink'] }, grams: number,
  portion: number, kcal100: number, protein100: number, carbs100: number, fat100: number, confidence: number,
  maybe: textList,
};
/** Strict reply shape, so a malformed item can't be produced in the first place. */
export const VISION_REPLY_SCHEMA = {
  name: 'meal_scan',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'scale', 'items'],
    properties: {
      title: text,
      scale: text,
      items: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: Object.keys(ITEM_FIELDS), properties: ITEM_FIELDS },
      },
    },
  },
};

/** Models sometimes drop the `"maybe":` key and leave a bare list; put it back. */
export function repairVisionReply(reply: string): string {
  return reply.replace(/("confidence"\s*:\s*[\d.]+\s*,\s*)\[/g, '$1"maybe":[');
}

/** How many items the model wrote, readable or not. */
export function countWrittenItems(reply: string): number {
  return (reply.match(/"name"\s*:/g) ?? []).length;
}

export interface VisionPromptInput {
  text?: string;
  notes?: string;
  mealType: MealType;
  imageCount: number;
}

export function buildVisionScanPrompt(input: VisionPromptInput): string {
  const lines = [`Measure this ${input.mealType}.`];
  if (input.imageCount === 0) {
    lines.push(
      'There is no photo. List exactly the foods the user names, at a normal Singapore serving unless they give a size or count. Do not add foods they did not mention. Split set meals into their items. Cai fan, cai png, economy rice and mixed rice always include one plate of plain rice (about 200 g cooked): list the rice and each dish as separate components, unless they say no rice or bee hoon.',
    );
  }
  if (input.imageCount > 1) {
    lines.push(
      `The ${input.imageCount} photos show ONE meal. Merge them and count each item once, even if it appears in several photos.`,
    );
  }
  if (input.text?.trim()) lines.push(`The user says: "${input.text.trim()}"`);
  if (input.notes?.trim()) lines.push(input.notes.trim());
  lines.push('Return only the JSON.');
  return lines.join('\n');
}

export type VisionItemKind = 'dish' | 'component' | 'drink';

export interface VisionItem {
  name: string;
  search: string[];
  kind: VisionItemKind;
  grams: number;
  portion: number;
  kcal100: number;
  protein100: number;
  carbs100: number;
  fat100: number;
  confidence: number;
  maybe: string[];
}

function stringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(str).filter(Boolean).slice(0, max);
}

/** Returns null when the payload is not the compact vision shape. */
export function readVisionItems(raw: unknown): VisionItem[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const records = raw.items.filter(isRecord);
  if (records.length > 0 && !records.some((item) => 'kcal100' in item)) return null;
  const items: VisionItem[] = [];
  for (const item of records) {
    const name = str(item.name);
    const grams = clamp(num(item.grams), 0, 3000);
    if (!name || grams <= 0) continue;
    const kind = str(item.kind).toLowerCase();
    items.push({
      name,
      search: stringList(item.search, 3),
      kind: kind === 'dish' || kind === 'drink' ? kind : 'component',
      grams,
      portion: clamp(num(item.portion) || 1, 0.25, 3),
      kcal100: clamp(num(item.kcal100), 0, 900),
      protein100: clamp(num(item.protein100), 0, 100),
      carbs100: clamp(num(item.carbs100), 0, 100),
      fat100: clamp(num(item.fat100), 0, 100),
      confidence: clamp(num(item.confidence) || 0.6, 0.05, 1),
      maybe: stringList(item.maybe, 2).filter((alt) => alt.toLowerCase() !== name.toLowerCase()),
    });
  }
  return items;
}

/* -------------------------------------------------------------------------- */
/* Matching                                                                   */
/* -------------------------------------------------------------------------- */

const STOP_WORDS = new Set(
  'a an the with and of in on or for plate bowl cup glass portion serving servings small medium large regular extra one two half pcs pc piece pieces slice slices fresh assorted mixed'.split(' '),
);
/** Words that change what the food is. A mismatch on these is never a match. */
const STATE_WORDS = [
  'uncooked', 'raw', 'dried', 'powder', 'soup', 'dry', 'kosong', 'siu', 'o', 'c', 'iced',
  'only', 'gravy', 'paste', 'leaf', 'salad', 'juice', 'cake', 'vegetarian',
];

function tokensOf(value: string): string[] {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9一-鿿]+/g, ' ')
    .split(' ')
    .filter((token) => token && !STOP_WORDS.has(token))
    .map((token) => {
      if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
      if (token.length > 4 && token.endsWith('oes')) return token.slice(0, -2);
      if (token.length > 4 && token.endsWith('ed')) return token.slice(0, -2);
      if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
      return token;
    });
}

function similarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}

const STATE_TOKENS = new Set(STATE_WORDS.flatMap(tokensOf));

function nameSimilarity(query: string, food: SgFoodItem): number {
  const queryTokens = tokensOf(query);
  let best = 0;
  for (const label of [food.name, ...(food.aliases ?? [])]) {
    const labelTokens = tokensOf(label);
    let score = similarity(queryTokens, labelTokens);
    for (const token of labelTokens) {
      if (STATE_TOKENS.has(token) && !queryTokens.includes(token)) score -= 0.2;
    }
    for (const token of queryTokens) {
      if (STATE_TOKENS.has(token) && !labelTokens.includes(token)) score -= 0.15;
    }
    best = Math.max(best, score);
  }
  return best;
}

/** A few database rows contradict themselves (energy far from their macros); never anchor to those. */
function isSelfConsistent(food: SgFoodItem): boolean {
  if (food.calories < 60 || /alcohol|beer|wine|spirit/i.test(`${food.category} ${food.name}`)) return true;
  const fromMacros = food.proteinG * 4 + food.carbsG * 4 + food.fatG * 9;
  return Math.abs(fromMacros - food.calories) / food.calories <= 0.3;
}

export interface FoodMatch {
  food: SgFoodItem;
  similarity: number;
  /** Set when this is an exact bottled or canned product with a label of its own. */
  drink?: DrinkMatch;
}

export const MIN_MATCH_SIMILARITY = 0.6;
/** Database and visual energy density must roughly agree, or it is a different food. */
const MAX_DENSITY_RATIO = 1.7;
/** A branded drink we have no label for only borrows another row that says nearly the same. */
const MAX_DENSITY_RATIO_OTHER_BRAND = 1.25;
/** An exact dish name outweighs a poor energy guess, unless the two are wildly apart. */
const MAX_DENSITY_RATIO_EXACT = 3;

async function findMatch(
  item: Pick<VisionItem, 'name' | 'search' | 'kcal100'> & { kind?: VisionItemKind },
  search: NonNullable<ToolDependencies['searchSgFoodDb']>,
): Promise<FoodMatch | null> {
  const brand = drinkBrandIn(item.name);
  for (const text of brand ? [item.name, ...item.search] : [item.name]) {
    const drink = findPackagedDrink(text);
    if (drink) return { food: drink.item, similarity: 1, drink };
  }
  const queries = [...new Set([item.name, ...item.search].map((query) => query.trim()))].filter(Boolean);
  let best: FoodMatch | null = null;
  let bestRank = 0;
  for (const query of queries) {
    let candidates: unknown;
    try {
      candidates = await search(query, 8);
    } catch {
      continue;
    }
    if (!Array.isArray(candidates)) continue;
    for (const candidate of candidates) {
      if (!isRecord(candidate) || typeof candidate.name !== 'string') continue;
      const food = candidate as unknown as SgFoodItem;
      if (isPackagedDrink(food)) continue;
      if (!(food.servingGrams > 0) || !(food.calories >= 0) || !isSelfConsistent(food)) continue;
      const score = nameSimilarity(query, food);
      if (score < MIN_MATCH_SIMILARITY) continue;
      const density = (food.calories / food.servingGrams) * 100;
      const sameProduct = drinkBrandIn(food.name) === brand && nameSimilarity(item.name, food) >= 0.99;
      if (brand && item.kind === 'drink' && !sameProduct) {
        const ratio = Math.max(density, 1) / Math.max(item.kcal100, 1);
        if (Math.max(ratio, 1 / ratio) > MAX_DENSITY_RATIO_OTHER_BRAND && Math.abs(density - item.kcal100) > 3) continue;
      }
      let rank = score;
      if (item.kcal100 > 0) {
        const ratio = Math.max(density, 5) / Math.max(item.kcal100, 5);
        const gap = Math.max(ratio, 1 / ratio);
        const tinyDifference = Math.abs(density - item.kcal100) <= 25;
        const exactName = query === item.name.trim() && score >= 0.99;
        if (gap > (exactName ? MAX_DENSITY_RATIO_EXACT : MAX_DENSITY_RATIO) && !tinyDifference) continue;
        rank -= 0.15 * Math.log2(gap);
      }
      if (rank > bestRank) {
        bestRank = rank;
        best = { food, similarity: score };
      }
    }
  }
  return best;
}

/* -------------------------------------------------------------------------- */
/* Fusion                                                                     */
/* -------------------------------------------------------------------------- */

/** Weighted geometric mean; suits quantities whose errors are ratios. */
const blend = (a: number, b: number, weightA: number) =>
  a > 0 && b > 0 ? Math.exp(weightA * Math.log(a) + (1 - weightA) * Math.log(b)) : a || b;

/** Trust in a measured database serving over the photo, for complete dishes and drinks. */
const DISH_PRIOR = 0.85;
/** Recipe-calculated dishes were about 20% off published ones, so the photo counts for more. */
const RECIPE_PRIOR = 0.5;
const WHOLE_SERVING = /plate|bowl|set|cup|glass|can|bottle|burger|packet|box/i;

function describePortion(item: VisionItem, food: SgFoodItem | undefined, grams: number): string {
  const unit = food?.servingDesc?.replace(/\s*\([^)]*\)/g, '').trim();
  if (food && unit && food.servingGrams > 0) {
    const count = Math.round((grams / food.servingGrams) * 4) / 4;
    if (count === 1) return unit;
    const single = /^1\s+(.+)$/.exec(unit);
    if (single && count >= 1.75 && /^(whole|piece|stick|slice)$/i.test(single[1])) {
      const noun = /whole/i.test(single[1]) ? 'piece' : single[1];
      return `About ${Math.round(grams / food.servingGrams)} ${noun}s`;
    }
    if (single && count >= 0.5 && count <= 12) return count < 1 ? `${count === 0.75 ? '¾' : '½'} ${single[1]}` : `${count} × ${single[1]}`;
  }
  if (item.portion <= 0.7) return 'Small portion';
  if (item.portion >= 1.35) return 'Large portion';
  return 'Regular portion';
}

function toMealItem(item: VisionItem, match: FoodMatch | null, index: number, described: boolean): MealItem {
  const labelled = match?.drink && drinkForMl(match.drink.drink, item.grams);
  const visualKcal = (item.grams * item.kcal100) / 100;
  let grams = item.grams;
  let calories = visualKcal;
  let per: { protein: number; carbs: number; fat: number };
  let fiberG: number | undefined;
  let sodiumMg: number | undefined;
  let source: FoodSource = 'ai_estimate';
  let sourceLabel = formatSourceLabel('ai_estimate');

  if (match) {
    const { food } = match;
    const density = food.calories / food.servingGrams;
    // A side of 90 g must never take on the weight of a 700 g plate.
    const servingGap = (food.servingGrams * item.portion) / Math.max(1, item.grams);
    const fitsServing = item.kind === 'component' ? servingGap <= 1.5 && servingGap >= 0.6 : servingGap <= 1.7;
    if (labelled) {
      // The label is exact per ml, so only the amount is left to estimate.
      calories = labelled.calories;
    } else if (described && fitsServing && WHOLE_SERVING.test(food.servingDesc ?? '')) {
      // Named rather than photographed: the standard serving is the best answer.
      grams = food.servingGrams * item.portion;
      calories = food.calories * item.portion;
    } else if (item.kind !== 'component' && WHOLE_SERVING.test(food.servingDesc ?? '')) {
      // Stalls serve standard plates and cups, so a measured serving is a strong
      // prior; the photo only nudges it. The square root tempers the portion guess.
      const prior = food.source === 'recipe_estimate' || (described && !fitsServing) ? RECIPE_PRIOR : DISH_PRIOR;
      const portion = Math.sqrt(item.portion);
      grams = blend(food.servingGrams * portion, item.grams, prior);
      calories = blend(food.calories * portion, visualKcal || item.grams * density, prior);
    } else {
      calories = item.kcal100 > 0 ? item.grams * blend(density, item.kcal100 / 100, 0.6) : item.grams * density;
    }
    const scale = food.calories > 0 && !labelled ? calories / food.calories : grams / food.servingGrams;
    per = { protein: food.proteinG * scale, carbs: food.carbsG * scale, fat: food.fatG * scale };
    if (typeof food.fiberG === 'number') fiberG = round1(food.fiberG * scale);
    if (typeof food.sodiumMg === 'number') sodiumMg = Math.round(food.sodiumMg * scale);
    source = food.source;
    sourceLabel = formatSourceLabel(food.source, food.chainName);
  } else {
    const factor = item.grams / 100;
    per = { protein: item.protein100 * factor, carbs: item.carbs100 * factor, fat: item.fat100 * factor };
    if (calories <= 0) calories = per.protein * 4 + per.carbs * 4 + per.fat * 9;
  }

  return {
    id: `item_${index + 1}_${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28)}`,
    name: item.name,
    ...(match ? { matchedFoodId: match.food.id } : {}),
    portionLabel: labelled ? labelled.servingDesc : describePortion(item, match?.food, grams),
    portionMultiplier: 1,
    grams: Math.max(1, Math.round(grams)),
    calories: Math.max(0, Math.round(calories)),
    proteinG: round1(per.protein),
    carbsG: round1(per.carbs),
    fatG: round1(per.fat),
    ...(fiberG !== undefined ? { fiberG } : {}),
    ...(sodiumMg !== undefined ? { sodiumMg } : {}),
    source,
    sourceLabel,
    confidence: Math.round(item.confidence * 100) / 100,
    uncertaintyPct: described && match ? (match.food.source === 'recipe_estimate' ? 30 : 15) : itemUncertainty(item, match),
  };
}

/** Percentages calibrated on weighed meals; see docs/PHOTO_ACCURACY.md. */
function itemUncertainty(item: VisionItem, match: FoodMatch | null): number {
  let pct = match ? (item.kind === 'component' || match.food.source === 'recipe_estimate' ? 32 : 26) : 38;
  if (item.confidence < 0.6) pct += 10;
  if (item.maybe.length > 0) pct += 4;
  return clamp(pct, 15, 60);
}

export async function fuseVisionItems(
  items: VisionItem[],
  toolDeps: ToolDependencies,
  onDetected?: (name: string) => void,
  /** True when the person described the meal in words instead of a photo. */
  described = false,
): Promise<MealItem[]> {
  const search = toolDeps.searchSgFoodDb;
  return Promise.all(
    items.map(async (item, index) => {
      onDetected?.(item.name);
      const match = search ? await findMatch(item, search) : null;
      const mealItem = toMealItem(item, match, index, described);
      if (!search || item.maybe.length === 0) return mealItem;
      // Only offer a correction the database can back and that moves the number.
      const alternatives: string[] = [];
      for (const name of item.maybe) {
        const swapped = await swapIdentity(mealItem, name, toolDeps);
        if (!swapped || swapped.matchedFoodId === mealItem.matchedFoodId) continue;
        if (Math.abs(swapped.calories - mealItem.calories) < 20) continue;
        alternatives.push(name);
      }
      return alternatives.length > 0 ? { ...mealItem, alternatives } : mealItem;
    }),
  );
}

/**
 * Re-prices an item as a different food of the same weight. Returns null when
 * the database has no confident entry for the new name.
 */
export async function swapIdentity(
  item: MealItem,
  name: string,
  toolDeps: ToolDependencies,
): Promise<MealItem | null> {
  if (!toolDeps.searchSgFoodDb || item.grams <= 0) return null;
  const match = await findMatch({ name, search: [], kcal100: 0 }, toolDeps.searchSgFoodDb);
  if (!match) return null;
  const { food } = match;
  const scale = item.grams / food.servingGrams;
  const { fiberG: _fiber, sodiumMg: _sodium, ...rest } = item;
  return {
    ...rest,
    name,
    matchedFoodId: food.id,
    calories: Math.round(food.calories * scale),
    proteinG: round1(food.proteinG * scale),
    carbsG: round1(food.carbsG * scale),
    fatG: round1(food.fatG * scale),
    ...(typeof food.fiberG === 'number' ? { fiberG: round1(food.fiberG * scale) } : {}),
    ...(typeof food.sodiumMg === 'number' ? { sodiumMg: Math.round(food.sodiumMg * scale) } : {}),
    source: food.source,
    sourceLabel: formatSourceLabel(food.source, food.chainName),
    // The person confirmed what it is, so only the portion is still a guess.
    confidence: 0.95,
    uncertaintyPct: Math.min(item.uncertaintyPct, 22),
    alternatives: [item.name, ...(item.alternatives ?? []).filter((alt) => alt !== name)].slice(0, 3),
  };
}

const NEEDS_INTERPRETING = /\b(less|more|extra|no|without|half|double|large|big|small|upsized?|share[ds]?|meal|set|\d+\s*(g|ml|kg))\b/i;

/**
 * Resolves typed meals made only of names the database knows ("roasted chicken
 * rice + kopi o kosong", "2 egg prata") with no network. Returns null as soon as
 * anything needs interpreting, so the model handles it instead.
 */
export async function matchTypedMeal(text: string, toolDeps: ToolDependencies): Promise<MealItem[] | null> {
  const search = toolDeps.searchSgFoodDb;
  if (!search) return null;
  // "A&W root beer" is one drink, not two foods.
  const oneDrink = !/[,;\n]|\+\s*\S/.test(text) && findPackagedDrink(text) !== null;
  const parts = oneDrink ? [text] : text.split(/\s*(?:\+|,|;|&|\band\b|\n)\s*/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 6) return null;
  const items: MealItem[] = [];
  for (const part of parts) {
    const drink = findPackagedDrink(part);
    if (!drink && NEEDS_INTERPRETING.test(part)) return null;
    const counted = /^(\d{1,2})\s*x?\s+(.+)$/i.exec(part);
    const count = counted && !drink ? Number(counted[1]) : 1;
    const name = counted ? counted[2] : part;
    const match = drink ? { food: drink.item, similarity: 1, drink } : await findMatch({ name, search: [], kcal100: 0 }, search);
    if (!match || match.similarity < 0.99 || count < 1) return null;
    const { food } = match;
    items.push(
      toMealItem(
        {
          name: food.name, search: [], kind: 'dish', grams: food.servingGrams * count, portion: count, kcal100: 0,
          protein100: 0, carbs100: 0, fat100: 0, confidence: 1, maybe: [],
        },
        match,
        items.length,
        true,
      ),
    );
  }
  return items;
}
