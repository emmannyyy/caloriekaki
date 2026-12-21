import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { api } from './_generated/api';

declare const process: { env: Record<string, string | undefined> };

const http = httpRouter();

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function authenticateBearer(
  ctx: Parameters<Parameters<typeof httpAction>[0]>[0],
  request: Request,
): Promise<{ userKey: string; scopes: string[] } | null> {
  const auth = request.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const rawToken = match[1].trim();
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  return await ctx.runQuery(api.core.resolveApiToken, { tokenHash });
}

function mealsToCsv(meals: Array<{ dateKey: string; mealType: string; title: string; totalCalories: number; totalProteinG: number; totalCarbsG: number; totalFatG: number; uncertaintyPct: number }>): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = 'date,meal_type,title,calories_kcal,protein_g,carbs_g,fat_g,uncertainty_pct';
  const rows = meals.map((m) =>
    [m.dateKey, m.mealType, m.title, m.totalCalories, m.totalProteinG, m.totalCarbsG, m.totalFatG, m.uncertaintyPct]
      .map(esc)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

const MCP_TOOLS = [
  {
    name: 'search_sg_food',
    description: 'Search 2,782 verified Singapore HPB SG FoodID and local chain restaurant nutrition entries.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Food query e.g. "chicken rice", "kopi o kosong", "mcspicy"' },
        chain: { type: 'string', description: 'Optional SG chain filter e.g. "McDonald\'s", "Ya Kun"' },
        limit: { type: 'number', description: 'Max results (default 8)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'log_meal',
    description: 'Log a meal with itemized Singapore calorie & macro breakdown to the user profile.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        meal_type: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
        date_key: { type: 'string', description: 'Optional YYYY-MM-DD (SGT)' },
        notes: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              calories: { type: 'number' },
              proteinG: { type: 'number' },
              carbsG: { type: 'number' },
              fatG: { type: 'number' },
              grams: { type: 'number' },
              source: { type: 'string' },
            },
            required: ['name', 'calories', 'proteinG', 'carbsG', 'fatG'],
          },
        },
      },
      required: ['title', 'meal_type', 'items'],
    },
  },
  {
    name: 'get_daily_summary',
    description: 'Get total calories, macros, remaining budget, and logged meals for a date (SGT).',
    inputSchema: {
      type: 'object',
      properties: {
        date_key: { type: 'string', description: 'Optional YYYY-MM-DD (defaults to today SGT)' },
      },
    },
  },
  {
    name: 'log_habit',
    description: 'Increment or update a daily habit (e.g. "water", "protein", "kosong", "meals").',
    inputSchema: {
      type: 'object',
      properties: {
        habit: { type: 'string' },
        delta: { type: 'number', description: 'Amount to add (default 1)' },
        date_key: { type: 'string' },
      },
      required: ['habit'],
    },
  },
  {
    name: 'get_goals',
    description: 'Fetch daily calorie, macro, water, and meal-reminder targets.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'export_data',
    description: 'Export the user meal & habit history as portable JSON or CSV.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['json', 'csv'], description: 'Default json' },
      },
    },
  },
];

// CORS preflight
for (const path of ['/health', '/mcp', '/ai/analyze', '/api/foods', '/api/summary', '/api/meals', '/api/habits/log', '/api/export', '/api/tokens']) {
  http.route({
    path,
    method: 'OPTIONS',
    handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
  });
}

http.route({
  path: '/health',
  method: 'GET',
  handler: httpAction(async (ctx) => {
    const stats = await ctx.runQuery(api.foods.getStats, {});
    return jsonResponse({
      ok: true,
      service: 'caloriekaki-convex',
      version: '1.0.0',
      foods: stats,
    });
  }),
});

http.route({
  path: '/api/tokens',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => ({}))) as { userKey?: string; label?: string };
    const userKey = (body.userKey || `user_${randomHex(8)}`).trim();
    const label = (body.label || 'Personal AI Agent').trim();
    const rawToken = `ck_live_${randomHex(20)}`;
    const tokenHash = await sha256Hex(rawToken);
    await ctx.runMutation(api.core.registerApiToken, { userKey, label, tokenHash });
    return jsonResponse({ token: rawToken, userKey, label }, 201);
  }),
});

http.route({
  path: '/api/foods',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const q = url.searchParams.get('q') ?? '';
    const chain = url.searchParams.get('chain') ?? undefined;
    const limit = Number(url.searchParams.get('limit') ?? '10');
    const results = await ctx.runQuery(api.foods.searchFoods, {
      query: q,
      chainName: chain,
      limit: Number.isFinite(limit) ? limit : 10,
    });
    return jsonResponse({ count: results.length, items: results });
  }),
});

http.route({
  path: '/api/summary',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const url = new URL(request.url);
    const dateKey = url.searchParams.get('date') ?? undefined;
    const summary = await ctx.runQuery(api.core.getDailySummary, { userKey: auth.userKey, dateKey });
    return jsonResponse(summary);
  }),
});

http.route({
  path: '/api/meals',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const body = (await request.json()) as any;
    const saved = await ctx.runMutation(api.core.logMeal, {
      userKey: auth.userKey,
      title: String(body.title || 'Meal'),
      mealType: String(body.meal_type || body.mealType || 'lunch'),
      dateKey: body.date_key || body.dateKey,
      notes: body.notes,
      items: Array.isArray(body.items) ? body.items : [],
    });
    return jsonResponse(saved, 201);
  }),
});

http.route({
  path: '/api/habits/log',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const body = (await request.json()) as any;
    const res = await ctx.runMutation(api.core.logHabit, {
      userKey: auth.userKey,
      habitNameOrId: String(body.habit || body.habitId || 'water'),
      delta: typeof body.delta === 'number' ? body.delta : 1,
      dateKey: body.date_key || body.dateKey,
    });
    return jsonResponse(res);
  }),
});

http.route({
  path: '/api/export',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const url = new URL(request.url);
    const format = (url.searchParams.get('format') || 'json').toLowerCase();
    const bundle = await ctx.runQuery(api.core.exportUserData, { userKey: auth.userKey });
    if (format === 'csv') {
      return new Response(mealsToCsv(bundle.meals), {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8', ...CORS_HEADERS },
      });
    }
    return jsonResponse(bundle);
  }),
});

// Hosted Streamable HTTP MCP (JSON-RPC 2.0)
http.route({
  path: '/mcp',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) {
      return jsonResponse({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized: Bearer ck_live_... token required' } }, 401);
    }

    const rpc = (await request.json().catch(() => null)) as any;
    if (!rpc || rpc.jsonrpc !== '2.0') {
      return jsonResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' } }, 400);
    }

    if (rpc.method === 'initialize') {
      return jsonResponse({
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          protocolVersion: '2025-03-26',
          serverInfo: { name: 'caloriekaki-mcp', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
    }

    if (rpc.method === 'notifications/initialized') {
      return new Response(null, { status: 202, headers: CORS_HEADERS });
    }

    if (rpc.method === 'tools/list') {
      return jsonResponse({
        jsonrpc: '2.0',
        id: rpc.id,
        result: { tools: MCP_TOOLS },
      });
    }

    if (rpc.method === 'tools/call') {
      const name = rpc.params?.name as string;
      const args = (rpc.params?.arguments ?? {}) as Record<string, any>;
      try {
        let payload: unknown;
        switch (name) {
          case 'search_sg_food':
            payload = await ctx.runQuery(api.foods.searchFoods, {
              query: String(args.query ?? ''),
              chainName: args.chain ? String(args.chain) : undefined,
              limit: typeof args.limit === 'number' ? args.limit : 8,
            });
            break;
          case 'log_meal':
            payload = await ctx.runMutation(api.core.logMeal, {
              userKey: auth.userKey,
              title: String(args.title ?? 'Meal'),
              mealType: String(args.meal_type ?? 'lunch'),
              dateKey: args.date_key ? String(args.date_key) : undefined,
              notes: args.notes ? String(args.notes) : undefined,
              items: Array.isArray(args.items) ? args.items : [],
            });
            break;
          case 'get_daily_summary':
            payload = await ctx.runQuery(api.core.getDailySummary, {
              userKey: auth.userKey,
              dateKey: args.date_key ? String(args.date_key) : undefined,
            });
            break;
          case 'log_habit':
            payload = await ctx.runMutation(api.core.logHabit, {
              userKey: auth.userKey,
              habitNameOrId: String(args.habit ?? 'water'),
              delta: typeof args.delta === 'number' ? args.delta : 1,
              dateKey: args.date_key ? String(args.date_key) : undefined,
            });
            break;
          case 'get_goals':
            payload = await ctx.runQuery(api.core.getGoals, { userKey: auth.userKey });
            break;
          case 'export_data': {
            const bundle = await ctx.runQuery(api.core.exportUserData, { userKey: auth.userKey });
            payload = args.format === 'csv' ? mealsToCsv(bundle.meals) : bundle;
            break;
          }
          default:
            return jsonResponse({
              jsonrpc: '2.0',
              id: rpc.id,
              error: { code: -32601, message: `Unknown tool: ${name}` },
            });
        }
        return jsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2) }],
          },
        });
      } catch (err) {
        return jsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
        });
      }
    }

    return jsonResponse({
      jsonrpc: '2.0',
      id: rpc.id ?? null,
      error: { code: -32601, message: `Method not found: ${rpc.method}` },
    });
  }),
});

// Streaming SSE OpenRouter Proxy (Pro 10/day + 3 free trial scans)
http.route({
  path: '/ai/analyze',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);

    const quota = await ctx.runMutation(api.core.consumeAiScanQuota, { userKey: auth.userKey });
    if (!quota.allowed) {
      return jsonResponse({ error: 'Quota exceeded', reason: quota.reason, tier: quota.tier }, 429);
    }

    const openRouterKey = process.env.OPENROUTER_API_KEY;
    if (!openRouterKey) {
      return jsonResponse({ error: 'OPENROUTER_API_KEY not configured on Convex deployment' }, 503);
    }

    const body = (await request.json()) as Record<string, unknown>;
    const models = [
      (body.model as string) || 'deepseek/deepseek-v4.1-flash',
      'google/gemini-2.5-flash',
    ];

    for (const model of models) {
      const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://caloriekaki.emmanbuilds.com',
          'X-Title': 'CalorieKaki',
        },
        body: JSON.stringify({
          ...body,
          model,
          stream: true,
        }),
      });

      if (upstream.ok && upstream.body) {
        return new Response(upstream.body, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            ...CORS_HEADERS,
          },
        });
      }
    }

    return jsonResponse({ error: 'All OpenRouter upstream models failed' }, 502);
  }),
});

export default http;
