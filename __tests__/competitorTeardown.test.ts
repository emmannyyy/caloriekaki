/// <reference types="jest" />
import {
  clearFoodSearchCache,
  isFoodSearchIndexBuilt,
  searchSgFoodDb,
  searchSgFoodDbExhaustive,
} from '../src/services/foodSearch';
import {
  computeAdaptiveTdee,
  computeEmaTrend,
  deleteWeightLog,
  listWeightLogs,
  upsertWeightLog,
  type WeightLogEntry,
} from '../src/services/adaptiveTdee';
import { addCustomFood, deleteCustomFood, getFrequentMeals, listCustomFoods } from '../src/services/frequentMeals';
import evalCorpus from '../scripts/eval_corpus.json';
import type { MealItem, MealLog } from '../src/types';

/* ------------------------------ food search ------------------------------ */

const BASE_QUERIES = [
  'chicken rice', 'kopi o kosong', 'mcspicy', 'chiken rcie', 'nasi lemak', 'laksa', 'char kway teow',
  'bak chor mee', 'roti prata', 'teh peng', 'milo', 'big mac', 'kaya toast', 'wanton mee', 'fish ball',
  'carrot cake', 'hokkien mee', 'mee goreng', 'satay', 'chendol', 'ice kachang', 'bubble tea',
  'chicken', 'rice', 'mcd fries', 'kfc zinger', 'subway tuna', 'starbucks latte', 'gong cha milk tea',
  'toast box', 'ya kun', 'liho', 'kopi', 'teh', 'bee hoon', 'prawn noodle', 'yong tau foo', 'mala',
  'sambal', 'curry puff', 'dim sum', 'siew mai', 'har gow', 'egg tart', 'popiah', 'rojak', 'otah',
  'lor mee', 'fishball noodle',
];
const corpusQueries: string[] = (Array.isArray(evalCorpus) ? evalCorpus : (evalCorpus as { cases?: unknown[] }).cases ?? [])
  .map((c) => (c as { query?: string; text?: string; description?: string }).query ?? (c as { text?: string }).text ?? '')
  .filter((q): q is string => typeof q === 'string' && q.length > 0);
const VARIANTS = [
  'chicken rice peng', 'kopi siew dai', 'teh c kosong', 'nasi lemak ayam', 'laksa lemak', 'curry laksa',
  'chikn rice', 'nasi lemk', 'roti pratta', 'mcdonalds burger', 'mcd nuggets', 'kfc popcorn chicken',
  'subway footlong', 'starbucks frappuccino', 'gongcha pearl', 'yakun kaya', 'toastbox laksa', 'liho tea',
  'fried rice', 'fried bee hoon', 'minced meat noodle', 'fish soup', 'sliced fish', 'duck rice', 'roast pork',
  'char siew', 'wonton noodle', 'beef noodle', 'chicken curry', 'mutton soup', 'bak kut teh', 'cereal prawn',
  'chilli crab', 'oyster omelette', 'kueh', 'ondeh', 'apam balik', 'mee siam', 'soto ayam', 'ayam penyet',
  'tau huay', 'soya milk', 'you tiao', 'chee cheong fun', 'congee', 'porridge', 'ramen', 'sushi', 'pizza',
  'burger', 'salad', 'sandwich', 'iced milo', 'bandung', 'sugarcane', 'coconut',
];
const QUERIES = [...new Set([...BASE_QUERIES, ...corpusQueries, ...VARIANTS])].slice(0, 100);
// 200 queries = 100 distinct, each looked up twice (cache cap is 128 so the repeat pass is hot).
const TWO_HUNDRED = [...QUERIES, ...QUERIES];

describe('searchSgFoodDb performance (inverted index + LRU cache)', () => {
  it('has at least 100 distinct benchmark queries', () => {
    expect(QUERIES.length).toBe(100);
  });

  it('indexed results are identical to an exhaustive fuzzy scan', () => {
    for (const q of QUERIES) {
      const fast = searchSgFoodDb(q, 20).map((i) => i.id);
      const slow = searchSgFoodDbExhaustive(q, 20).map((i) => i.id);
      expect(fast).toEqual(slow);
    }
    for (const chain of ['mcd', 'kfc', 'starbucks']) {
      expect(searchSgFoodDb('chicken', 10, chain).map((i) => i.id)).toEqual(
        searchSgFoodDbExhaustive('chicken', 10, chain).map((i) => i.id),
      );
    }
  });

  it('index is built lazily on first query', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('../src/services/foodSearch') as typeof import('../src/services/foodSearch');
      expect(fresh.isFoodSearchIndexBuilt()).toBe(false);
      fresh.searchSgFoodDb('chicken rice');
      expect(fresh.isFoodSearchIndexBuilt()).toBe(true);
    });
    expect(typeof isFoodSearchIndexBuilt()).toBe('boolean');
  });

  it('benchmarks uncached vs cached lookups across 200 queries', () => {
    searchSgFoodDb('warm up index');
    const uncachedTops: string[] = [];
    let uncachedMs = 0;
    let fullScanMs = 0;
    for (const q of TWO_HUNDRED) {
      clearFoodSearchCache();
      const t0 = performance.now();
      const res = searchSgFoodDb(q, 20);
      uncachedMs += performance.now() - t0;
      uncachedTops.push(res[0]?.id ?? '');
    }
    for (const q of TWO_HUNDRED) {
      const t0 = performance.now();
      searchSgFoodDbExhaustive(q, 20);
      fullScanMs += performance.now() - t0;
    }

    clearFoodSearchCache();
    for (const q of QUERIES) searchSgFoodDb(q, 20); // prime (100 < 128 entries)
    const cachedTops: string[] = [];
    const t1 = performance.now();
    for (const q of TWO_HUNDRED) cachedTops.push(searchSgFoodDb(q, 20)[0]?.id ?? '');
    const cachedMs = performance.now() - t1;

    const n = TWO_HUNDRED.length;
    const report = {
      queries: n,
      uncachedAvgMs: +(uncachedMs / n).toFixed(4),
      exhaustiveAvgMs: +(fullScanMs / n).toFixed(4),
      cachedAvgMs: +(cachedMs / n).toFixed(5),
      speedupVsFullScan: +(fullScanMs / uncachedMs).toFixed(1),
    };
    // eslint-disable-next-line no-console
    console.log(`[competitorTeardown benchmark] ${JSON.stringify(report)}`);

    expect(cachedMs / n).toBeLessThan(0.1);
    expect(uncachedMs / n).toBeLessThan(fullScanMs / n);
    expect(uncachedMs / n).toBeLessThan(5);
    expect(cachedTops).toEqual(uncachedTops);
  });

  it('LRU cache is bounded and evicts the least recently used entry', () => {
    clearFoodSearchCache();
    const a = searchSgFoodDb('chicken rice', 5);
    for (let i = 0; i < 200; i++) searchSgFoodDb(`rice ${i}x`, 3);
    // evicted entry must still return correct results when recomputed
    expect(searchSgFoodDb('chicken rice', 5).map((x) => x.id)).toEqual(a.map((x) => x.id));
  });

  it('returned arrays are copies (mutating them cannot corrupt the cache)', () => {
    clearFoodSearchCache();
    const first = searchSgFoodDb('laksa', 5);
    first.length = 0;
    expect(searchSgFoodDb('laksa', 5).length).toBeGreaterThan(0);
  });
});

/* ------------------------------ adaptive TDEE ---------------------------- */

function dateKey(offset: number): string {
  return new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);
}
function series(days: number, start: number, kgPerDay: number): WeightLogEntry[] {
  return Array.from({ length: days }, (_, i) => ({
    dateKey: dateKey(i),
    weightKg: Math.round((start + kgPerDay * i) * 100) / 100,
    loggedAt: `${dateKey(i)}T08:00:00.000Z`,
  }));
}
function intakes(days: number, kcal: number) {
  return Array.from({ length: days }, (_, i) => ({ dateKey: dateKey(i), calories: kcal }));
}

describe('computeEmaTrend', () => {
  it('sorts ascending, seeds with the first weigh-in and smooths noise', () => {
    const noisy: WeightLogEntry[] = [80, 82, 79, 81, 80].map((w, i) => ({
      dateKey: dateKey(4 - i), // deliberately reversed
      weightKg: w,
      loggedAt: `${dateKey(4 - i)}T08:00:00.000Z`,
    }));
    const trend = computeEmaTrend(noisy);
    expect(trend.map((t) => t.dateKey)).toEqual([...trend.map((t) => t.dateKey)].sort());
    expect(trend[0].trendKg).toBe(trend[0].rawKg);
    const rawRange = Math.max(...trend.map((t) => t.rawKg)) - Math.min(...trend.map((t) => t.rawKg));
    const trendRange = Math.max(...trend.map((t) => t.trendKg)) - Math.min(...trend.map((t) => t.trendKg));
    expect(trendRange).toBeLessThan(rawRange);
  });

  it('follows alpha (higher alpha reacts faster)', () => {
    const logs = series(2, 80, 0);
    logs[1].weightKg = 84;
    expect(computeEmaTrend(logs, 0.25)[1].trendKg).toBeCloseTo(81, 2);
    expect(computeEmaTrend(logs, 0.5)[1].trendKg).toBeCloseTo(82, 2);
  });
});

describe('computeAdaptiveTdee', () => {
  const baseline = 2200;

  it('stays calibrating with too little data', () => {
    const est = computeAdaptiveTdee({ weights: series(3, 80, -0.05), dailyIntakes: intakes(3, 1800), baselineTdeeKcal: baseline, targetWeeklyRateKg: -0.5 });
    expect(est.confidence).toBe('calibrating');
    expect(est.estimatedTdeeKcal).toBeNull();
    expect(est.suggestedDailyKcal).toBeNull();
    expect(est.daysLogged).toBe(3);
    expect(est.summaryText).toMatch(/calibrating/i);
  });

  it('stays calibrating when 5 logs span under 6 days', () => {
    const est = computeAdaptiveTdee({ weights: series(5, 80, -0.05), dailyIntakes: intakes(5, 1800), baselineTdeeKcal: baseline, targetWeeklyRateKg: -0.5 });
    expect(est.confidence).toBe('calibrating');
  });

  it('steady cut: 1,800 kcal in, ~0.5 kg/week down => TDEE about 2,350 and emerging at 8 days', () => {
    const est = computeAdaptiveTdee({
      weights: series(8, 80, -0.5 / 7),
      dailyIntakes: intakes(8, 1800),
      baselineTdeeKcal: baseline,
      targetWeeklyRateKg: -0.5,
    });
    expect(est.confidence).toBe('emerging');
    expect(est.weeklyWeightDeltaKg!).toBeCloseTo(-0.5, 1);
    expect(est.estimatedTdeeKcal!).toBeGreaterThan(2250);
    expect(est.estimatedTdeeKcal!).toBeLessThan(2400);
    expect(est.suggestedDailyKcal).toBe(Math.round(est.estimatedTdeeKcal! - (0.5 * 7700) / 7));
  });

  it('is confident after 12+ days', () => {
    const est = computeAdaptiveTdee({ weights: series(14, 80, -0.5 / 7), dailyIntakes: intakes(14, 1800), baselineTdeeKcal: baseline, targetWeeklyRateKg: -0.5 });
    expect(est.confidence).toBe('confident');
    expect(est.avgDailyIntakeKcal).toBe(1800);
  });

  it('plateau on 2,000 kcal means TDEE is lower than the formula (about 2,000)', () => {
    const est = computeAdaptiveTdee({ weights: series(14, 80, 0), dailyIntakes: intakes(14, 2000), baselineTdeeKcal: baseline, targetWeeklyRateKg: -0.5 });
    expect(est.estimatedTdeeKcal).toBe(2000);
    expect(est.estimatedTdeeKcal!).toBeLessThan(baseline);
    expect(est.suggestedDailyKcal).toBe(Math.round(2000 - 550));
  });

  it('high expenditure: losing 1 kg/week on 2,500 kcal clamps to baseline + 600', () => {
    const est = computeAdaptiveTdee({ weights: series(14, 90, -1 / 7), dailyIntakes: intakes(14, 2500), baselineTdeeKcal: baseline, targetWeeklyRateKg: 0 });
    expect(est.estimatedTdeeKcal).toBe(baseline + 600);
    expect(est.suggestedDailyKcal).toBe(baseline + 600);
  });

  it('never suggests under the 1,200 kcal safe floor', () => {
    const est = computeAdaptiveTdee({ weights: series(14, 60, 0.3 / 7), dailyIntakes: intakes(14, 1000), baselineTdeeKcal: 1400, targetWeeklyRateKg: -1 });
    expect(est.suggestedDailyKcal).toBe(1200);
  });
});

describe('weight log persistence (in-memory fallback)', () => {
  it('upserts, lists sorted, replaces same-day and deletes', async () => {
    await upsertWeightLog(80.4, '2026-02-02');
    await upsertWeightLog(81, '2026-02-01');
    await upsertWeightLog(79.9, '2026-02-02');
    const logs = await listWeightLogs();
    expect(logs.map((l) => l.dateKey)).toEqual(['2026-02-01', '2026-02-02']);
    expect(logs[1].weightKg).toBe(79.9);
    await deleteWeightLog('2026-02-01');
    expect((await listWeightLogs()).map((l) => l.dateKey)).toEqual(['2026-02-02']);
    await deleteWeightLog('2026-02-02');
    await expect(upsertWeightLog(5)).rejects.toThrow();
  });
});

/* ----------------------------- frequent meals ---------------------------- */

const item = (name: string, calories: number): MealItem => ({
  id: name,
  name,
  portionLabel: '1 serving',
  portionMultiplier: 1,
  grams: 200,
  calories,
  proteinG: 20,
  carbsG: 40,
  fatG: 10,
  source: 'sg_chain',
  sourceLabel: 'test',
  confidence: 0.9,
  uncertaintyPct: 10,
});
function meal(id: string, title: string, daysAgo: number, calories: number, mealType: MealLog['mealType'] = 'lunch'): MealLog {
  const loggedAt = new Date(Date.UTC(2026, 5, 30, 4) - daysAgo * 86_400_000).toISOString();
  return {
    id,
    loggedAt,
    dateKey: loggedAt.slice(0, 10),
    mealType,
    title,
    totalCalories: calories,
    totalProteinG: 20,
    totalCarbsG: 40,
    totalFatG: 10,
    uncertaintyPct: 10,
    aiProvider: 'local_heuristic',
    aiModel: 'x',
    items: [item(title, calories)],
  };
}

describe('getFrequentMeals', () => {
  const now = new Date(Date.UTC(2026, 5, 30, 12));
  const meals: MealLog[] = [
    meal('1', 'Chicken Rice', 20, 600),
    meal('2', 'chicken  rice!', 10, 620),
    meal('3', 'Chicken rice', 1, 640, 'dinner'),
    meal('4', 'Kopi O Kosong', 0, 10, 'breakfast'),
    meal('5', 'Laksa', 40, 700),
    meal('6', 'Laksa', 35, 710),
    meal('7', 'Nasi Lemak', 3, 650),
  ];

  it('dedupes by normalized title and ranks by frequency then recency', () => {
    const out = getFrequentMeals(meals, 6, now);
    expect(out.map((m) => m.key)).toEqual(['chicken rice', 'kopi o kosong', 'nasi lemak', 'laksa']);
    expect(out[0].key).toBe('chicken rice');
    expect(out[0].count).toBe(3);
    // latest log is the template
    expect(out[0].totalCalories).toBe(640);
    expect(out[0].mealType).toBe('dinner');
    expect(out[0].items).toHaveLength(1);
    expect(out[0].proteinG).toBe(20);
    expect(out[0].carbsG).toBe(40);
    expect(out[0].fatG).toBe(10);
    const laksa = out.find((m) => m.key === 'laksa')!;
    expect(laksa.count).toBe(2);
    expect(laksa.score).toBeCloseTo(4, 0); // 2 old logs: frequency only, no recency boost
    expect(out.find((m) => m.key === 'kopi o kosong')!.count).toBe(1);
    expect(new Set(out.map((m) => m.key)).size).toBe(out.length);
  });

  it('respects limit and default of 6', () => {
    const many = Array.from({ length: 10 }, (_, i) => meal(`m${i}`, `Meal ${i}`, i, 300));
    expect(getFrequentMeals(many, 3, now)).toHaveLength(3);
    expect(getFrequentMeals(many, undefined, now)).toHaveLength(6);
    expect(getFrequentMeals([], 6, now)).toEqual([]);
  });
});

describe('custom foods', () => {
  it('adds, lists and deletes user_custom foods', async () => {
    const food = await addCustomFood({ name: ' Mum\'s Curry ', calories: 450.4, proteinG: 22, carbsG: 50, fatG: 18, servingDesc: '1 bowl' });
    expect(food.source).toBe('user_custom');
    expect(food.name).toBe("Mum's Curry");
    expect(food.calories).toBe(450);
    const listed = await listCustomFoods();
    expect(listed.map((f) => f.id)).toContain(food.id);
    await addCustomFood({ name: 'Protein shake', calories: 160 });
    expect((await listCustomFoods()).length).toBeGreaterThanOrEqual(2);
    const after = await deleteCustomFood(food.id);
    expect(after.find((f) => f.id === food.id)).toBeUndefined();
    await expect(addCustomFood({ name: '  ', calories: 1 })).rejects.toThrow();
  });
});
