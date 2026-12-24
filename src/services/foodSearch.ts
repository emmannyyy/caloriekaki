import type { SgFoodItem } from '../types';
import rawIndex from '../data/sgFoodIndex.json';
import rawRegional from '../data/regionalDishes.json';
import { drinkBrandIn, isPackagedDrink, sameSugar, withPackagedDrink } from './packagedDrinks';

interface SgFoodIndexShape {
  version: number;
  stats: { totalItems: number; hpbCount: number; chainCount: number };
  items: SgFoodItem[];
}

const INDEX = rawIndex as unknown as SgFoodIndexShape;
const REGIONAL = rawRegional as unknown as { dishes: SgFoodItem[]; aliases: Record<string, string[]> };
/** Published foods (with extra local spellings), then recipe-calculated regional dishes. */
const ALL_ITEMS: SgFoodItem[] = [
  ...(Array.isArray(INDEX.items) ? INDEX.items : []).map((item) =>
    REGIONAL.aliases[item.name] ? { ...item, aliases: [...item.aliases, ...REGIONAL.aliases[item.name]] } : item,
  ),
  ...REGIONAL.dishes,
];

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

// Built lazily on first query (see ensureIndex) so importing this module is free.
const CHAIN_GROUP_TOKENS = new Map<string, string[]>();

const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bpeng\b/g, 'iced'],
  [/\bsiew\s+dai\b/g, 'siu dai'],
  [/\bsiu\s+dai\b/g, 'siu dai'],
  [/\bless\s+sweet\b/g, 'siu dai'],
  [/\bno\s+sugar\b/g, 'kosong'],
  [/\bwithout\s+sugar\b/g, 'kosong'],
  [/\bunsweetened\b/g, 'kosong'],
  [/\b7up\b/g, '7 up'],
  [/\b100plus\b/g, '100 plus'],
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
  if (CHAIN_GROUP_TOKENS.size > 0) return;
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
  /** Set only for branded packaged drinks. */
  drinkBrand: string | null;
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

  // A canned drink's brand is not a restaurant, so it stays off the chain menus.
  const chainKey = item.chainName && !isPackagedDrink(item) ? normalizeChainKey(item.chainName) : '';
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
    drinkBrand: isPackagedDrink(item) ? drinkBrandIn(item.name) : null,
    tokens: [...tokenMap.values()],
  };
}

/**
 * Lazily-built search index. Nothing here runs at import time: the first
 * query (or lookup) pays the one-off build cost, later queries reuse it.
 */
interface SearchIndex {
  /** INDEXED_ITEMS: one pre-tokenised entry per bundled food item. */
  entries: SearchEntry[];
  /** token -> sorted entry indices containing that exact token (name/alias/meta). */
  invertedIndex: Map<string, number[]>;
  /** first-3-chars -> vocabulary tokens starting with them (prefix lookups). */
  prefixIndex: Map<string, string[]>;
  /** Fuzzy vocabulary (names, aliases, categories, chain tokens). */
  vocabulary: string[];
}

let SEARCH_INDEX: SearchIndex | null = null;
let ID_MAP: Map<string, SgFoodItem> | null = null;

function ensureIndex(): SearchIndex {
  if (SEARCH_INDEX) return SEARCH_INDEX;
  initChainGroupTokens();
  const entries = ALL_ITEMS.map((item, index) => buildEntry(item, index));
  const invertedIndex = new Map<string, number[]>();
  for (const entry of entries) {
    for (const { token } of entry.tokens) {
      const posting = invertedIndex.get(token);
      if (posting) posting.push(entry.index);
      else invertedIndex.set(token, [entry.index]);
    }
  }
  const vocabulary = [...invertedIndex.keys()];
  const prefixIndex = new Map<string, string[]>();
  for (const token of vocabulary) {
    if (token.length < 3) continue;
    const prefix = token.slice(0, 3);
    const bucket = prefixIndex.get(prefix);
    if (bucket) bucket.push(token);
    else prefixIndex.set(prefix, [token]);
  }
  SEARCH_INDEX = { entries, invertedIndex, prefixIndex, vocabulary };
  return SEARCH_INDEX;
}

/** True once the lazy search index has been built (false right after import). */
export function isFoodSearchIndexBuilt(): boolean {
  return SEARCH_INDEX !== null;
}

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
  for (const candidate of ensureIndex().vocabulary) {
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
  const { entries } = ensureIndex();
  if (!chainFilter || !chainFilter.trim()) return entries;
  const chainKey = normalizeChainKey(chainFilter);
  if (!chainKey) return [];
  return entries.filter((entry) => entry.chainKey === chainKey);
}

/**
 * Candidate generation from the inverted token + 3-char prefix index.
 * For every query token we pull the postings of (a) the exact token,
 * (b) vocabulary tokens sharing the 3-char prefix that scoreEntry would treat
 * as a prefix match, and (c) its typo neighbours (edit distance, cached).
 * That mirrors every way scoreEntry can give a non-zero score, so the
 * candidate set is a complete superset of the entries a full scan would rank.
 */
function collectCandidates(queryTokens: string[], index: SearchIndex): Set<number> {
  const candidates = new Set<number>();
  const addPosting = (token: string) => {
    const posting = index.invertedIndex.get(token);
    if (posting) for (const entryIndex of posting) candidates.add(entryIndex);
  };
  for (const queryToken of queryTokens) {
    addPosting(queryToken);
    if (queryToken.length >= 3) {
      const bucket = index.prefixIndex.get(queryToken.slice(0, 3));
      if (bucket) {
        for (const token of bucket) {
          if (
            token.startsWith(queryToken) ||
            (queryToken.length >= 4 && token.length >= 4 && queryToken.startsWith(token))
          ) {
            addPosting(token);
          }
        }
      }
    }
    if (queryToken.length >= 4) {
      for (const token of getFuzzyMatches(queryToken).keys()) addPosting(token);
    }
  }
  return candidates;
}

function rankEntries(
  scope: Iterable<SearchEntry>,
  normQuery: string,
  queryTokens: string[],
  limit: number,
  chainKey: string | null,
  query: string,
): SgFoodItem[] {
  const scored: Array<{ entry: SearchEntry; score: number }> = [];
  const brand = drinkBrandIn(query);
  for (const entry of scope) {
    if (chainKey !== null && entry.chainKey !== chainKey) continue;
    if (brand && entry.drinkBrand && brand !== entry.drinkBrand) continue;
    let score = scoreEntry(entry, normQuery, queryTokens);
    // Without the brand, or with a different sugar level, a branded drink must not outrank a plain one.
    if (score > 0 && isPackagedDrink(entry.item) && !(brand && sameSugar(query, entry.item.name))) score *= 0.5;
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.entry.index !== b.entry.index) return a.entry.index - b.entry.index;
    return a.entry.normName.length - b.entry.normName.length;
  });

  return scored.slice(0, limit).map(({ entry }) => entry.item);
}

// Bounded LRU cache of query results (Map keeps insertion order).
const QUERY_CACHE_MAX = 128;
const QUERY_CACHE = new Map<string, SgFoodItem[]>();

/** Drop all cached query results (tests / benchmarks). */
export function clearFoodSearchCache(): void {
  QUERY_CACHE.clear();
}

function cacheGet(key: string): SgFoodItem[] | undefined {
  const hit = QUERY_CACHE.get(key);
  if (hit === undefined) return undefined;
  QUERY_CACHE.delete(key);
  QUERY_CACHE.set(key, hit);
  return hit;
}

function cacheSet(key: string, value: SgFoodItem[]): void {
  if (QUERY_CACHE.has(key)) QUERY_CACHE.delete(key);
  else if (QUERY_CACHE.size >= QUERY_CACHE_MAX) {
    const oldest = QUERY_CACHE.keys().next();
    if (!oldest.done) QUERY_CACHE.delete(oldest.value);
  }
  QUERY_CACHE.set(key, value);
}

function prepareQuery(query: unknown, limit: number): { normQuery: string; queryTokens: string[]; safeLimit: number } | null {
  if (typeof query !== 'string') return null;
  const fullQuery = normalizeText(query);
  if (!fullQuery) return null;
  // "500ml" is in no food's name, so it only drags the right match down.
  const normQuery = fullQuery.replace(/\b\d+( \d+)? ?(ml|l|litres?)\b/g, ' ').replace(/\s+/g, ' ').trim() || fullQuery;
  const queryTokens = tokenize(normQuery);
  if (queryTokens.length === 0) return null;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 200) : 20;
  return { normQuery, queryTokens, safeLimit };
}

/**
 * Search the bundled SG food database (HPB SG FoodID + published SG chains).
 * Handles token matching, aliases, Singlish modifiers (peng/siu dai/kosong),
 * and typo-tolerant fuzzy token matching.
 *
 * Only the entries reachable through the inverted token / prefix / typo index
 * are scored; results are cached in a 128-entry LRU.
 */
export function searchSgFoodDb(query: string, limit = 20, chainFilter?: string): SgFoodItem[] {
  const prepared = prepareQuery(query, limit);
  if (!prepared) return [];
  const { normQuery, queryTokens, safeLimit } = prepared;

  const cacheKey = `${normalizeText(query)}|${safeLimit}|${chainFilter ?? ''}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached.slice();

  const index = ensureIndex();
  let chainKey: string | null = null;
  if (chainFilter && chainFilter.trim()) {
    chainKey = normalizeChainKey(chainFilter);
    if (!chainKey) {
      cacheSet(cacheKey, []);
      return [];
    }
  }

  const candidates = collectCandidates(queryTokens, index);
  const scope: SearchEntry[] = [];
  for (const entryIndex of candidates) scope.push(index.entries[entryIndex]);
  let results = rankEntries(scope, normQuery, queryTokens, safeLimit, chainKey, query);

  // Safety net: the candidate set is already complete by construction, but if
  // it somehow yields nothing, fall back to the full fuzzy scan.
  if (results.length === 0 && candidates.size < index.entries.length) {
    results = rankEntries(index.entries, normQuery, queryTokens, safeLimit, chainKey, query);
  }
  if (chainKey === null) results = withPackagedDrink(query, results, safeLimit);

  cacheSet(cacheKey, results);
  return results.slice();
}

/**
 * Reference implementation: scores every item (no inverted index, no cache).
 * Used by tests/benchmarks to prove the indexed path returns identical results.
 */
export function searchSgFoodDbExhaustive(query: string, limit = 20, chainFilter?: string): SgFoodItem[] {
  const prepared = prepareQuery(query, limit);
  if (!prepared) return [];
  const { normQuery, queryTokens, safeLimit } = prepared;
  const results = rankEntries(resolveScope(chainFilter), normQuery, queryTokens, safeLimit, null, query);
  return chainFilter?.trim() ? results : withPackagedDrink(query, results, safeLimit);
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
  if (!ID_MAP) ID_MAP = new Map<string, SgFoodItem>(ALL_ITEMS.map((item) => [item.id, item]));
  return ID_MAP.get(id.trim());
}

export function getSgFoodStats(): { totalItems: number; hpbCount: number; chainCount: number; regionalCount: number } {
  let hpbCount = 0;
  let chainCount = 0;
  for (const item of ALL_ITEMS) {
    if (item.source === 'hpb_sg_foodid') hpbCount++;
    else if (item.source === 'sg_chain') chainCount++;
  }
  return { totalItems: ALL_ITEMS.length, hpbCount, chainCount, regionalCount: REGIONAL.dishes.length };
}
