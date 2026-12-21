import type { SgFoodItem } from '../types';
import rawIndex from '../data/sgFoodIndex.json';

interface SgFoodIndexShape {
  version: number;
  stats: { totalItems: number; hpbCount: number; chainCount: number };
  items: SgFoodItem[];
}

const INDEX = rawIndex as unknown as SgFoodIndexShape;
const ALL_ITEMS: SgFoodItem[] = Array.isArray(INDEX.items) ? INDEX.items : [];

const CHAIN_ALIASES: Record<string, string[]> = {
  mcdonalds: ['mcd', 'mac', 'macdonalds', 'macdonald', 'mcdsg', 'maccas', "mcdonald's"],
  kfc: ['kfc', 'kentucky fried chicken'],
  subway: ['subway', 'subway sg'],
  'ya kun kaya toast': ['ya kun', 'yakun', 'yakun kaya toast', 'ya kun toast'],
  'toast box': ['toast box', 'toastbox'],
  stuffd: ["stuff'd", 'stuffd', 'stuffed', 'stuffd sg'],
  liho: ['liho', 'liho tea'],
  'gong cha': ['gong cha', 'gongcha'],
  starbucks: ['starbucks', 'starbucks sg', 'starbucks singapore'],
  'hawker kopitiam': ['hawker', 'kopitiam', 'coffee shop', 'coffeeshop', 'hawker centre', 'hawker center'],
};

const CHAIN_GROUP_TOKENS = new Map<string, string[]>();

const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bpeng\b/g, 'iced'],
  [/\bsiew\s+dai\b/g, 'siu dai'],
  [/\bsiu\s+dai\b/g, 'siu dai'],
  [/\bless\s+sweet\b/g, 'siu dai'],
  [/\bno\s+sugar\b/g, 'kosong'],
  [/\bwithout\s+sugar\b/g, 'kosong'],
  [/\bunsweetened\b/g, 'kosong'],
];

function normalizeText(input: string): string {
  let text = input.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  text = text.toLowerCase().replace(/&/g, ' and ');
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  return text
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

function initChainGroupTokens(): void {
  for (const [canonical, aliases] of Object.entries(CHAIN_ALIASES)) {
    const tokens = new Set<string>();
    const addText = (value: string) => {
      const norm = normalizeText(value);
      for (const token of tokenize(norm)) tokens.add(token);
      const compact = norm.replace(/\s+/g, '');
      if (compact) tokens.add(compact);
    };
    addText(canonical);
    for (const alias of aliases) addText(alias);
    CHAIN_GROUP_TOKENS.set(canonical, [...tokens]);
  }
}

function normalizeChainKey(chainName: string): string {
  const norm = normalizeText(chainName);
  if (!norm) return '';
  const compact = norm.replace(/\s+/g, '');
  for (const [canonical, aliases] of Object.entries(CHAIN_ALIASES)) {
    const canonicalNorm = normalizeText(canonical);
    const canonicalCompact = canonicalNorm.replace(/\s+/g, '');
    if (norm === canonicalNorm || compact === canonicalCompact) return canonicalNorm;
    for (const alias of aliases) {
      const aliasNorm = normalizeText(alias);
      const aliasCompact = aliasNorm.replace(/\s+/g, '');
      if (!aliasNorm) continue;
      if (
        norm === aliasNorm ||
        compact === aliasCompact ||
        (norm.length >= 3 && (norm.includes(aliasNorm) || aliasNorm.includes(norm))) ||
        (compact.length >= 3 && (compact.includes(aliasCompact) || aliasCompact.includes(compact)))
      ) {
        return canonicalNorm;
      }
    }
  }
  return norm;
}

initChainGroupTokens();

interface EntryToken {
  token: string;
  inName: boolean;
  inAlias: boolean;
  inMeta: boolean;
}

interface SearchEntry {
  item: SgFoodItem;
  index: number;
  normName: string;
  nameTokens: string[];
  nameTokenSet: Set<string>;
  aliasNormSet: Set<string>;
  aliasNorms: string[];
  chainKey: string;
  tokens: EntryToken[];
}

function buildEntry(item: SgFoodItem, index: number): SearchEntry {
  const normName = normalizeText(item.name);
  const nameTokens = tokenize(normName);
  const tokenMap = new Map<string, EntryToken>();

  const addToken = (token: string, field: 'inName' | 'inAlias' | 'inMeta') => {
    if (!token) return;
    const existing = tokenMap.get(token);
    if (existing) {
      existing[field] = true;
      return;
    }
    tokenMap.set(token, {
      token,
      inName: field === 'inName',
      inAlias: field === 'inAlias',
      inMeta: field === 'inMeta',
    });
  };

  for (const token of nameTokens) addToken(token, 'inName');

  const aliasNormSet = new Set<string>();
  const aliasNorms: string[] = [];
  for (const alias of item.aliases || []) {
    const normAlias = normalizeText(alias);
    if (!normAlias) continue;
    if (!aliasNormSet.has(normAlias)) {
      aliasNormSet.add(normAlias);
      aliasNorms.push(normAlias);
    }
    for (const token of tokenize(normAlias)) addToken(token, 'inAlias');
  }

  const chainKey = item.chainName ? normalizeChainKey(item.chainName) : '';
  if (item.chainName) {
    for (const token of tokenize(normalizeText(item.chainName))) addToken(token, 'inMeta');
  }
  const chainExtraTokens = chainKey ? CHAIN_GROUP_TOKENS.get(chainKey) : undefined;
  if (chainExtraTokens) {
    for (const token of chainExtraTokens) addToken(token, 'inMeta');
  }
  for (const token of tokenize(normalizeText(item.category || ''))) addToken(token, 'inMeta');

  return {
    item,
    index,
    normName,
    nameTokens,
    nameTokenSet: new Set(nameTokens),
    aliasNormSet,
    aliasNorms,
    chainKey,
    tokens: [...tokenMap.values()],
  };
}

const ENTRIES: SearchEntry[] = ALL_ITEMS.map((item, index) => buildEntry(item, index));
const ID_MAP = new Map<string, SgFoodItem>(ALL_ITEMS.map((item) => [item.id, item]));

// Fuzzy vocabulary (names, aliases, categories, chain tokens).
const VOCABULARY_SET = new Set<string>();
for (const entry of ENTRIES) {
  for (const token of entry.tokens) VOCABULARY_SET.add(token.token);
}
const VOCABULARY = [...VOCABULARY_SET];
const FUZZY_CACHE = new Map<string, Map<string, number>>();

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const deletion = prev[j] + 1;
      const insertion = curr[j - 1] + 1;
      const substitution = prev[j - 1] + cost;
      curr[j] = deletion < insertion ? (deletion < substitution ? deletion : substitution) : insertion < substitution ? insertion : substitution;
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[n];
}

function getFuzzyMatches(token: string): Map<string, number> {
  const cached = FUZZY_CACHE.get(token);
  if (cached) return cached;
  const result = new Map<string, number>();
  const maxDistance = token.length >= 7 ? 2 : 1;
  for (const candidate of VOCABULARY) {
    if (candidate === token) continue;
    if (Math.abs(candidate.length - token.length) > maxDistance) continue;
    const distance = editDistance(token, candidate);
    if (distance <= maxDistance) {
      result.set(candidate, distance === 1 ? 0.72 : 0.55);
    }
  }
  FUZZY_CACHE.set(token, result);
  return result;
}

function queryTokenMatchesNameToken(queryToken: string, nameToken: string, fuzzy: Map<string, number> | undefined): boolean {
  if (queryToken === nameToken) return true;
  if (
    queryToken.length >= 4 &&
    nameToken.length >= 3 &&
    (nameToken.startsWith(queryToken) || (nameToken.length >= 4 && queryToken.startsWith(nameToken)))
  ) {
    return true;
  }
  return fuzzy !== undefined && fuzzy.has(nameToken);
}

function scoreEntry(entry: SearchEntry, normQuery: string, queryTokens: string[]): number {
  if (normQuery === entry.normName) return 1000;
  if (entry.aliasNormSet.has(normQuery)) return 900;

  let baseScore = 0;
  if (normQuery.length >= 3 && entry.normName.startsWith(normQuery)) {
    baseScore = 760;
  } else if (entry.normName.length >= 3 && normQuery.startsWith(`${entry.normName} `)) {
    baseScore = 700;
  }

  let matchedWeight = 0;
  let matchedTokens = 0;
  let exactNameMatches = 0;

  for (const queryToken of queryTokens) {
    let best = 0;

    for (const token of entry.tokens) {
      if (token.token === queryToken) {
        const weight = token.inName ? 1.25 : token.inAlias ? 1.0 : 0.45;
        if (weight > best) best = weight;
        if (best === 1.25) break;
      } else if (
        queryToken.length >= 4 &&
        token.token.length >= 3 &&
        (token.token.startsWith(queryToken) || (token.token.length >= 4 && queryToken.startsWith(token.token)))
      ) {
        const weight = token.inName ? 0.8 : token.inAlias ? 0.75 : 0.35;
        if (weight > best) best = weight;
      }
    }

    if (best === 0 && queryToken.length >= 4) {
      const fuzzy = getFuzzyMatches(queryToken);
      if (fuzzy.size > 0) {
        for (const token of entry.tokens) {
          const fuzzyWeight = fuzzy.get(token.token);
          if (fuzzyWeight === undefined) continue;
          const weight = token.inName
            ? Math.min(1, fuzzyWeight + 0.12)
            : token.inAlias
              ? fuzzyWeight
              : Math.min(0.35, fuzzyWeight);
          if (weight > best) best = weight;
        }
      }
    }

    if (best > 0) {
      matchedWeight += best;
      matchedTokens++;
      if (best >= 1.25) exactNameMatches++;
    }
  }

  if (matchedTokens === 0) return baseScore;

  const coverage = matchedWeight / queryTokens.length;
  if (baseScore === 0) {
    if (queryTokens.length > 1 && coverage < 0.55) return 0;
    if (queryTokens.length === 1 && matchedWeight < 0.45) return 0;
  }

  let tokenScore = 430 * Math.min(coverage, 1.08) + exactNameMatches * 18;
  if (exactNameMatches === queryTokens.length) tokenScore += 30;
  if (normQuery.length >= 3) {
    if (entry.normName.includes(normQuery)) {
      tokenScore += 120;
    } else if (entry.aliasNorms.some((alias) => alias.includes(normQuery))) {
      tokenScore += 80;
    }
  }
  // Prefer focused dish names over long compound dishes when token counts tie.
  const extraNameTokens = Math.max(0, entry.nameTokenSet.size - queryTokens.length);
  if (extraNameTokens > 0) tokenScore -= Math.min(extraNameTokens * 4, 24);

  // Boost names where consecutive query tokens appear consecutively (incl. typos),
  // e.g. "chiken rice" -> "Steamed chicken rice" over "Chicken baked rice".
  if (queryTokens.length >= 2 && entry.nameTokens.length >= 2) {
    const fuzzyByToken = queryTokens.map((token) => (token.length >= 4 ? getFuzzyMatches(token) : undefined));
    let adjacentPairs = 0;
    for (let i = 0; i < queryTokens.length - 1; i++) {
      for (let j = 0; j < entry.nameTokens.length - 1; j++) {
        if (
          queryTokenMatchesNameToken(queryTokens[i], entry.nameTokens[j], fuzzyByToken[i]) &&
          queryTokenMatchesNameToken(queryTokens[i + 1], entry.nameTokens[j + 1], fuzzyByToken[i + 1])
        ) {
          adjacentPairs++;
          break;
        }
      }
    }
    tokenScore += adjacentPairs * 45;
  }

  return Math.max(baseScore, tokenScore);
}

function resolveScope(chainFilter?: string): SearchEntry[] {
  if (!chainFilter || !chainFilter.trim()) return ENTRIES;
  const chainKey = normalizeChainKey(chainFilter);
  if (!chainKey) return [];
  return ENTRIES.filter((entry) => entry.chainKey === chainKey);
}

/**
 * Search the bundled SG food database (HPB SG FoodID + published SG chains).
 * Handles token matching, aliases, Singlish modifiers (peng/siu dai/kosong),
 * and typo-tolerant fuzzy token matching.
 */
export function searchSgFoodDb(query: string, limit = 20, chainFilter?: string): SgFoodItem[] {
  if (typeof query !== 'string') return [];
  const normQuery = normalizeText(query);
  if (!normQuery) return [];
  const queryTokens = tokenize(normQuery);
  if (queryTokens.length === 0) return [];

  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 200) : 20;
  const scope = resolveScope(chainFilter);

  const scored: Array<{ entry: SearchEntry; score: number }> = [];
  for (const entry of scope) {
    const score = scoreEntry(entry, normQuery, queryTokens);
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.entry.index !== b.entry.index) return a.entry.index - b.entry.index;
    return a.entry.normName.length - b.entry.normName.length;
  });

  return scored.slice(0, safeLimit).map(({ entry }) => entry.item);
}

/**
 * Look up items on a specific chain's menu. Chain names are matched
 * flexibly ("mcd", "McDonald's", "mcdonalds", "yakun", "Toast Box"...).
 */
export function lookupChainMenu(chainName: string, itemQuery: string): SgFoodItem[] {
  if (typeof chainName !== 'string' || !chainName.trim()) return [];
  const query = typeof itemQuery === 'string' ? itemQuery.trim() : '';
  if (!query) {
    return resolveScope(chainName)
      .slice(0, 100)
      .map((entry) => entry.item);
  }
  return searchSgFoodDb(query, 25, chainName);
}

export function getFoodById(id: string): SgFoodItem | undefined {
  if (typeof id !== 'string') return undefined;
  return ID_MAP.get(id.trim());
}

export function getSgFoodStats(): { totalItems: number; hpbCount: number; chainCount: number } {
  let hpbCount = 0;
  let chainCount = 0;
  for (const item of ALL_ITEMS) {
    if (item.source === 'hpb_sg_foodid') hpbCount++;
    else if (item.source === 'sg_chain') chainCount++;
  }
  return { totalItems: ALL_ITEMS.length, hpbCount, chainCount };
}
