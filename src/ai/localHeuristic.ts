import type { MealDraft, MealItem, MealType, SgFoodItem, StreamEvent } from '../types';
import { findPackagedDrink } from '../services/packagedDrinks';
import { inferSgtMealType, formatSgtClock } from './prompts';
import {
  executeToolCall,
  formatSourceLabel,
  normalizeMealType,
  type ToolDependencies,
  type ToolExecutionResult,
} from './tools';

export const LOCAL_HEURISTIC_MODEL = 'local-heuristic-v1';

export interface HeuristicMealInput {
  text?: string;
  imageUri?: string;
  imageBase64?: string;
  imageMimeType?: string;
  imageDataUrl?: string;
  barcode?: string;
  mealType?: MealType;
  title?: string;
  notes?: string;
  now?: Date | string;
}

/* -------------------------------------------------------------------------- */
/* Built-in small fallback food table (used only if tool deps return nothing) */
/* -------------------------------------------------------------------------- */

const SEED_FOODS: SgFoodItem[] = [
  {
    id: 'hpb_seed_chicken_rice_roasted',
    name: 'Roasted Chicken Rice',
    aliases: ['roast chicken rice', 'roasted chicken rice', 'siu mei chicken rice', '烧鸡饭'],
    category: 'Hawker · Rice',
    servingDesc: '1 plate (420 g)',
    servingGrams: 420,
    calories: 607,
    proteinG: 32,
    carbsG: 74,
    fatG: 18,
    fiberG: 2.1,
    sodiumMg: 900,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_chicken_rice_steamed',
    name: 'Steamed Chicken Rice',
    aliases: ['white chicken rice', 'chicken rice', 'pak cham kai', '白鸡饭'],
    category: 'Hawker · Rice',
    servingDesc: '1 plate (420 g)',
    servingGrams: 420,
    calories: 580,
    proteinG: 36,
    carbsG: 73,
    fatG: 14,
    fiberG: 2,
    sodiumMg: 850,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_kopi_o_kosong',
    name: 'Kopi O Kosong',
    aliases: ['kopi o kosong peng', 'iced kopi o kosong', 'coffee o kosong'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 3,
    proteinG: 0.2,
    carbsG: 0.5,
    fatG: 0.1,
    sugarG: 0,
    sodiumMg: 5,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_kopi',
    name: 'Kopi',
    aliases: ['coffee with condensed milk', 'kopi peng', 'iced kopi', '咖啡'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 112,
    proteinG: 2.4,
    carbsG: 16,
    fatG: 4.2,
    sugarG: 14,
    sodiumMg: 35,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_kopi_o',
    name: 'Kopi O',
    aliases: ['kopi o peng', 'iced kopi o', 'coffee o'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 75,
    proteinG: 0.3,
    carbsG: 18,
    fatG: 0.1,
    sugarG: 18,
    sodiumMg: 8,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_kopi_c_kosong',
    name: 'Kopi C Kosong',
    aliases: ['kopi c', 'kopi c peng', 'coffee with evaporated milk'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 62,
    proteinG: 3.2,
    carbsG: 4.8,
    fatG: 3.2,
    sugarG: 4.5,
    sodiumMg: 42,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_teh',
    name: 'Teh',
    aliases: ['teh tarik', 'milk tea with condensed milk', 'teh peng', '奶茶'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 95,
    proteinG: 2.2,
    carbsG: 14,
    fatG: 3.6,
    sugarG: 12,
    sodiumMg: 30,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_teh_o_kosong',
    name: 'Teh O Kosong',
    aliases: ['teh o kosong peng', 'iced teh o kosong', 'tea o kosong'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 2,
    proteinG: 0,
    carbsG: 0.4,
    fatG: 0,
    sugarG: 0,
    sodiumMg: 5,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_teh_c_kosong',
    name: 'Teh C Kosong',
    aliases: ['teh c', 'teh c peng'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 55,
    proteinG: 3,
    carbsG: 4.6,
    fatG: 2.8,
    sugarG: 4.4,
    sodiumMg: 38,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_yuan_yang',
    name: 'Yuan Yang',
    aliases: ['yuanyang', 'coffee tea mix', '鸳鸯'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 108,
    proteinG: 2.4,
    carbsG: 15.5,
    fatG: 4.1,
    sugarG: 13,
    sodiumMg: 34,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_milo_dinosaur',
    name: 'Milo Dinosaur',
    aliases: ['milo dinosaur', 'iced milo with powder'],
    category: 'Drink · Kopitiam',
    servingDesc: '1 glass (350 ml)',
    servingGrams: 350,
    calories: 420,
    proteinG: 9,
    carbsG: 65,
    fatG: 13,
    sugarG: 50,
    sodiumMg: 160,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'sg_chain_mcd_mcspicy',
    name: 'McSpicy',
    aliases: ['mcspicy', 'mc spicy', 'mcspicy burger', 'mcspicy chicken burger', 'spicy chicken burger'],
    category: 'Chain · Burger',
    servingDesc: '1 burger (185 g)',
    servingGrams: 185,
    calories: 530,
    proteinG: 27,
    carbsG: 44,
    fatG: 27,
    fiberG: 2.5,
    sodiumMg: 1020,
    sugarG: 5.5,
    source: 'sg_chain',
    chainName: "McDonald's",
  },
  {
    id: 'sg_chain_mcd_fries_medium',
    name: 'French Fries (Medium)',
    aliases: ['fries', 'medium fries', 'mcd fries', 'mcdonald fries', 'french fries', '薯条'],
    category: 'Chain · Sides',
    servingDesc: '1 medium pack (113 g)',
    servingGrams: 113,
    calories: 330,
    proteinG: 4,
    carbsG: 42,
    fatG: 16,
    fiberG: 4,
    sodiumMg: 260,
    sugarG: 0.3,
    source: 'sg_chain',
    chainName: "McDonald's",
  },
  {
    id: 'sg_chain_mcd_fries_large',
    name: 'French Fries (Large)',
    aliases: ['large fries', 'upsized fries', 'big fries'],
    category: 'Chain · Sides',
    servingDesc: '1 large pack (150 g)',
    servingGrams: 150,
    calories: 470,
    proteinG: 5.5,
    carbsG: 60,
    fatG: 23,
    fiberG: 5.5,
    sodiumMg: 360,
    sugarG: 0.4,
    source: 'sg_chain',
    chainName: "McDonald's",
  },
  {
    id: 'sg_chain_mcd_mcchicken',
    name: 'McChicken',
    aliases: ['mcchicken burger'],
    category: 'Chain · Burger',
    servingDesc: '1 burger (165 g)',
    servingGrams: 165,
    calories: 410,
    proteinG: 19,
    carbsG: 44,
    fatG: 18,
    sodiumMg: 880,
    source: 'sg_chain',
    chainName: "McDonald's",
  },
  {
    id: 'sg_chain_mcd_big_mac',
    name: 'Big Mac',
    aliases: ['bigmac'],
    category: 'Chain · Burger',
    servingDesc: '1 burger (215 g)',
    servingGrams: 215,
    calories: 550,
    proteinG: 26,
    carbsG: 45,
    fatG: 30,
    sodiumMg: 1010,
    source: 'sg_chain',
    chainName: "McDonald's",
  },
  {
    id: 'sg_chain_mcd_coke_medium',
    name: 'Coca-Cola (Medium)',
    aliases: ['coke', 'coca cola', 'coke medium', 'medium coke', 'coca-cola'],
    category: 'Chain · Drink',
    servingDesc: '1 medium cup (400 ml)',
    servingGrams: 400,
    calories: 150,
    proteinG: 0,
    carbsG: 37.5,
    fatG: 0,
    sugarG: 37.5,
    sodiumMg: 20,
    source: 'sg_chain',
    chainName: "McDonald's",
  },
  {
    id: 'sg_chain_kfc_zinger',
    name: 'Zinger Burger',
    aliases: ['zinger', 'zinger burger'],
    category: 'Chain · Burger',
    servingDesc: '1 burger (190 g)',
    servingGrams: 190,
    calories: 480,
    proteinG: 27,
    carbsG: 41,
    fatG: 22,
    sodiumMg: 980,
    source: 'sg_chain',
    chainName: 'KFC',
  },
  {
    id: 'hpb_seed_cai_fan_2veg_1meat',
    name: 'Cai Fan (2 Veg + 1 Meat + Rice)',
    aliases: ['cai fan', 'cai png', 'economy rice', 'mixed rice', 'economic rice', '菜饭', '经济饭'],
    category: 'Hawker · Mixed Rice',
    servingDesc: '1 plate (500 g)',
    servingGrams: 500,
    calories: 650,
    proteinG: 28,
    carbsG: 82,
    fatG: 23,
    fiberG: 4,
    sodiumMg: 1100,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_char_kway_teow',
    name: 'Char Kway Teow',
    aliases: ['ckt', 'fried kway teow', '炒粿条'],
    category: 'Hawker · Noodles',
    servingDesc: '1 plate (430 g)',
    servingGrams: 430,
    calories: 740,
    proteinG: 27,
    carbsG: 92,
    fatG: 30,
    fiberG: 3.5,
    sodiumMg: 1200,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_laksa',
    name: 'Laksa',
    aliases: ['laksa lemak', 'katong laksa', '叻沙'],
    category: 'Hawker · Noodles',
    servingDesc: '1 bowl (480 g)',
    servingGrams: 480,
    calories: 590,
    proteinG: 25,
    carbsG: 62,
    fatG: 27,
    fiberG: 3,
    sodiumMg: 1150,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_nasi_lemak',
    name: 'Nasi Lemak (Fried Chicken Wing)',
    aliases: ['nasi lemak', 'nasi lemak ayam', '椰浆饭'],
    category: 'Hawker · Rice',
    servingDesc: '1 plate (400 g)',
    servingGrams: 400,
    calories: 650,
    proteinG: 28,
    carbsG: 72,
    fatG: 28,
    fiberG: 3,
    sodiumMg: 980,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_fishball_noodles',
    name: 'Fishball Noodles',
    aliases: ['fish ball noodles', 'fishball mee', 'fishball kway teow', '鱼圆面'],
    category: 'Hawker · Noodles',
    servingDesc: '1 bowl (450 g)',
    servingGrams: 450,
    calories: 480,
    proteinG: 22,
    carbsG: 68,
    fatG: 13,
    fiberG: 3,
    sodiumMg: 1050,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_economic_bee_hoon',
    name: 'Economic Bee Hoon',
    aliases: ['economic beehoon', 'economy bee hoon', 'bee hoon', '经济米粉'],
    category: 'Hawker · Noodles',
    servingDesc: '1 plate (350 g)',
    servingGrams: 350,
    calories: 400,
    proteinG: 15,
    carbsG: 56,
    fatG: 13,
    fiberG: 2.5,
    sodiumMg: 780,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_roti_prata',
    name: 'Roti Prata (Kosong)',
    aliases: ['roti prata', 'prata', 'plain prata', '印度煎饼'],
    category: 'Hawker · Breakfast',
    servingDesc: '1 piece (90 g)',
    servingGrams: 90,
    calories: 300,
    proteinG: 6,
    carbsG: 38,
    fatG: 14,
    sodiumMg: 380,
    source: 'hpb_sg_foodid',
  },
  {
    id: 'hpb_seed_kaya_toast_set',
    name: 'Kaya Toast Set',
    aliases: ['kaya toast', 'kaya toast set', 'traditional breakfast set'],
    category: 'Kopitiam · Set',
    servingDesc: '1 set (2 toast + 2 eggs + drink)',
    servingGrams: 380,
    calories: 450,
    proteinG: 16,
    carbsG: 52,
    fatG: 20,
    fiberG: 2,
    sodiumMg: 650,
    source: 'hpb_sg_foodid',
  },
];

/* -------------------------------------------------------------------------- */
/* Text splitting / component parsing                                         */
/* -------------------------------------------------------------------------- */

type SizeWord = 'small' | 'medium' | 'large';

export interface ParsedMealComponent {
  raw: string;
  query: string;
  quantity: number;
  sizeWord?: SizeWord;
}

const JOINER_PLACEHOLDER = ' zzjoinerzz ';
const PROTECTED_PHRASES: Array<[RegExp, string]> = [
  [/sweet\s+(?:and|&)\s+sour/gi, `sweet${JOINER_PLACEHOLDER}sour`],
  [/salt\s+(?:and|&)\s+pepper/gi, `salt${JOINER_PLACEHOLDER}pepper`],
  [/fish\s+(?:and|&)\s+chips/gi, `fish${JOINER_PLACEHOLDER}chips`],
  [/mac\s+(?:and|&)\s+cheese/gi, `mac${JOINER_PLACEHOLDER}cheese`],
  [/bread\s+(?:and|&)\s+butter/gi, `bread${JOINER_PLACEHOLDER}butter`],
  [/heaven\s*(?:and|&)\s*earth/gi, `heaven${JOINER_PLACEHOLDER}earth`],
  [/\b7\s*-?\s*up\b/gi, 'zzsevenupdrink'],
  [/\ba\s*(?:&|and)\s*w\b/gi, `a${JOINER_PLACEHOLDER}w`],
  [/\bf\s*(?:&|and)\s*n\b/gi, `f${JOINER_PLACEHOLDER}n`],
  [/100\s*(?:and|&|\+)?\s*plus/gi, 'zz100plusdrink'],
];

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  half: 0.5,
};

function restoreProtected(text: string): string {
  return text
    .replace(new RegExp(JOINER_PLACEHOLDER.trim(), 'gi'), ' and ')
    .replace(/zz100plusdrink/gi, '100 plus')
    .replace(/zzsevenupdrink/gi, '7 up');
}

function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundPortion(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(roundPortion(value));
}

function normalizeSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function extractQuantityAndClean(
  rawPart: string,
): { quantity: number; text: string; sizeWord?: SizeWord } {
  let text = normalizeSpaces(rawPart.replace(/^[\s\-–—•*]+|[\s.!?]+$/g, ''));
  let quantity = 1;

  // Suffix quantity: "kopi x2"
  const suffixMatch = /^(.*?)\s*(?:x|×)\s*(\d{1,2})$/i.exec(text);
  if (suffixMatch && suffixMatch[1].trim()) {
    text = suffixMatch[1].trim();
    quantity = Math.max(1, Math.min(20, Number(suffixMatch[2])));
  } else {
    // Prefix quantity, with optional unit: "2 plates of chicken rice", "2x kopi"
    const prefixMatch =
      /^(\d{1,2}|one|two|three|four|five|six|half)\s*(?:x\s*)?(?:plates?|bowls?|cups?|glasses?|cans?|bottles?|pcs?|pieces?|slices?|servings?|orders?|packs?|packets?)?\s*(?:of\s+)?(.+)$/i.exec(
        text,
      );
    if (prefixMatch) {
      const qtyRaw = prefixMatch[1].toLowerCase();
      const parsed = WORD_NUMBERS[qtyRaw] ?? Number(qtyRaw);
      const remainder = prefixMatch[2].trim();
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 20 && remainder) {
        quantity = parsed;
        text = remainder;
      }
    } else {
      // Unit without a number: "a plate of chicken rice" / "plate of chicken rice"
      text = text.replace(
        /^(?:a|an|one)\s+(?:plate|bowl|cup|glass|can|bottle|piece|slice|serving|order|pack|packet)\s+of\s+/i,
        '',
      );
      text = text.replace(
        /^(?:plate|bowl|cup|glass|can|bottle|piece|slice|serving|order|pack|packet)\s+of\s+/i,
        '',
      );
    }
  }

  let sizeWord: SizeWord | undefined;
  const sizeMatch =
    /\b(upsized|upsize|extra\s+large|xl|jumbo|big|large|medium|regular|small|mini)\b/i.exec(
      text,
    );
  if (sizeMatch) {
    const token = sizeMatch[1].toLowerCase();
    if (/upsiz|extra\s+large|xl|jumbo|big|large/.test(token)) sizeWord = 'large';
    else if (/small|mini/.test(token)) sizeWord = 'small';
    else sizeWord = 'medium';
  }

  return { quantity, text, sizeWord };
}

function cleanQueryText(text: string): string {
  let cleaned = restoreProtected(text);
  cleaned = cleaned.replace(/\b(value\s+)?(meal|set|combo)\b/gi, ' ');
  cleaned = cleaned.replace(/\b(please|thanks|thank you)\b/gi, ' ');
  cleaned = cleaned.replace(/[()[\]{}"'“”‘’]/g, ' ');
  cleaned = cleaned.replace(/\b\d+(?:\.\d+)?\s*(?:ml|l|litres?)\b/gi, ' ');
  return normalizeSpaces(cleaned).toLowerCase();
}

export function splitSingaporeMealText(text: string): ParsedMealComponent[] {
  if (!text || !text.trim()) return [];
  let normalized = text.normalize('NFKC');
  normalized = normalized
    .replace(/\r/g, '\n')
    .replace(/＋/g, '+')
    .replace(/[、，；]/g, ',');

  for (const [pattern, replacement] of PROTECTED_PHRASES) {
    normalized = normalized.replace(pattern, replacement);
  }

  const rawParts = normalized
    .split(
      /\s*(?:\+|,|;|\n|&|\bplus\b|\bwith\b|\band\b|\btogether\b)\s*/i,
    )
    .map((part) => normalizeSpaces(part))
    .filter((part) => part.replace(/[^a-z0-9\u4e00-\u9fff]/gi, '').length > 0);

  // At a restaurant "coke" is a cup from its own menu, not a can.
  const chain = detectChain(text);
  const packaged = !chain || chain.name === 'A&W';

  const components: ParsedMealComponent[] = [];
  for (const rawPart of rawParts) {
    // Read whole, before "2 bottles of" or "7" is cut off the name.
    const whole = restoreProtected(rawPart);
    if (packaged && findPackagedDrink(whole)) {
      components.push({ raw: whole, query: whole.toLowerCase(), quantity: 1 });
      continue;
    }
    const { quantity, text, sizeWord } = extractQuantityAndClean(rawPart);
    const query = cleanQueryText(text);
    if (!query) continue;
    components.push({
      raw: restoreProtected(text),
      query,
      quantity,
      ...(sizeWord ? { sizeWord } : {}),
    });
  }
  return components;
}

/* -------------------------------------------------------------------------- */
/* Matching                                                                   */
/* -------------------------------------------------------------------------- */

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value: string): string[] {
  const normalized = normalizeForMatch(value);
  return normalized ? normalized.split(' ') : [];
}

function scoreFoodMatch(item: SgFoodItem, query: string): number {
  const q = normalizeForMatch(query);
  if (!q) return 0;
  const name = normalizeForMatch(item.name ?? '');
  const aliases = (item.aliases ?? []).map(normalizeForMatch).filter(Boolean);
  let score = 0;

  if (name === q) score = Math.max(score, 100);
  if (aliases.includes(q)) score = Math.max(score, 96);
  if (name.startsWith(`${q} `)) score = Math.max(score, 88);
  if (name.includes(q)) score = Math.max(score, 82);
  if (aliases.some((alias) => alias.includes(q))) score = Math.max(score, 76);

  const haystack = normalizeForMatch(
    [item.name, ...(item.aliases ?? []), item.category, item.chainName ?? ''].join(' '),
  );
  const hayTokens = new Set(tokenize(haystack));
  const qTokens = tokenize(q);
  if (qTokens.length > 0) {
    const matchedCount = qTokens.filter((token) => {
      if (hayTokens.has(token)) return true;
      return token.length >= 3 && haystack.includes(token);
    }).length;
    const coverage = matchedCount / qTokens.length;
    if (coverage >= 1) {
      score = Math.max(score, 68 + Math.min(10, qTokens.length * 2));
    } else if (coverage > 0) {
      score = Math.max(score, Math.round(48 * coverage));
    }
  }

  if (qTokens.length > 0 && name) {
    const nameTokens = new Set(tokenize(name));
    const nameCoverage =
      qTokens.filter((token) => nameTokens.has(token)).length / qTokens.length;
    score += Math.round(nameCoverage * 6);
  }

  return score;
}

function pickBestFoodMatch(items: SgFoodItem[], query: string): SgFoodItem | null {
  if (items.length === 0) return null;
  const drinkId = findPackagedDrink(query)?.item.id;
  const drink = items.find((item) => item.id === drinkId);
  if (drink) return drink;
  let best: SgFoodItem | null = null;
  let bestScore = -Infinity;
  for (const item of items) {
    const score = scoreFoodMatch(item, query);
    // Strictly greater: on equal relevance the tool's own ranking wins
    // (e.g. medium fries before large fries when no size was specified).
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

function searchBuiltInFoods(query: string): SgFoodItem[] {
  const scored = SEED_FOODS.map((item) => ({
    item,
    score: scoreFoodMatch(item, query),
  }))
    .filter((entry) => entry.score >= 35)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((entry) => entry.item);
}

function queryVariants(component: ParsedMealComponent): string[] {
  const variants: string[] = [component.query];
  const withoutCookingStyle = component.query
    .replace(/\b(roasted|steamed|grilled|fried|fresh|hot|iced|peng)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (withoutCookingStyle && withoutCookingStyle !== component.query) {
    variants.push(withoutCookingStyle);
  }
  const withoutSize = component.query
    .replace(/\b(upsized|upsize|extra\s+large|xl|jumbo|big|large|medium|regular|small|mini)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (withoutSize && !variants.includes(withoutSize)) variants.push(withoutSize);
  return variants;
}

interface ChainBrand {
  name: string;
  pattern: RegExp;
}

const CHAIN_BRANDS: ChainBrand[] = [
  { name: "McDonald's", pattern: /\b(mcdonald'?s?|mcd|mcspicy|mcchicken|big\s*mac|bigmac|filet[\s-]?o[\s-]?fish|mcgriddles?)\b/i },
  { name: 'KFC', pattern: /\b(kfc|zinger|original\s+recipe|cheezier|kentucky)\b/i },
  { name: 'Burger King', pattern: /\b(burger\s+king|bk|whopper)\b/i },
  { name: 'Subway', pattern: /\b(subway|footlong|teriyaki\s+chicken\s+sub)\b/i },
  { name: 'Ya Kun', pattern: /\b(ya\s+kun)\b/i },
  { name: 'Toast Box', pattern: /\b(toast\s+box)\b/i },
  { name: 'Killiney', pattern: /\b(killiney)\b/i },
  { name: 'Kopitiam', pattern: /\b(kopitiam)\b/i },
  { name: "Stuff'd", pattern: /\b(stuff'?d|stuffd)\b/i },
  { name: 'SaladStop', pattern: /\b(saladstop|salad\s+stop)\b/i },
  { name: 'Boost', pattern: /\b(boost\s+juice)\b/i },
  { name: 'A&W', pattern: /\b(a\s*&\s*w|aw\s+restaurant|root\s+beer\s+float)\b/i },
];

function detectChain(text: string): ChainBrand | null {
  for (const brand of CHAIN_BRANDS) {
    if (brand.pattern.test(text)) return brand;
  }
  return null;
}

async function searchViaTool(
  component: ParsedMealComponent,
  deps: ToolDependencies,
  onEvent: (event: StreamEvent) => void,
  mealChain: ChainBrand | null = null,
): Promise<{
  items: SgFoodItem[];
  queryUsed: string;
  toolUsed: 'search_sg_food_db' | 'lookup_chain_menu';
}> {
  let queryUsed = component.query;
  let searchItems: SgFoodItem[] = [];

  // Always query the general SG food database first (grounds HPB/local items
  // and is the required grounding call for every component).
  for (const variant of queryVariants(component)) {
    queryUsed = variant;
    const args: Record<string, unknown> = { query: variant, limit: 5 };
    onEvent({ type: 'tool_call', name: 'search_sg_food_db', args });
    const result = await executeToolCall('search_sg_food_db', args, deps);
    onEvent({ type: 'tool_result', name: 'search_sg_food_db', summary: result.summary });
    searchItems = extractFoodResults(result);
    if (searchItems.length > 0) break;
  }

  // For a branded meal/set ("McSpicy meal with fries" => McDonald's), prefer
  // the chain's exact menu rows for every component so the numbers come from
  // the official SG chain nutrition rather than a generic HPB dish.
  const chain = mealChain ?? detectChain(component.raw || component.query);
  if (chain && deps.lookupChainMenu) {
    const args = { chain_name: chain.name, item_query: component.query };
    onEvent({ type: 'tool_call', name: 'lookup_chain_menu', args });
    const result = await executeToolCall('lookup_chain_menu', args, deps);
    onEvent({ type: 'tool_result', name: 'lookup_chain_menu', summary: result.summary });
    const chainItems = extractFoodResults(result);
    if (chainItems.length > 0) {
      return { items: chainItems, queryUsed: component.query, toolUsed: 'lookup_chain_menu' };
    }
  }

  return { items: searchItems, queryUsed, toolUsed: 'search_sg_food_db' };
}

function extractFoodResults(result: ToolExecutionResult): SgFoodItem[] {
  if (!result.ok || !Array.isArray(result.data)) return [];
  return result.data.filter(
    (entry): entry is SgFoodItem =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as SgFoodItem).name === 'string',
  );
}

/* -------------------------------------------------------------------------- */
/* Portion scaling + draft building                                           */
/* -------------------------------------------------------------------------- */

function computeSizeMultiplier(sizeWord: SizeWord | undefined, item: SgFoodItem): number {
  if (!sizeWord) return 1;
  const descriptor = normalizeForMatch(
    `${item.name} ${item.servingDesc} ${item.category ?? ''}`,
  );
  const hasLarge = /\b(large|upsized|upsize|xl|jumbo|big)\b/.test(descriptor);
  const hasSmall = /\b(small|mini)\b/.test(descriptor);
  const hasMedium = /\b(medium|regular)\b/.test(descriptor);

  if (sizeWord === 'large') {
    if (hasLarge) return 1;
    if (hasSmall) return 1.6;
    return 1.3;
  }
  if (sizeWord === 'small') {
    if (hasSmall) return 1;
    if (hasLarge) return 0.6;
    return 0.75;
  }
  // medium / regular
  if (hasMedium || hasLarge || hasSmall) return 1;
  return 1;
}

function formatPortionLabel(servingDesc: string, multiplier: number): string {
  const desc = servingDesc.trim() || '1 serving';
  if (Math.abs(multiplier - 1) < 0.001) return desc;
  const noun = /^1\s+([a-z]+)$/i.exec(desc)?.[1];
  if (noun) {
    const plural = multiplier > 1 ? `${noun}${/(s|x|sh|ch)$/i.test(noun) ? 'es' : 's'}` : noun;
    return `${formatNumber(multiplier)} ${plural}`;
  }
  if (/^1\s+/.test(desc)) {
    return desc.replace(/^1\s+/, `${formatNumber(multiplier)} × `);
  }
  return `${formatNumber(multiplier)} × ${desc}`;
}

function confidenceFromScore(score: number): { confidence: number; uncertaintyPct: number } {
  if (score >= 92) return { confidence: 0.92, uncertaintyPct: 6 };
  if (score >= 65) return { confidence: 0.82, uncertaintyPct: 8 };
  if (score >= 35) return { confidence: 0.7, uncertaintyPct: 10 };
  return { confidence: 0.55, uncertaintyPct: 12 };
}

function buildItemFromFood(
  food: SgFoodItem,
  component: ParsedMealComponent,
  index: number,
  matchScore: number,
  toolUsed: 'search_sg_food_db' | 'lookup_chain_menu' | 'lookup_barcode',
  queryUsed: string,
): MealItem & { reasoning: string } {
  const sizeMultiplier = computeSizeMultiplier(component.sizeWord, food);
  const multiplier = Math.max(0.25, component.quantity * sizeMultiplier);
  const { confidence, uncertaintyPct } = confidenceFromScore(matchScore);
  const servingGrams = typeof food.servingGrams === 'number' ? food.servingGrams : 0;
  const scale = (value: number | undefined): number => round1((value ?? 0) * multiplier);

  const item = {
    id: `item_${index + 1}_${food.id || 'food'}`,
    name: food.name,
    matchedFoodId: food.id || undefined,
    portionLabel: formatPortionLabel(food.servingDesc || '1 serving', multiplier),
    portionMultiplier: roundPortion(multiplier),
    grams: Math.round(servingGrams * multiplier),
    calories: Math.round((food.calories ?? 0) * multiplier),
    proteinG: scale(food.proteinG),
    carbsG: scale(food.carbsG),
    fatG: scale(food.fatG),
    ...(typeof food.fiberG === 'number' ? { fiberG: scale(food.fiberG) } : {}),
    ...(typeof food.sodiumMg === 'number'
      ? { sodiumMg: Math.round(food.sodiumMg * multiplier) }
      : {}),
    source: food.source,
    sourceLabel: formatSourceLabel(food.source, food.chainName),
    confidence,
    uncertaintyPct,
    reasoning: `Matched "${food.name}" (${food.servingDesc || 'per serving'}) via ${toolUsed} for "${queryUsed}"; scaled ×${formatNumber(multiplier)} for "${component.raw}".`,
  };
  return item as MealItem & { reasoning: string };
}

function buildUnknownItem(
  component: ParsedMealComponent,
  index: number,
): MealItem & { reasoning: string } {
  const multiplier = Math.max(0.25, component.quantity);
  const base = {
    grams: 200,
    calories: 250,
    proteinG: 8,
    carbsG: 30,
    fatG: 10,
  };
  return {
    id: `item_${index + 1}_estimate`,
    name: capitalizeFirst(component.raw || component.query) || 'Mixed dish',
    matchedFoodId: undefined,
    portionLabel: `${formatNumber(multiplier)} × estimated mixed dish (~200 g)`,
    portionMultiplier: roundPortion(multiplier),
    grams: Math.round(base.grams * multiplier),
    calories: Math.round(base.calories * multiplier),
    proteinG: round1(base.proteinG * multiplier),
    carbsG: round1(base.carbsG * multiplier),
    fatG: round1(base.fatG * multiplier),
    source: 'ai_estimate',
    sourceLabel: formatSourceLabel('ai_estimate'),
    confidence: 0.35,
    uncertaintyPct: 25,
    reasoning: `No Singapore food database match for "${component.query}"; used a generic mixed-dish estimate instead.`,
  };
}

function computeTotals(
  items: MealItem[],
  fallbackUncertainty: number,
): {
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  uncertaintyPct: number;
} {
  const totalCalories = Math.round(items.reduce((sum, item) => sum + (item.calories || 0), 0));
  const totalProteinG = round1(items.reduce((sum, item) => sum + (item.proteinG || 0), 0));
  const totalCarbsG = round1(items.reduce((sum, item) => sum + (item.carbsG || 0), 0));
  const totalFatG = round1(items.reduce((sum, item) => sum + (item.fatG || 0), 0));
  let uncertaintyPct = fallbackUncertainty;
  if (items.length > 0) {
    const calorieWeight = items.reduce((sum, item) => sum + Math.max(1, item.calories || 0), 0);
    const weighted = items.reduce(
      (sum, item) => sum + (item.uncertaintyPct ?? fallbackUncertainty) * Math.max(1, item.calories || 0),
      0,
    );
    uncertaintyPct = calorieWeight > 0 ? weighted / calorieWeight : fallbackUncertainty;
  }
  return {
    totalCalories,
    totalProteinG,
    totalCarbsG,
    totalFatG,
    uncertaintyPct: Math.max(2, Math.min(60, Math.round(uncertaintyPct))),
  };
}

function makeLocalDraft(params: {
  title: string;
  mealType: MealType;
  items: MealItem[];
  reasoning: string;
}): MealDraft {
  const totals = computeTotals(params.items, 10);
  return {
    title: params.title,
    mealType: params.mealType,
    items: params.items,
    totalCalories: totals.totalCalories,
    totalProteinG: totals.totalProteinG,
    totalCarbsG: totals.totalCarbsG,
    totalFatG: totals.totalFatG,
    uncertaintyPct: totals.uncertaintyPct,
    reasoning: params.reasoning,
    aiProvider: 'local_heuristic',
    aiModel: LOCAL_HEURISTIC_MODEL,
  };
}

function buildTitle(input: HeuristicMealInput, items: MealItem[]): string {
  if (input.title && input.title.trim()) return input.title.trim().slice(0, 90);
  const text = input.text?.trim();
  if (text) return capitalizeFirst(normalizeSpaces(text)).slice(0, 90);
  if (items.length > 0) {
    return items
      .slice(0, 3)
      .map((item) => item.name)
      .join(' + ')
      .slice(0, 90);
  }
  return 'Meal';
}

async function runBarcodeLookup(
  barcode: string,
  deps: ToolDependencies,
  onEvent: (event: StreamEvent) => void,
): Promise<SgFoodItem | null> {
  const args = { barcode };
  onEvent({ type: 'tool_call', name: 'lookup_barcode', args });
  const result = await executeToolCall('lookup_barcode', args, deps);
  onEvent({ type: 'tool_result', name: 'lookup_barcode', summary: result.summary });
  const foods = extractFoodResults(result);
  if (foods.length === 0) return null;
  return pickBestFoodMatch(foods, barcode) ?? foods[0];
}

/**
 * Zero-key heuristic analyser. Splits free-text SG meal descriptions into
 * components, grounds each one through the injected `search_sg_food_db` /
 * `lookup_chain_menu` tools, and streams a complete grounded MealDraft.
 */
export async function runLocalHeuristic(
  input: HeuristicMealInput,
  deps: ToolDependencies,
  onEvent: (event: StreamEvent) => void,
): Promise<MealDraft> {
  const clock = formatSgtClock(input.now);
  const mealType = normalizeMealType(
    input.mealType ?? inferSgtMealType(input.now ?? new Date()),
    clock.mealType,
  );
  const title = buildTitle(input, []);
  const items: MealItem[] = [];
  const reasoningParts: string[] = [];

  onEvent({
    type: 'status',
    message: 'Matching your meal against the Singapore food database (offline heuristic).',
  });

  // Barcode-only / barcode-first path.
  if (input.barcode && input.barcode.trim()) {
    const barcodeFood = await runBarcodeLookup(input.barcode.trim(), deps, onEvent);
    if (barcodeFood) {
      const component: ParsedMealComponent = {
        raw: 'barcode item',
        query: input.barcode.trim(),
        quantity: 1,
      };
      const item = buildItemFromFood(barcodeFood, component, 0, 96, 'lookup_barcode', input.barcode.trim());
      items.push(item);
      reasoningParts.push(
        `Barcode ${input.barcode.trim()} matched "${barcodeFood.name}" in the Singapore food database.`,
      );
      onEvent({
        type: 'token',
        text: `${item.name}: ${item.calories} kcal (${item.portionLabel})\n`,
      });
      const partial = makeLocalDraft({
        title: input.title?.trim() || item.name,
        mealType,
        items: [...items],
        reasoning: reasoningParts.join(' '),
      });
      onEvent({ type: 'partial_meal', draft: partial });
      onEvent({ type: 'final_meal', draft: partial });
      return partial;
    }
  }

  const components = splitSingaporeMealText(input.text ?? '');
  const chainInMeal = detectChain(input.text ?? '');

  if (components.length === 0) {
    // Photo-only / empty-description fallback: never fail, return a rough estimate.
    const baseDescription = input.imageUri || input.imageBase64 || input.imageDataUrl
      ? 'Mixed meal (photo — offline estimate)'
      : 'Mixed meal (quick estimate)';
    const estimate: MealItem & { reasoning: string } = {
      id: 'item_1_offline_estimate',
      name: baseDescription,
      matchedFoodId: undefined,
      portionLabel: '1 estimated plate (~350 g)',
      portionMultiplier: 1,
      grams: 350,
      calories: 500,
      proteinG: 22,
      carbsG: 60,
      fatG: 18,
      source: 'ai_estimate',
      sourceLabel: formatSourceLabel('ai_estimate'),
      confidence: 0.3,
      uncertaintyPct: 25,
      reasoning:
        'No text or barcode was provided and the offline heuristic cannot inspect photos; used a rough mixed-plate estimate.',
    };
    items.push(estimate);
    reasoningParts.push(
      'No meal description was available for database matching; used a generic mixed-meal estimate.',
    );
    const draft = makeLocalDraft({
      title: input.title?.trim() || estimate.name,
      mealType,
      items,
      reasoning: reasoningParts.join(' '),
    });
    onEvent({
      type: 'token',
      text: `${estimate.name}: ${estimate.calories} kcal (${estimate.portionLabel})\n`,
    });
    onEvent({ type: 'partial_meal', draft });
    onEvent({ type: 'final_meal', draft });
    return draft;
  }

  for (let i = 0; i < components.length; i += 1) {
    const component = components[i];
    onEvent({
      type: 'status',
      message: `Looking up "${component.raw}" in the Singapore food database…`,
    });

    const searchResult = await searchViaTool(component, deps, onEvent, chainInMeal);
    let foods = searchResult.items;
    let toolUsed = searchResult.toolUsed;
    let queryUsed = searchResult.queryUsed;

    if (foods.length === 0) {
      foods = searchBuiltInFoods(component.query);
      if (foods.length > 0) {
        // Built-in fallback is still labelled as a local estimate seed.
        toolUsed = 'search_sg_food_db';
        queryUsed = component.query;
      }
    }

    let item: MealItem & { reasoning: string };
    if (foods.length > 0) {
      const best = pickBestFoodMatch(foods, component.query) ?? foods[0];
      const score = scoreFoodMatch(best, component.query);
      const effectiveScore = foods === searchResult.items || searchResult.items.length > 0
        ? Math.max(30, score)
        : Math.max(30, Math.min(score, 62));
      item = buildItemFromFood(
        best,
        component,
        i,
        effectiveScore,
        toolUsed,
        queryUsed,
      );
      // If we're using the built-in table (no DB results), make the provenance explicit.
      if (searchResult.items.length === 0) {
        item.confidence = Math.min(item.confidence, 0.68);
        item.uncertaintyPct = Math.max(item.uncertaintyPct, 10);
        item.reasoning = `${item.reasoning} (Built-in SG reference table used because the food database returned no match.)`;
      }
      reasoningParts.push(
        `${component.raw} → ${best.name} (${formatSourceLabel(best.source, best.chainName)})${item.portionMultiplier !== 1 ? ` ×${item.portionMultiplier}` : ''}.`,
      );
    } else {
      item = buildUnknownItem(component, i);
      reasoningParts.push(item.reasoning);
    }

    // Prevent duplicate ids when the same food is described twice.
    const existingIds = new Set(items.map((existing) => existing.id));
    if (existingIds.has(item.id)) {
      item = { ...item, id: `${item.id}_${i + 1}` };
    }
    items.push(item);

    onEvent({
      type: 'token',
      text: `${item.name}: ${item.calories} kcal (${item.portionLabel})\n`,
    });

    const partial = makeLocalDraft({
      title: buildTitle(input, items),
      mealType,
      items: [...items],
      reasoning: [
        ...reasoningParts,
        items.length < components.length
          ? `Still matching remaining component(s)…`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    });
    onEvent({ type: 'partial_meal', draft: partial });
  }

  // Shown to the person under their meal, so plain words only.
  const matched = items.filter((item) => item.matchedFoodId).length;
  const reasoning = `Counted on your phone from the Singapore food database${chainInMeal ? ` and ${chainInMeal.name} figures` : ''}.${
    matched === items.length ? '' : ' Some foods weren’t found, so check those.'
  }`;

  const finalDraft = makeLocalDraft({
    title: buildTitle(input, items),
    mealType,
    items,
    reasoning,
  });

  onEvent({ type: 'final_meal', draft: finalDraft });
  return finalDraft;
}
