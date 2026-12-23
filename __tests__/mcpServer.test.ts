/// <reference types="jest" />
import {
  createMcpHandler,
  hashApiToken,
  type ApiTokenRecord,
  type DailyGoals,
  type HabitLogRecord,
  type HabitRecord,
  type McpBackendStore,
  type MealRecord,
  type SgFoodRecord,
  type WorkoutRecord,
} from '../supabase/functions/mcp/handler';

/* ------------------------------ test fixtures ----------------------------- */

const TEST_USER_ID = 'user-1';
const API_TOKEN = 'ck_live_test_token_123456';
const TEST_JWT = 'test-supabase-jwt';
// 2026-12-21T04:00:00Z == 2026-12-21 12:00 SGT
const FIXED_NOW = new Date('2026-12-21T04:00:00.000Z');

type StoredMeal = MealRecord & { userId: string };
type StoredHabitLog = HabitLogRecord & { userId: string };

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

class FakeMcpStore implements McpBackendStore {
  tokensByHash = new Map<string, ApiTokenRecord>();
  jwts = new Map<string, string>();

  foods: SgFoodRecord[] = [
    {
      id: 'sg-chicken-rice',
      name: 'Hainanese Chicken Rice',
      aliases: ['chicken rice', 'hainanese chicken rice', 'ji fan'],
      category: 'rice',
      servingDesc: '1 plate',
      servingGrams: 420,
      calories: 620,
      proteinG: 32,
      carbsG: 78,
      fatG: 19,
      fiberG: 2,
      sodiumMg: 900,
      source: 'hpb_sg_foodid',
    },
    {
      id: 'sg-kopi-o-kosong',
      name: 'Kopi O Kosong',
      aliases: ['kopi o', 'black coffee no sugar'],
      category: 'drink',
      servingDesc: '1 cup',
      servingGrams: 250,
      calories: 5,
      proteinG: 0.3,
      carbsG: 0.8,
      fatG: 0,
      source: 'hpb_sg_foodid',
    },
    {
      id: 'sg-subway-chicken',
      name: 'Subway Chicken Teriyaki',
      aliases: ['chicken teriyaki sub'],
      category: 'sandwich',
      servingDesc: '1 sub',
      servingGrams: 300,
      calories: 520,
      proteinG: 36,
      carbsG: 62,
      fatG: 12,
      source: 'sg_chain',
      chainName: 'Subway',
    },
  ];

  meals: StoredMeal[] = [];
  goalsByUser = new Map<string, Partial<DailyGoals>>();
  habitsByUser = new Map<string, HabitRecord[]>();
  habitLogs: StoredHabitLog[] = [];
  workoutsByUser = new Map<string, WorkoutRecord[]>();
  touchedTokenIds: string[] = [];

  constructor() {
    this.goalsByUser.set(TEST_USER_ID, {
      caloriesKcal: 1800,
      proteinG: 130,
      carbsG: 200,
      fatG: 60,
      waterMl: 2500,
      goalMode: 'cut',
      // Intentionally omit reminders to exercise normalizeGoals defaults.
    });
    this.habitsByUser.set(TEST_USER_ID, [
      {
        id: 'habit-water',
        name: 'Drink 2.5L Water',
        icon: '💧',
        targetCount: 8,
        unit: 'cups',
        color: '#3B82F6',
        sortOrder: 0,
        archived: false,
      },
      {
        id: 'habit-protein',
        name: 'Hit Protein Target',
        icon: '🥩',
        targetCount: 1,
        unit: 'day',
        color: '#E85D2A',
        sortOrder: 1,
        archived: false,
      },
      {
        id: 'habit-no-sugar',
        name: 'No Sugary Drinks (Kosong)',
        icon: '🫖',
        targetCount: 1,
        unit: 'day',
        color: '#10B981',
        sortOrder: 2,
        archived: false,
      },
    ]);
    this.workoutsByUser.set(TEST_USER_ID, [
      {
        id: 'workout-1',
        loggedAt: '2026-12-20T00:00:00.000Z',
        dateKey: '2026-12-20',
        title: 'Morning Run',
        activityType: 'run',
        durationMin: 30,
        caloriesBurned: 280,
      },
    ]);
  }

  async findApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
    const record = this.tokensByHash.get(tokenHash);
    return record ? clone(record) : null;
  }

  async touchApiToken(tokenId: string): Promise<void> {
    this.touchedTokenIds.push(tokenId);
  }

  async verifySupabaseJwt(jwt: string): Promise<{ userId: string } | null> {
    const userId = this.jwts.get(jwt);
    return userId ? { userId } : null;
  }

  async searchSgFoods(input: {
    query: string;
    chain?: string;
    limit: number;
  }): Promise<SgFoodRecord[]> {
    const query = input.query.toLowerCase();
    let results = this.foods.filter((food) => {
      const haystack = [food.name, ...food.aliases].join(' ').toLowerCase();
      return haystack.includes(query);
    });
    if (input.chain) {
      const chain = input.chain.toLowerCase();
      results = results.filter(
        (food) => (food.chainName ?? '').toLowerCase() === chain,
      );
    }
    return clone(results.slice(0, input.limit));
  }

  async insertMeal(meal: MealRecord & { userId: string }): Promise<void> {
    this.meals.push(clone(meal));
  }

  private stripMeal(stored: StoredMeal): MealRecord {
    const { userId: _userId, ...meal } = stored;
    return clone(meal);
  }

  async listMealsByDate(
    userId: string,
    dateKey: string,
  ): Promise<MealRecord[]> {
    return this.meals
      .filter((meal) => meal.userId === userId && meal.dateKey === dateKey)
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((meal) => this.stripMeal(meal));
  }

  async listMealDateKeys(userId: string): Promise<string[]> {
    return Array.from(
      new Set(
        this.meals
          .filter((meal) => meal.userId === userId)
          .map((meal) => meal.dateKey),
      ),
    );
  }

  async listAllMeals(userId: string): Promise<MealRecord[]> {
    return this.meals
      .filter((meal) => meal.userId === userId)
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((meal) => this.stripMeal(meal));
  }

  async getGoals(userId: string): Promise<Partial<DailyGoals> | null> {
    const goals = this.goalsByUser.get(userId);
    return goals ? clone(goals) : null;
  }

  async listHabits(userId: string): Promise<HabitRecord[]> {
    return clone(this.habitsByUser.get(userId) ?? []);
  }

  async getHabitLog(
    userId: string,
    habitId: string,
    dateKey: string,
  ): Promise<HabitLogRecord | null> {
    const found = this.habitLogs.find(
      (log) =>
        log.userId === userId &&
        log.habitId === habitId &&
        log.dateKey === dateKey,
    );
    if (!found) return null;
    const { userId: _userId, ...log } = found;
    return clone(log);
  }

  async upsertHabitLog(input: {
    id: string;
    userId: string;
    habitId: string;
    dateKey: string;
    count: number;
    updatedAt: string;
  }): Promise<HabitLogRecord> {
    const index = this.habitLogs.findIndex(
      (log) =>
        log.userId === input.userId &&
        log.habitId === input.habitId &&
        log.dateKey === input.dateKey,
    );
    if (index >= 0) {
      const existing = this.habitLogs[index];
      const updated: StoredHabitLog = {
        ...existing,
        count: input.count,
        updatedAt: input.updatedAt,
      };
      this.habitLogs[index] = updated;
      const { userId: _userId, ...log } = updated;
      return clone(log);
    }
    const created: StoredHabitLog = {
      id: input.id,
      userId: input.userId,
      habitId: input.habitId,
      dateKey: input.dateKey,
      count: input.count,
      updatedAt: input.updatedAt,
    };
    this.habitLogs.push(created);
    const { userId: _userId, ...log } = created;
    return clone(log);
  }

  async listAllHabitLogs(userId: string): Promise<HabitLogRecord[]> {
    return this.habitLogs
      .filter((log) => log.userId === userId)
      .map((log) => {
        const { userId: _userId, ...rest } = log;
        return clone(rest);
      });
  }

  async listWorkouts(userId: string): Promise<WorkoutRecord[]> {
    return clone(this.workoutsByUser.get(userId) ?? []);
  }
}

/* --------------------------------- helpers -------------------------------- */

let store: FakeMcpStore;
let handler: (req: Request) => Promise<Response>;

function authHeaders(token: string = API_TOKEN): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function postMcp(
  body: unknown,
  headers: Record<string, string> = authHeaders(),
  url = 'http://localhost/mcp',
): Promise<Response> {
  return handler(
    new Request(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}

async function callTool(
  name: string,
  args: Record<string, unknown> = {},
): Promise<{
  res: Response;
  body: any;
  result: any;
  payload: any;
}> {
  const res = await postMcp({
    jsonrpc: '2.0',
    id: 42,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const body = (await res.json()) as any;
  return {
    res,
    body,
    result: body.result,
    payload: body.result?.structuredContent,
  };
}

async function logSampleMeal(): Promise<any> {
  const call = await callTool('log_meal', {
    title: 'Chicken Rice Lunch',
    meal_type: 'lunch',
    items: [
      {
        name: 'Hainanese Chicken Rice',
        portion_label: '1 plate',
        grams: 420,
        calories: 620,
        protein_g: 32,
        carbs_g: 78,
        fat_g: 19,
        fiber_g: 2,
        sodium_mg: 900,
        matched_food_id: 'sg-chicken-rice',
        source: 'hpb_sg_foodid',
        confidence: 0.9,
        uncertainty_pct: 8,
      },
      {
        name: 'Kopi O Kosong',
        portion_label: '1 cup',
        grams: 250,
        calories: 5,
        protein_g: 0.3,
        carbs_g: 0.8,
        fat_g: 0,
        source: 'ai_estimate',
        uncertainty_pct: 5,
      },
    ],
    notes: 'no skin',
  });
  return call.payload;
}

beforeEach(async () => {
  store = new FakeMcpStore();
  const tokenHash = await hashApiToken(API_TOKEN);
  store.tokensByHash.set(tokenHash, {
    id: 'token-1',
    userId: TEST_USER_ID,
    label: 'Jest Hermes',
    scopes: ['mcp'],
    revokedAt: null,
  });
  store.jwts.set(TEST_JWT, TEST_USER_ID);
  handler = createMcpHandler(store, { now: () => new Date(FIXED_NOW.getTime()) });
});

/* -------------------------------- auth tests ------------------------------- */

describe('Authentication', () => {
  it('rejects unauthenticated MCP and REST requests with 401', async () => {
    const mcpRes = await handler(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
        }),
      }),
    );
    expect(mcpRes.status).toBe(401);
    const mcpBody = (await mcpRes.json()) as any;
    expect(mcpBody.error).toBe('unauthorized');

    const restRes = await handler(
      new Request('http://localhost/api/summary'),
    );
    expect(restRes.status).toBe(401);
    expect(((await restRes.json()) as any).error).toBe('unauthorized');
  });

  it('rejects malformed, unknown, and revoked API tokens', async () => {
    const badFormat = await handler(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { Authorization: 'Basic abc' },
        body: '{}',
      }),
    );
    expect(badFormat.status).toBe(401);

    const unknownToken = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      authHeaders('ck_live_nope'),
    );
    expect(unknownToken.status).toBe(401);

    const validHash = await hashApiToken(API_TOKEN);
    const record = store.tokensByHash.get(validHash);
    expect(record).toBeDefined();
    record!.revokedAt = '2026-12-20T00:00:00.000Z';

    const revoked = await postMcp({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(revoked.status).toBe(401);
  });

  it('accepts a valid Supabase JWT and updates API token last_used_at', async () => {
    const jwtRes = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      authHeaders(TEST_JWT),
    );
    expect(jwtRes.status).toBe(200);

    const tokenRes = await postMcp({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    expect(tokenRes.status).toBe(200);
    expect(store.touchedTokenIds).toContain('token-1');
  });
});

/* -------------------------------- MCP tests -------------------------------- */

describe('MCP Streamable HTTP (JSON-RPC 2.0)', () => {
  it('handles initialize and notifications/initialized', async () => {
    const initRes = await postMcp({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'jest-mcp-client', version: '1.0.0' },
      },
    });
    expect(initRes.status).toBe(200);
    const initBody = (await initRes.json()) as any;
    expect(initBody.jsonrpc).toBe('2.0');
    expect(initBody.id).toBe(1);
    expect(initBody.result.protocolVersion).toBe('2025-03-26');
    expect(initBody.result.capabilities.tools).toBeDefined();
    expect(initBody.result.serverInfo).toEqual({
      name: 'caloriekaki',
      version: '1.0.0',
    });

    const notificationRes = await postMcp({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notificationRes.status).toBe(202);
    expect(await notificationRes.text()).toBe('');
  });

  it('lists all 6 MCP tools with JSON schemas', async () => {
    const res = await postMcp({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/list',
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    const tools = body.result.tools as Array<any>;
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'export_data',
      'get_daily_summary',
      'get_goals',
      'log_habit',
      'log_meal',
      'search_sg_food',
    ]);
    for (const tool of tools) {
      expect(typeof tool.description).toBe('string');
      expect(tool.inputSchema.type).toBe('object');
    }
    const search = tools.find((tool) => tool.name === 'search_sg_food');
    expect(search.inputSchema.required).toEqual(['query']);
    const logHabit = tools.find((tool) => tool.name === 'log_habit');
    expect(logHabit.inputSchema.required).toEqual(['habit_name_or_id']);
    const exportTool = tools.find((tool) => tool.name === 'export_data');
    expect(exportTool.inputSchema.properties.format.enum).toEqual([
      'json',
      'csv',
    ]);
  });

  it('returns JSON-RPC errors for unknown methods, unknown tools, and bad JSON', async () => {
    const unknownMethod = await postMcp({
      jsonrpc: '2.0',
      id: 9,
      method: 'nope/unknown',
    });
    const methodBody = (await unknownMethod.json()) as any;
    expect(methodBody.error.code).toBe(-32601);

    const unknownTool = await callTool('does_not_exist', {});
    expect(unknownTool.body.error.code).toBe(-32602);
    expect(unknownTool.body.error.message).toContain('Unknown tool');

    const parseError = await handler(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: authHeaders(),
        body: '{not valid json',
      }),
    );
    expect(parseError.status).toBe(400);
    const parseBody = (await parseError.json()) as any;
    expect(parseBody.error.code).toBe(-32700);
  });

  it('calls search_sg_food with fuzzy query, chain, and limit', async () => {
    const call = await callTool('search_sg_food', { query: 'chicken' });
    expect(call.result.isError).toBe(false);
    expect(call.payload.query).toBe('chicken');
    expect(call.payload.count).toBe(2);
    expect(call.payload.results.map((food: any) => food.id).sort()).toEqual([
      'sg-chicken-rice',
      'sg-subway-chicken',
    ]);
    expect(JSON.parse(call.result.content[0].text).count).toBe(2);

    const chainCall = await callTool('search_sg_food', {
      query: 'chicken',
      chain: 'Subway',
      limit: 1,
    });
    expect(chainCall.payload.count).toBe(1);
    expect(chainCall.payload.results[0].chainName).toBe('Subway');

    const missingQuery = await callTool('search_sg_food', { query: '  ' });
    expect(missingQuery.result.isError).toBe(true);
    expect(missingQuery.payload.error).toBe('invalid_arguments');
  });

  it('calls log_meal, computes totals, and stores the meal', async () => {
    const payload = await logSampleMeal();
    expect(payload.dateKey).toBe('2026-12-21');
    expect(payload.meal.mealType).toBe('lunch');
    expect(payload.meal.title).toBe('Chicken Rice Lunch');
    expect(payload.meal.totalCalories).toBe(625);
    expect(payload.meal.totalProteinG).toBe(32.3);
    expect(payload.meal.totalCarbsG).toBe(78.8);
    expect(payload.meal.totalFatG).toBe(19);
    expect(payload.meal.uncertaintyPct).toBe(8);
    expect(payload.meal.notes).toBe('no skin');
    expect(payload.meal.aiProvider).toBe('local_heuristic');
    expect(payload.meal.loggedAt).toBe('2026-12-21T04:00:00.000Z');
    expect(payload.meal.items).toHaveLength(2);
    expect(payload.meal.items[0].matchedFoodId).toBe('sg-chicken-rice');
    expect(payload.meal.items[0].sourceLabel).toBe('HPB Singapore Food ID');
    expect(payload.meal.items[1].source).toBe('ai_estimate');
    expect(payload.meal.items[1].sourceLabel).toBe('AI estimate');
    expect(payload.dayTotals.totalCalories).toBe(625);
    expect(payload.dayTotals.mealCount).toBe(1);
    expect(store.meals).toHaveLength(1);

    const invalid = await callTool('log_meal', {
      title: '',
      meal_type: 'lunch',
      items: [],
    });
    expect(invalid.result.isError).toBe(true);
    expect(invalid.payload.error).toBe('invalid_arguments');
  });

  it('calls get_daily_summary with totals, goals, and streak', async () => {
    await logSampleMeal();
    const call = await callTool('get_daily_summary', {});
    expect(call.result.isError).toBe(false);
    const summary = call.payload;
    expect(summary.dateKey).toBe('2026-12-21');
    expect(summary.mealCount).toBe(1);
    expect(summary.totalCalories).toBe(625);
    expect(summary.totalProteinG).toBe(32.3);
    expect(summary.totalCarbsG).toBe(78.8);
    expect(summary.totalFatG).toBe(19);
    expect(summary.streakDays).toBe(1);
    expect(summary.meals).toHaveLength(1);
    expect(summary.meals[0].title).toBe('Chicken Rice Lunch');
    expect(summary.goals.caloriesKcal).toBe(1800);
    expect(summary.goals.goalMode).toBe('cut');
    expect(summary.goals.reminders.breakfast).toEqual({
      enabled: true,
      hour: 8,
      minute: 30,
    });

    const invalidDate = await callTool('get_daily_summary', {
      date_key: '2026-13-40',
    });
    expect(invalidDate.result.isError).toBe(true);
  });

  it('calls log_habit by name and id, increments, and reports unknown habits', async () => {
    const first = await callTool('log_habit', {
      habit_name_or_id: 'Drink 2.5L Water',
    });
    expect(first.result.isError).toBe(false);
    expect(first.payload.habit.id).toBe('habit-water');
    expect(first.payload.log.id).toBe('habitlog-habit-water-2026-12-21');
    expect(first.payload.log.count).toBe(1);
    expect(first.payload.dateKey).toBe('2026-12-21');

    const second = await callTool('log_habit', {
      habit_name_or_id: 'habit-water',
      delta: 2,
    });
    expect(second.result.isError).toBe(false);
    expect(second.payload.previousCount).toBe(1);
    expect(second.payload.log.count).toBe(3);

    const missing = await callTool('log_habit', {
      habit_name_or_id: 'Go to the gym',
    });
    expect(missing.result.isError).toBe(true);
    expect(missing.payload.error).toBe('habit_not_found');
    expect(missing.payload.availableHabits).toContain('Drink 2.5L Water');
  });

  it('calls get_goals and normalizes partial goals', async () => {
    const call = await callTool('get_goals', {});
    expect(call.result.isError).toBe(false);
    expect(call.payload.isDefault).toBe(false);
    expect(call.payload.goals.caloriesKcal).toBe(1800);
    expect(call.payload.goals.proteinG).toBe(130);
    expect(call.payload.goals.carbsG).toBe(200);
    expect(call.payload.goals.fatG).toBe(60);
    expect(call.payload.goals.waterMl).toBe(2500);
    expect(call.payload.goals.goalMode).toBe('cut');
    expect(call.payload.goals.reminders).toEqual({
      breakfast: { enabled: true, hour: 8, minute: 30 },
      lunch: { enabled: true, hour: 12, minute: 30 },
      dinner: { enabled: true, hour: 19, minute: 0 },
    });
  });

  it('calls export_data in both JSON and CSV formats', async () => {
    await logSampleMeal();
    await callTool('log_habit', { habit_name_or_id: 'habit-protein' });

    const jsonCall = await callTool('export_data', { format: 'json' });
    expect(jsonCall.result.isError).toBe(false);
    const bundle = jsonCall.payload;
    expect(bundle.schemaVersion).toBe('1.0.0');
    expect(bundle.app).toBe('Otterly Fit');
    expect(bundle.exportedAt).toBe('2026-12-21T04:00:00.000Z');
    expect(bundle.goals.proteinG).toBe(130);
    expect(bundle.meals).toHaveLength(1);
    expect(bundle.habits.length).toBeGreaterThanOrEqual(3);
    expect(bundle.habitLogs).toHaveLength(1);
    expect(bundle.habitLogs[0].habitId).toBe('habit-protein');
    expect(bundle.workouts).toHaveLength(1);
    expect(bundle.workouts[0].title).toBe('Morning Run');
    expect(JSON.parse(jsonCall.result.content[0].text).meals[0].title).toBe(
      'Chicken Rice Lunch',
    );

    const csvCall = await callTool('export_data', { format: 'csv' });
    expect(csvCall.result.isError).toBe(false);
    expect(csvCall.payload.format).toBe('csv');
    expect(csvCall.payload.rowCount).toBe(1);
    const lines = (csvCall.result.content[0].text as string).split('\r\n');
    expect(lines[0]).toBe(
      'date,meal_type,title,items,calories,protein,carbs,fat,uncertainty_pct,source',
    );
    expect(lines[1]).toBe(
      '2026-12-21,lunch,Chicken Rice Lunch,Hainanese Chicken Rice; Kopi O Kosong,625,32.3,78.8,19,8,local_heuristic',
    );
  });

  it('also serves the MCP protocol at the Supabase function base path', async () => {
    const res = await postMcp(
      { jsonrpc: '2.0', id: 5, method: 'ping' },
      authHeaders(),
      'https://proj.supabase.co/functions/v1/mcp',
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).result).toEqual({});
  });
});

/* -------------------------------- REST tests ------------------------------- */

describe('REST API', () => {
  it('GET /api/foods returns fuzzy matches and validates q', async () => {
    const res = await handler(
      new Request('http://localhost/api/foods?q=chicken', {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.query).toBe('chicken');
    expect(body.count).toBe(2);

    const missingQ = await handler(
      new Request('http://localhost/api/foods', {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      }),
    );
    expect(missingQ.status).toBe(400);
    expect(((await missingQ.json()) as any).error).toBe('invalid_arguments');
  });

  it('POST /api/meals logs a meal; GET /api/summary returns the daily totals', async () => {
    const postRes = await handler(
      new Request('http://localhost/api/meals', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title: 'Kopi Break',
          meal_type: 'snack',
          items: [
            {
              name: 'Kopi O Kosong',
              calories: 5,
              protein_g: 0.3,
              carbs_g: 0.8,
              fat_g: 0,
              source: 'hpb_sg_foodid',
            },
          ],
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as any;
    expect(created.meal.id).toMatch(/^meal-/);
    expect(created.meal.totalCalories).toBe(5);
    expect(created.dayTotals.mealCount).toBe(1);

    const summaryRes = await handler(
      new Request(
        'http://localhost/api/summary?date_key=2026-12-21',
        { headers: { Authorization: `Bearer ${API_TOKEN}` } },
      ),
    );
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as any;
    expect(summary.dateKey).toBe('2026-12-21');
    expect(summary.mealCount).toBe(1);
    expect(summary.totalCalories).toBe(5);
    expect(summary.goals.caloriesKcal).toBe(1800);

    const badRes = await handler(
      new Request('http://localhost/api/meals', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ title: 'Broken', meal_type: 'lunch' }),
      }),
    );
    expect(badRes.status).toBe(400);
    expect(((await badRes.json()) as any).error).toBe('invalid_arguments');
  });

  it('POST /api/habits/log increments habits and returns 404 for unknown habits', async () => {
    const okRes = await handler(
      new Request('http://localhost/api/habits/log', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          habit_name_or_id: 'Hit Protein Target',
          delta: 1,
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.habit.id).toBe('habit-protein');
    expect(body.log.count).toBe(1);

    const missingRes = await handler(
      new Request('http://localhost/api/habits/log', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ habit_name_or_id: 'Unknown Habit' }),
      }),
    );
    expect(missingRes.status).toBe(404);
    expect(((await missingRes.json()) as any).error).toBe('habit_not_found');
  });

  it('GET /api/export returns JSON bundle and RFC-4180 CSV', async () => {
    await logSampleMeal();

    const jsonRes = await handler(
      new Request('http://localhost/api/export?format=json', {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      }),
    );
    expect(jsonRes.status).toBe(200);
    const bundle = (await jsonRes.json()) as any;
    expect(bundle.app).toBe('Otterly Fit');
    expect(bundle.meals).toHaveLength(1);
    expect(bundle.meals[0].title).toBe('Chicken Rice Lunch');

    const csvRes = await handler(
      new Request('http://localhost/api/export?format=csv', {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      }),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    expect(csvRes.headers.get('content-disposition')).toContain(
      'otterly-fit-export.csv',
    );
    const csvText = await csvRes.text();
    expect(csvText.split('\r\n')[0]).toBe(
      'date,meal_type,title,items,calories,protein,carbs,fat,uncertainty_pct,source',
    );
    expect(csvText).toContain('Chicken Rice Lunch');

    const badFormat = await handler(
      new Request('http://localhost/api/export?format=xlsx', {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      }),
    );
    expect(badFormat.status).toBe(400);
  });

  it('supports the Supabase function prefix and rejects bad methods/routes', async () => {
    const prefixed = await handler(
      new Request(
        'https://proj.supabase.co/functions/v1/mcp/api/summary',
        { headers: { Authorization: `Bearer ${TEST_JWT}` } },
      ),
    );
    expect(prefixed.status).toBe(200);

    const wrongMethod = await handler(
      new Request('http://localhost/api/summary', {
        method: 'POST',
        headers: authHeaders(),
      }),
    );
    expect(wrongMethod.status).toBe(405);

    const notFound = await handler(
      new Request('http://localhost/api/nope', {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      }),
    );
    expect(notFound.status).toBe(404);
  });
});
