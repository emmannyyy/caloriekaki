/// <reference types="jest" />
import { createConnectorToken, MealSync, revokeConnectorTokens, sendMealChange, type MealChange } from '../src/services/connector';
import { clearAllSecureKeys, getCloudSessionToken, setCloudSessionToken, setCloudUserKey } from '../src/services/secureKeys';
import type { MealLog } from '../src/types';

const meal = (id: string, title = 'Laksa') =>
  ({ id, title, mealType: 'lunch', dateKey: '2026-12-24', items: [{ name: title, calories: 600.4, proteinG: 20, carbsG: 70, fatG: 25 }] }) as unknown as MealLog;

/** A pretend server: gives the listed answers in order and remembers what it was asked. */
function server(...answers: Array<number | [number, unknown]>) {
  const asked: Array<{ method?: string; path: string; token: string; body: any }> = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    asked.push({
      method: init?.method,
      path: new URL(url).pathname,
      token: String((init?.headers as Record<string, string>).Authorization ?? '').replace('Bearer ', ''),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const answer = answers.shift() ?? 200;
    if (answer === 0) throw new Error('offline');
    const [status, body] = Array.isArray(answer) ? answer : [answer, {}];
    return new Response(JSON.stringify(body), { status });
  };
  return { asked, fetchImpl };
}

beforeEach(async () => {
  await clearAllSecureKeys();
  await setCloudUserKey('dev_1');
  await setCloudSessionToken('session');
});

describe('connector token', () => {
  it('asks the server with the session token', async () => {
    const { asked, fetchImpl } = server([201, { token: 'ck_live_connector' }]);
    expect(await createConnectorToken({ fetchImpl })).toBe('ck_live_connector');
    expect(asked[0]).toMatchObject({ method: 'POST', path: '/api/tokens', token: 'session' });
  });

  it.each([['offline', 0], ['server error', 500], ['refused', 404], ['no token in the answer', [201, {}]], ['the session token itself', [201, { token: 'session' }]]] as const)(
    'gives an error, never the session token: %s',
    async (_name, answer) => {
      const { fetchImpl } = server(answer as number);
      await expect(createConnectorToken({ fetchImpl })).rejects.toThrow(/couldn’t make a token/);
    },
  );

  it('does not start a free trial by itself', async () => {
    await clearAllSecureKeys();
    const { asked, fetchImpl } = server();
    await expect(createConnectorToken({ fetchImpl })).rejects.toThrow(/free trial/);
    expect(asked).toEqual([]);
  });

  it('renews an old session once', async () => {
    const { asked, fetchImpl } = server(401, [200, { token: 'fresh', userKey: 'dev_1' }], [201, { token: 'ck_live_connector' }]);
    expect(await createConnectorToken({ fetchImpl })).toBe('ck_live_connector');
    expect(asked.map((entry) => entry.path)).toEqual(['/api/tokens', '/auth/device-session', '/api/tokens']);
    expect(await getCloudSessionToken()).toBe('fresh');
  });

  it('reports whether turning off worked', async () => {
    const { asked, fetchImpl } = server(200, 404, 0, 500);
    expect(await revokeConnectorTokens({ fetchImpl })).toBe('revoked');
    expect(asked[0]).toMatchObject({ method: 'DELETE', path: '/api/tokens', token: 'session' });
    expect(await revokeConnectorTokens({ fetchImpl })).toBe('unsupported');
    expect(await revokeConnectorTokens({ fetchImpl })).toBe('failed');
    expect(await revokeConnectorTokens({ fetchImpl })).toBe('failed');
  });
});

describe('sending a meal change', () => {
  it('uses the agreed routes', async () => {
    const { asked, fetchImpl } = server(201, 200, 200);
    await sendMealChange({ op: 'add', id: 'a/1', meal: meal('a/1') }, { fetchImpl });
    await sendMealChange({ op: 'edit', id: 'a/1', meal: meal('a/1', 'Mee siam') }, { fetchImpl });
    await sendMealChange({ op: 'delete', id: 'a/1' }, { fetchImpl });
    expect(asked.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /api/meals',
      'PATCH /api/meals/by-client-id/a%2F1',
      'DELETE /api/meals/by-client-id/a%2F1',
    ]);
    expect(asked[0].body).toMatchObject({ clientId: 'a/1', title: 'Laksa', meal_type: 'lunch', date_key: '2026-12-24' });
    expect(asked[1].body).toMatchObject({ title: 'Mee siam', items: [{ name: 'Mee siam', calories: 600 }] });
  });

  it('is finished on 404 or a refusal, and tries again when offline or busy', async () => {
    const send = async (answer: number) => sendMealChange({ op: 'delete', id: 'a' }, server(answer));
    expect(await send(404)).toBe(true);
    expect(await send(400)).toBe(true);
    expect(await send(0)).toBe(false);
    expect(await send(429)).toBe(false);
    expect(await send(503)).toBe(false);
  });

  it('gives up on a change the server keeps failing on', async () => {
    const change: MealChange = { op: 'delete', id: 'a' };
    const { fetchImpl } = server(500, 500, 500, 500, 500);
    const results: boolean[] = [];
    for (let i = 0; i < 5; i += 1) results.push(await sendMealChange(change, { fetchImpl }));
    expect(results).toEqual([false, false, false, false, true]);
  });
});

describe('meal sync', () => {
  const show = (change: MealChange) => `${change.op} ${change.id}${change.op === 'delete' ? '' : ` ${change.meal.title}`}`;
  function setup(saved: MealChange[] = []) {
    const state = { online: true, sent: [] as string[], saved };
    const sync = new MealSync({
      send: async (change) => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        if (state.online) state.sent.push(show(change));
        return state.online;
      },
      load: async () => JSON.parse(JSON.stringify(state.saved)),
      save: async (waiting) => {
        state.saved = JSON.parse(JSON.stringify(waiting));
      },
    });
    return { sync, state };
  }

  it('sends nothing until the connector is on', async () => {
    const { sync, state } = setup();
    sync.push({ op: 'add', id: 'a', meal: meal('a') });
    await sync.flush();
    expect(state.sent).toEqual([]);
  });

  it('keeps log, edit and undo in order', async () => {
    const { sync, state } = setup();
    await sync.start();
    sync.push({ op: 'add', id: 'a', meal: meal('a') });
    sync.push({ op: 'edit', id: 'a', meal: meal('a', 'Big laksa') });
    sync.push({ op: 'edit', id: 'a', meal: meal('a', 'Bigger laksa') });
    await sync.flush();
    sync.push({ op: 'delete', id: 'a' });
    sync.push({ op: 'add', id: 'a', meal: meal('a') });
    await sync.flush();
    expect(state.sent).toEqual(['add a Laksa', 'edit a Bigger laksa', 'delete a', 'add a Laksa']);
  });

  it('keeps offline changes, even after the app closes, and merges them', async () => {
    const { sync, state } = setup();
    state.online = false;
    await sync.start();
    sync.push({ op: 'add', id: 'a', meal: meal('a') });
    await sync.flush();
    sync.push({ op: 'edit', id: 'a', meal: meal('a', 'Mee siam') });
    sync.push({ op: 'edit', id: 'old', meal: meal('old') });
    sync.push({ op: 'delete', id: 'old' });
    await sync.flush();
    expect(state.saved.map(show)).toEqual(['add a Mee siam', 'delete old']);

    const reopened = setup(state.saved);
    await reopened.sync.start();
    await reopened.sync.flush();
    expect(reopened.state.sent).toEqual(['add a Mee siam', 'delete old']);
    expect(reopened.state.saved).toEqual([]);
  });

  it('keeps queueing while the server is asked, and sends it all if that failed', async () => {
    const { sync, state } = setup();
    await sync.start();
    sync.push({ op: 'add', id: 'a', meal: meal('a') });
    const paused = sync.pause();
    sync.push({ op: 'delete', id: 'b' });
    await paused;
    sync.push({ op: 'edit', id: 'a', meal: meal('a', 'Mee siam') });
    await sync.flush();
    expect(state.sent).toEqual(['add a Laksa']);
    expect(state.saved.map(show)).toEqual(['delete b', 'edit a Mee siam']); // Safe if the app closes now.
    sync.resume();
    await sync.flush();
    expect(state.sent).toEqual(['add a Laksa', 'delete b', 'edit a Mee siam']);
  });

  it('stays off when resumed without being on', async () => {
    const { sync, state } = setup();
    await sync.pause();
    sync.push({ op: 'delete', id: 'a' });
    sync.resume();
    await sync.flush();
    expect(state.sent).toEqual([]);
  });

  it('forgets everything once turned off', async () => {
    const { sync, state } = setup();
    state.online = false;
    await sync.start();
    await sync.pause();
    sync.push({ op: 'delete', id: 'a' });
    expect(state.saved.map(show)).toEqual(['delete a']);
    await sync.stop();
    expect(state.saved).toEqual([]);
    state.online = true;
    sync.push({ op: 'delete', id: 'b' });
    await sync.flush();
    expect(state.sent).toEqual([]);
  });
});
