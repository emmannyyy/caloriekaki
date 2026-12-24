/**
 * Turns "500ml bottle of Coke less sugar" into that exact product and size.
 *
 * Deliberately strict: every word has to belong to the product. "Coke float", "Yakult green tea" or
 * a flavour we have no label for return null rather than the nearest thing.
 */
import type { SgFoodItem } from '../types';
import { PACKAGED_DRINKS, packLabel, type DrinkPacks, type PackagedDrink } from '../data/sgDrinks';

export interface DrinkMatch {
  drink: PackagedDrink;
  ml: number;
  /** The product priced for `ml`. */
  item: SgFoodItem;
}

const NO_SUGAR = 'sugar0';
const LESS_SUGAR = 'sugarless';

/** Joins names that are split by spaces, digits or "&", so later steps can't cut them up. */
const JOINED_NAMES: Array<[RegExp, string]> = [
  [/\b100\s*-?\s*plus\b/g, 'hundredplus'],
  [/\b7\s*-?\s*up\b/g, 'sevenup'],
  [/\ba\s*(?:&|and|n)\s*w\b/g, 'aandw'],
  [/\bf\s*(?:&|and|n)\s*n\b/g, 'fandn'],
  [/\bh\s*-?\s*two\s*-?\s*o\b/g, 'htwoo'],
  [/\b[ck]o[ck]a\s*-?\s*cola\b/g, 'coke'],
  [/\bred\s*bull\b/g, 'redbull'],
  [/\bice\s*cream\b/g, 'icecream'],
  [/\bice\s*mountain\b/g, 'icemountain'],
  [/\blemon\s*\+/g, 'lemon plus'],
  [/\bsugar\s*-?\s*cane\b/g, 'sugarcane'],
];

const SUGAR_WORDS: Array<[RegExp, string]> = [
  [/\b(?:\d+\s*%\s*)?(?:less|reduced|lower|low|lesser)\s*-?\s*(?:in\s+)?(?:sugar|sweet)\b|\bnot so sweet\b|\bsi[eu]w?\s*dai\b/g, ` ${LESS_SUGAR} `],
  [/\b(?:no|zero|without|0)\s*-?\s*(?:added\s*)?(?:sugar|calories?)(?:\s*added)?\b|\b(?:sugar|calorie)\s*-?\s*free\b|\bunsweetened\b|\bkosong\b|\bzero\b/g, ` ${NO_SUGAR} `],
];

/** Words that say nothing about which product it is. "Tea" or "milk" do, so they are not here. */
const FILLER = new Set(
  'a an the of my some with drink drinks beverage soft fizzy carbonated ice iced cold chilled can cans canned bottle bottles bottled packet packets pack carton glass glasses x full whole mini slim pet sg singapore taste flavour flavoured'.split(' '),
);

function clean(text: string): string {
  let out = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, '');
  for (const [pattern, name] of JOINED_NAMES) out = out.replace(pattern, name);
  for (const [pattern, name] of SUGAR_WORDS) out = out.replace(pattern, name);
  return out;
}

const productWords = (cleaned: string) =>
  cleaned.replace(/[^a-z0-9]+/g, ' ').split(' ').filter((word) => word && !FILLER.has(word));

const VOLUME = /(?:\b(\d{1,2})\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(ml|millilit(?:re|er)s?|cl|l|lit(?:re|er)s?|g|grams?)\b/;
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** Takes the amount out of the text and leaves the product words behind. */
function takeAmount(cleaned: string): { rest: string; count: number; ml?: number; container?: keyof DrinkPacks } {
  let rest = ` ${cleaned} `;
  let count = 1;
  let ml: number | undefined;
  if (/\bhalf\b|\b1\s*[/⁄]\s*2\b/.test(rest)) {
    count = 0.5;
    rest = rest.replace(/\bhalf\b|\b1\s*[/⁄]\s*2\b/, ' ');
  }
  const volume = VOLUME.exec(rest);
  if (volume) {
    const unit = volume[3];
    count *= Number(volume[1] ?? 1);
    ml = Number(volume[2]) * (unit === 'cl' ? 10 : unit.startsWith('l') ? 1000 : 1);
    rest = `${rest.slice(0, volume.index)} ${rest.slice(volume.index + volume[0].length)}`;
  }
  const number = /^\s*(\d{1,2}|one|two|three|four|five|six)\s*[x×]?\s/.exec(rest) ?? /\s[x×]\s*(\d{1,2})\s*$/.exec(rest);
  if (number) {
    count *= COUNTS[number[1]] ?? Number(number[1]);
    rest = rest.replace(number[0], ' ');
  }
  const container = /\b(can|bottle|packet|glass)(?:s|es)?\b/.exec(rest)?.[1] as keyof DrinkPacks | undefined;
  return { rest, count, ...(ml ? { ml } : {}), ...(container ? { container } : {}) };
}

interface DrinkEntry {
  drink: PackagedDrink;
  /** Any one of these, complete, names the product. */
  labels: string[][];
  /** Every word that may appear alongside a label. */
  vocabulary: Set<string>;
}

let ENTRIES: DrinkEntry[] | null = null;

const isSugarWord = (word: string) => word === NO_SUGAR || word === LESS_SUGAR;
const sugarOf = (list: string[]) => [...new Set(list.filter(isSugarWord))].join();

function entries(): DrinkEntry[] {
  if (ENTRIES) return ENTRIES;
  ENTRIES = PACKAGED_DRINKS.map((drink) => {
    const { item } = drink;
    const labels = [item.name, ...item.aliases].map((label) => productWords(clean(label)));
    // "Ayataka" is always sugar-free, so saying so changes nothing.
    if (item.calories <= 10) {
      for (const label of [...labels]) if (!label.some(isSugarWord)) labels.push([...label, NO_SUGAR]);
    } else if (drink.perMl.carbsG <= 0.05) {
      // Singapore's Sprite, Fanta and so on already are the less-sugar recipe (Nutri-Grade B).
      for (const label of [...labels]) if (!label.some(isSugarWord)) labels.push([...label, LESS_SUGAR]);
    }
    return { drink, labels, vocabulary: new Set([...labels.flat(), ...productWords(clean(item.chainName ?? ''))]) };
  });
  return ENTRIES;
}

/** Fills in for a container the product isn't normally sold in. */
const USUAL_ML: Required<DrinkPacks> = { can: 320, bottle: 500, packet: 250, glass: 250 };

function describeMl(drink: PackagedDrink, ml: number): string {
  const packs = Object.entries(drink.packs).filter(([, size]) => size > 0);
  const whole = packs.find(([, size]) => Math.abs(size - ml) <= size * 0.03);
  if (whole) return packLabel(whole[0], Math.round(ml));
  return ml >= 1000 ? `${Math.round(ml / 10) / 100} litres` : `${Math.round(ml)} ml`;
}

/** The product's label values for any amount. */
export function drinkForMl(drink: PackagedDrink, ml: number): SgFoodItem {
  const { perMl, item } = drink;
  const amount = (value: number) => Math.round(value * ml * 10) / 10;
  return {
    ...item,
    servingDesc: describeMl(drink, ml),
    servingGrams: ml,
    calories: amount(perMl.calories),
    proteinG: amount(perMl.proteinG),
    carbsG: amount(perMl.carbsG),
    fatG: amount(perMl.fatG),
    ...(perMl.sugarG === undefined ? {} : { sugarG: amount(perMl.sugarG) }),
    ...(perMl.sodiumMg === undefined ? {} : { sodiumMg: amount(perMl.sodiumMg) }),
  };
}

export function findPackagedDrink(text: string): DrinkMatch | null {
  if (!text || text.length > 160) return null;
  const { rest, count, ml: said, container } = takeAmount(clean(text));
  const query = productWords(rest);
  if (query.length === 0) return null;
  const asked = new Set(query);
  const sugar = sugarOf(query);

  let best: { drink: PackagedDrink; size: number } | null = null;
  for (const { drink, labels, vocabulary } of entries()) {
    if (query.some((word) => !vocabulary.has(word))) continue;
    for (const label of labels) {
      if (sugarOf(label) !== sugar || !label.every((word) => asked.has(word))) continue;
      if (!best || label.length > best.size) best = { drink, size: label.length };
    }
  }
  if (!best) return null;
  const { drink } = best;
  const each = said ?? (container ? drink.packs[container] ?? USUAL_ML[container] : drink.item.servingGrams);
  const ml = each * count;
  return ml >= 10 && ml <= 10_000 ? { drink, ml, item: drinkForMl(drink, ml) } : null;
}

/** Brands sold in Singapore, with or without a product of ours. Keeps "Pepsi" from becoming "cola drink". */
const BRANDS =
  /\b(?:coke|pepsi|sprite|fanta|aandw|schweppes|sevenup|mountain dew|mirinda|mug root ?beer|dr pepper|hundredplus|pokka|fandn|seasons|yeos|htwoo|heaven (?:and|&) earth|fuze|authentic tea house|ayataka|oishi|oi ocha|ito ?en|suntory|lipton|milo|vitasoy|nutrisoy|kopiko|nescafe|wonda|ucc|redbull|monster|ribena|marigold|meiji|farmhouse|magnolia|dutch lady|greenfields|yakult|vitagen|pocari|kickapoo|gatorade|lucozade|aquarius|jia jia|allswell|minute maid|qoo|calpis|perrier|icemountain|oatside|oatly)\b/;

/** Whether a row and the words asked for agree on "no sugar", "less sugar" or neither. */
export const sameSugar = (a: string, b: string) => sugarOf(productWords(clean(a))) === sugarOf(productWords(clean(b)));

export const drinkBrandIn = (text: string): string | null => BRANDS.exec(clean(text))?.[0] ?? null;

/** One of our labelled drinks, as opposed to a generic or restaurant row. */
export const isPackagedDrink = (food: Pick<SgFoodItem, 'id'>) => String(food.id).startsWith('drink_');

/** Puts the exact product, priced for the size asked, ahead of ordinary search results. */
export function withPackagedDrink(query: string, results: SgFoodItem[], limit: number): SgFoodItem[] {
  const match = findPackagedDrink(query);
  if (!match) return results;
  return [match.item, ...results.filter((food) => food.id !== match.item.id)].slice(0, limit);
}
