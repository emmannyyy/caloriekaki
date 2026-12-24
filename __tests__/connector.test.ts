/// <reference types="jest" />
import {
  AGENT_MEAL_MODEL,
  createConnectorToken,
  fetchMealChanges,
  fetchServerGoals,
  GoalsSync,
  MealPuller,
  MealSync,
  parseMealChangesResponse,
  parseRemoteMeal,
  revokeConnectorTokens,
  sendGoals,
  sendMealChange,
  type GoalsSyncState,
  type MealChange,
  type MealChangesPage,
  type MealPullState,
  type ServerGoalsState,
} from '../src/services/connector';
import { clearAllSecureKeys, getCloudSessionToken, setCloudSessionToken, setCloudUserKey } from '../src/services/secureKeys';
import type { DailyGoals, MealLog } from '../src/types';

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

  it('reports server updatedAt through onAck for adds and edits', async () => {
    const acked: Array<[string, number]> = [];
    const { fetchImpl } = server([201, { id: 's1', updatedAt: 1700000001000 }], [200, { id: 's1', updatedAt: 1700000002000 }], [200, { ok: true, deleted: true }]);
    const onAck = (id: string, at: number) => acked.push([id, at]);
    await sendMealChange({ op: 'add', id: 'a1', meal: meal('a1') }, { fetchImpl, onAck });
    await sendMealChange({ op: 'edit', id: 'a1', meal: meal('a1', 'Updated') }, { fetchImpl, onAck });
    await sendMealChange({ op: 'delete', id: 'a1' }, { fetchImpl, onAck });
    expect(acked).toEqual([
      ['a1', 1700000001000],
      ['a1', 1700000002000],
    ]);
  });
});

describe('validating untrusted server meals', () => {
  const NOW = Date.parse('2026-12-24T04:00:00Z');

  it('clamps numbers, truncates long text, drops invalid items and ignores photo/cost', () => {
    const parsed = parseRemoteMeal(
      {
        id: 'meal_1',
        origin: 'agent',
        dateKey: '2026-12-24',
        loggedAt: 'not-a-date',
        mealType: 'MIDNIGHT',
        title: 'x'.repeat(500),
        notes: 'n'.repeat(5000),
        photoUri: 'file:///evil',
        costSgd: 99,
        updatedAt: 9e18,
        items: [
          { name: '', calories: 100 },
          ...Array.from({ length: 45 }, (_, i) => ({
            name: `item-${i}-${'a'.repeat(300)}`,
            calories: i === 0 ? -50 : i === 1 ? 999999 : 100,
            proteinG: i === 0 ? Number.NaN : 10,
            carbsG: 9000,
            fatG: -2,
            grams: 999999,
            portionLabel: 'p'.repeat(300),
            source: 'weird_source',
            confidence: 5,
            uncertaintyPct: 500,
          })),
        ],
      },
      NOW,
    );
    expect(parsed).not.toBeNull();
    const m = parsed!.meal!;
    expect(m.title).toHaveLength(200);
    expect(m.notes).toHaveLength(2000);
    expect(m.mealType).toBe('lunch');
    expect(m.loggedAt).toBe('2026-12-24T12:00:00+08:00');
    expect(m.photoUri).toBeUndefined();
    expect(m.costSgd).toBeUndefined();
    expect(m.aiModel).toBe(AGENT_MEAL_MODEL);
    expect(parsed!.updatedAt).toBe(NOW + 86_400_000);
    expect(m.items).toHaveLength(39);
    expect(m.items[0].name).toHaveLength(200);
    expect(m.items[0].portionLabel).toHaveLength(200);
    expect(m.items[0].calories).toBe(0); // empty-name item dropped; -50 clamped to 0
    expect(m.items[0].proteinG).toBe(0); // NaN clamped to 0
    expect(m.items[0].carbsG).toBe(5000); // 9000 clamped to 5000
    expect(m.items[0].fatG).toBe(0); // -2 clamped to 0
    expect(m.items[0].grams).toBe(50_000);
    expect(m.items[1].calories).toBe(20_000); // 999999 clamped to 20000
    expect(m.items[0].source).toBe('ai_estimate');
    expect(m.items[0].confidence).toBe(1);
    expect(m.items[0].uncertaintyPct).toBe(100);
    expect(m.totalCalories).toBe(m.items.reduce((sum, item) => sum + item.calories, 0));
  });

  it('rejects bad ids, bad dates and non-objects', () => {
    expect(parseRemoteMeal(null, NOW)).toBeNull();
    expect(parseRemoteMeal({ id: '../bad', dateKey: '2026-12-24' }, NOW)).toBeNull();
    expect(parseRemoteMeal({ id: 'm1', dateKey: '2026-02-31' }, NOW)).toBeNull();
    expect(parseRemoteMeal({ id: 'm1', dateKey: 'today' }, NOW)).toBeNull();
    expect(parseRemoteMeal({ id: 'm1', dateKey: '1999-01-01' }, NOW)).toBeNull();
    expect(parseRemoteMeal({ id: 'm1', dateKey: '2999-01-01' }, NOW)).toBeNull();
  });

  it('guards against invalid or stalled cursors', () => {
    expect(parseMealChangesResponse('nope', 's:1', NOW)).toBeNull();
    expect(parseMealChangesResponse({ meals: [], nextCursor: 'bad cursor', hasMore: true }, 's:1', NOW)).toEqual({
      changes: [],
      nextCursor: 's:1',
      hasMore: false,
    });
    expect(parseMealChangesResponse({ meals: [], nextCursor: 's:5', hasMore: true }, 's:5', NOW)).toEqual({
      changes: [],
      nextCursor: 's:5',
      hasMore: false,
    });
  });

  it('fetches changes with phone session token and cursor', async () => {
    const { asked, fetchImpl } = server(
      [
        200,
        {
          meals: [{ id: 'meal_a', origin: 'agent', dateKey: '2026-12-24', title: 'Chicken rice', mealType: 'lunch', items: [{ name: 'Chicken rice', calories: 600, proteinG: 30, carbsG: 70, fatG: 20 }], updatedAt: 1000 }],
          nextCursor: 's:1',
          hasMore: false,
        },
      ],
      0,
    );
    const page = await fetchMealChanges('s:0', { fetchImpl });
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/meals/changes', token: 'session' });
    expect(page?.nextCursor).toBe('s:1');
    expect(page?.changes[0].meal?.aiModel).toBe(AGENT_MEAL_MODEL);
    expect(await fetchMealChanges('s:1', { fetchImpl })).toBeNull();
  });
});

describe('meal puller', () => {
  const remote = (
    id: string,
    overrides: Partial<{
      clientId: string;
      origin: 'phone' | 'agent';
      lastEditedBy: 'phone' | 'agent';
      title: string;
      calories: number;
      updatedAt: number;
      deleted: boolean;
    }> = {},
  ) =>
    parseRemoteMeal({
      id,
      ...(overrides.clientId ? { clientId: overrides.clientId } : {}),
      origin: overrides.origin ?? (overrides.clientId ? 'phone' : 'agent'),
      ...(overrides.lastEditedBy ? { lastEditedBy: overrides.lastEditedBy } : {}),
      dateKey: '2026-12-24',
      loggedAt: '2026-12-24T04:00:00Z',
      mealType: 'lunch',
      title: overrides.title ?? 'Chicken rice',
      items: [{ name: overrides.title ?? 'Chicken rice', calories: overrides.calories ?? 600, proteinG: 30, carbsG: 65, fatG: 18 }],
      updatedAt: overrides.updatedAt ?? 1000,
      deleted: overrides.deleted === true,
    })!;

  function setup(options: { initialMeals?: MealLog[]; saved?: MealPullState; pages?: Record<string, MealChangesPage | null> } = {}) {
    let clock = 5000;
    const local = new Map<string, MealLog>((options.initialMeals ?? []).map((m) => [m.id, { ...m }]));
    let savedState: MealPullState = options.saved
      ? JSON.parse(JSON.stringify(options.saved))
      : { cursor: '', deletedIds: [], editedAt: {}, ackAt: {} };
    const pending = new Set<string>();
    const pages: Record<string, MealChangesPage | null> = { ...(options.pages ?? {}) };
    const events: string[] = [];
    const fetchCalls: string[] = [];
    let appliedCount = 0;

    const puller = new MealPuller({
      fetchPage: async (since) => {
        fetchCalls.push(since);
        await new Promise((resolve) => setTimeout(resolve, 2));
        return pages[since] ?? null;
      },
      flushOutbox: async () => {
        events.push('flush');
      },
      hasPending: (id) => pending.has(id),
      getMeal: async (id) => local.get(id) ?? null,
      saveMeal: async (m) => {
        events.push(`save:${m.id}:${m.title}`);
        local.set(m.id, { ...m });
      },
      deleteMeal: async (id) => {
        events.push(`delete:${id}`);
        local.delete(id);
      },
      loadState: async () => JSON.parse(JSON.stringify(savedState)),
      saveState: async (next) => {
        savedState = JSON.parse(JSON.stringify(next));
      },
      onApplied: () => {
        appliedCount += 1;
      },
      now: () => clock,
    });

    return {
      puller,
      local,
      pending,
      pages,
      events,
      fetchCalls,
      getSaved: () => savedState,
      getAppliedCount: () => appliedCount,
      setClock: (v: number) => {
        clock = v;
      },
    };
  }

  it('does nothing while the connector is off', async () => {
    const h = setup({ pages: { '': { changes: [remote('agent_1')], nextCursor: 's:1', hasMore: false } } });
    expect(await h.puller.pull()).toBe(0);
    expect(h.fetchCalls).toEqual([]);
    expect(h.local.size).toBe(0);
  });

  it('saves an agent meal once even if fetched twice, and skips phone-origin echoes', async () => {
    const phoneMeal: MealLog = {
      ...meal('p1', 'My laksa'),
      photoUri: 'file:///laksa.jpg',
      costSgd: 6.5,
      aiProvider: 'local_heuristic',
      aiModel: 'sg-food-db',
      loggedAt: '2026-12-24T04:00:00Z',
      uncertaintyPct: 10,
      totalCalories: 600,
      totalProteinG: 20,
      totalCarbsG: 70,
      totalFatG: 25,
    };
    const h = setup({
      initialMeals: [phoneMeal],
      pages: {
        '': { changes: [remote('srv_p1', { clientId: 'p1', origin: 'phone', title: 'Server copy', updatedAt: 2000 }), remote('agent_1', { title: 'Chicken rice', updatedAt: 2000 })], nextCursor: 's:2', hasMore: false },
        's:2': { changes: [remote('agent_1', { title: 'Chicken rice', updatedAt: 2000 })], nextCursor: 's:2', hasMore: false },
      },
    });
    await h.puller.start();
    expect(await h.puller.pull()).toBe(1);
    expect(h.events[0]).toBe('flush'); // always flushes outbox before pulling
    expect(h.local.get('p1')?.title).toBe('My laksa');
    expect(h.local.get('p1')?.photoUri).toBe('file:///laksa.jpg');
    expect(h.local.get('agent_1')?.aiModel).toBe(AGENT_MEAL_MODEL);
    expect(h.getAppliedCount()).toBe(1);

    // Second fetch returns the exact same agent meal: skipped.
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.size).toBe(2);
    expect(h.getAppliedCount()).toBe(1);
  });

  it('never resurrects a meal deleted on the phone', async () => {
    const h = setup({
      pages: {
        '': { changes: [remote('agent_1', { updatedAt: 1000 })], nextCursor: 's:1', hasMore: false },
      },
    });
    await h.puller.start();
    expect(await h.puller.pull()).toBe(1);

    // Phone deletes agent_1; even if a stale/retried page still returns it, it must not come back.
    h.local.delete('agent_1');
    h.puller.recordDelete('agent_1');
    h.pages['s:1'] = { changes: [remote('agent_1', { updatedAt: 9000 })], nextCursor: 's:2', hasMore: false };
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.has('agent_1')).toBe(false);
    expect(h.getSaved().deletedIds).toContain('agent_1');

    // Turning off and back on still remembers the tombstone.
    await h.puller.stop();
    await h.puller.start();
    h.pages['s:2'] = { changes: [remote('agent_1', { updatedAt: 10000 })], nextCursor: 's:3', hasMore: false };
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.has('agent_1')).toBe(false);
  });

  it('brings back only meals from the agent, never one deleted on the phone while the connector was off', async () => {
    const h = setup({
      pages: {
        '': {
          changes: [
            remote('srv_p1', { clientId: 'p1', origin: 'phone', title: 'Kaya toast', updatedAt: 1000 }),
            remote('agent_1', { origin: 'agent', title: 'Chicken rice', updatedAt: 1100 }),
          ],
          nextCursor: 's:2',
          hasMore: false,
        },
      },
    });
    await h.puller.start();
    expect(await h.puller.pull()).toBe(1);
    expect(h.local.has('p1')).toBe(false);
    expect(h.local.get('agent_1')?.aiModel).toBe(AGENT_MEAL_MODEL);
  });

  it('handles offline and retry halfway without duplicating page 1', async () => {
    const h = setup({
      pages: {
        '': { changes: [remote('agent_1', { updatedAt: 1000 })], nextCursor: 's:1', hasMore: true },
        's:1': null, // network drops on page 2
      },
    });
    await h.puller.start();
    expect(await h.puller.pull()).toBe(1);
    expect(h.getSaved().cursor).toBe('s:1');
    expect(h.local.has('agent_1')).toBe(true);

    // Offline next try changes nothing.
    h.pages['s:1'] = null;
    expect(await h.puller.pull()).toBe(0);
    expect(h.getSaved().cursor).toBe('s:1');

    // Network returns; resumes at s:1.
    h.pages['s:1'] = { changes: [remote('agent_2', { updatedAt: 2000 })], nextCursor: 's:2', hasMore: false };
    expect(await h.puller.pull()).toBe(1);
    expect(h.getSaved().cursor).toBe('s:2');
    expect(Array.from(h.local.keys()).sort()).toEqual(['agent_1', 'agent_2']);
  });

  it('runs two quick opens as a single pull', async () => {
    const h = setup({
      pages: {
        '': { changes: [remote('agent_1', { updatedAt: 1000 })], nextCursor: 's:1', hasMore: false },
      },
    });
    await h.puller.start();
    const [a, b] = await Promise.all([h.puller.pull(), h.puller.pull()]);
    expect(a).toBe(1);
    expect(b).toBe(1);
    expect(h.fetchCalls).toEqual(['']);
  });

  it('applies newer agent edits and deletes unless the phone changed the meal since or has a pending change', async () => {
    const h = setup({
      pages: {
        '': { changes: [remote('agent_1', { title: 'V1', updatedAt: 1000 }), remote('agent_2', { title: 'A2', updatedAt: 1000 })], nextCursor: 's:2', hasMore: false },
      },
    });
    await h.puller.start();
    await h.puller.pull();

    // Add local photo/cost to agent_1 to verify agent edit keeps them.
    h.local.set('agent_1', { ...h.local.get('agent_1')!, photoUri: 'file:///a1.jpg', costSgd: 5 });

    // Newer agent edit applies and preserves photo/cost.
    h.pages['s:2'] = { changes: [remote('agent_1', { title: 'V2', updatedAt: 2000, lastEditedBy: 'agent' })], nextCursor: 's:3', hasMore: false };
    expect(await h.puller.pull()).toBe(1);
    expect(h.local.get('agent_1')?.title).toBe('V2');
    expect(h.local.get('agent_1')?.photoUri).toBe('file:///a1.jpg');
    expect(h.local.get('agent_1')?.costSgd).toBe(5);

    // Phone edits agent_1 at 3000; older server edit (2500) must be skipped, and acked echo (3050) must be skipped.
    h.setClock(3000);
    h.puller.recordEdit('agent_1');
    h.puller.recordAck('agent_1', 3050);
    h.local.set('agent_1', { ...h.local.get('agent_1')!, title: 'Phone edit' });
    h.pages['s:3'] = {
      changes: [
        remote('agent_1', { title: 'Stale agent edit', updatedAt: 2500, lastEditedBy: 'agent' }),
        remote('agent_1', { title: 'Echo of phone edit', updatedAt: 3050, lastEditedBy: 'phone' }),
      ],
      nextCursor: 's:4',
      hasMore: false,
    };
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.get('agent_1')?.title).toBe('Phone edit');

    // Pending outbox change blocks agent delete.
    h.pending.add('agent_2');
    h.pages['s:4'] = { changes: [remote('agent_2', { deleted: true, updatedAt: 4000 })], nextCursor: 's:5', hasMore: false };
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.has('agent_2')).toBe(true);

    // Once outbox is clear, newer agent delete removes it.
    h.pending.delete('agent_2');
    h.pages['s:5'] = { changes: [remote('agent_2', { deleted: true, updatedAt: 5000 })], nextCursor: 's:6', hasMore: false };
    expect(await h.puller.pull()).toBe(1);
    expect(h.local.has('agent_2')).toBe(false);

    // Older agent delete after a phone edit is ignored.
    h.pages['s:6'] = { changes: [remote('agent_1', { deleted: true, updatedAt: 2999 })], nextCursor: 's:7', hasMore: false };
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.has('agent_1')).toBe(true);

    // reset() clears cursor and tombstones.
    await h.puller.reset();
    expect(h.getSaved()).toEqual({ cursor: '', deletedIds: [], editedAt: {}, ackAt: {} });
  });

  it('handles agent edits/deletes of phone meals, keeps photos, handles both-sides deletes, and accepts build 24 tombstones', async () => {
    const phoneMeal: MealLog = {
      ...meal('p1', 'Chicken rice'),
      photoUri: 'file:///p1.jpg',
      photoUris: ['file:///p1.jpg', 'file:///p1b.jpg'],
      costSgd: 5.5,
      aiProvider: 'local_heuristic',
      aiModel: 'sg-food-db',
      loggedAt: '2026-12-24T04:00:00Z',
      uncertaintyPct: 10,
      totalCalories: 600,
      totalProteinG: 30,
      totalCarbsG: 65,
      totalFatG: 18,
    };
    const bothDeleted: MealLog = { ...phoneMeal, id: 'p2', title: 'Toast' };
    const h = setup({ initialMeals: [phoneMeal, bothDeleted] });
    await h.puller.start();
    h.puller.recordAck('p1', 1000);

    // Agent edits phone-logged meal p1 -> applied, photos and cost preserved.
    h.pages[''] = {
      changes: [remote('srv_p1', { clientId: 'p1', origin: 'phone', lastEditedBy: 'agent', title: 'Steamed chicken rice', calories: 520, updatedAt: 2000 })],
      nextCursor: 's:1',
      hasMore: false,
    };
    expect(await h.puller.pull()).toBe(1);
    expect(h.local.get('p1')?.title).toBe('Steamed chicken rice');
    expect(h.local.get('p1')?.totalCalories).toBe(520);
    expect(h.local.get('p1')?.photoUri).toBe('file:///p1.jpg');
    expect(h.local.get('p1')?.photoUris).toEqual(['file:///p1.jpg', 'file:///p1b.jpg']);
    expect(h.local.get('p1')?.costSgd).toBe(5.5);

    // Both sides delete p2 -> skipped cleanly with no error or double-delete.
    h.local.delete('p2');
    h.puller.recordDelete('p2');
    const build24PhoneTombstone = parseRemoteMeal({
      id: 'srv_p2',
      clientId: 'p2',
      origin: 'phone',
      lastEditedBy: 'agent',
      updatedAt: 3000,
      deleted: true,
    })!;
    expect(build24PhoneTombstone).toEqual({
      localId: 'p2',
      serverId: 'srv_p2',
      origin: 'phone',
      lastEditedBy: 'agent',
      updatedAt: 3000,
      deleted: true,
    });
    h.pages['s:1'] = { changes: [build24PhoneTombstone], nextCursor: 's:2', hasMore: false };
    expect(await h.puller.pull()).toBe(0);
    expect(h.getSaved().cursor).toBe('s:2');
    expect(h.events.filter((e) => e === 'delete:p2')).toEqual([]);

    // Phone edits p1 at 4000; agent delete at 3500 loses (phone wins, not tombstoned).
    h.setClock(4000);
    h.puller.recordEdit('p1');
    h.pages['s:2'] = {
      changes: [parseRemoteMeal({ id: 'srv_p1', clientId: 'p1', origin: 'phone', lastEditedBy: 'agent', updatedAt: 3500, deleted: true })!],
      nextCursor: 's:3',
      hasMore: false,
    };
    expect(await h.puller.pull()).toBe(0);
    expect(h.local.has('p1')).toBe(true);
    expect(h.getSaved().deletedIds).not.toContain('p1');

    // Agent deletes p1 at 5000 (newer than phone edit at 4000) -> removed and tombstoned.
    h.pages['s:3'] = {
      changes: [parseRemoteMeal({ id: 'srv_p1', clientId: 'p1', origin: 'phone', lastEditedBy: 'agent', updatedAt: 5000, deleted: true })!],
      nextCursor: 's:4',
      hasMore: false,
    };
    expect(await h.puller.pull()).toBe(1);
    expect(h.local.has('p1')).toBe(false);
    expect(h.getSaved().deletedIds).toContain('p1');

    // Tombstone for an unknown agent meal records it so a stale replay won't resurrect it.
    h.pages['s:4'] = {
      changes: [parseRemoteMeal({ id: 'agent_gone', origin: 'agent', lastEditedBy: 'agent', updatedAt: 6000, deleted: true })!],
      nextCursor: 's:5',
      hasMore: false,
    };
    expect(await h.puller.pull()).toBe(0);
    expect(h.getSaved().deletedIds).toContain('agent_gone');
  });
});

describe('goals sync', () => {
  const makeGoals = (overrides: Partial<DailyGoals> = {}): DailyGoals => ({
    caloriesKcal: 1850,
    proteinG: 140,
    carbsG: 190,
    fatG: 58,
    waterMl: 2500,
    goalMode: 'cut',
    reminders: {
      breakfast: { enabled: true, hour: 8, minute: 30 },
      lunch: { enabled: true, hour: 12, minute: 30 },
      dinner: { enabled: true, hour: 19, minute: 0 },
    },
    ...overrides,
  });

  function setup(serverState: ServerGoalsState | null = { goalsKnown: false, goals: null, updatedAt: 0 }) {
    let clock = 10_000;
    let online = true;
    let saved: GoalsSyncState = { syncedKey: '', localUpdatedAt: 0, serverUpdatedAt: 0 };
    let remote = serverState;
    const sent: Array<{ goals: DailyGoals; updatedAt: number }> = [];
    let fetches = 0;

    const sync = new GoalsSync({
      fetch: async () => {
        fetches += 1;
        return online ? remote : null;
      },
      send: async (goals, updatedAt) => {
        if (!online) return null;
        sent.push({ goals, updatedAt });
        remote = {
          goalsKnown: true,
          goals: {
            caloriesKcal: goals.caloriesKcal,
            proteinG: goals.proteinG,
            carbsG: goals.carbsG,
            fatG: goals.fatG,
            waterMl: goals.waterMl,
            goalMode: goals.goalMode,
          },
          updatedAt,
        };
        return { updatedAt };
      },
      loadState: async () => JSON.parse(JSON.stringify(saved)),
      saveState: async (next) => {
        saved = JSON.parse(JSON.stringify(next));
      },
      now: () => clock,
    });

    return {
      sync,
      sent,
      getFetches: () => fetches,
      getSaved: () => saved,
      setOnline: (v: boolean) => {
        online = v;
      },
      setRemote: (v: ServerGoalsState | null) => {
        remote = v;
      },
      setClock: (v: number) => {
        clock = v;
      },
    };
  }

  it('uses /api/goals with session auth and handles errors', async () => {
    const { asked, fetchImpl } = server(
      [200, { goalsKnown: false, goals: null, updatedAt: null }],
      [200, { ok: true, updated: true, updatedAt: 12345 }],
      404,
      500,
    );
    expect(await fetchServerGoals({ fetchImpl })).toEqual({ goalsKnown: false, goals: null, updatedAt: 0 });
    expect(await sendGoals(makeGoals(), 12345, { fetchImpl })).toEqual({ updatedAt: 12345 });
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/goals', token: 'session' });
    expect(asked[1]).toMatchObject({ method: 'PUT', path: '/api/goals', token: 'session' });
    expect(asked[1].body).toEqual({
      caloriesKcal: 1850,
      proteinG: 140,
      carbsG: 190,
      fatG: 58,
      waterMl: 2500,
      goalMode: 'cut',
      updatedAt: 12345,
    });
    expect(await sendGoals(makeGoals(), 12346, { fetchImpl })).toEqual({ updatedAt: 0, unsupported: true });
    expect(await sendGoals(makeGoals(), 12347, { fetchImpl })).toBeNull();
  });

  it('does nothing while off, pushes on enable and goal changes, skips reminder-only saves, and syncs older server copies', async () => {
    const h = setup();
    const g1 = makeGoals();

    // Off -> nothing sent.
    await h.sync.push(g1, { force: true });
    await h.sync.sync(g1);
    expect(h.sent).toHaveLength(0);
    expect(h.getFetches()).toBe(0);

    // Turned on -> force pushes immediately.
    await h.sync.start();
    await h.sync.push(g1, { force: true });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].goals.caloriesKcal).toBe(1850);

    // Reminder-only edit with same targets -> skipped.
    await h.sync.push(makeGoals({ reminders: { ...g1.reminders, breakfast: { enabled: false, hour: 9, minute: 0 } } }));
    expect(h.sent).toHaveLength(1);

    // App open when server already matches -> no PUT.
    await h.sync.sync(g1);
    expect(h.getFetches()).toBe(1);
    expect(h.sent).toHaveLength(1);

    // Offline goal change fails cleanly; next open pushes it.
    const g2 = makeGoals({ caloriesKcal: 1700, proteinG: 150 });
    h.setOnline(false);
    h.setClock(20_000);
    await h.sync.push(g2);
    expect(h.sent).toHaveLength(1);
    h.setOnline(true);
    await h.sync.sync(g2);
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1].goals.caloriesKcal).toBe(1700);

    // Server copy missing or older -> sync pushes current goals.
    h.setRemote({ goalsKnown: false, goals: null, updatedAt: 0 });
    await h.sync.sync(g2);
    expect(h.sent).toHaveLength(3);

    // Turning off stops syncing and clears state.
    await h.sync.stop();
    expect(h.getSaved()).toEqual({ syncedKey: '', localUpdatedAt: 0, serverUpdatedAt: 0 });
    await h.sync.push(makeGoals({ caloriesKcal: 2100 }));
    expect(h.sent).toHaveLength(3);
  });
});
