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

describe('switching a tester off', () => {
  const join = async () => {
    const person = await phone();
    if (db.rows('testers').length === 0) await db.runMutation(ref('testers', 'create'), { name: 'Mei', codeHash: 'c' });
    expect(await db.runMutation(ref('testers', 'redeem'), { userKey: person.userKey, codeHash: 'c' })).toMatchObject({ ok: true });
    return person;
  };
  const setActive = (active: boolean) => db.runMutation(ref('testers', 'setActive'), { name: 'Mei', active });

  it('keeps a plan they pay for, and ends Pro for the rest', async () => {
    const [paying, other] = [await join(), await join()];
    const ends = clock + 365 * DAY;
    await claim(paying.token, receipt({ expiresDate: ends }));
    await setActive(false);
    expect(await usage(paying.token)).toMatchObject({ tier: 'paid_pro', spendCapUsd: 20 });
    expect((await usage(paying.token)).testerName).toBeUndefined();
    expect(profile(paying.userKey).proExpiresAt).toBe(ends);
    expect((await usage(other.token)).tier).toBe('byok_free');

    // Switching them on again must not shorten the plan either.
    await setActive(true);
    expect(profile(paying.userKey).proExpiresAt).toBe(ends);
    expect(await usage(other.token)).toMatchObject({ tier: 'paid_pro', testerName: 'Mei' });

    // And the plan still ends on its own date.
    await setActive(false);
    clock = ends + 1;
    expect((await usage(paying.token)).tier).toBe('byok_free');
  });
});

describe('tokens', () => {
  const rows = (userKey: string) => db.rows('api_tokens').filter((row) => row.userKey === userKey);

  it('a phone signing in again and again keeps the connector working', async () => {
    const first = await phone('same');
    const agent = await connector(first.token);
    for (let i = 0; i < 25; i += 1) {
      clock += HOUR;
      await phone('same');
    }
    expect(rows(first.userKey)).toHaveLength(10);
    expect((await db.fetch('/api/summary', { token: agent })).status).toBe(200);
    expect((await db.fetch('/auth/usage', { token: first.token })).status).toBe(401);
  });

  it('writes down when a token was used, at most once an hour', async () => {
    const { token, userKey } = await phone();
    const agent = await connector(token);
    const used = () => rows(userKey).find((row) => row.scopes.includes('connector'))!.lastUsedAt;
    const writes = jest.spyOn(db, 'runMutation');
    const touches = () => writes.mock.calls.filter(([target]) => target.name === 'touchToken').length;
    expect(used()).toBeUndefined();
    await db.fetch('/api/summary', { token: agent });
    expect(used()).toBe(clock);
    const first = clock;
    for (let i = 0; i < 20; i += 1) {
      clock += 2 * MINUTE;
      await db.fetch('/api/summary', { token: agent });
    }
    expect(used()).toBe(first);
    expect(touches()).toBe(1);
    clock = first + HOUR;
    await db.fetch('/api/summary', { token: agent });
    expect(used()).toBe(clock);
  });

  it('still answers when the time can’t be written down', async () => {
    const { token } = await phone();
    const real = db.runMutation;
    db.runMutation = async (target: any, args: unknown) => {
      if (target.name === 'touchToken') throw new Error('down');
      return real(target, args);
    };
    expect((await db.fetch('/auth/usage', { token })).status).toBe(200);
  });

  it('ends a connector token after 90 days without use, but never the phone’s own', async () => {
    const { token } = await phone();
    const agent = await connector(token);
    const read = async () => (await db.fetch('/api/summary', { token: agent })).status;
    clock += 90 * DAY - 1;
    expect(await read()).toBe(200);
    // Counted from the last use now, not from when it was made.
    clock += 90 * DAY - 1;
    expect(await read()).toBe(200);
    clock += 90 * DAY;
    expect(await read()).toBe(401);
    expect((await tool(agent, 'get_goals')).status).toBe(401);
    expect((await db.fetch('/auth/usage', { token })).status).toBe(200);
    // One that was never used counts from when it was made.
    const unused = await connector(token);
    clock += 90 * DAY;
    expect((await db.fetch('/api/summary', { token: unused })).status).toBe(401);
  });
});

describe('deleted meals', () => {
  const log = (token: string, clientId: string, dateKey = '2026-12-24') =>
    db.fetch('/api/meals', { token, body: { clientId, title: 'Eggs', notes: 'n', date_key: dateKey, items: [egg] } });
  const remove = (token: string, clientId: string) => db.fetch(`/api/meals/by-client-id/${clientId}`, { method: 'DELETE', token });
  const count = (userKey: string) => profile(userKey).rows.meals;

  it('adding and deleting over and over doesn’t get past the row limit', async () => {
    const { token, userKey } = await phone();
    await log(token, 'first');
    profile(userKey).rows.meals = 7995;
    for (let i = 0; i < 5; i += 1) {
      expect((await log(token, `m${i}`)).status).toBe(201);
      expect((await remove(token, `m${i}`)).status).toBe(200);
    }
    expect(count(userKey)).toBe(8000);
    expect((await log(token, 'one-more')).status).toBe(409);
    clock += 91 * DAY;
    await cleanUp();
    expect(count(userKey)).toBe(7995);
    expect((await log(token, 'one-more', '2027-03-20')).status).toBe(201);
  });

  it('keeps the count right through repeated deletes and re-used ids', async () => {
    const { token, userKey } = await phone();
    await log(token, 'a');
    await log(token, 'b');
    for (let i = 0; i < 3; i += 1) await remove(token, 'a');
    expect(count(userKey)).toBe(2);
    await log(token, 'a');
    await log(token, 'a');
    expect(count(userKey)).toBe(3);
    await remove(token, 'a');
    clock += 91 * DAY;
    await cleanUp();
    await cleanUp();
    expect(db.rows('meals').map((row) => row.clientId)).toEqual(['b']);
    expect(count(userKey)).toBe(1);
  });

  it('doesn’t take off meals deleted before this version, which already were', async () => {
    const { token, userKey } = await phone();
    await log(token, 'live');
    await log(token, 'old');
    await remove(token, 'old');
    // How the previous version left it.
    const old = db.rows('meals').find((row) => row.clientId === 'old')!;
    delete old.countsAsRow;
    old.dateKey = '2026-12-24';
    profile(userKey).rows.meals = 1;
    clock += 91 * DAY;
    await cleanUp();
    expect(db.rows('meals')).toHaveLength(1);
    expect(count(userKey)).toBe(1);
  });

  it('leaves nothing of the meal behind, and out of the way of that day’s reads', async () => {
    const { token } = await phone();
    await log(token, 'a');
    await remove(token, 'a');
    const [row] = db.rows('meals');
    expect(row).toMatchObject({ deleted: true, title: '', itemsJson: '[]', dateKey: '', totalCalories: 0 });
    expect(row.notes).toBeUndefined();
    const { meals } = (await (await db.fetch('/api/meals/changes', { token })).json()) as { meals: object[] };
    expect(meals).toEqual([{ id: row.mealId, clientId: 'a', origin: 'phone', lastEditedBy: 'phone', updatedAt: clock, deleted: true }]);
  });
});

describe('clearing old counters', () => {
  it('keeps each one until its own time is over', async () => {
    const { token } = await phone();
    await chat(token);
    expect(db.rows('rate_limits').every((row) => row.expiresAt > clock)).toBe(true);
    clock += 23 * HOUR;
    await cleanUp();
    expect(counter('ai:pool')).toBeGreaterThan(0);
    expect(counter('req_min')).toBe(0);
    clock += 2 * HOUR;
    await cleanUp();
    expect(db.rows('rate_limits')).toHaveLength(0);
  });

  it('gives counters from before this version 8 days', async () => {
    const old = (key: string, days: number) => ({ _id: `rate_limits|${key}`, _creationTime: 1, key, windowStartMs: clock - days * DAY, count: 1 });
    db.rows('rate_limits').push(old('new', 6), old('old', 9));
    await cleanUp();
    expect(db.rows('rate_limits').map((row) => row.key)).toEqual(['new']);
  });
});
