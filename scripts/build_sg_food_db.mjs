#!/usr/bin/env node
/**
 * Build the offline Otterly Fit Singapore food index.
 *
 * Sources:
 *  1. HPB SG FoodID (~2,690 items) via the MIT-licensed theepicflyer/bao mirror
 *     - https://raw.githubusercontent.com/theepicflyer/bao/main/data/reference/sgfoodid.jsonl.gz
 *     - https://raw.githubusercontent.com/theepicflyer/bao/main/data/reference/aliases.json
 *  2. Published Singapore chain menu items from src/data/sgChains.ts
 *  3. Packaged drink labels from src/data/sgDrinks.ts
 *
 * Output: src/data/sgFoodIndex.json (compact, minified JSON)
 * Run:    node scripts/build_sg_food_db.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');

const REF_BASE = 'https://raw.githubusercontent.com/theepicflyer/bao/main/data/reference';
const SGFOODID_URL = `${REF_BASE}/sgfoodid.jsonl.gz`;
const ALIASES_URL = `${REF_BASE}/aliases.json`;

const round1 = (value) => Math.round(value * 10) / 10;
const finiteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function optionalNumber(obj, key, value) {
  if (finiteNumber(value)) obj[key] = round1(value);
}

async function fetchBuffer(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'CalorieKaki-SG-FoodDB-Builder/1.0' },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function parseJsonl(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function dedupeAliases(aliases) {
  const seen = new Set();
  const result = [];
  for (const alias of aliases) {
    if (typeof alias !== 'string') continue;
    const clean = alias.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function buildHpbItems(rawItems, rawAliases) {
  const aliasMap = new Map();
  for (const [key, value] of Object.entries(rawAliases || {})) {
    if (!key.startsWith('sgfoodid:') || !Array.isArray(value)) continue;
    aliasMap.set(key.slice('sgfoodid:'.length), value);
  }

  // Requirement: "cai fan" (the common Singlish name for economic rice).
  const economicRice = aliasMap.get('Economic rice (1 vegetable, 2 meats)') || [];
  aliasMap.set('Economic rice (1 vegetable, 2 meats)', [
    ...economicRice,
    'cai fan',
    'cai png',
    'economic rice',
    'economy rice',
    'mixed rice',
  ]);

  const byName = new Map(rawItems.map((item) => [item.name, item]));

  return rawItems.map((raw, index) => {
    const name = String(raw.name || '').trim();
    if (!name) throw new Error(`HPB item at row ${index} has no name`);

    const servings = Array.isArray(raw.servings) ? raw.servings : [];
    const serving = servings.find((entry) => entry && entry.default) || servings[0] || {};
    const grams = finiteNumber(Number(serving.grams)) && Number(serving.grams) > 0 ? Number(serving.grams) : 100;
    const factor = grams / 100;
    const per100 = raw.per_100g || {};

    const aliases = [...(aliasMap.get(name) || [])];

    // Generate "peng" aliases for every iced drink, e.g. Iced Kopi O kosong -> kopi o kosong peng.
    if (/^Iced\s+/i.test(name)) {
      const base = name.replace(/^Iced\s+/i, '');
      aliases.push(`${base} peng`);
      aliases.push(`iced ${base}`);
    }

    const ref = raw.source_ref || `row_${index}`;
    const item = {
      id: `hpb_${ref}`,
      name,
      aliases: dedupeAliases(aliases),
      category: String(raw.category || 'Uncategorised').trim(),
      servingDesc: String(serving.label || `${grams} g`).trim(),
      servingGrams: round1(grams),
      calories: round1((finiteNumber(per100.kcal) ? per100.kcal : 0) * factor),
      proteinG: round1((finiteNumber(per100.protein_g) ? per100.protein_g : 0) * factor),
      carbsG: round1((finiteNumber(per100.carb_g) ? per100.carb_g : 0) * factor),
      fatG: round1((finiteNumber(per100.fat_g) ? per100.fat_g : 0) * factor),
      source: 'hpb_sg_foodid',
    };

    optionalNumber(item, 'fiberG', finiteNumber(per100.fibre_g) ? per100.fibre_g * factor : undefined);
    optionalNumber(item, 'sodiumMg', finiteNumber(per100.sodium_mg) ? per100.sodium_mg * factor : undefined);
    optionalNumber(item, 'sugarG', finiteNumber(per100.sugar_g) ? per100.sugar_g * factor : undefined);

    return item;
  });
}

/**
 * Load an exported item array from src/data by transpiling the TypeScript
 * data module to CommonJS in memory (no ts-node needed for `node script.mjs`).
 */
function loadItems(fileName, exportName) {
  const filePath = path.join(DATA_DIR, fileName);
  const source = fs.readFileSync(filePath, 'utf8');
  const js = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', js);
  fn(
    mod.exports,
    (id) => {
      throw new Error(`Unexpected runtime import "${id}" in ${fileName} (use import type only)`);
    },
    mod,
    filePath,
    DATA_DIR,
  );

  const items = mod.exports[exportName];
  if (!Array.isArray(items)) {
    throw new Error(`${fileName} did not export an ${exportName} array`);
  }
  return items;
}

function cleanChainItems(rawItems) {
  return rawItems.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new Error(`Invalid chain item at index ${index}`);
    const requiredStrings = ['id', 'name', 'category', 'servingDesc', 'chainName'];
    for (const key of requiredStrings) {
      if (typeof raw[key] !== 'string' || !raw[key].trim()) {
        throw new Error(`Chain item ${raw.id || index} missing ${key}`);
      }
    }
    const numericKeys = ['servingGrams', 'calories', 'proteinG', 'carbsG', 'fatG'];
    for (const key of numericKeys) {
      if (!finiteNumber(raw[key])) {
        throw new Error(`Chain item ${raw.id} has invalid ${key}`);
      }
    }

    const item = {
      id: raw.id.trim(),
      name: raw.name.trim(),
      aliases: dedupeAliases(Array.isArray(raw.aliases) ? raw.aliases : []),
      category: raw.category.trim(),
      servingDesc: raw.servingDesc.trim(),
      servingGrams: round1(raw.servingGrams),
      calories: round1(raw.calories),
      proteinG: round1(raw.proteinG),
      carbsG: round1(raw.carbsG),
      fatG: round1(raw.fatG),
      source: 'sg_chain',
      chainName: raw.chainName.trim(),
    };

    optionalNumber(item, 'fiberG', raw.fiberG);
    optionalNumber(item, 'sodiumMg', raw.sodiumMg);
    optionalNumber(item, 'sugarG', raw.sugarG);
    if (typeof raw.sourceUrl === 'string' && raw.sourceUrl.trim()) {
      item.sourceUrl = raw.sourceUrl.trim();
    }
    return item;
  });
}

async function main() {
  console.log(`Fetching HPB SG FoodID dataset from ${SGFOODID_URL} ...`);
  console.log(`Fetching aliases from ${ALIASES_URL} ...`);
  const [gzBuffer, aliasBuffer] = await Promise.all([fetchBuffer(SGFOODID_URL), fetchBuffer(ALIASES_URL)]);

  const jsonlText = gunzipSync(gzBuffer).toString('utf8');
  const rawItems = parseJsonl(jsonlText);
  const rawAliases = JSON.parse(aliasBuffer.toString('utf8'));

  console.log(`Parsed ${rawItems.length} SG FoodID rows and ${Object.keys(rawAliases).length} alias entries.`);

  const hpbItems = buildHpbItems(rawItems, rawAliases);
  const chainItems = cleanChainItems([
    ...loadItems('sgChains.ts', 'SG_CHAIN_ITEMS'),
    ...loadItems('sgDrinks.ts', 'SG_DRINK_ITEMS'),
  ]);
  const items = [...hpbItems, ...chainItems];

  const seenIds = new Set();
  for (const item of items) {
    if (seenIds.has(item.id)) throw new Error(`Duplicate item id: ${item.id}`);
    seenIds.add(item.id);
  }

  const hpbCount = hpbItems.length;
  const chainCount = chainItems.length;
  if (hpbCount < 2000) throw new Error(`Expected >2,000 HPB items, got ${hpbCount}`);
  if (chainCount < 60) throw new Error(`Expected >=60 chain items, got ${chainCount}`);

  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    stats: {
      totalItems: items.length,
      hpbCount,
      chainCount,
    },
    items,
  };

  const outPath = path.join(DATA_DIR, 'sgFoodIndex.json');
  const json = JSON.stringify(payload);
  fs.writeFileSync(outPath, `${json}\n`, 'utf8');

  const sizeKb = (Buffer.byteLength(json) / 1024).toFixed(1);
  const chainNames = [...new Set(chainItems.map((item) => item.chainName))];
  console.log(`Generated ${path.relative(ROOT, outPath)} (${sizeKb} KB minified)`);
  console.log(`Stats: total=${items.length}, hpb=${hpbCount}, chain=${chainCount}`);
  console.log(`Chains (${chainNames.length}): ${chainNames.join(', ')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
