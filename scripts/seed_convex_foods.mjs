import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const indexPath = path.resolve(process.cwd(), 'src/data/sgFoodIndex.json');
const raw = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const items = Array.isArray(raw) ? raw : raw.items;

if (!Array.isArray(items) || items.length === 0) {
  console.error('No food items found in src/data/sgFoodIndex.json');
  process.exit(1);
}

const isProd = process.argv.includes('--prod');
const BATCH_SIZE = 100;
let totalInserted = 0;
let totalUpdated = 0;

console.log(`Seeding ${items.length} Singapore foods into Convex (${isProd ? 'PROD' : 'DEV'})...`);

for (let i = 0; i < items.length; i += BATCH_SIZE) {
  const slice = items.slice(i, i + BATCH_SIZE).map((it) => {
    const aliases = Array.isArray(it.aliases) ? it.aliases : [];
    const searchText = [it.name, it.chainName, it.category, ...aliases]
      .filter(Boolean)
      .join(' ');
    const doc = {
      foodId: String(it.id),
      name: String(it.name),
      searchText,
      aliases,
      category: String(it.category || 'Singapore Food'),
      servingDesc: String(it.servingDesc || '1 serving'),
      servingGrams: Number(it.servingGrams || 0),
      calories: Number(it.calories || 0),
      proteinG: Number(it.proteinG || 0),
      carbsG: Number(it.carbsG || 0),
      fatG: Number(it.fatG || 0),
      source: String(it.source || 'hpb_sg_foodid'),
    };
    if (typeof it.fiberG === 'number') doc.fiberG = it.fiberG;
    if (typeof it.sodiumMg === 'number') doc.sodiumMg = it.sodiumMg;
    if (typeof it.sugarG === 'number') doc.sugarG = it.sugarG;
    if (it.chainName) doc.chainName = String(it.chainName);
    if (it.sourceUrl) doc.sourceUrl = String(it.sourceUrl);
    return doc;
  });

  const args = ['convex', 'run', 'foods:upsertFoodsBatch', JSON.stringify({ items: slice })];
  if (isProd) args.splice(2, 0, '--prod');

  const out = execFileSync('npx', args, {
    encoding: 'utf8',
    env: { ...process.env, PATH: `/opt/homebrew/opt/node@22/bin:${process.env.PATH}` },
  });
  const parsed = JSON.parse(out.trim());
  totalInserted += parsed.inserted || 0;
  totalUpdated += parsed.updated || 0;
  process.stdout.write(`\rSeeded ${Math.min(i + BATCH_SIZE, items.length)} / ${items.length} (inserted=${totalInserted}, updated=${totalUpdated})`);
}

console.log('\nDone seeding Convex sg_foods!');
