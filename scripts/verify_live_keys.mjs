#!/usr/bin/env node
/**
 * CalorieKaki v3.0 — Multi-Key Live Verification Script
 *
 * Safely checks live connectivity for:
 *   1. Convex production proxy (OpenCode Go / OpenRouter)
 *        POST /auth/device-session -> POST /ai/onboarding-plan
 *        -> POST /ai/chat -> GET /auth/usage
 *   2. OpenCode Go direct (deepseek-v4.1-flash)
 *   3. Gemini free key (gemini-3.5-flash-lite streamGenerateContent?alt=sse — confirms NO 404)
 *   4. OpenRouter key (deepseek/deepseek-v4.1-flash)
 *
 * Reads keys from env vars:
 *   GEMINI_API_KEY, OPENROUTER_API_KEY, OPENCODE_GO_API_KEY, CONVEX_SITE_URL
 * With --auto-local, also reads local .env.local candidate files (never prints values).
 * API keys are NEVER printed; all output is redacted.
 *
 * Usage:
 *   node scripts/verify_live_keys.mjs
 *   node scripts/verify_live_keys.mjs --auto-local
 *   GEMINI_API_KEY=... OPENROUTER_API_KEY=... node scripts/verify_live_keys.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..');
const DEFAULT_CONVEX_SITE_URL = 'https://pleasant-schnauzer-634.convex.site';
const DEFAULT_OPENCODE_GO_BASE_URL = 'https://opencode.ai/zen/go/v1';

const AUTO_LOCAL = process.argv.includes('--auto-local');
const SHOW_HELP = process.argv.includes('--help') || process.argv.includes('-h');

const LOCAL_ENV_CANDIDATES = [
  path.join(REPO_ROOT, '.env.local'),
  path.join(REPO_ROOT, '..', '.env.local'),
  path.join(os.homedir(), '.env.local'),
  path.join(os.homedir(), '.config', 'caloriekaki', '.env.local'),
  path.join(os.homedir(), 'Desktop', '.env.local'),
  path.join(os.homedir(), 'Desktop', 'All Repos', '.env.local'),
  path.join(os.homedir(), 'Desktop', 'All Repos', 'caloriekaki', '.env.local'),
];

function printHelp() {
  console.log(`CalorieKaki live key verification

Usage:
  node scripts/verify_live_keys.mjs [--auto-local]

Environment variables:
  CONVEX_SITE_URL        Convex HTTP actions base URL (default: production URL)
  OPENCODE_GO_API_KEY    OpenCode Go key for direct deepseek-v4.1-flash check
  GEMINI_API_KEY         Google AI Studio key for gemini-3.5-flash-lite SSE check
  OPENROUTER_API_KEY     OpenRouter key for deepseek/deepseek-v4.1-flash check

Flags:
  --auto-local           Also load variables from local .env.local candidate files
  --help, -h             Show this help

Keys are never printed and all output is redacted.`);
}

/**
 * Parse a .env.local style file and fill only missing environment variables.
 * Supports optional `export`, single/double quotes and trailing # comments.
 */
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return false;
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    return false;
  }
  let loaded = false;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if (!value) continue;
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    if (!value) continue;
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = value;
      loaded = true;
    }
  }
  return loaded;
}

function loadAutoLocalEnv() {
  const loadedPaths = [];
  for (const candidate of LOCAL_ENV_CANDIDATES) {
    try {
      if (fs.existsSync(candidate) && loadEnvFile(candidate)) {
        loadedPaths.push(candidate);
      }
    } catch {
      // Ignore unreadable env files; explicit env vars still work.
    }
  }
  // Local Expo env files name the Convex site URL EXPO_PUBLIC_CONVEX_SITE_URL.
  if (!process.env.CONVEX_SITE_URL && process.env.EXPO_PUBLIC_CONVEX_SITE_URL) {
    process.env.CONVEX_SITE_URL = process.env.EXPO_PUBLIC_CONVEX_SITE_URL;
  }
  return loadedPaths;
}

function getSecrets() {
  return [
    process.env.GEMINI_API_KEY,
    process.env.OPENROUTER_API_KEY,
    process.env.OPENCODE_GO_API_KEY,
  ]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value.length >= 4);
}

let secrets = [];

function redact(input) {
  let text = String(input ?? '');
  for (const secret of secrets) {
    if (secret) text = text.split(secret).join('[REDACTED]');
  }
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  text = text.replace(/([?&](?:key|api_key|apikey)=)[^&\s"'`]+/gi, '$1[REDACTED]');
  text = text.replace(/\b(?:sk-or-v1-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ocg[_-][A-Za-z0-9_-]{12,})\b/g, '[REDACTED]');
  return text;
}

function snippet(input, maxLength = 160) {
  const clean = redact(input).replace(/\s+/g, ' ').trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean;
}

function containsLeakedKey(text) {
  if (typeof text !== 'string') return false;
  for (const secret of secrets) {
    if (secret && text.includes(secret)) return true;
  }
  return /(?:\bsk-or-v1-[A-Za-z0-9_-]{8,}|\bAIza[0-9A-Za-z_-]{20,})/.test(text);
}

function assertNoKeyLeak(text, label) {
  if (containsLeakedKey(text)) {
    throw new Error(`${label} response leaked a key (redacted)`);
  }
}

function tryParseJson(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestText(url, init = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      text,
      json: tryParseJson(text),
      ms: Date.now() - started,
    };
  } catch (error) {
    if (error && typeof error === 'object' && error.name === 'AbortError') {
      throw new Error(`request timed out after ${timeoutMs} ms`);
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`network error: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}

function describeHttpFailure(step, result) {
  return `${step} HTTP ${result.status}: ${snippet(result.text, 180)}`;
}

function readOpenAiContent(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const first = choices[0] && typeof choices[0] === 'object' ? choices[0] : {};
  const message = first.message && typeof first.message === 'object' ? first.message : {};
  const content = message.content;
  if (typeof content === 'string' && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
    if (joined) return joined;
  }
  // Reasoning models may put the answer (or only output) in reasoning_content.
  const reasoning = message.reasoning_content;
  if (typeof reasoning === 'string' && reasoning.trim()) return reasoning.trim();
  if (typeof payload.reply === 'string' && payload.reply.trim()) return payload.reply.trim();
  if (typeof payload.text === 'string' && payload.text.trim()) return payload.text.trim();
  return '';
}

function parseGeminiSse(text) {
  let out = '';
  let errors = [];
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    const parsed = tryParseJson(data);
    if (!parsed || typeof parsed !== 'object') continue;
    if (parsed.error) {
      errors.push(typeof parsed.error.message === 'string' ? parsed.error.message : JSON.stringify(parsed.error));
    }
    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object') continue;
      const content = candidate.content && typeof candidate.content === 'object' ? candidate.content : {};
      const parts = Array.isArray(content.parts) ? content.parts : [];
      for (const part of parts) {
        if (!part || typeof part !== 'object' || part.thought === true) continue;
        if (typeof part.text === 'string') out += part.text;
      }
    }
  }
  return { text: out.trim(), errors };
}

/* -------------------------------------------------------------------------- */
/* Checks                                                                      */
/* -------------------------------------------------------------------------- */

async function checkConvexProxy() {
  const siteUrl = (
    process.env.CONVEX_SITE_URL ||
    process.env.EXPO_PUBLIC_CONVEX_SITE_URL ||
    DEFAULT_CONVEX_SITE_URL
  ).replace(/\/+$/, '');
  const headersBase = { 'Content-Type': 'application/json', Accept: 'application/json' };

  // 1. Device session (fresh random deviceId => fresh trial profile).
  const deviceId = `ck_verify_${randomUUID()}`;
  const session = await requestText(
    `${siteUrl}/auth/device-session`,
    { method: 'POST', headers: headersBase, body: JSON.stringify({ deviceId }) },
    20000,
  );
  assertNoKeyLeak(session.text, 'device-session');
  if (!session.ok) throw new Error(describeHttpFailure('device-session', session));
  const token = session.json && typeof session.json.token === 'string' ? session.json.token.trim() : '';
  if (!token) throw new Error('device-session returned no token');
  const initialSpend =
    typeof session.json?.spendUsedUsd === 'number' && Number.isFinite(session.json.spendUsedUsd)
      ? session.json.spendUsedUsd
      : 0;

  const authHeaders = { ...headersBase, Authorization: `Bearer ${token}` };

  // 2. AI onboarding plan (server-side OpenCode Go / OpenRouter).
  const biometrics = {
    sex: 'male',
    age: 29,
    heightCm: 170,
    currentWeightKg: 68,
    targetWeightKg: 65,
    activityLevel: 'light',
    goalType: 'lose_fat',
    weeklyRateKg: -0.5,
    trainingStyles: ['gym', 'running', 'ippt'],
    sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: true },
    eatBackWorkouts: false,
  };
  const onboarding = await requestText(
    `${siteUrl}/ai/onboarding-plan`,
    { method: 'POST', headers: authHeaders, body: JSON.stringify({ biometrics }) },
    50000,
  );
  assertNoKeyLeak(onboarding.text, 'onboarding-plan');
  if (!onboarding.ok) throw new Error(describeHttpFailure('onboarding-plan', onboarding));
  const planHeadline =
    onboarding.json && typeof onboarding.json.headline === 'string'
      ? onboarding.json.headline.trim()
      : '';
  if (!planHeadline) throw new Error('onboarding-plan returned no headline');
  const planSwaps = Array.isArray(onboarding.json?.sgMealSwaps)
    ? onboarding.json.sgMealSwaps.length
    : 0;
  if (planSwaps < 2) throw new Error('onboarding-plan returned too few SG meal swaps');

  // 3. AI chat through the proxy.
  const chat = await requestText(
    `${siteUrl}/ai/chat`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        messages: [
          {
            role: 'user',
            content:
              'In one short sentence, roughly how many kcal are in a plate of Singapore roasted chicken rice?',
          },
        ],
        stream: false,
        temperature: 0.2,
        max_tokens: 400,
      }),
    },
    50000,
  );
  assertNoKeyLeak(chat.text, 'ai/chat');
  if (!chat.ok) throw new Error(describeHttpFailure('ai/chat', chat));
  const reply = readOpenAiContent(chat.json);
  if (!reply) throw new Error('ai/chat returned an empty reply');

  // 4. Usage / spend accounting.
  const usage = await requestText(
    `${siteUrl}/auth/usage`,
    {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    },
    20000,
  );
  assertNoKeyLeak(usage.text, 'auth/usage');
  if (!usage.ok) throw new Error(describeHttpFailure('auth/usage', usage));
  const spendCapUsd = Number(usage.json?.spendCapUsd);
  const spendUsedUsd = Number(usage.json?.spendUsedUsd);
  const remainingUsd = Number(usage.json?.remainingUsd);
  if (![spendCapUsd, spendUsedUsd, remainingUsd].every((value) => Number.isFinite(value))) {
    throw new Error('auth/usage returned non-numeric spend accounting fields');
  }
  if (spendCapUsd <= 0 || spendUsedUsd < 0) {
    throw new Error(`auth/usage returned invalid spend values (cap=${spendCapUsd}, used=${spendUsedUsd})`);
  }
  if (Math.abs(spendCapUsd - spendUsedUsd - remainingUsd) > 0.001) {
    throw new Error(
      `spend accounting mismatch: cap ${spendCapUsd} - used ${spendUsedUsd} != remaining ${remainingUsd}`,
    );
  }
  if (spendUsedUsd + 1e-9 < initialSpend) {
    throw new Error(`spend used decreased (${initialSpend} -> ${spendUsedUsd})`);
  }
  if (!(spendUsedUsd > initialSpend + 0.01)) {
    throw new Error(
      `spend was not debited after onboarding + chat (initial=${initialSpend}, used=${spendUsedUsd})`,
    );
  }
  const onboardingPlansUsed = Number(usage.json?.onboardingPlansUsed ?? 0);
  if (!(onboardingPlansUsed >= 1)) {
    throw new Error('auth/usage did not record the onboarding plan');
  }

  return (
    `plan ok (${snippet(planHeadline, 42)}; ${planSwaps} swaps), ` +
    `chat ok (${snippet(reply, 42)}), ` +
    `spend $${spendUsedUsd.toFixed(4)}/$${spendCapUsd.toFixed(2)} remaining $${remainingUsd.toFixed(4)}, ` +
    `trial=${usage.json?.trialActive === true}, no key leakage`
  );
}

async function checkOpenCodeGoDirect() {
  const key = (process.env.OPENCODE_GO_API_KEY || '').trim();
  if (!key) return { skipped: 'OPENCODE_GO_API_KEY not set' };
  const base = (process.env.OPENCODE_GO_BASE_URL || DEFAULT_OPENCODE_GO_BASE_URL).replace(/\/+$/, '');
  const result = await requestText(
    `${base}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${key}`,
        'User-Agent': 'caloriekaki/1.0',
        'x-opencode-session': 'caloriekaki',
      },
      body: JSON.stringify({
        model: 'deepseek-v4.1-flash',
        messages: [
          {
            role: 'system',
            content:
              'You are a concise Singapore nutrition assistant. Reply with one short sentence that includes an approximate calorie number.',
          },
          {
            role: 'user',
            content:
              'About how many calories are in one plate of Singapore roasted chicken rice?',
          },
        ],
        stream: false,
        temperature: 0.2,
        max_tokens: 400,
      }),
    },
    45000,
  );
  assertNoKeyLeak(result.text, 'OpenCode Go');
  if (!result.ok) throw new Error(describeHttpFailure('OpenCode Go', result));
  const content = readOpenAiContent(result.json);
  if (!content) throw new Error('OpenCode Go returned an empty completion');
  if (!/\d/.test(content) || !/(kcal|calorie)/i.test(content)) {
    throw new Error(`OpenCode Go reply lacked a calorie grounding: ${snippet(content)}`);
  }
  return `deepseek-v4.1-flash ok (${result.ms}ms): ${snippet(content, 90)}`;
}

async function checkGeminiFreeKey() {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) return { skipped: 'GEMINI_API_KEY not set' };
  const url =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse';
  const result = await requestText(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: OK' }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 32 },
      }),
    },
    35000,
  );
  assertNoKeyLeak(result.text, 'Gemini');
  if (result.status === 404) {
    throw new Error(
      `HTTP 404 — gemini-3.5-flash-lite streamGenerateContent endpoint/model not found: ${snippet(result.text, 140)}`,
    );
  }
  if (!result.ok) throw new Error(describeHttpFailure('Gemini streamGenerateContent', result));
  const parsed = parseGeminiSse(result.text);
  if (parsed.errors.length > 0) {
    throw new Error(`Gemini SSE error: ${snippet(parsed.errors.join('; '))}`);
  }
  if (!parsed.text) {
    throw new Error(`Gemini SSE returned no text: ${snippet(result.text, 140)}`);
  }
  return `gemini-3.5-flash-lite SSE 200 (no 404) (${result.ms}ms): ${snippet(parsed.text, 60)}`;
}

async function checkOpenRouterKey() {
  const key = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!key) return { skipped: 'OPENROUTER_API_KEY not set' };
  const models = ['deepseek/deepseek-v4.1-flash', 'google/gemini-3.5-flash-lite'];
  const failures = [];
  for (const model of models) {
    const result = await requestText(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://caloriekaki.emmanbuilds.com',
          'X-Title': 'CalorieKaki',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Reply with the single word: OK' }],
          stream: false,
          temperature: 0,
          max_tokens: 400,
        }),
      },
      45000,
    );
    assertNoKeyLeak(result.text, 'OpenRouter');
    if (!result.ok) {
      failures.push(describeHttpFailure(`OpenRouter (${model})`, result));
      continue;
    }
    const content = readOpenAiContent(result.json);
    if (!content) {
      failures.push(`OpenRouter (${model}) returned an empty completion`);
      continue;
    }
    return `${model} ok (${result.ms}ms): ${snippet(content, 60)}`;
  }
  throw new Error(failures.join('; ') || 'OpenRouter returned no completion');
}

/* -------------------------------------------------------------------------- */
/* Runner + summary table                                                      */
/* -------------------------------------------------------------------------- */

const results = [];

async function runCheck(name, fn) {
  const started = Date.now();
  try {
    const outcome = await fn();
    if (outcome && typeof outcome === 'object' && typeof outcome.skipped === 'string') {
      results.push({ name, status: 'SKIP', details: outcome.skipped });
    } else {
      const elapsed = Date.now() - started;
      results.push({
        name,
        status: 'PASS',
        details: redact(String(outcome ?? 'ok')) + ` (${elapsed}ms)`,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, status: 'FAIL', details: redact(message) });
  }
}

function printTable(rows) {
  const headers = ['Status', 'Check', 'Details'];
  const maxDetails = 150;
  const normalized = rows.map((row) => ({
    Status: row.status,
    Check: row.name,
    Details:
      row.details.length > maxDetails
        ? `${row.details.slice(0, maxDetails - 1)}…`
        : row.details,
  }));
  const widths = headers.map((header) =>
    Math.max(
      header.length,
      ...normalized.map((row) => String(row[header] ?? '').length),
    ),
  );
  const formatRow = (cells) =>
    cells.map((cell, index) => String(cell ?? '').padEnd(widths[index])).join(' | ');
  const divider = widths.map((width) => '-'.repeat(width)).join('-+-');

  console.log('\nCalorieKaki live verification summary');
  console.log(divider);
  console.log(formatRow(headers));
  console.log(divider);
  for (const row of normalized) {
    console.log(formatRow(headers.map((header) => row[header])));
  }
  console.log(divider);
  const passed = rows.filter((row) => row.status === 'PASS').length;
  const failed = rows.filter((row) => row.status === 'FAIL').length;
  const skipped = rows.filter((row) => row.status === 'SKIP').length;
  console.log(`Passed: ${passed}  Failed: ${failed}  Skipped: ${skipped}`);
  return failed;
}

async function main() {
  if (SHOW_HELP) {
    printHelp();
    return;
  }

  if (AUTO_LOCAL) {
    const loadedPaths = loadAutoLocalEnv();
    if (loadedPaths.length > 0) {
      console.log(`Auto-loaded local env files (values hidden): ${loadedPaths.join(', ')}`);
    } else {
      console.log('No readable local .env.local files found; using process environment only.');
    }
  }

  secrets = getSecrets();
  const siteUrl = (
    process.env.CONVEX_SITE_URL ||
    process.env.EXPO_PUBLIC_CONVEX_SITE_URL ||
    DEFAULT_CONVEX_SITE_URL
  ).replace(/\/+$/, '');
  console.log(`Verifying against Convex site: ${siteUrl}`);
  console.log(
    `Keys present: OpenCode Go=${Boolean((process.env.OPENCODE_GO_API_KEY || '').trim())}, ` +
      `Gemini=${Boolean((process.env.GEMINI_API_KEY || '').trim())}, ` +
      `OpenRouter=${Boolean((process.env.OPENROUTER_API_KEY || '').trim())}`,
  );

  await runCheck('Convex proxy (OpenCode Go / OpenRouter)', checkConvexProxy);
  await runCheck('OpenCode Go direct (deepseek-v4.1-flash)', checkOpenCodeGoDirect);
  await runCheck('Gemini free key (gemini-3.5-flash-lite SSE)', checkGeminiFreeKey);
  await runCheck('OpenRouter key (deepseek/deepseek-v4.1-flash)', checkOpenRouterKey);

  const failed = printTable(results);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`FATAL: ${redact(message)}`);
  process.exitCode = 1;
});
