#!/usr/bin/env node
/**
 * Live photo-scan evaluation. Runs the app's real analyzer (bundled with esbuild)
 * against the real backend using an ordinary trial device session, so what is
 * measured is exactly what a user gets.
 *
 *   node scripts/photo-eval/run.mjs --manifest cases.json --out results.json [--limit 20] [--skip 0] [--route deepseek|glm]
 *
 * Manifest: [{ id, kcal, file?, text?, g?, prot? }]
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SITE = arg('site', process.env.CONVEX_SITE_URL || 'https://pleasant-schnauzer-634.convex.site');
const manifestPath = path.resolve(arg('manifest'));
const outPath = path.resolve(arg('out', 'photo-eval-results.json'));
const cases = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).slice(Number(arg('skip', 0))).slice(0, Number(arg('limit', 999)));
const ROUTE = arg('route', '');
const GAP_MS = 3200; // stay under the 20 requests/minute session limit

const bundle = path.join(path.dirname(outPath), `.analyzer-${process.pid}.mjs`);
await build({
  stdin: {
    contents:
      "export { analyzeMealStream } from './src/ai/analyzer';" +
      "export { searchSgFoodDb, lookupChainMenu } from './src/services/foodSearch';",
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error',
  external: ['expo-*', 'react-native', 'react'],
});
const { analyzeMealStream, searchSgFoodDb, lookupChainMenu } = await import(pathToFileURL(bundle).href);
fs.unlinkSync(bundle);

// Reuse one trial session between runs; the backend limits new sessions per IP.
const sessionPath = path.join(path.dirname(outPath), '.photo-eval-session.json');
let session = fs.existsSync(sessionPath) ? JSON.parse(fs.readFileSync(sessionPath, 'utf8')) : null;
if (!session || session.trialExpiresAt < Date.now()) {
  session = await (
    await fetch(`${SITE}/auth/device-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: `photo-eval-${randomUUID()}` }),
    })
  ).json();
  if (!session.token) throw new Error(`No session: ${JSON.stringify(session)}`);
  fs.writeFileSync(sessionPath, JSON.stringify(session), { mode: 0o600 });
}

const tools = {
  searchSgFoodDb: async (q, n) => searchSgFoodDb(q, n),
  lookupChainMenu: async (c, q) => lookupChainMenu(c, q),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = await Promise.all(
  cases.map(async (c, i) => {
    await sleep(i * GAP_MS);
    const base64 = c.file ? fs.readFileSync(path.resolve(path.dirname(manifestPath), c.file)).toString('base64') : null;
    let served = '';
    let raw = '';
    const fetchImpl = async (url, init) => {
      if (ROUTE) init = { ...init, body: JSON.stringify({ ...JSON.parse(init.body), visionRoute: ROUTE }) };
      const res = await fetch(url, init);
      served = res.headers.get('x-caloriekaki-model') || served;
      raw = await res.clone().text().catch(() => '');
      return res;
    };
    const started = Date.now();
    try {
      const draft = await analyzeMealStream(
        { ...(base64 ? { imagesBase64: [{ base64, mimeType: 'image/jpeg' }] } : {}), mealType: 'lunch', ...(c.text ? { text: c.text } : {}) },
        { mode: 'openrouter_paid', proxyUrl: `${SITE}/ai/analyze`, authToken: session.token, fastVisionMode: true, fetchImpl },
        tools,
        () => {},
      );
      const ms = Date.now() - started;
      console.log(`${c.id.padEnd(28)} ${String(ms).padStart(6)}ms  true ${Math.round(c.kcal ?? 0)}  got ${draft.totalCalories}  ${draft.items.map((x) => `${x.name} ${x.grams}g ${x.calories}`).join(' | ').slice(0, 150)}`);
      return { ...c, ms, served, draft, raw };
    } catch (error) {
      console.log(`${c.id.padEnd(28)} ERROR ${error.message}`);
      return { ...c, ms: Date.now() - started, served, error: error.message };
    }
  }),
);
fs.writeFileSync(outPath, JSON.stringify(results, null, 1));

const ok = results.filter((r) => r.draft && r.kcal > 0);
const quantile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const ape = ok.map((r) => (Math.abs(r.draft.totalCalories - r.kcal) / r.kcal) * 100);
const covered = ok.filter((r) => Math.abs(r.draft.totalCalories - r.kcal) <= (r.draft.totalCalories * r.draft.uncertaintyPct) / 100);
const summary = {
  scored: ok.length,
  failed: results.filter((r) => r.error).length,
  kcalMAPE: mean(ape),
  kcalMedianAPE: quantile(ape, 0.5),
  kcalMAE: mean(ok.map((r) => Math.abs(r.draft.totalCalories - r.kcal))),
  biasPct: ((mean(ok.map((r) => r.draft.totalCalories)) / mean(ok.map((r) => r.kcal))) - 1) * 100,
  within20: (ape.filter((x) => x <= 20).length / ok.length) * 100,
  statedRangeCoversTruth: (covered.length / ok.length) * 100,
  p50ms: quantile(results.map((r) => r.ms), 0.5),
  p90ms: quantile(results.map((r) => r.ms), 0.9),
  models: [...new Set(results.map((r) => r.served))],
};
const withG = ok.filter((r) => r.g > 0);
if (withG.length) {
  summary.massMAPE = mean(withG.map((r) => (Math.abs(r.draft.items.reduce((s, x) => s + x.grams, 0) - r.g) / r.g) * 100));
  summary.proteinMAE = mean(withG.map((r) => Math.abs(r.draft.totalProteinG - r.prot)));
}
for (const k of Object.keys(summary)) if (typeof summary[k] === 'number') summary[k] = Math.round(summary[k] * 10) / 10;
console.log('\n' + JSON.stringify(summary, null, 2));
