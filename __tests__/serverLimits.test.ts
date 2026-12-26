/// <reference types="jest" />
jest.mock('../convex/_generated/server', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').serverMock());
jest.mock('../convex/_generated/api', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').apiMock());
// A "receipt" here is just its contents. Real signatures are checked in purchases.test.ts.
jest.mock('../src/server/appleJws', () => ({
  ...jest.requireActual<typeof import('../src/server/appleJws')>('../src/server/appleJws'),
  verifyAppleJws: (jws: string) => JSON.parse(jws),
}));

import * as ai from '../convex/ai';
import * as core from '../convex/core';
import * as foods from '../convex/foods';
import * as httpModule from '../convex/http';
import * as purchases from '../convex/purchases';
import * as referrals from '../convex/referrals';
import schema from '../convex/schema';
import * as testers from '../convex/testers';
import { FakeConvex } from './support/fakeConvex';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-24T01:00:00Z'); // 09:00 in Singapore
const ref = (file: string, name: string) => ({ file, name });

let db: FakeConvex;
let clock = START;
let sent: Array<{ url: string; body: any }> = [];
let logged: jest.SpyInstance;
/** What the AI says it used. */
let tokensUsed = { prompt_tokens: 4000, completion_tokens: 300 };
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };

beforeEach(() => {
  clock = START;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  db = new FakeConvex({ ai, core, foods, http: httpModule as any, purchases, referrals, testers }, schema);
  sent = [];
  tokensUsed = { prompt_tokens: 4000, completion_tokens: 300 };
  process.env = { ...realEnv, OPENROUTER_API_KEY: 'or-key' };
  for (const key of ['TOKEN_PASS_API_KEY', 'OPENCODE_GO_API_KEY', 'AI_DAILY_BUDGET_USD', 'AI_TRIAL_DAILY_BUDGET_USD', 'AI_TESTER_DAILY_BUDGET_USD']) delete process.env[key];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }], usage: tokensUsed }), {
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
});
afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = realFetch;
  process.env = realEnv;
});

let phones = 0;
async function phone(deviceId = `device-${(phones += 1)}`): Promise<{ token: string; userKey: string }> {
  const response = await db.fetch('/auth/device-session', { body: { deviceId } });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userKey: string };
}
const profile = (userKey: string) => db.rows('profiles').find((row) => row.userKey === userKey)!;
const counter = (prefix: string) => db.rows('rate_limits').filter((row) => row.key.startsWith(prefix)).reduce((sum, row) => sum + row.count, 0);
const usage = async (token: string) => (await (await db.fetch('/auth/usage', { token })).json()) as Record<string, any>;
const receipt = (extra: object = {}) =>
  JSON.stringify({
    bundleId: 'com.emmannyyy.caloriekaki',
    productId: 'caloriekaki.pro.monthly',
    environment: 'Production',
    originalTransactionId: '1000',
    expiresDate: clock + 30 * DAY,
    signedDate: clock,
    ...extra,
  });
const claim = async (token: string, transaction: string) => {
  const response = await db.fetch('/billing/apple', { token, body: { transactions: [transaction] } });
  expect(await response.json()).toMatchObject({ pro: true });
};
const connector = async (token: string) =>
  ((await (await db.fetch('/api/tokens', { token, body: { label: 'Claude' } })).json()) as { token: string }).token;
const tool = (token: string, name: string, args: object = {}) =>
  db.fetch('/mcp', { token, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
const chat = (token: string, content: unknown = 'hello', extra: object = {}) =>
  db.fetch('/ai/chat', { token, body: { messages: [{ role: 'user', content }], ...extra } });
const scan = (token: string, photo: string) =>
  db.fetch('/ai/analyze', {
    token,
    body: {
      stream: false,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Measure this lunch.' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${photo}` } }] }],
    },
  });
const cleanUp = () => db.runMutation(ref('ai', 'cleanUp'));
const egg = { name: 'Egg', calories: 70, proteinG: 6, carbsG: 1, fatG: 5 };

describe('server status and settings', () => {
  it('answers /health without reading the food list', async () => {
    db.rows('sg_foods').push({ _id: 'sg_foods|1', _creationTime: 1, source: 'hpb_sg_foodid' });
    const query = jest.spyOn(db, 'runQuery');
    const response = await db.fetch('/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, service: 'caloriekaki-convex', version: '3.0.0' });
    expect(query).not.toHaveBeenCalled();
    expect(db.rows('rate_limits')).toHaveLength(0);
  });

  it('tells OpenRouter to use only providers that don’t keep the data, and no one else', async () => {
    const { token } = await phone();
    await chat(token);
    expect(sent[0].url).toContain('openrouter.ai');
    expect(sent[0].body.provider).toEqual({ data_collection: 'deny' });

    Object.assign(process.env, { TOKEN_PASS_API_KEY: 'tp-key', OPENCODE_GO_API_KEY: 'go-key' });
    await chat(token);
    expect(sent[1].url).toContain('ai-gateway.vercel.sh');
    expect(sent[1].body.provider).toBeUndefined();
    expect(sent[1].body.providerOptions).toEqual({ gateway: { only: ['token-pass'] } });
  });
});
