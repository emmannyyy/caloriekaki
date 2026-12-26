import type { SgFoodItem } from '../types';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

const MAX_LABEL_CHARS = 80;

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Strips control characters and line breaks from outside text and caps its length. */
function cleanLabel(value: unknown, maxChars = MAX_LABEL_CHARS): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars)
    .trim();
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function splitBrands(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;]/)
    .map((brand) => cleanLabel(brand))
    .filter(Boolean);
}

function parseServingGrams(product: Record<string, unknown>): number {
  const quantity = toNumber(product.serving_quantity);
  if (quantity !== undefined && quantity > 0) return quantity;

  const servingSize = readString(product.serving_size);
  if (servingSize) {
    const match = servingSize.match(/(\d+(?:[.,]\d+)?)\s*(g|grams?|ml|millilit(?:re|er)s?)\b/i);
    if (match) {
      const parsed = Number(match[1].replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 100;
}

function extractEnergyKcalPer100g(nutriments: Record<string, unknown>): number | undefined {
  const direct =
    toNumber(nutriments['energy-kcal_100g']) ??
    toNumber(nutriments['energy-kcal']) ??
    toNumber(nutriments['energy-kcal_prepared_100g']);
  if (direct !== undefined) return direct;

  const kj =
    toNumber(nutriments['energy-kj_100g']) ??
    toNumber(nutriments['energy-kj']) ??
    toNumber(nutriments['energy_100g']);
  if (kj !== undefined) return kj / 4.184;
  return undefined;
}

/**
 * Look up a packaged food product by barcode via the Open Food Facts API v2.
 * Returns null for invalid barcodes, unknown products, network errors, or
 * products without usable nutrition data.
 */
export async function lookupBarcode(barcode: string): Promise<SgFoodItem | null> {
  const code = typeof barcode === 'string' ? barcode.replace(/[\s-]/g, '') : '';
  if (!/^\d{8,14}$/.test(code)) return null;

  try {
    const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`, {
      headers: {
        'User-Agent': 'OtterlyFit/1.0 (Singapore nutrition lookup)',
        Accept: 'application/json',
      },
    });
    if (!response.ok) return null;

    const payload = asRecord(await response.json());
    const status = toNumber(payload.status);
    if (status !== undefined && status !== 1) return null;
    if (!payload.product || typeof payload.product !== 'object') return null;

    const product = asRecord(payload.product);
    const name =
      cleanLabel(product.product_name) ||
      cleanLabel(product.product_name_en) ||
      cleanLabel(product.generic_name) ||
      cleanLabel(product.product_name_fr);
    const brandRaw = readString(product.brands);
    const brands = splitBrands(brandRaw);
    if (!name && brands.length === 0) return null;

    const nutriments = asRecord(product.nutriments);
    const energyKcal100 = extractEnergyKcalPer100g(nutriments);
    if (energyKcal100 === undefined) return null;

    const servingGrams = parseServingGrams(product);
    const factor = servingGrams / 100;
    // With no serving size, a pack sold by volume ("1 L", "6 x 250 ml") is a drink.
    const soldByVolume = /\d\s*(?:ml|cl|l|lit(?:re|er)s?)\b/i.test(readString(product.quantity));
    const servingDesc = cleanLabel(product.serving_size) || `${round1(servingGrams)} ${soldByVolume ? 'ml' : 'g'}`;

    const protein100 = toNumber(nutriments.proteins_100g) ?? 0;
    const carbs100 = toNumber(nutriments.carbohydrates_100g) ?? 0;
    const fat100 = toNumber(nutriments.fat_100g) ?? 0;
    const fiber100 = toNumber(nutriments.fiber_100g);
    const sugar100 = toNumber(nutriments.sugars_100g);
    const sodiumG = toNumber(nutriments.sodium_100g);
    const saltG = toNumber(nutriments.salt_100g);
    const sodium100Mg =
      sodiumG !== undefined ? sodiumG * 1000 : saltG !== undefined ? saltG * 1000 * 0.4 : undefined;

    const aliases = new Set<string>();
    for (const brand of brands) {
      aliases.add(brand);
      if (name && !name.toLowerCase().startsWith(brand.toLowerCase())) {
        aliases.add(cleanLabel(`${brand} ${name}`));
      }
    }
    const genericName = cleanLabel(product.generic_name);
    if (genericName && genericName.toLowerCase() !== name.toLowerCase()) aliases.add(genericName);

    const categoryRaw = readString(product.categories);
    let category = categoryRaw ? cleanLabel(categoryRaw.split(',')[0]) : '';
    if (!category) {
      const tags = Array.isArray(product.categories_tags) ? product.categories_tags : [];
      const firstTag = tags.find((tag): tag is string => typeof tag === 'string');
      if (firstTag) {
        category = cleanLabel(firstTag.replace(/^[a-z]{2}:/i, '').replace(/-/g, ' '));
      }
    }
    if (!category) category = 'Packaged food';

    const item: SgFoodItem = {
      id: `off_${code}`,
      name: name || cleanLabel(`${brands[0]} product`),
      aliases: [...aliases],
      category,
      servingDesc,
      servingGrams: round1(servingGrams),
      calories: round1(energyKcal100 * factor),
      proteinG: round1(protein100 * factor),
      carbsG: round1(carbs100 * factor),
      fatG: round1(fat100 * factor),
      source: 'open_food_facts',
      sourceUrl: `https://world.openfoodfacts.org/product/${code}`,
    };

    if (fiber100 !== undefined) item.fiberG = round1(fiber100 * factor);
    if (sodium100Mg !== undefined) item.sodiumMg = round1(sodium100Mg * factor);
    if (sugar100 !== undefined) item.sugarG = round1(sugar100 * factor);

    return item;
  } catch {
    return null;
  }
}
