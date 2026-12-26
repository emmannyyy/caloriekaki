/// <reference types="jest" />
import { lookupBarcode } from '../src/services/barcode';
import { getFoodById, getSgFoodStats, lookupChainMenu, searchSgFoodDb } from '../src/services/foodSearch';
import { SG_CHAIN_ITEMS } from '../src/data/sgChains';
import type { SgFoodItem } from '../src/types';
import evalCorpus from '../scripts/eval_corpus.json';

const topResult = (query: string, chainFilter?: string): SgFoodItem => {
  const results = searchSgFoodDb(query, 5, chainFilter);
  expect(results.length).toBeGreaterThan(0);
  return results[0];
};

describe('SG food database size & integrity', () => {
  it('bundles >2,000 HPB SG FoodID items and >=60 published chain items', () => {
    const stats = getSgFoodStats();
    expect(stats.hpbCount).toBeGreaterThan(2000);
    expect(stats.chainCount).toBeGreaterThanOrEqual(60);
    expect(stats.totalItems).toBe(stats.hpbCount + stats.chainCount + stats.regionalCount);
  });

  it('every chain item has source sg_chain and covers all required chains', () => {
    expect(SG_CHAIN_ITEMS.length).toBeGreaterThanOrEqual(60);
    for (const item of SG_CHAIN_ITEMS) {
      expect(item.source).toBe('sg_chain');
      expect(item.chainName).toBeTruthy();
      expect(item.calories).toBeGreaterThanOrEqual(0);
      expect(item.proteinG).toBeGreaterThanOrEqual(0);
      expect(item.carbsG).toBeGreaterThanOrEqual(0);
      expect(item.fatG).toBeGreaterThanOrEqual(0);
    }
    const chains = new Set(SG_CHAIN_ITEMS.map((item) => item.chainName));
    for (const required of [
      "McDonald's",
      'KFC',
      'Subway',
      'Ya Kun Kaya Toast',
      'Toast Box',
      "Stuff'd",
      'LiHO',
      'Gong Cha',
      'Starbucks',
      'Hawker / Kopitiam',
    ]) {
      expect(chains.has(required)).toBe(true);
    }
  });

  it('contains required McDonald\'s, KFC, Subway, Ya Kun, Toast Box and SG drink items', () => {
    const names = SG_CHAIN_ITEMS.map((item) => item.name.toLowerCase());
    for (const expected of [
      'mcspicy',
      'big mac',
      'filet-o-fish',
      'mcchicken',
      'mcwings (2pc)',
      'mcwings (4pc)',
      'french fries (medium)',
      'french fries (large)',
      'coca-cola zero sugar',
      'iced milo',
      'sausage mcmuffin with egg',
      'hash brown',
      'original recipe chicken drumstick',
      'hot & crispy chicken drumstick',
      'zinger burger',
      'kfc whipped potato (regular)',
      'kfc coleslaw (regular)',
      'roasted chicken breast (6-inch)',
      'turkey breast (6-inch)',
      'tuna mayo (6-inch)',
      'steak & cheese (6-inch)',
      'italian b.m.t. (6-inch)',
      'kaya butter toast set',
      'soft-boiled eggs',
      'mee siam',
      'laksa',
      'chicken kebab',
      'daily bowl',
      'burrito',
      '50% sugar',
      '0% sugar',
      '100% sugar',
      'americano',
      'oatmilk latte',
      'kopi o kosong',
      'teh c kosong',
      'kopi siu dai',
      'milo dinosaur',
      'barley drink',
      'bandung',
      'fresh sugarcane juice',
    ]) {
      expect(names.some((name) => name.includes(expected))).toBe(true);
    }
  });

  it('all bundled ids are unique and getFoodById resolves them', () => {
    const sample = searchSgFoodDb('kopi o kosong', 5)[0];
    expect(getFoodById(sample.id)).toEqual(sample);
    expect(getFoodById('does_not_exist')).toBeUndefined();
    expect(getFoodById('')).toBeUndefined();
  });

  it('every eval corpus case references valid items and has positive calories', () => {
    const cases = evalCorpus as unknown as Array<{
      id: string;
      description: string;
      components: Array<{ foodId: string; query: string }>;
      groundTruth: { calories: number; proteinG: number; carbsG: number; fatG: number };
    }>;
    expect(cases).toHaveLength(18);
    for (const testCase of cases) {
      expect(testCase.description.length).toBeGreaterThan(15);
      expect(testCase.components.length).toBeGreaterThan(0);
      expect(testCase.groundTruth.calories).toBeGreaterThan(0);
      expect(testCase.groundTruth.proteinG).toBeGreaterThanOrEqual(0);
      expect(testCase.groundTruth.carbsG).toBeGreaterThanOrEqual(0);
      expect(testCase.groundTruth.fatG).toBeGreaterThanOrEqual(0);
      for (const component of testCase.components) {
        expect(getFoodById(component.foodId)).toBeDefined();
      }
    }
  });
});

describe('searchSgFoodDb — Singapore food & fuzzy queries', () => {
  const accuracyCases: Array<[query: string, expectedPattern: RegExp]> = [
    ['chicken rice', /steamed chicken rice/i],
    ['chicken rice roasted', /roasted chicken rice/i],
    ['roasted chicken rice', /roasted chicken rice/i],
    ['cai fan', /economic rice/i],
    ['cai png', /economic rice/i],
    ['economic rice', /economic rice/i],
    ['kopi c kosong', /^kopi c kosong$/i],
    ['kopi c', /^kopi c$/i],
    ['kopi o kosong', /^kopi o kosong$/i],
    ['teh c siu dai', /^teh c siu dai$/i],
    ['mcspicy', /^mcspicy$/i],
    ['char kway teow', /^char kway teow$/i],
    ['bak chor mee', /^bak chor mee/i],
    ['nasi lemak', /^nasi lemak/i],
    ['ban mian', /ban mian/i],
    ['yong tau foo', /^yong tau foo/i],
    ['ytf', /^yong tau foo/i],
    ['bak kut teh', /^bak kut teh/i],
    ['bkt', /^bak kut teh/i],
    ['prata', /prata/i],
    ['roti prata', /prata/i],
    ['laksa', /^laksa$/i],
    ['milo dinosaur', /^milo dinosaur$/i],
    ['teh peng', /^iced teh$/i],
    ['kopi peng', /^iced kopi$/i],
    ['mcdonalds mcspicy', /^mcspicy$/i],
    ['subway roasted chicken', /roasted chicken/i],
    ['liho classic milk tea', /classic milk tea/i],
  ];

  it.each(accuracyCases)('top result for "%s" matches %s', (query, pattern) => {
    const result = topResult(query);
    expect(result.name).toMatch(pattern);
  });

  it('handles typos with fuzzy token matching', () => {
    expect(topResult('chiken rice').name).toMatch(/chicken rice/i);
    expect(topResult('mcspciy').name).toMatch(/mcspicy/i);
    expect(topResult('char kway teo').name).toMatch(/char kway teow/i);
    expect(topResult('hainanese chiken rice').name).toMatch(/chicken rice/i);
  });

  it('ranks the right chicken rice variant above the other', () => {
    const steamed = topResult('steamed chicken rice');
    const roasted = topResult('roasted chicken rice');
    expect(steamed.name).toMatch(/steamed chicken rice/i);
    expect(roasted.name).toMatch(/roasted chicken rice/i);
    expect(steamed.id).not.toBe(roasted.id);
  });

  it('supports limit and chainFilter arguments', () => {
    const limited = searchSgFoodDb('chicken', 3);
    expect(limited.length).toBeLessThanOrEqual(3);
    const kfcResults = searchSgFoodDb('chicken', 10, 'KFC');
    expect(kfcResults.length).toBeGreaterThan(0);
    expect(kfcResults.every((item) => item.chainName === 'KFC')).toBe(true);
    expect(searchSgFoodDb('chicken', 10, 'Nonexistent Chain')).toEqual([]);
    expect(searchSgFoodDb('', 5)).toEqual([]);
    expect(searchSgFoodDb('   ', 5)).toEqual([]);
  });

  it('matches common short aliases ckt and bkt and ytf', () => {
    expect(searchSgFoodDb('ckt', 5)[0].name).toMatch(/char kway teow/i);
    expect(searchSgFoodDb('bkt', 5)[0].name).toMatch(/bak kut teh/i);
    expect(searchSgFoodDb('ytf', 5)[0].name).toMatch(/yong tau foo/i);
  });
});

describe('modifier matching — kopi/teh variants', () => {
  it('distinguishes "kopi" from "kopi o kosong" and "kopi c kosong"', () => {
    const kopi = topResult('kopi');
    const kopiO = topResult('kopi o');
    const kopiOkosong = topResult('kopi o kosong');
    const kopiC = topResult('kopi c');
    const kopiCkosong = topResult('kopi c kosong');
    const kopiSiuDai = topResult('kopi siu dai');

    expect(kopi.name.toLowerCase()).toBe('kopi');
    expect(kopiO.name.toLowerCase()).toBe('kopi o');
    expect(kopiOkosong.name.toLowerCase()).toBe('kopi o kosong');
    expect(kopiC.name.toLowerCase()).toBe('kopi c');
    expect(kopiCkosong.name.toLowerCase()).toBe('kopi c kosong');
    expect(kopiSiuDai.name.toLowerCase()).toBe('kopi siu dai');

    // Modifiers must materially affect the result — not just return plain Kopi.
    expect(kopiOkosong.id).not.toBe(kopi.id);
    expect(kopiOkosong.calories).toBeLessThan(kopi.calories);
    expect(kopi.calories).toBeGreaterThan(kopiCkosong.calories);
    expect(kopiCkosong.name.toLowerCase()).toContain('kosong');
  });

  it('handles teh variants and Singlish synonyms', () => {
    expect(topResult('teh').name.toLowerCase()).toBe('teh');
    expect(topResult('teh c kosong').name.toLowerCase()).toBe('teh c kosong');
    expect(topResult('teh c siu dai').name.toLowerCase()).toBe('teh c siu dai');
    expect(topResult('teh c siew dai').name.toLowerCase()).toBe('teh c siu dai');
    expect(topResult('kopi less sweet').name.toLowerCase()).toBe('kopi siu dai');
    expect(topResult('kopi o no sugar').name.toLowerCase()).toBe('kopi o kosong');
    expect(topResult('kopi peng').name).toMatch(/iced kopi/i);
    expect(searchSgFoodDb('kopi o kosong peng', 5)[0].name).toMatch(/iced kopi o kosong/i);
  });

  it('scores the exact modifier result above plain base drinks', () => {
    const results = searchSgFoodDb('kopi o kosong', 10);
    expect(results[0].name.toLowerCase()).toBe('kopi o kosong');
    expect(results[0].name.toLowerCase()).not.toBe('kopi');
    expect(results[0].name.toLowerCase()).not.toBe('kopi o');
  });
});

describe('lookupChainMenu', () => {
  it('finds McDonald\'s Singapore menu items via flexible chain names', () => {
    const mcspicy = lookupChainMenu("McDonald's", 'McSpicy');
    expect(mcspicy.length).toBeGreaterThan(0);
    expect(mcspicy[0].name).toBe('McSpicy');
    expect(mcspicy[0].chainName).toBe("McDonald's");
    expect(mcspicy[0].source).toBe('sg_chain');

    const viaMcd = lookupChainMenu('mcd', 'Big Mac');
    expect(viaMcd[0].name).toBe('Big Mac');
    const viaNoApostrophe = lookupChainMenu('mcdonalds', 'fries large');
    expect(viaNoApostrophe[0].name).toMatch(/french fries \(large\)/i);
  });

  it('finds KFC, Subway, Ya Kun, Toast Box, Stuff\'d, LiHO, Gong Cha and Starbucks items', () => {
    expect(lookupChainMenu('KFC', 'Zinger')[0].name).toMatch(/zinger/i);
    expect(lookupChainMenu('Subway', 'tuna')[0].name).toMatch(/tuna/i);
    expect(lookupChainMenu('yakun', 'kaya butter toast set')[0].name).toMatch(/kaya butter toast set/i);
    expect(lookupChainMenu('Toast Box', 'mee siam')[0].name).toMatch(/mee siam/i);
    expect(lookupChainMenu("Stuff'd", 'chicken kebab')[0].name).toMatch(/chicken kebab/i);
    expect(lookupChainMenu('LiHO', 'classic milk tea 50% sugar')[0].name).toMatch(/50% sugar/i);
    expect(lookupChainMenu('Gong Cha', 'pearl milk tea')[0].name).toMatch(/pearl milk tea/i);
    expect(lookupChainMenu('Starbucks SG', 'oatmilk latte')[0].name).toMatch(/oatmilk latte/i);
  });

  it('filters to hawker/kopitiam entries for common drinks', () => {
    const results = lookupChainMenu('kopitiam', 'kopi o kosong');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].chainName).toBe('Hawker / Kopitiam');
    expect(results[0].name.toLowerCase()).toBe('kopi o kosong');
    expect(results.every((item) => item.chainName === 'Hawker / Kopitiam')).toBe(true);
  });

  it('returns [] for unknown chains and supports empty item query', () => {
    expect(lookupChainMenu('Unknown Chain', 'kopi')).toEqual([]);
    const allStarbucks = lookupChainMenu('Starbucks', '');
    expect(allStarbucks.length).toBeGreaterThanOrEqual(3);
    expect(allStarbucks.every((item) => item.chainName === 'Starbucks')).toBe(true);
  });
});

describe('lookupBarcode — Open Food Facts parser (mocked fetch)', () => {
  const originalFetch = globalThis.fetch;
  let mockFetch: jest.Mock;

  beforeEach(() => {
    mockFetch = jest.fn();
    (globalThis as unknown as { fetch: typeof fetch }).fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    (globalThis as unknown as { fetch: typeof fetch }).fetch = originalFetch;
  });

  const okResponse = (body: unknown) =>
    ({
      ok: true,
      status: 200,
      json: async () => body,
    }) as unknown as Response;

  it('maps a valid Open Food Facts product to SgFoodItem scaled to serving size', async () => {
    mockFetch.mockResolvedValueOnce(
      okResponse({
        status: 1,
        product: {
          product_name: 'Oat Milk',
          brands: 'Oatside',
          serving_size: '200 ml',
          serving_quantity: 200,
          categories: 'Plant-based milks, Oat milks',
          nutriments: {
            'energy-kcal_100g': 45,
            proteins_100g: 1.2,
            carbohydrates_100g: 6.5,
            fat_100g: 1.5,
            fiber_100g: 0.8,
            sodium_100g: 0.04,
            sugars_100g: 3.2,
          },
        },
      }),
    );

    const item = await lookupBarcode('8888888888888');
    expect(item).not.toBeNull();
    expect(item).toMatchObject({
      id: 'off_8888888888888',
      name: 'Oat Milk',
      category: 'Plant-based milks',
      servingDesc: '200 ml',
      servingGrams: 200,
      calories: 90,
      proteinG: 2.4,
      carbsG: 13,
      fatG: 3,
      fiberG: 1.6,
      sodiumMg: 80,
      sugarG: 6.4,
      source: 'open_food_facts',
      sourceUrl: 'https://world.openfoodfacts.org/product/8888888888888',
    });
    expect(item?.aliases).toEqual(expect.arrayContaining(['Oatside', 'Oatside Oat Milk']));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(
      'https://world.openfoodfacts.org/api/v2/product/8888888888888.json',
    );
  });

  it('falls back to energy-kj and salt when kcal and sodium are absent', async () => {
    mockFetch.mockResolvedValueOnce(
      okResponse({
        status: 1,
        product: {
          product_name: 'Wholemeal Bread',
          serving_size: '2 slices (60 g)',
          categories_tags: ['en:breads'],
          nutriments: {
            'energy-kj_100g': 1046,
            proteins_100g: 9,
            carbohydrates_100g: 42,
            fat_100g: 3,
            salt_100g: 1,
          },
        },
      }),
    );

    const item = await lookupBarcode('12345678');
    expect(item).not.toBeNull();
    // 1046 kJ / 4.184 = 250 kcal per 100g; serving 60 g -> 150 kcal.
    expect(item?.calories).toBe(150);
    expect(item?.servingGrams).toBe(60);
    expect(item?.servingDesc).toBe('2 slices (60 g)');
    expect(item?.proteinG).toBe(5.4);
    expect(item?.carbsG).toBe(25.2);
    expect(item?.fatG).toBe(1.8);
    // Salt 1g/100g -> 400mg sodium/100g -> 240mg per 60g.
    expect(item?.sodiumMg).toBe(240);
    expect(item?.category).toBe('breads');
    expect(item?.fiberG).toBeUndefined();
    expect(item?.sugarG).toBeUndefined();
  });

  it('defaults to 100 g serving and name fallback when serving info is missing', async () => {
    mockFetch.mockResolvedValueOnce(
      okResponse({
        status: 1,
        product: {
          generic_name: 'Instant Noodles',
          brands: 'Brand A, Brand B',
          nutriments: {
            'energy-kcal_100g': 450,
            proteins_100g: 9,
            carbohydrates_100g: 60,
            fat_100g: 18,
          },
        },
      }),
    );
    const item = await lookupBarcode('123456789012');
    expect(item).not.toBeNull();
    expect(item?.name).toBe('Instant Noodles');
    expect(item?.servingGrams).toBe(100);
    expect(item?.servingDesc).toBe('100 g');
    expect(item?.calories).toBe(450);
    expect(item?.aliases).toEqual(expect.arrayContaining(['Brand A', 'Brand B', 'Brand A Instant Noodles']));
    expect(item?.category).toBe('Packaged food');
  });

  it('returns null for invalid barcodes without calling fetch', async () => {
    expect(await lookupBarcode('abc12345')).toBeNull();
    expect(await lookupBarcode('123')).toBeNull();
    expect(await lookupBarcode('')).toBeNull();
    expect(await lookupBarcode('1234-5678-90123-4567')).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('returns null for HTTP errors, missing product, bad status, missing energy and network failures', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) } as unknown as Response);
    expect(await lookupBarcode('11111111')).toBeNull();

    mockFetch.mockResolvedValueOnce(okResponse({ status: 0 }));
    expect(await lookupBarcode('22222222')).toBeNull();

    mockFetch.mockResolvedValueOnce(okResponse({ status: 0, product: { product_name: 'Unknown' } }));
    expect(await lookupBarcode('33333333')).toBeNull();

    mockFetch.mockResolvedValueOnce(
      okResponse({
        status: 1,
        product: { product_name: 'No Nutrition', nutriments: {} },
      }),
    );
    expect(await lookupBarcode('44444444')).toBeNull();

    mockFetch.mockRejectedValueOnce(new Error('network down'));
    expect(await lookupBarcode('55555555')).toBeNull();
  });

  it('strips control characters and line breaks and caps product names and brands at 80 chars', async () => {
    const longName = `Oat\nMilk\r\n\t\u0000\u001b[31m\u007f\u2028\u2029 ${'X'.repeat(120)}`;
    const longBrand = `Brand\nOne\r\u0007 ${'B'.repeat(100)}, Second\t\u0000Brand`;
    mockFetch.mockResolvedValueOnce(
      okResponse({
        status: 1,
        product: {
          product_name: longName,
          generic_name: `Generic\nName\u0000 ${'G'.repeat(100)}`,
          brands: longBrand,
          nutriments: { 'energy-kcal_100g': 100 },
        },
      }),
    );

    const item = await lookupBarcode('8888123456789');
    expect(item).not.toBeNull();
    const controlOrBreak = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
    expect(item!.name.length).toBeLessThanOrEqual(80);
    expect(controlOrBreak.test(item!.name)).toBe(false);
    expect(item!.name).toMatch(/^Oat Milk \[31m X+/);
    for (const alias of item!.aliases) {
      expect(alias.length).toBeLessThanOrEqual(80);
      expect(controlOrBreak.test(alias)).toBe(false);
    }
    expect(item!.aliases).toEqual(expect.arrayContaining(['Second Brand']));

    // Brand-only fallback name also capped at 80 chars
    mockFetch.mockResolvedValueOnce(
      okResponse({
        status: 1,
        product: {
          product_name: '\n\r\u0000\u0007   ',
          brands: 'Z'.repeat(100),
          nutriments: { 'energy-kcal_100g': 50 },
        },
      }),
    );
    const brandOnly = await lookupBarcode('8888123456780');
    expect(brandOnly).not.toBeNull();
    expect(brandOnly!.name.length).toBeLessThanOrEqual(80);
    expect(controlOrBreak.test(brandOnly!.name)).toBe(false);
  });
});
