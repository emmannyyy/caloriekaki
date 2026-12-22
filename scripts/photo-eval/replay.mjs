#!/usr/bin/env node
/**
 * Re-scores saved results with the current matching code, with no API calls.
 *   node scripts/photo-eval/replay.mjs results.json [more.json]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bundle = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'replay-')), 'analyzer.mjs');
await build({
  stdin: { contents: "export { analyzeMealStream } from './src/ai/analyzer';export { searchSgFoodDb } from './src/services/foodSearch';", resolveDir: ROOT, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error', external: ['expo-*', 'react-native', 'react'],
});
const { analyzeMealStream, searchSgFoodDb } = await import(pathToFileURL(bundle).href);

for (const file of process.argv.slice(2)) {
  const rows = JSON.parse(fs.readFileSync(file, 'utf8')).filter((row) => row.draft && row.raw);
  const errors = { before: [], after: [] };
  for (const row of rows) {
    const draft = await analyzeMealStream(
      { imagesBase64: [{ base64: 'QUJD', mimeType: 'image/jpeg' }], mealType: 'lunch' },
      { mode: 'openrouter_paid', proxyUrl: 'https://replay.invalid', authToken: 'x', fastVisionMode: true, fetchImpl: async () => new Response(row.raw, { status: 200, headers: { 'content-type': 'application/json' } }) },
      { searchSgFoodDb: async (query, limit) => searchSgFoodDb(query, limit) },
      () => {},
    );
    errors.before.push(Math.abs(row.draft.totalCalories - row.kcal) / row.kcal);
    errors.after.push(Math.abs(draft.totalCalories - row.kcal) / row.kcal);
  }
  const pct = (list) => ((list.reduce((a, b) => a + b, 0) / list.length) * 100).toFixed(1);
  console.log(`${path.basename(file)}: ${rows.length} meals, ${pct(errors.before)}% before, ${pct(errors.after)}% now`);
}
