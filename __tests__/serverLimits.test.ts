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
/** A phone Apple has vouched for. The others are in attestServer.test.ts. */
async function phone(deviceId = `device-${(phones += 1)}`): Promise<{ token: string; userKey: string }> {
  const response = await db.fetch('/auth/device-session', { body: { deviceId } });
  expect(response.status).toBe(200);
  const made = (await response.json()) as { token: string; userKey: string };
  db.prove(made.userKey);
  return made;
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

const reserve = (userKey: string, usd: number, network = 'n', extra: object = {}) => {
  db.prove(userKey);
  return db.runMutation(ref('ai', 'reserve'), { userKey, kind: 'chat', estimatedUsd: usd, network, ...extra });
};
const settle = (reservationId: string, usd: number, failed = false) => db.runMutation(ref('ai', 'settle'), { reservationId, usd, failed });
/** Asks until refused, resting between so the per-minute limit isn't what stops it. */
const drain = async (userKey: string, network: string, usd = 0.05) => {
  for (;;) {
    const result = await reserve(userKey, usd, network);
    if (!result.allowed) return result.reason as string;
    clock += 5_000;
  }
};

describe('daily AI budgets', () => {
  const trialPool = () => counter('ai:pool:2026-12-24:trial');

  it('has the new totals', async () => {
    expect(ai.budgets()).toEqual({ trial: 4, unproven: 1, pro: 15, tester: 5 });
    process.env.AI_DAILY_BUDGET_USD = '8';
    expect(ai.budgets()).toEqual({ trial: 1.6, unproven: 0.4, pro: 6, tester: 5 });
  });

  it('four busy addresses can’t shut out a new person somewhere else', async () => {
    for (let net = 0; net < 4; net += 1) {
      for (let account = 0; account < 3; account += 1) await drain(`fake-${net}-${account}`, `198.51.100.${net}`);
    }
    // They stop at half, well short of the $4.
    expect(trialPool()).toBeLessThanOrEqual(2.2);
    db.ip = '203.0.113.50';
    const { token } = await phone();
    expect((await chat(token)).status).toBe(200);
    expect((await scan(token, 'AAAA')).status).toBe(200);
  });

  it('keeps the second half for networks that have hardly used any', async () => {
    const half = async () => {
      for (let net = 0; trialPool() < 2.5; net += 1) await drain(`fake-${net}`, `big-${net}`, 0.05);
    };
    const mine = await reserve('mine', 0.1, 'home');
    expect(mine.allowed).toBe(true);
    const busy = await reserve('busy', 0.11, 'office');
    expect(busy.allowed).toBe(true);
    await half();
    expect(await reserve('busy-2', 0.01, 'office')).toMatchObject({ allowed: false, reason: 'busy_today', status: 503 });
    expect((await reserve('mine-2', 0.01, 'home')).allowed).toBe(true);
    // Now over the line itself.
    expect((await reserve('mine-2', 0.01, 'home')).reason).toBe('busy_today');
  });

  it('counts a whole IPv6 /48 towards the same rule', async () => {
    for (let net = 0; trialPool() < 2.5; net += 1) await drain(`fake-${net}`, `big-${net}`);
    const taken: boolean[] = [];
    for (let i = 0; i < 30; i += 1) taken.push((await reserve(`six-${i}`, 0.05, `2001:db8:1:${i}::/64`)).allowed);
    expect(taken.filter(Boolean)).toHaveLength(5);
  });

  it('caps one network at $0.75 and a /48 at $1.50', async () => {
    for (let i = 0; i < 4; i += 1) await drain(`a-${i}`, 'one');
    expect(counter('ai:net:2026-12-24:one')).toBeCloseTo(0.75, 6);
    clock += DAY;
    for (let i = 0; i < 6; i += 1) await drain(`b-${i}`, `2001:db8:1:${i}::/64`);
    expect(counter('ai:wide:')).toBeLessThanOrEqual(1.5);
    expect(counter('ai:wide:')).toBeGreaterThan(1.4);
  });

  it('serves 100 ordinary people on one address for a normal day', async () => {
    const people: Array<{ token: string }> = [];
    for (let i = 0; i < 100; i += 1) {
      if (i % 40 === 0) clock += HOUR;
      people.push(await phone());
    }
    const bad: string[] = [];
    const ok = async (what: string, response: Promise<Response>) => {
      const { status } = await response;
      if (status >= 400) bad.push(`${what} ${status}`);
    };
    // The dearest models we use, with the size of a real photo scan and a real Coach answer.
    for (let round = 0; round < 3; round += 1) {
      clock += 3 * HOUR;
      await Promise.all(
        people.map(async ({ token }, i) => {
          const photo = Buffer.from(`photo ${i} ${round}`).toString('base64');
          await ok('usage', db.fetch('/auth/usage', { token }));
          await ok('changes', db.fetch('/api/meals/changes?limit=50', { token }));
          if (round < 2) await ok('scan', scan(token, photo));
          if (round < 2) await ok('chat', chat(token, 'How am I doing today?'));
          for (let n = 0; n < 3; n += 1) await ok('meal', db.fetch('/api/meals', { token, body: { clientId: `m${round}-${n}`, title: 'Lunch', items: [egg, egg] } }));
          await ok('summary', db.fetch('/api/summary', { token }));
        }),
      );
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it('fits the largest request the server accepts into every share', () => {
    Object.assign(process.env, { TOKEN_PASS_API_KEY: 'tp-key', OPENCODE_GO_API_KEY: 'go-key' });
    const image = { type: 'image_url', image_url: { url: 'x' } };
    const estimates = [
      httpModule.estimateRequestUsd({ messages: [{ role: 'user', content: [{ type: 'text', text: '饭'.repeat(90_000) }, image, image, image, image] }], maxTokens: 2500, hasVision: true }),
      httpModule.estimateRequestUsd({ messages: [{ role: 'user', content: [{ type: 'text', text: '饭'.repeat(90_000) }, { type: 'input_audio', input_audio: { data: 'A'.repeat(6_000_000), format: 'mp4' } }] }], maxTokens: 1024 }),
    ];
    const largest = Math.max(...estimates);
    expect(largest).toBeGreaterThan(0.05);
    expect(largest).toBeLessThan(ai.MIN_SHARE_USD);
    for (const total of ['0.5', '1', '2', '4', '20']) {
      process.env.AI_DAILY_BUDGET_USD = total;
      for (const budget of Object.values(ai.budgets())) if (budget >= largest) expect([total, budget / ai.sharesIn(budget) >= largest]).toEqual([total, true]);
    }
  });

  it('says so once when a pool is half used', async () => {
    const alerts = () => logged.mock.calls.map(([text]) => String(text)).filter((text) => /half/i.test(text));
    for (let i = 0; trialPool() < 1.9; i += 1) await reserve(`fake-${i}`, 0.09, `net-${i}`);
    expect(alerts()).toEqual([]);
    for (let i = 0; i < 16; i += 1) await reserve(`more-${i}`, 0.09, `more-${i}`);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatch(/trial/);
    // Again tomorrow, if it happens again.
    clock += DAY;
    for (let i = 0; i < 45; i += 1) await reserve(`next-${i}`, 0.09, `next-${i}`);
    expect(alerts()).toHaveLength(2);
  });
});

describe('one account’s daily AI stop', () => {
  const spent = (accountId: string) => db.rows('ai_daily_spend').find((row) => row.accountId === accountId && row.dateKey === '2026-12-24')!.usd;

  it('stops a trial at $0.50 a day, and starts again the next day', async () => {
    const { userKey } = await phone();
    expect(await drain(userKey, 'n')).toBe('daily_limit');
    expect(spent(userKey)).toBeCloseTo(0.5, 6);
    clock += DAY;
    expect((await reserve(userKey, 0.05)).allowed).toBe(true);
  });

  it('stops paid plans and testers at $1.50, and test purchases at $0.50', async () => {
    const [paid, sandbox, tester] = [await phone(), await phone(), await phone()];
    await claim(paid.token, receipt());
    await claim(sandbox.token, receipt({ originalTransactionId: '2000', environment: 'Sandbox' }));
    await db.runMutation(ref('testers', 'create'), { name: 'Mei', codeHash: 'c' });
    await db.runMutation(ref('testers', 'redeem'), { userKey: tester.userKey, codeHash: 'c' });
    for (const { userKey } of [paid, sandbox, tester]) expect(await drain(userKey, `n-${userKey}`)).toBe('daily_limit');
    expect([spent('tx:1000'), spent('tx:2000'), spent(tester.userKey)].map((usd) => Math.round(usd * 100))).toEqual([150, 50, 150]);
  });

  it('can’t be passed by asking many times at once', async () => {
    const { token, userKey } = await phone();
    await claim(token, receipt());
    const results: any[] = [];
    for (let minute = 0; minute < 3; minute += 1) {
      results.push(...(await Promise.all(Array.from({ length: 20 }, () => reserve(userKey, 0.09)))));
      clock += MINUTE;
    }
    expect(results.filter((result) => result.allowed)).toHaveLength(16);
    expect(spent('tx:1000')).toBeCloseTo(1.44, 6);
    expect(results.at(-1)).toMatchObject({ allowed: false, reason: 'daily_limit', status: 429 });
  });

  it('counts what calls really cost, so ordinary use never gets near it', async () => {
    const { token, userKey } = await phone();
    for (let i = 0; i < 40; i += 1) {
      clock += MINUTE;
      expect((await chat(token)).status).toBe(200);
    }
    expect(spent(userKey)).toBeLessThan(0.05);
  });

  it('is explained by the app’s existing message', async () => {
    const { token, userKey } = await phone();
    await reserve(userKey, 0.5);
    const response = await chat(token);
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ reason: 'daily_limit' });
    expect(await (await scan(token, 'AAAA')).json()).toMatchObject({ reason: 'daily_limit' });
  });
});

describe('test purchases', () => {
  it('unlock Pro with the free daily counts, and 10 photos', async () => {
    const { token, userKey } = await phone();
    await claim(token, receipt({ environment: 'Sandbox' }));
    expect(await usage(token)).toMatchObject({ tier: 'paid_pro', spendCapUsd: 2, photosLeftToday: 10 });
    for (let i = 0; i < 10; i += 1) {
      clock += 10_000;
      expect((await scan(token, Buffer.from(`photo ${i}`).toString('base64'))).status).toBe(200);
    }
    expect((await usage(token)).photosLeftToday).toBe(0);
    expect((await scan(token, 'ZZZZ')).status).toBe(429);

    const row = (key: string) => db.rows('rate_limits').find((item) => item.key === key)!;
    const typed = (kind: string) => reserve(userKey, 0.0001, 'n', { kind });
    await typed('scan');
    row('day:scan:tx:1000').count = 40;
    expect((await typed('scan')).reason).toBe('daily_limit');
    await typed('chat');
    row('day:chat:tx:1000').count = 150;
    expect((await typed('chat')).reason).toBe('daily_limit');
  });

  it('have the free diary write limit', async () => {
    const { token, userKey } = await phone();
    await claim(token, receipt({ environment: 'Sandbox' }));
    const write = () => db.fetch('/api/habits/log', { token, body: { habit: 'water' } });
    expect((await write()).status).toBe(200);
    db.rows('rate_limits').find((row) => row.key === `write_day:${userKey}`)!.count = 150;
    expect((await write()).status).toBe(429);
  });
});

describe('voice notes', () => {
  const voice = (data: string, format = 'mp4') => [{ type: 'text', text: 'Listen' }, { type: 'input_audio', input_audio: { data, format } }];
  const note = (seed: string, bytes = 20_000) => Buffer.alloc(bytes, seed).toString('base64');

  it('are for Coach only', async () => {
    const { token } = await phone();
    const response = await db.fetch('/ai/analyze', { token, body: { stream: false, messages: [{ role: 'user', content: voice(note('a')) }] } });
    expect(response.status).toBe(400);
    expect(sent).toHaveLength(0);
    expect((await chat(token, voice(note('a')))).status).toBe(200);
  });

  it('need at least 512 bytes of sound', async () => {
    const { token } = await phone();
    for (const data of ['AAAA', note('a', 511)]) expect((await chat(token, voice(data))).status).toBe(400);
    expect(sent).toHaveLength(0);
    expect((await chat(token, voice(note('a', 512)))).status).toBe(200);
  });

  it('are limited to 20 a day without a paid plan', async () => {
    const { token } = await phone();
    for (let i = 0; i < 20; i += 1) {
      clock += 10_000;
      expect((await chat(token, voice(note(`note ${i} `)))).status).toBe(200);
    }
    const next = await chat(token, voice(note('one more ')));
    expect(next.status).toBe(429);
    expect(await next.json()).toMatchObject({ reason: 'daily_limit' });
    // Typing still works.
    expect((await chat(token)).status).toBe(200);

    clock += MINUTE;
    await claim(token, receipt());
    expect((await chat(token, voice(note('one more ')))).status).toBe(200);
  });

  it('count once when Coach looks things up before answering, but not without end', async () => {
    const { token } = await phone();
    const lookup = (data: string) =>
      db.fetch('/ai/chat', {
        token,
        body: {
          messages: [
            { role: 'user', content: voice(data) },
            { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'get_daily_summary', arguments: '{}' } }] },
            { role: 'tool', tool_call_id: 'a', content: '{}' },
          ],
        },
      });
    await chat(token, voice(note('a')));
    for (let i = 0; i < 5; i += 1) await lookup(note('a'));
    expect(counter('day:voice:')).toBe(1);
    // A look-up for a note nobody sent first is a new note.
    await lookup(note('b'));
    expect(counter('day:voice:')).toBe(2);
    for (let i = 0; i < 6; i += 1) await lookup(note('a'));
    expect(counter('day:voice:')).toBe(6);
  });

  it('are given back when the AI fails', async () => {
    const { token } = await phone();
    globalThis.fetch = (async () => new Response('{}', { status: 500 })) as typeof fetch;
    expect((await chat(token, voice(note('a')))).status).toBe(503);
    expect(counter('day:')).toBe(0);
  });
});

describe('reading limits', () => {
  const MB = 1_000_000;
  const row = (key: string) => db.rows('rate_limits').find((item) => item.key === key);
  const fill = (key: string, count: number) => db.rows('rate_limits').push({ _id: `rate_limits|${key}`, _creationTime: 1, key, windowStartMs: clock, count, expiresAt: clock + DAY });
  /** 100 meals, each as large as one can be. */
  const fullDiary = async (token: string) => {
    const wordy = { ...egg, name: 'x'.repeat(200) };
    for (let i = 0; i < 100; i += 1) {
      if (i % 50 === 0) clock += MINUTE;
      expect((await db.fetch('/api/meals', { token, body: { title: 'Feast', notes: 'y'.repeat(2000), date_key: '2026-12-24', items: Array(40).fill(wordy) } })).status).toBe(201);
    }
  };

  it('one free account stops at about 20 MB a day, however it asks', async () => {
    const { token } = await phone();
    const agent = await connector(token);
    await fullDiary(token);
    let served = 0;
    let refused: Response | undefined;
    for (let i = 0; i < 400 && !refused; i += 1) {
      clock += 1_000;
      const response = await db.fetch(`/api/meals/changes?limit=100&since=l:1:random-${i}`, { token });
      if (response.status === 200) served += (await response.text()).length;
      else refused = response;
    }
    expect(served).toBeGreaterThan(19 * MB);
    expect(served).toBeLessThan(23 * MB);
    expect(refused!.status).toBe(429);
    expect(await refused!.json()).toMatchObject({ error: expect.any(String), reason: 'rate_limited' });

    // The same allowance everywhere, and the big query doesn't run.
    const query = jest.spyOn(db, 'runQuery');
    for (const response of [
      await db.fetch('/api/summary?date=2026-12-24', { token }),
      await db.fetch('/api/export', { token }),
      await tool(agent, 'get_daily_summary', { date_key: '2026-12-24' }),
      await tool(token, 'export_data'),
    ]) {
      expect(response.status).toBe(429);
      expect(await response.json()).toMatchObject({ reason: 'rate_limited' });
    }
    expect(query.mock.calls.map(([target]) => target.name).filter((name) => /getDailySummary|exportUserData/.test(name))).toEqual([]);
    // Logging still works, from the phone and from the agent.
    clock += MINUTE;
    expect((await db.fetch('/api/meals', { token, body: { title: 'Snack', date_key: '2026-12-23', items: [egg] } })).status).toBe(201);
    expect((await tool(agent, 'log_meal', { title: 'Snack', meal_type: 'snack', date_key: '2026-12-23', items: [egg] })).status).toBe(200);
    clock += DAY;
    expect((await db.fetch('/api/meals/changes', { token })).status).toBe(200);
  }, 60_000);

  it('counts what each kind of large reply adds, and leaves small ones alone', async () => {
    const { token, userKey } = await phone();
    const agent = await connector(token);
    const read = () => row(`read_day:${userKey}`)?.count ?? 0;
    await db.fetch('/api/meals', { token, body: { title: 'Egg', items: [egg] } });
    for (const path of ['/api/meals/changes', '/api/summary', '/api/goals']) await db.fetch(path, { token });
    await tool(agent, 'get_daily_summary');
    expect(read()).toBe(0);

    await fullDiary(token);
    clock += MINUTE;
    let total = 0;
    for (const ask of [
      () => db.fetch('/api/meals/changes?limit=100', { token }),
      () => db.fetch('/api/summary?date=2026-12-24', { token }),
      () => db.fetch('/api/export', { token }),
      () => db.fetch('/api/export?format=csv', { token }),
      () => tool(agent, 'get_daily_summary', { date_key: '2026-12-24' }),
    ]) {
      const response = await ask();
      expect(response.status).toBe(200);
      const { length } = await response.text();
      expect(length).toBeGreaterThan(4096);
      total += length;
      expect(read()).toBe(total);
    }
    expect(row(`read_net:${db.ip}`)!.count).toBe(total);
  });

  it('keeps every reply as it was', async () => {
    const { token } = await phone();
    for (let i = 0; i < 30; i += 1) await db.fetch('/api/meals', { token, body: { title: `Meal ${i} 饭`, notes: 'z'.repeat(200), items: [egg] } });
    const json = await db.fetch('/api/meals/changes', { token });
    expect(json.headers.get('content-type')).toBe('application/json');
    expect(json.headers.get('access-control-allow-origin')).toBe('*');
    const page = (await json.json()) as any;
    expect(Object.keys(page)).toEqual(['meals', 'nextCursor', 'hasMore']);
    expect(page.meals).toHaveLength(30);
    expect(page.meals[0].title).toBe('Meal 0 饭');
    const csv = await db.fetch('/api/export?format=csv', { token });
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect((await csv.text()).split('\n')).toHaveLength(31);
  });

  it('gives paid plans 200 MB, whatever their network has used', async () => {
    const { token, userKey } = await phone();
    await claim(token, receipt());
    fill(`read_day:${userKey}`, 199 * MB);
    fill(`read_net:${db.ip}`, 900 * MB);
    expect((await db.fetch('/api/summary', { token })).status).toBe(200);
    row(`read_day:${userKey}`)!.count = 200 * MB;
    expect((await db.fetch('/api/summary', { token })).status).toBe(429);
  });

  it('treats a test purchase as free here', async () => {
    const { token, userKey } = await phone();
    await claim(token, receipt({ environment: 'Sandbox' }));
    fill(`read_day:${userKey}`, 20 * MB);
    expect((await db.fetch('/api/summary', { token })).status).toBe(429);
  });

  it('stops free accounts together at 500 MB on one network, and 1 GB in one /48', async () => {
    const { token } = await phone();
    fill(`read_net:${db.ip}`, 500 * MB);
    expect((await db.fetch('/api/summary', { token })).status).toBe(429);
    db.ip = '2001:db8:1:1::5';
    expect((await db.fetch('/api/summary', { token })).status).toBe(200);
    fill('read_net:2001:db8:1::/48', 999 * MB);
    expect((await db.fetch('/api/summary', { token })).status).toBe(200);
    row('read_net:2001:db8:1::/48')!.count = 1000 * MB;
    expect((await db.fetch('/api/summary', { token })).status).toBe(429);
    db.ip = '2001:db8:2:1::5';
    expect((await db.fetch('/api/summary', { token })).status).toBe(200);
  });

  it('allows 10 exports a day per person, from the app and an agent together', async () => {
    const { token } = await phone();
    for (let i = 0; i < 5; i += 1) {
      expect((await db.fetch('/api/export', { token })).status).toBe(200);
      expect((await tool(token, 'export_data')).status).toBe(200);
    }
    for (const response of [await db.fetch('/api/export?format=csv', { token }), await tool(token, 'export_data')]) {
      expect(response.status).toBe(429);
      expect(await response.json()).toMatchObject({ reason: 'rate_limited' });
    }
    expect((await db.fetch('/api/export', { token: (await phone()).token })).status).toBe(200);
    clock += DAY;
    expect((await db.fetch('/api/export', { token })).status).toBe(200);
  });

  it('limits requests from one network to 1,200 a minute, and a /48 to twice that', async () => {
    const busy = async (ip: string, people: number) => {
      db.ip = ip;
      let served = 0;
      for (let i = 0; i < people; i += 1) {
        const { token } = await phone();
        for (let n = 0; n < 120; n += 1) if ((await db.fetch('/api/goals', { token })).status === 200) served += 1;
      }
      return served;
    };
    expect(await busy('203.0.113.7', 11)).toBe(1200);
    expect(await busy('2001:db8:1:1::1', 11)).toBe(1200);
    expect(await busy('2001:db8:1:2::1', 11)).toBe(1200);
    expect(await busy('2001:db8:1:3::1', 1)).toBe(0);
    expect(await busy('2001:db8:9:1::1', 1)).toBe(120);
    clock += MINUTE;
    expect(await busy('203.0.113.7', 1)).toBe(120);
  }, 60_000);

  it('someone over their own limit doesn’t use up the network’s', async () => {
    const { token } = await phone();
    for (let i = 0; i < 300; i += 1) await db.fetch('/api/goals', { token });
    expect(row(`req_min:net:${db.ip}`)!.count).toBe(120);
  });

  it('doesn’t put people together when their network isn’t known', async () => {
    db.ip = '';
    const { token } = await phone();
    fill('req_min:net:unknown', 99_999);
    fill('read_net:unknown', 999 * MB);
    expect((await db.fetch('/api/summary', { token })).status).toBe(200);
  });
});

describe('requests that can’t work', () => {
  const statuses = async (times: number, ask: () => Promise<Response>) => {
    const seen: Record<number, number> = {};
    for (let i = 0; i < times; i += 1) {
      const { status } = await ask();
      seen[status] = (seen[status] ?? 0) + 1;
    }
    return seen;
  };

  it('wrong tokens get 429 after 300 a minute, and real people there still get in', async () => {
    const { token } = await phone();
    let n = 0;
    expect(await statuses(320, () => db.fetch('/api/summary', { token: `wrong-${(n += 1)}` }))).toEqual({ 401: 300, 429: 20 });
    expect((await db.fetch('/mcp', { body: {} })).status).toBe(429);
    expect((await db.fetch('/ai/chat', { token: 'wrong', body: {} })).status).toBe(429);
    expect((await db.fetch('/api/summary', { token })).status).toBe(200);
    expect((await chat(token)).status).toBe(200);
    // A phone whose token was replaced elsewhere is still told to sign in again.
    db.ip = '198.51.100.4';
    expect((await db.fetch('/api/summary', { token: 'wrong' })).status).toBe(401);
    db.ip = '203.0.113.7';
    clock += MINUTE;
    expect((await db.fetch('/api/summary', { token: 'wrong' })).status).toBe(401);
  });

  it('malformed AI requests are counted too, however they are wrong', async () => {
    const people = await Promise.all(Array.from({ length: 4 }, () => phone()));
    const bodies: Array<[string, unknown]> = [
      ['/ai/chat', '{oops'],
      ['/ai/chat', { messages: [] }],
      ['/ai/analyze', [1]],
      ['/ai/analyze', { messages: [{ role: 'boss', content: 'x' }] }],
      ['/ai/onboarding-plan', { biometrics: { note: 'x'.repeat(5000) } }],
    ];
    let n = 0;
    const seen = await statuses(320, () => {
      const [path, body] = bodies[n % bodies.length];
      n += 1;
      return db.fetch(path, { token: people[n % 4].token, body });
    });
    expect(seen[429]).toBe(20);
    expect(sent).toHaveLength(0);
    clock += MINUTE;
    expect((await chat(people[0].token)).status).toBe(200);
  });

  it('counts an AI caller before reading what they sent', async () => {
    const { token } = await phone();
    for (let i = 0; i < 120; i += 1) await chat(token, []);
    const read = jest.spyOn(Request.prototype, 'text');
    const response = await chat(token, 'x'.repeat(1000));
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ reason: 'rate_limited' });
    expect(read).not.toHaveBeenCalled();
  });
});
