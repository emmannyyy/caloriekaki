/// <reference types="jest" />

// Avoid loading Convex's ESM generated modules when unit-testing convex/http helpers.
jest.mock('../convex/_generated/server', () => ({
  httpAction: (handler: unknown) => handler,
}));
jest.mock('../convex/_generated/api', () => {
  const proxy: unknown = new Proxy({}, { get: () => proxy });
  return { api: proxy, internal: proxy };
});

import {
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENROUTER_FALLBACK_MODEL,
  buildGeminiModelChain,
  shouldFallbackGeminiModel,
  AiEngineError,
} from '../src/ai/analyzer';
import {
  sendCoachMessage,
  COACH_DEFAULT_OPENROUTER_MODEL,
  COACH_DEFAULT_PHOTO_PROMPT,
  COACH_TOOL_DEFINITIONS,
  getCoachGeminiTools,
  mimeToAudioFormat,
} from '../src/ai/coachChat';
import { COACH_SYSTEM_PROMPT } from '../src/ai/prompts';
import { parseSseText } from '../src/ai/sseParser';
import { getSoundEnabled, setSoundEnabled } from '../src/services/feedback';
import {
  appendCoachMessages,
  buildCoachMemoryPrompt,
  clearAllCoachMemory,
  clearCoachHistory,
  compactConversationIfNeeded,
  deleteCoachFact,
  loadCoachMemory,
  saveCoachFact,
  buildCoachMemoryPrompt as buildMemoryPromptAlias,
} from '../src/services/coachMemory';
import {
  DEFAULT_CONVEX_SITE_URL,
  buildFallbackOnboardingPlan,
  ensureCloudSession,
  fetchCloudUsage,
  generateAiOnboardingPlan,
  getCachedOnboardingPlan,
  type PersonalizedAiPlan,
} from '../src/services/cloudSession';
import {
  clearAllSecureKeys,
  getCloudDeviceId,
  getCloudSessionToken,
  getCloudUserKey,
  getOnboardingPlanJson,
  getSoundEffectsEnabled,
  getTrialStartedAt,
  setCloudSessionToken,
  setCloudUserKey,
  setOnboardingPlanJson,
  setSoundEffectsEnabled,
  setTrialStartedAt,
  testGeminiApiKey,
} from '../src/services/secureKeys';
import {
  callUpstreamLlm,
  MAX_MEDIA_PARTS,
  type UpstreamLlmRequest,
} from '../convex/http';
import type { SgFoodItem, UserBiometrics } from '../src/types';

/* -------------------------------------------------------------------------- */
/* Fixtures & helpers                                                         */
/* -------------------------------------------------------------------------- */

const CHICKEN_RICE: SgFoodItem = {
  id: 'hpb_chicken_rice_001',
  name: 'Roasted Chicken Rice',
  aliases: ['chicken rice', 'roasted chicken rice'],
  category: 'Hawker · Rice',
  servingDesc: '1 plate (420 g)',
  servingGrams: 420,
  calories: 607,
  proteinG: 32,
  carbsG: 74,
  fatG: 18,
  fiberG: 2.1,
  sodiumMg: 900,
  source: 'hpb_sg_foodid',
};

const KOPI_O_KOSONG: SgFoodItem = {
  id: 'hpb_kopi_o_kosong_001',
  name: 'Kopi O Kosong',
  aliases: ['kopi o kosong'],
  category: 'Drink · Kopitiam',
  servingDesc: '1 cup (240 ml)',
  servingGrams: 240,
  calories: 3,
  proteinG: 0.2,
  carbsG: 0.5,
  fatG: 0.1,
  source: 'hpb_sg_foodid',
};

const BIOMETRICS: UserBiometrics = {
  sex: 'male',
  age: 30,
  heightCm: 175,
  currentWeightKg: 78,
  targetWeightKg: 72,
  activityLevel: 'moderate',
  goalType: 'lose_fat',
  weeklyRateKg: -0.5,
  trainingStyles: ['gym', 'hyrox'],
  sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: true },
  eatBackWorkouts: false,
  bmrKcal: 1700,
  tdeeKcal: 2600,
  projectedWeeks: 12,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function openAiCompletion(
  content: string | null,
  toolCalls?: Array<{ id?: string; name: string; arguments: Record<string, unknown> | string }>,
): Record<string, unknown> {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 1766281800,
    model: 'deepseek-v4.1-flash',
    choices: [
      {
        index: 0,
        finish_reason: toolCalls && toolCalls.length > 0 ? 'tool_calls' : 'stop',
        message: {
          role: 'assistant',
          content,
          ...(toolCalls && toolCalls.length > 0
            ? {
                tool_calls: toolCalls.map((call, index) => ({
                  id: call.id ?? `call_${index}`,
                  type: 'function',
                  function: {
                    name: call.name,
                    arguments:
                      typeof call.arguments === 'string'
                        ? call.arguments
                        : JSON.stringify(call.arguments),
                  },
                })),
              }
            : {}),
        },
      },
    ],
  };
}

function geminiCompletion(options: {
  text?: string;
  functionCalls?: Array<{ name: string; args: Record<string, unknown> }>;
}): Record<string, unknown> {
  return {
    candidates: [
      {
        index: 0,
        finishReason: 'STOP',
        content: {
          role: 'model',
          parts: [
            ...(options.text ? [{ text: options.text }] : []),
            ...(options.functionCalls ?? []).map((call) => ({
              functionCall: { name: call.name, args: call.args },
            })),
          ],
        },
      },
    ],
  };
}

async function withMockFetch<T>(
  mock: (url: string, init?: RequestInit) => Promise<Response>,
  run: () => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch;
  (globalThis as { fetch: typeof fetch }).fetch = mock as unknown as typeof fetch;
  try {
    return await run();
  } finally {
    (globalThis as { fetch: typeof fetch }).fetch = original;
  }
}

beforeEach(async () => {
  await clearAllSecureKeys();
  await clearAllCoachMemory();
});

/* -------------------------------------------------------------------------- */
/* 1. Gemini defaults, key verification & fallback chain                      */
/* -------------------------------------------------------------------------- */

describe('Gemini 3.5-flash-lite defaults and key testing', () => {
  it('defaults to Gemini 3.5 Flash Lite across analyzer and OpenRouter fallback', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_GEMINI_LITE_MODEL).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_OPENROUTER_FALLBACK_MODEL).toBe('google/gemini-3.5-flash-lite');
    expect(buildGeminiModelChain('gemini-2.5-flash')).toEqual([
      'gemini-2.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
    ]);
    expect(buildGeminiModelChain('gemini-3.5-flash-lite')).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
    ]);
    expect(
      shouldFallbackGeminiModel(
        new AiEngineError('Gemini error 404: model no longer available', {
          status: 404,
          provider: 'gemini',
        }),
      ),
    ).toBe(true);
    expect(
      shouldFallbackGeminiModel(
        new AiEngineError('Gemini error 503: high demand', { status: 503, provider: 'gemini' }),
      ),
    ).toBe(true);
    expect(
      shouldFallbackGeminiModel(
        new AiEngineError('Gemini error 429: rate limit', { status: 429, provider: 'gemini' }),
      ),
    ).toBe(true);
    expect(
      shouldFallbackGeminiModel(
        new AiEngineError(
          'Gemini stream error: This model is currently experiencing high demand.',
          { code: 'stream_error', provider: 'gemini' },
        ),
      ),
    ).toBe(true);
    expect(
      shouldFallbackGeminiModel(
        new AiEngineError('Gemini error 401: bad key', { status: 401, provider: 'gemini' }),
      ),
    ).toBe(false);
  });

  it('tests a Gemini key with x-goog-api-key header only and falls back to /models on 404', async () => {
    const calls: string[] = [];
    const headersSeen: Array<Record<string, string>> = [];
    const result = await withMockFetch(
      async (url, init) => {
        calls.push(url);
        headersSeen.push(init?.headers as Record<string, string>);
        return jsonResponse({ name: 'models/gemini-3.5-flash-lite' });
      },
      () => testGeminiApiKey('  test-key-123  '),
    );
    expect(result).toEqual({ valid: true, status: 200 });
    expect(calls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite',
    ]);
    expect(calls[0]).not.toContain('key=');
    expect(headersSeen[0]['x-goog-api-key']).toBe('test-key-123');

    const fallbackCalls: string[] = [];
    const fallbackHeaders: Array<Record<string, string>> = [];
    const fallbackResult = await withMockFetch(
      async (url, init) => {
        fallbackCalls.push(url);
        fallbackHeaders.push(init?.headers as Record<string, string>);
        return fallbackCalls.length === 1
          ? jsonResponse({ error: { message: 'not found' } }, 404)
          : jsonResponse({ models: [] });
      },
      () => testGeminiApiKey('test-key-456'),
    );
    expect(fallbackResult).toEqual({ valid: true, status: 200 });
    expect(fallbackCalls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite',
      'https://generativelanguage.googleapis.com/v1beta/models',
    ]);
    expect(fallbackCalls.every((url) => !url.includes('key='))).toBe(true);
    expect(fallbackHeaders.every((headers) => headers['x-goog-api-key'] === 'test-key-456')).toBe(
      true,
    );
  });

  it('returns a clean invalid result on rejected keys instead of throwing', async () => {
    const result = await withMockFetch(
      async () =>
        jsonResponse({ error: { message: 'API key not valid' } }, 400),
      () => testGeminiApiKey('bad-key'),
    );
    expect(result.valid).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toBe('API key not valid');

    const empty = await testGeminiApiKey('   ');
    expect(empty.valid).toBe(false);
    expect(empty.error).toBe('API key is empty');
  });

  it('exposes typed getters/setters for all new v3 secure keys', async () => {
    expect(await getSoundEffectsEnabled()).toBe(true);
    await setSoundEffectsEnabled(false);
    expect(await getSoundEffectsEnabled()).toBe(false);
    await setSoundEffectsEnabled(true);
    expect(await getSoundEffectsEnabled()).toBe(true);

    expect(await getCloudSessionToken()).toBeNull();
    await setCloudSessionToken('  ck_live_abc  ');
    expect(await getCloudSessionToken()).toBe('ck_live_abc');
    await setCloudUserKey('dev_123');
    expect(await getCloudUserKey()).toBe('dev_123');
    await setTrialStartedAt(1766281800000);
    expect(await getTrialStartedAt()).toBe(1766281800000);
    await setOnboardingPlanJson('{"headline":"Hi"}');
    expect(await getOnboardingPlanJson()).toBe('{"headline":"Hi"}');
  });
});

/* -------------------------------------------------------------------------- */
/* 1b. Feedback sound preference + plain-text Coach prompt                    */
/* -------------------------------------------------------------------------- */

describe('feedback sound preference and plain-text Coach prompt', () => {
  it('unifies feedback sound toggles on the secureKeys sound_effects_enabled key', async () => {
    await setSoundEnabled(false);
    expect(getSoundEnabled()).toBe(false);
    expect(await getSoundEffectsEnabled()).toBe(false);
    await setSoundEnabled(true);
    expect(getSoundEnabled()).toBe(true);
    expect(await getSoundEffectsEnabled()).toBe(true);
    await clearAllSecureKeys();
    expect(await getSoundEffectsEnabled()).toBe(true);
  });

  it('instructs the Coach to reply in plain text only', () => {
    expect(COACH_SYSTEM_PROMPT).toContain(
      'Reply in warm, concise plain text only — never use markdown bold (**), headings (#), or asterisk bullets.',
    );
  });

  it('maps audio MIME types to OpenAI input_audio formats', () => {
    expect(mimeToAudioFormat('audio/mp4')).toBe('mp4');
    expect(mimeToAudioFormat('audio/m4a')).toBe('mp4');
    expect(mimeToAudioFormat('audio/wav')).toBe('wav');
    expect(mimeToAudioFormat('audio/mpeg')).toBe('mp3');
    expect(mimeToAudioFormat('audio/webm')).toBe('mp4');
    expect(mimeToAudioFormat(undefined)).toBe('mp4');
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Smart persistent Coach memory                                           */
/* -------------------------------------------------------------------------- */

describe('coachMemory persistence, compaction and prompt building', () => {
  it('saves, dedupes, loads and deletes facts', async () => {
    await clearAllCoachMemory();
    const empty = await loadCoachMemory();
    expect(empty).toEqual({ facts: [], rollingSummary: '', messages: [] });

    const allergy = await saveCoachFact('allergy', 'Allergic to peanuts');
    expect(allergy.category).toBe('allergy');
    expect(allergy.id).toBeTruthy();
    expect(allergy.content).toBe('Allergic to peanuts');

    // Same category + same content updates instead of duplicating.
    const updated = await saveCoachFact('allergy', '  allergic to peanuts  ');
    expect(updated.id).toBe(allergy.id);
    const pref = await saveCoachFact('preference', "I'm vegetarian");
    expect(pref.category).toBe('preference');
    const unknown = await saveCoachFact('weird-category', 'Prefers morning workouts');
    expect(unknown.category).toBe('note');

    let state = await loadCoachMemory();
    expect(state.facts).toHaveLength(3);
    expect(state.facts.map((fact) => fact.content)).toEqual(
      expect.arrayContaining(['Allergic to peanuts', "I'm vegetarian", 'Prefers morning workouts']),
    );

    const prompt = buildCoachMemoryPrompt(state);
    expect(prompt).toContain('[allergy] Allergic to peanuts');
    expect(prompt).toContain("[preference] I'm vegetarian");
    expect(buildMemoryPromptAlias(state)).toBe(prompt);

    expect(await deleteCoachFact(allergy.id)).toBe(true);
    expect(await deleteCoachFact('missing_id')).toBe(false);
    state = await loadCoachMemory();
    expect(state.facts).toHaveLength(2);
    expect(state.facts.some((fact) => fact.id === allergy.id)).toBe(false);
  });

  it('persists state larger than one SecureStore shard (>1.8KB) across chunks', async () => {
    await clearAllCoachMemory();
    const longA = `A${'x'.repeat(440)}`;
    const longB = `B${'y'.repeat(440)}`;
    const longC = `C${'z'.repeat(440)}`;
    const longD = `D${'w'.repeat(440)}`;
    await saveCoachFact('note', longA);
    await saveCoachFact('note', longB);
    await saveCoachFact('note', longC);
    await saveCoachFact('note', longD);
    const state = await loadCoachMemory();
    expect(JSON.stringify(state).length).toBeGreaterThan(1800);
    expect(state.facts.map((fact) => fact.content)).toEqual([longA, longB, longC, longD]);

    // Shrinking state cleans up stale trailing chunks.
    await deleteCoachFact(state.facts[0].id);
    await deleteCoachFact(state.facts[1].id);
    const slim = await loadCoachMemory();
    expect(slim.facts).toHaveLength(2);
    expect(slim.facts.map((fact) => fact.content)).toEqual([longC, longD]);
  });

  it('compacts >14 messages into a <=800 char summary and keeps the latest 10 verbatim', async () => {
    const messages = Array.from({ length: 16 }, (_, index) => ({
      id: `msg_test_${index}`,
      role: (index % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `message number ${index} about chicken rice`,
      createdAt: '2026-12-21T04:30:00.000Z',
    }));
    const rawState = { facts: [], rollingSummary: '', messages };
    const compacted = compactConversationIfNeeded(rawState);
    expect(compacted.messages).toHaveLength(10);
    expect(compacted.messages[0].content).toBe('message number 6 about chicken rice');
    expect(compacted.messages[9].content).toBe('message number 15 about chicken rice');
    expect(compacted.rollingSummary.length).toBeGreaterThan(0);
    expect(compacted.rollingSummary.length).toBeLessThanOrEqual(800);
    expect(compacted.rollingSummary).toContain('message number 0');

    // <=14 messages are untouched.
    const shortState = { facts: [], rollingSummary: '', messages: messages.slice(0, 14) };
    expect(compactConversationIfNeeded(shortState)).toBe(shortState);

    // appendCoachMessages persists + compacts.
    await clearAllCoachMemory();
    await appendCoachMessages(messages);
    const loaded = await loadCoachMemory();
    expect(loaded.messages).toHaveLength(10);
    expect(loaded.rollingSummary.length).toBeLessThanOrEqual(800);
    const prompt = buildCoachMemoryPrompt(loaded);
    expect(prompt).toContain('Earlier conversation summary');
    expect(prompt).toContain('message number 0');

    // clearCoachHistory wipes messages/summary but retains facts.
    await saveCoachFact('goal', 'Reach 74kg by March');
    await clearCoachHistory();
    const afterClear = await loadCoachMemory();
    expect(afterClear.messages).toEqual([]);
    expect(afterClear.rollingSummary).toBe('');
    expect(afterClear.facts).toHaveLength(1);
    expect(afterClear.facts[0].content).toBe('Reach 74kg by March');
  });

  it('serializes concurrent saves through the memory mutex without losing facts', async () => {
    await clearAllCoachMemory();
    const facts = Array.from(
      { length: 6 },
      (_, index) => `concurrent fact ${index} ${'x'.repeat(300)}`,
    );
    await Promise.all(facts.map((fact) => saveCoachFact('note', fact)));
    const state = await loadCoachMemory();
    expect(state.facts).toHaveLength(6);
    expect(state.facts.map((fact) => fact.content).sort()).toEqual([...facts].sort());
    const again = await loadCoachMemory();
    expect(again.facts.map((fact) => fact.content).sort()).toEqual([...facts].sort());
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Conversational Coach engine across all 4 modes                          */
/* -------------------------------------------------------------------------- */

describe('sendCoachMessage tool loops across all execution modes', () => {
  it('local_fallback handles logging, water, goals, summary, memory and forget offline', async () => {
    const fetchImpl = jest.fn(async () => {
      throw new Error('offline mode must not fetch');
    });
    const logMeal = jest.fn(async (input) => ({
      id: 'meal_1',
      title: input.title,
      totalCalories: 607,
    }));
    const logHabit = jest.fn(async (habit: string, delta?: number) => ({
      habitId: habit,
      count: delta ?? 1,
      targetCount: 8,
    }));
    const updateGoals = jest.fn(async (updates: Record<string, unknown>) => updates);
    const getDailySummary = jest.fn(async (dateKey?: string) => ({
      dateKey: dateKey ?? '2026-12-21',
      totalCalories: 1450,
      totalProteinG: 82,
      totalCarbsG: 150,
      totalFatG: 50,
      remainingCalories: 550,
      mealCount: 3,
      goals: { caloriesKcal: 2000, proteinG: 140 },
    }));
    const searchSgFoodDb = jest.fn(async (query: string) =>
      query.toLowerCase().includes('chicken') ? [CHICKEN_RICE] : [KOPI_O_KOSONG],
    );
    const deps = {
      searchSgFoodDb,
      logMeal,
      logHabit,
      updateGoals,
      getDailySummary,
    };
    const now = '2026-12-21T12:30:00+08:00';

    const logged = await sendCoachMessage({
      mode: 'local_fallback',
      text: 'log chicken rice',
      now,
      fetchImpl,
      toolDeps: deps,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(logged.providerUsed).toBe('local_fallback');
    expect(logged.reply).toContain('Logged');
    expect(logged.reply).toContain('607 kcal');
    expect(logged.reply).toContain('32g P');
    expect(logged.toolActions).toEqual([
      expect.objectContaining({ tool: 'log_meal', ok: true }),
    ]);
    expect(logMeal).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Chicken rice',
        mealType: 'lunch',
        dateKey: '2026-12-21',
        items: [
          expect.objectContaining({
            name: 'Roasted Chicken Rice',
            matchedFoodId: CHICKEN_RICE.id,
            calories: 607,
            proteinG: 32,
          }),
        ],
      }),
    );
    expect(logged.updatedMemory.messages).toHaveLength(2);
    expect(logged.updatedMemory.messages[0]).toMatchObject({
      role: 'user',
      content: 'log chicken rice',
    });
    expect(logged.updatedMemory.messages[1]).toMatchObject({
      role: 'assistant',
      content: logged.reply,
    });
    expect(logged.updatedMemory.messages[1].toolActions).toHaveLength(1);

    // Persisted to memory store.
    const persisted = await loadCoachMemory();
    expect(persisted.messages).toHaveLength(2);

    const water = await sendCoachMessage({
      mode: 'local_fallback',
      text: 'drank 2 glasses of water',
      now,
      fetchImpl,
      toolDeps: deps,
    });
    expect(logHabit).toHaveBeenCalledWith('water', 2, '2026-12-21');
    expect(water.reply).toContain('2 glasses of water');
    expect(water.reply).toContain('2/8');
    expect(water.toolActions[0]).toMatchObject({ tool: 'log_habit', ok: true });

    const summary = await sendCoachMessage({
      mode: 'local_fallback',
      text: 'how am I doing?',
      now,
      fetchImpl,
      toolDeps: deps,
    });
    expect(getDailySummary).toHaveBeenCalledWith('2026-12-21');
    expect(summary.reply).toContain('1450 kcal');
    expect(summary.reply).toContain('550 kcal left');
    expect(summary.toolActions[0]).toMatchObject({ tool: 'get_daily_summary', ok: true });

    const goals = await sendCoachMessage({
      mode: 'local_fallback',
      text: 'set my goal to 1800 calories and 150g protein',
      now,
      fetchImpl,
      toolDeps: deps,
    });
    expect(updateGoals).toHaveBeenCalledWith({ caloriesKcal: 1800, proteinG: 150 });
    expect(goals.reply).toContain('1800 kcal');
    expect(goals.reply).toContain('150g protein');

    const remembered = await sendCoachMessage({
      mode: 'local_fallback',
      text: "remember I'm vegetarian",
      now,
      fetchImpl,
      toolDeps: deps,
    });
    expect(remembered.reply).toContain("I'm vegetarian");
    expect(remembered.toolActions[0]).toMatchObject({ tool: 'save_memory', ok: true });
    const memoryAfterRemember = await loadCoachMemory();
    expect(memoryAfterRemember.facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: 'preference', content: "I'm vegetarian" }),
      ]),
    );

    const forgot = await sendCoachMessage({
      mode: 'local_fallback',
      text: 'forget vegetarian',
      now,
      fetchImpl,
      toolDeps: deps,
    });
    expect(forgot.reply.toLowerCase()).toContain('forgotten');
    expect(forgot.toolActions[0]).toMatchObject({ tool: 'forget_memory', ok: true });
    const memoryAfterForget = await loadCoachMemory();
    expect(memoryAfterForget.facts.some((fact) => fact.content.includes('vegetarian'))).toBe(false);
  });

  it('cloud_proxy runs the full server-proxied tool loop and persists memory', async () => {
    await setCloudSessionToken('ck_live_cloud_token');
    await setCloudUserKey('dev_user_1');
    const logMeal = jest.fn(async () => ({ id: 'meal_cloud_1' }));
    const fetchMock = jest.fn(
      async (url: string, init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            openAiCompletion(null, [
              {
                id: 'call_log_1',
                name: 'log_meal',
                arguments: {
                  title: 'Chicken rice',
                  meal_type: 'lunch',
                  items: [{ name: 'Roasted Chicken Rice', calories: 607, proteinG: 32, carbsG: 74, fatG: 18 }],
                },
              },
            ]),
          );
        }
        return jsonResponse(openAiCompletion('Logged your chicken rice — 607 kcal. Solid protein pick!'));
      },
    );

    const result = await sendCoachMessage({
      mode: 'cloud_proxy',
      text: 'log chicken rice for lunch',
      now: '2026-12-21T12:30:00+08:00',
      fetchImpl: fetchMock,
      toolDeps: { logMeal },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = fetchMock.mock.calls[0][0];
    expect(firstUrl).toBe(`${DEFAULT_CONVEX_SITE_URL}/ai/chat`);
    const firstInit = fetchMock.mock.calls[0][1];
    const firstHeaders = firstInit?.headers as Record<string, string>;
    expect(firstHeaders.Authorization).toBe('Bearer ck_live_cloud_token');
    const firstBody = JSON.parse(String(firstInit?.body)) as {
      messages: Array<Record<string, unknown>>;
      tools: Array<{ function: { name: string } }>;
      tool_choice: string;
      stream: boolean;
    };
    expect(firstBody.stream).toBe(false);
    expect(firstBody.tool_choice).toBe('auto');
    expect(firstBody.tools.map((tool) => tool.function.name)).toEqual(
      COACH_TOOL_DEFINITIONS.map((tool) => tool.function.name),
    );
    expect(firstBody.messages[0].role).toBe('system');
    expect(String(firstBody.messages[0].content)).toContain('Kaki');
    expect(firstBody.messages.at(-1)).toMatchObject({
      role: 'user',
      content: 'log chicken rice for lunch',
    });

    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<Record<string, unknown>>;
      tools?: unknown;
    };
    expect(secondBody.tools).toBeDefined();
    const toolMessage = secondBody.messages.find((message) => message.role === 'tool');
    expect(toolMessage).toMatchObject({
      role: 'tool',
      tool_call_id: 'call_log_1',
      name: 'log_meal',
    });
    const toolContent = JSON.parse(String(toolMessage?.content)) as {
      ok: boolean;
      summary: string;
    };
    expect(toolContent.ok).toBe(true);
    expect(toolContent.summary).toContain('Logged "Chicken rice"');

    expect(logMeal).toHaveBeenCalledTimes(1);
    expect(logMeal).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Chicken rice',
        mealType: 'lunch',
        dateKey: '2026-12-21',
      }),
    );
    expect(result.providerUsed).toBe('cloud_proxy');
    expect(result.reply).toContain('Logged your chicken rice');
    expect(result.toolActions).toEqual([
      expect.objectContaining({ tool: 'log_meal', ok: true }),
    ]);
    expect(result.updatedMemory.messages).toHaveLength(2);
    expect(result.updatedMemory.messages[1].toolActions?.[0]).toMatchObject({
      tool: 'log_meal',
      ok: true,
    });
    expect((await loadCoachMemory()).messages).toHaveLength(2);
  });

  it('cloud_proxy sends voice notes as multimodal input_audio content', async () => {
    await setCloudSessionToken('ck_live_voice');
    await setCloudUserKey('dev_voice');
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse(openAiCompletion('Heard your voice note!')),
    );
    const result = await sendCoachMessage({
      mode: 'cloud_proxy',
      audioBase64: 'QUJD',
      audioMimeType: 'audio/mp4',
      fetchImpl: fetchMock,
      toolDeps: {},
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(body.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [
        {
          type: 'text',
          text: 'Listen to this voice note from the user and respond helpfully using tools if they mentioned eating, drinking, training, or something to remember.',
        },
        { type: 'input_audio', input_audio: { data: 'QUJD', format: 'mp4' } },
      ],
    });
    expect(result.reply).toBe('Heard your voice note!');
    expect(result.providerUsed).toBe('cloud_proxy');
  });

  it('does not double-log or wipe tool actions when an upstream error hits after a mutating tool succeeded', async () => {
    await setCloudSessionToken('ck_live_midturn');
    await setCloudUserKey('dev_midturn');
    const logMeal = jest.fn(async () => ({ id: 'meal_once' }));
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            openAiCompletion(null, [
              {
                id: 'call_meal_1',
                name: 'log_meal',
                arguments: {
                  title: 'Chicken rice',
                  meal_type: 'lunch',
                  items: [
                    {
                      name: 'Chicken rice',
                      calories: 607,
                      proteinG: 32,
                      carbsG: 74,
                      fatG: 18,
                    },
                  ],
                },
              },
            ]),
          );
        }
        return jsonResponse({ error: 'upstream boom' }, 502);
      },
    );

    const result = await sendCoachMessage({
      mode: 'cloud_proxy',
      text: 'log chicken rice',
      fetchImpl: fetchMock,
      toolDeps: { logMeal },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logMeal).toHaveBeenCalledTimes(1);
    expect(result.providerUsed).toBe('cloud_proxy');
    expect(result.reply).toContain('Chicken rice');
    expect(result.reply).toContain('607 kcal');
    expect(result.toolActions).toEqual([
      expect.objectContaining({ tool: 'log_meal', ok: true }),
    ]);
  });

  it('cloud_proxy falls back to local_fallback with a spend warning on 429 trial expiry', async () => {
    await setCloudSessionToken('ck_live_expired');
    const fetchMock = jest.fn(async () =>
      jsonResponse({ error: 'Quota exceeded', reason: 'trial_expired', tier: 'byok_free' }, 429),
    );
    const result = await sendCoachMessage({
      mode: 'cloud_proxy',
      text: 'hello',
      fetchImpl: fetchMock,
      toolDeps: {},
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.providerUsed).toBe('local_fallback');
    expect(result.spendWarning).toContain('trial');
    expect(result.reply.toLowerCase()).toContain('kaki');
  });

  it('says so when the cloud fails without a reason and the answer is an offline guess', async () => {
    await setCloudSessionToken('ck_live_ok');
    const result = await sendCoachMessage({
      mode: 'cloud_proxy',
      text: 'hello',
      fetchImpl: jest.fn(async () => jsonResponse({ error: 'Bad gateway' }, 502)),
      toolDeps: {},
    });
    expect(result.providerUsed).toBe('local_fallback');
    expect(result.spendWarning).toContain('offline');
  });

  it('gemini_byok retries 404 through the model chain, executes tools and understands audio', async () => {
    const logHabit = jest.fn(async (habit: string, delta?: number) => ({
      habitId: habit,
      count: 4,
      targetCount: 8,
      delta,
    }));
    const fetchMock = jest.fn(
      async (url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            {
              error: {
                code: 404,
                message:
                  'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite',
              },
            },
            404,
          );
        }
        if (fetchMock.mock.calls.length === 2) {
          return jsonResponse(
            geminiCompletion({
              functionCalls: [{ name: 'log_habit', args: { habit: 'water', delta: 1 } }],
            }),
          );
        }
        return jsonResponse({
          candidates: [
            {
              index: 0,
              content: {
                role: 'model',
                parts: [{ text: 'Logged one more glass — you are at 4/8 today. Keep sipping!' }],
              },
              finishReason: 'STOP',
            },
          ],
        });
      },
    );

    const result = await sendCoachMessage({
      mode: 'gemini_byok',
      text: 'drank a glass of water',
      geminiApiKey: 'test-gemini-key',
      geminiModel: 'gemini-2.5-flash',
      now: '2026-12-21T12:30:00+08:00',
      fetchImpl: fetchMock,
      toolDeps: { logHabit },
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const urls = fetchMock.mock.calls.map((call) => call[0]);
    expect(urls[0]).toContain('/models/gemini-2.5-flash:generateContent');
    expect(urls[1]).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(urls[2]).toContain('/models/gemini-3.5-flash-lite:generateContent');
    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('test-gemini-key');
    expect(headers['Content-Type']).toBe('application/json');

    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
      tools: Array<{ functionDeclarations: Array<{ name: string }> }>;
    };
    expect(firstBody.systemInstruction.parts[0].text).toContain('Kaki');
    expect(firstBody.tools[0].functionDeclarations.map((decl) => decl.name)).toEqual(
      COACH_TOOL_DEFINITIONS.map((tool) => tool.function.name),
    );
    expect(JSON.stringify(getCoachGeminiTools())).not.toContain('additionalProperties');

    const thirdBody = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as {
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const functionResponsePart = thirdBody.contents
      .flatMap((content) => content.parts)
      .find((part) => part.functionResponse) as
      | { functionResponse: { name: string; response: { ok: boolean; summary: string } } }
      | undefined;
    expect(functionResponsePart?.functionResponse.name).toBe('log_habit');
    expect(functionResponsePart?.functionResponse.response.ok).toBe(true);
    expect(functionResponsePart?.functionResponse.response.summary).toContain('water');

    expect(logHabit).toHaveBeenCalledWith('water', 1, '2026-12-21');
    expect(result.providerUsed).toBe('gemini_byok');
    expect(result.reply).toContain('4/8');
    expect(result.toolActions).toEqual([
      expect.objectContaining({ tool: 'log_habit', ok: true }),
    ]);

    // Audio voice note is passed as Gemini inlineData.
    const audioFetch = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse(geminiCompletion({ text: 'Nice run! Hydrate and refuel.' })),
    );
    const audioResult = await sendCoachMessage({
      mode: 'gemini_byok',
      audioBase64: 'QUJD',
      audioMimeType: 'audio/webm',
      geminiApiKey: 'test-gemini-key',
      geminiModel: 'gemini-3.5-flash-lite',
      fetchImpl: audioFetch,
    });
    const audioBody = JSON.parse(String(audioFetch.mock.calls[0][1]?.body)) as {
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const audioPart = audioBody.contents
      .flatMap((content) => content.parts)
      .find((part) => part.inlineData) as
      | { inlineData: { mimeType: string; data: string } }
      | undefined;
    expect(audioPart?.inlineData).toEqual({ mimeType: 'audio/webm', data: 'QUJD' });
    expect(audioResult.providerUsed).toBe('gemini_byok');
    expect(audioResult.reply).toBe('Nice run! Hydrate and refuel.');
    expect(audioResult.updatedMemory.messages.slice(-2)[0]).toMatchObject({
      role: 'user',
      content: '[Voice note]',
      isVoice: true,
    });
  });

  it('gemini_byok sends meal photos as inlineData and grounds + logs the meal via tool calls', async () => {
    const logMeal = jest.fn(async (input) => ({
      id: 'meal_photo_1',
      title: input.title,
    }));
    const searchSgFoodDb = jest.fn(async () => [CHICKEN_RICE]);
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            geminiCompletion({
              functionCalls: [
                { name: 'search_sg_food_db', args: { query: 'chicken rice', limit: 5 } },
                {
                  name: 'log_meal',
                  args: {
                    title: 'Chicken rice from photo',
                    meal_type: 'lunch',
                    items: [
                      {
                        name: 'Roasted Chicken Rice',
                        matchedFoodId: CHICKEN_RICE.id,
                        portionLabel: '1 plate (420 g)',
                        grams: 420,
                        calories: 607,
                        proteinG: 32,
                        carbsG: 74,
                        fatG: 18,
                        source: 'hpb_sg_foodid',
                      },
                    ],
                  },
                },
              ],
            }),
          );
        }
        return jsonResponse(
          geminiCompletion({
            text: 'Logged your roasted chicken rice — 607 kcal. You have 893 kcal and 108g protein left today.',
          }),
        );
      },
    );

    const result = await sendCoachMessage({
      mode: 'gemini_byok',
      imagesBase64: [
        { base64: 'data:image/jpeg;base64,QUJD', mimeType: 'image/jpeg' },
        { base64: 'QUJDRA==', mimeType: 'image/jpeg' },
      ],
      geminiApiKey: 'test-gemini-key',
      geminiModel: 'gemini-3.5-flash-lite',
      now: '2026-12-21T12:30:00+08:00',
      fetchImpl: fetchMock,
      toolDeps: { searchSgFoodDb, logMeal },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const userParts = firstBody.contents.at(-1)?.parts ?? [];
    expect(userParts[0]).toEqual({ text: COACH_DEFAULT_PHOTO_PROMPT });
    const inlineImages = userParts
      .filter((part) => part.inlineData)
      .map((part) => part.inlineData);
    expect(inlineImages).toEqual([
      { mimeType: 'image/jpeg', data: 'QUJD' },
      { mimeType: 'image/jpeg', data: 'QUJDRA==' },
    ]);
    expect(searchSgFoodDb).toHaveBeenCalledWith('chicken rice', 5);
    expect(logMeal).toHaveBeenCalledTimes(1);
    expect(logMeal).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Chicken rice from photo',
        mealType: 'lunch',
        items: [expect.objectContaining({ name: 'Roasted Chicken Rice', calories: 607 })],
      }),
    );
    expect(result.providerUsed).toBe('gemini_byok');
    expect(result.reply).toContain('607 kcal');
    expect(result.toolActions).toEqual([
      expect.objectContaining({ tool: 'search_sg_food_db', ok: true }),
      expect.objectContaining({ tool: 'log_meal', ok: true }),
    ]);
    expect(result.updatedMemory.messages.slice(-2)[0]).toMatchObject({
      role: 'user',
      content: '[Meal photo]',
    });
  });

  it('cloud_proxy sends meal photos as image_url parts and logs the meal via tool call', async () => {
    await setCloudSessionToken('ck_live_photo');
    await setCloudUserKey('dev_photo');
    const logMeal = jest.fn(async () => ({ id: 'meal_cloud_photo' }));
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            openAiCompletion(null, [
              {
                id: 'call_photo_meal',
                name: 'log_meal',
                arguments: {
                  title: 'Chicken rice + kopi',
                  meal_type: 'lunch',
                  items: [
                    {
                      name: 'Roasted Chicken Rice',
                      calories: 607,
                      proteinG: 32,
                      carbsG: 74,
                      fatG: 18,
                    },
                    { name: 'Kopi O Kosong', calories: 3, proteinG: 0.2, carbsG: 0.5, fatG: 0.1 },
                  ],
                },
              },
            ]),
          );
        }
        return jsonResponse(
          openAiCompletion(
            'Logged your chicken rice and kopi o kosong — 610 kcal. You have 890 kcal and 108g protein left.',
          ),
        );
      },
    );

    const result = await sendCoachMessage({
      mode: 'cloud_proxy',
      text: 'Lunch from these photos',
      imagesBase64: [
        { base64: 'data:image/jpeg;base64,QUJD', mimeType: 'image/jpeg' },
        { base64: 'REVG', mimeType: 'image/png' },
      ],
      now: '2026-12-21T12:30:00+08:00',
      fetchImpl: fetchMock,
      toolDeps: { logMeal },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    const userMessage = firstBody.messages.at(-1);
    expect(userMessage?.role).toBe('user');
    expect(Array.isArray(userMessage?.content)).toBe(true);
    const parts = userMessage?.content as Array<Record<string, unknown>>;
    expect(parts[0]).toEqual({ type: 'text', text: 'Lunch from these photos' });
    expect(parts[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/jpeg;base64,QUJD' },
    });
    expect(parts[2]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,REVG' },
    });
    expect(logMeal).toHaveBeenCalledTimes(1);
    expect(logMeal).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Chicken rice + kopi',
        mealType: 'lunch',
        dateKey: '2026-12-21',
      }),
    );
    expect(result.providerUsed).toBe('cloud_proxy');
    expect(result.reply).toContain('610 kcal');
    expect(result.toolActions).toEqual([expect.objectContaining({ tool: 'log_meal', ok: true })]);
  });

  it('gemini_byok falls back on 503/high demand and reports a friendly status', async () => {
    const statuses: string[] = [];
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            {
              error: {
                code: 503,
                message: 'This model is currently experiencing high demand. Please try again later.',
              },
            },
            503,
          );
        }
        return jsonResponse(geminiCompletion({ text: 'Backup model here!' }));
      },
    );

    const result = await sendCoachMessage({
      mode: 'gemini_byok',
      text: 'hello',
      geminiApiKey: 'test-gemini-key',
      fetchImpl: fetchMock,
      onStatus: (message) => statuses.push(message),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(fetchMock.mock.calls[1][0]).toContain('/models/gemini-3.5-flash:generateContent');
    expect(statuses).toContain('Switching to backup AI model...');
    expect(result.reply).toBe('Backup model here!');
    expect(result.providerUsed).toBe('gemini_byok');
  });

  it('openrouter_byok runs tools, honors the monthly cap and reports spend warnings', async () => {
    const updateGoals = jest.fn(async (updates: Record<string, unknown>) => updates);
    const onScan = jest.fn();
    const fetchMock = jest.fn(
      async (url: string, init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return jsonResponse(
            openAiCompletion(null, [
              {
                id: 'call_goal_1',
                name: 'update_goals',
                arguments: { calories_kcal: 1800, protein_g: 150 },
              },
            ]),
          );
        }
        return jsonResponse(openAiCompletion('Done — goals set to 1800 kcal and 150g protein.'));
      },
    );

    const result = await sendCoachMessage({
      mode: 'openrouter_byok',
      text: 'set calories to 1800 and protein to 150',
      openRouterByokKey: 'sk-or-v1-user',
      openRouterMonthlyCap: 10,
      openRouterScansUsed: 2,
      onOpenRouterByokScan: onScan,
      fetchImpl: fetchMock,
      toolDeps: { updateGoals },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/chat/completions');
    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-or-v1-user');
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      model: string;
      tools: unknown[];
    };
    expect(body.model).toBe(COACH_DEFAULT_OPENROUTER_MODEL);
    expect(body.tools).toHaveLength(COACH_TOOL_DEFINITIONS.length);
    expect(updateGoals).toHaveBeenCalledWith({ caloriesKcal: 1800, proteinG: 150 });
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(result.providerUsed).toBe('openrouter_byok');
    expect(result.reply).toContain('1800 kcal');
    expect(result.toolActions[0]).toMatchObject({ tool: 'update_goals', ok: true });

    // Voice notes are sent as multimodal input_audio content.
    const voiceFetch = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse(openAiCompletion('Heard your voice note!')),
    );
    const voiceResult = await sendCoachMessage({
      mode: 'openrouter_byok',
      audioBase64: 'QUJD',
      audioMimeType: 'audio/wav',
      openRouterByokKey: 'sk-or-v1-user',
      openRouterMonthlyCap: 10,
      openRouterScansUsed: 0,
      fetchImpl: voiceFetch,
    });
    const voiceBody = JSON.parse(String(voiceFetch.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(voiceBody.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [
        {
          type: 'text',
          text: 'Listen to this voice note from the user and respond helpfully using tools if they mentioned eating, drinking, training, or something to remember.',
        },
        { type: 'input_audio', input_audio: { data: 'QUJD', format: 'wav' } },
      ],
    });
    expect(voiceResult.reply).toBe('Heard your voice note!');

    // Cap reached -> zero network calls, local fallback + warning.
    const capFetch = jest.fn();
    const capped = await sendCoachMessage({
      mode: 'openrouter_byok',
      text: 'hello',
      openRouterByokKey: 'sk-or-v1-user',
      openRouterMonthlyCap: 2,
      openRouterScansUsed: 2,
      fetchImpl: capFetch,
    });
    expect(capFetch).not.toHaveBeenCalled();
    expect(capped.providerUsed).toBe('local_fallback');
    expect(capped.spendWarning).toContain('cap');
    expect(capped.reply).toBeTruthy();
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Cloud session + AI onboarding plan client                               */
/* -------------------------------------------------------------------------- */

describe('cloudSession and onboarding plan', () => {
  it('creates a device session, stores token/userKey/trial start and reuses it', async () => {
    const trialExpiresAt = Date.now() + 3 * 24 * 60 * 60 * 1000;
    const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      expect(url).toBe('https://demo.convex.site/auth/device-session');
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body)) as { deviceId: string };
      expect(body.deviceId).toBeTruthy();
      return jsonResponse({
        token: 'ck_live_new_token',
        userKey: 'dev_abcdef123456',
        tier: 'byok_free',
        trialExpiresAt,
        spendCapUsd: 5,
        spendUsedUsd: 0,
      });
    });

    const session = await ensureCloudSession('https://demo.convex.site/', {
      fetchImpl: fetchMock,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(session).toMatchObject({
      token: 'ck_live_new_token',
      userKey: 'dev_abcdef123456',
      tier: 'byok_free',
      trialExpiresAt,
      spendCapUsd: 5,
      spendUsedUsd: 0,
    });
    expect(session?.trialStartedAt).toBe(trialExpiresAt - 3 * 24 * 60 * 60 * 1000);
    expect(await getCloudSessionToken()).toBe('ck_live_new_token');
    expect(await getCloudUserKey()).toBe('dev_abcdef123456');
    expect(await getTrialStartedAt()).toBe(trialExpiresAt - 3 * 24 * 60 * 60 * 1000);
    expect(await getCloudDeviceId()).toBeTruthy();

    // Existing stored token => no network call.
    const noopFetch = jest.fn();
    const reused = await ensureCloudSession('https://demo.convex.site', {
      fetchImpl: noopFetch,
    });
    expect(noopFetch).not.toHaveBeenCalled();
    expect(reused?.token).toBe('ck_live_new_token');
    expect(reused?.userKey).toBe('dev_abcdef123456');
  });

  it('returns null gracefully when device-session is unreachable', async () => {
    const session = await ensureCloudSession(DEFAULT_CONVEX_SITE_URL, {
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    expect(session).toBeNull();
    expect(await getCloudSessionToken()).toBeNull();
  });

  it('fetches /auth/usage with the stored bearer token', async () => {
    await setCloudSessionToken('ck_live_usage_token');
    const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      expect(url).toBe('https://demo.convex.site/auth/usage');
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        'Bearer ck_live_usage_token',
      );
      return jsonResponse({
        tier: 'byok_free',
        trialActive: true,
        trialExpiresAt: 1766550000000,
        spendCapUsd: 5,
        spendUsedUsd: 0.5,
        remainingUsd: 4.5,
        onboardingPlansUsed: 1,
      });
    });
    const usage = await fetchCloudUsage('https://demo.convex.site', { fetchImpl: fetchMock });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(usage).toEqual({
      tier: 'byok_free',
      trialActive: true,
      trialExpiresAt: 1766550000000,
      spendCapUsd: 5,
      spendUsedUsd: 0.5,
      remainingUsd: 4.5,
      onboardingPlansUsed: 1,
    });

    const noTokenUsage = await fetchCloudUsage('https://demo.convex.site', {
      fetchImpl: async () => {
        throw new Error('should not be called without a token');
      },
    });
    expect(noTokenUsage).toBeNull();
  });

  it('clears a stale cloud token and retries /auth/usage once on 401', async () => {
    await setCloudSessionToken('ck_live_stale_usage');
    await setCloudUserKey('dev_stale_usage');
    const urls: string[] = [];
    let usageCalls = 0;
    const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      urls.push(url);
      if (url.endsWith('/auth/usage')) {
        usageCalls += 1;
        const authorization = (init?.headers as Record<string, string>).Authorization;
        if (usageCalls === 1) {
          expect(authorization).toBe('Bearer ck_live_stale_usage');
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }
        expect(authorization).toBe('Bearer ck_live_fresh_usage');
        return jsonResponse({
          tier: 'byok_free',
          trialActive: true,
          trialExpiresAt: 1766550000000,
          spendCapUsd: 5,
          spendUsedUsd: 0.25,
          remainingUsd: 4.75,
          onboardingPlansUsed: 0,
        });
      }
      if (url.endsWith('/auth/device-session')) {
        return jsonResponse({
          token: 'ck_live_fresh_usage',
          userKey: 'dev_stale_usage',
          tier: 'byok_free',
          trialExpiresAt: 1766550000000,
          spendCapUsd: 5,
          spendUsedUsd: 0.25,
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const usage = await fetchCloudUsage('https://demo.convex.site', { fetchImpl: fetchMock });
    expect(urls).toEqual([
      'https://demo.convex.site/auth/usage',
      'https://demo.convex.site/auth/device-session',
      'https://demo.convex.site/auth/usage',
    ]);
    expect(await getCloudSessionToken()).toBe('ck_live_fresh_usage');
    expect(usage?.spendUsedUsd).toBe(0.25);
  });

  it('clears a stale cloud token and retries /ai/onboarding-plan once on 401', async () => {
    await setCloudSessionToken('ck_live_stale_plan');
    await setCloudUserKey('dev_stale_plan');
    const urls: string[] = [];
    let planCalls = 0;
    const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      urls.push(url);
      if (url.endsWith('/ai/onboarding-plan')) {
        planCalls += 1;
        const authorization = (init?.headers as Record<string, string>).Authorization;
        if (planCalls === 1) {
          expect(authorization).toBe('Bearer ck_live_stale_plan');
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }
        expect(authorization).toBe('Bearer ck_live_fresh_plan');
        return jsonResponse({ headline: 'Fresh server plan 2050 kcal' });
      }
      if (url.endsWith('/auth/device-session')) {
        return jsonResponse({
          token: 'ck_live_fresh_plan',
          userKey: 'dev_stale_plan',
          tier: 'byok_free',
          trialExpiresAt: 1766550000000,
          spendCapUsd: 5,
          spendUsedUsd: 0,
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const plan = await generateAiOnboardingPlan(BIOMETRICS, 'https://demo.convex.site', {
      fetchImpl: fetchMock,
    });
    expect(urls).toEqual([
      'https://demo.convex.site/ai/onboarding-plan',
      'https://demo.convex.site/auth/device-session',
      'https://demo.convex.site/ai/onboarding-plan',
    ]);
    expect(plan.headline).toBe('Fresh server plan 2050 kcal');
    expect(await getCloudSessionToken()).toBe('ck_live_fresh_plan');
  });

  it('generates a rich deterministic offline fallback plan and caches it', async () => {
    const offlineFetch = jest.fn(async () => {
      throw new Error('offline');
    });
    const plan = await generateAiOnboardingPlan(BIOMETRICS, 'https://demo.convex.site', {
      fetchImpl: offlineFetch,
    });
    expect(plan.generatedBy).toBe('caloriekaki-smart-fallback');
    expect(plan.headline).toContain('kcal');
    expect(plan.headline).toContain('protein');
    expect(plan.summary.length).toBeGreaterThan(40);
    expect(plan.whyThisTarget).toContain('a day aims for about');
    expect(plan.dailyStrategy.length).toBeGreaterThanOrEqual(4);
    expect(plan.sgMealSwaps.length).toBeGreaterThanOrEqual(3);
    for (const swap of plan.sgMealSwaps) {
      expect(swap.insteadOf.length).toBeGreaterThan(0);
      expect(swap.tryThis.length).toBeGreaterThan(0);
      expect(typeof swap.savedKcal).toBe('number');
      expect(swap.savedKcal).toBeGreaterThanOrEqual(0);
    }
    expect(plan.weeklyMilestones).toHaveLength(4);
    expect(plan.mascotGreeting.length).toBeGreaterThan(10);

    // Plan targets reflect the user's TDEE (2600) with a -0.5kg/week deficit.
    const sameAgain = buildFallbackOnboardingPlan(BIOMETRICS);
    expect(sameAgain).toEqual(plan);
    expect(plan.headline).toContain('2050 kcal'); // 2600 - 0.5*7700/7 = 2050

    const cached = await getCachedOnboardingPlan();
    expect(cached).toEqual(plan);
    expect(await getOnboardingPlanJson()).toBeTruthy();
  });

  it('returns a server-personalized plan when the cloud endpoint succeeds', async () => {
    await setCloudSessionToken('ck_live_plan_token');
    await setCloudUserKey('dev_plan_user');
    const serverPlan: PersonalizedAiPlan = {
      headline: '2050 kcal & 156g protein to lean out by March',
      summary: 'Server-personalised plan summary.',
      whyThisTarget: 'Because your TDEE is about 2600 kcal.',
      dailyStrategy: ['Protein at breakfast', 'Kopi o kosong default', 'Train 4x/week'],
      sgMealSwaps: [
        { insteadOf: 'Kaya toast + kopi', tryThis: 'Kaya toast + kopi o kosong', savedKcal: 112 },
        { insteadOf: 'Char kway teow', tryThis: 'Fishball noodles', savedKcal: 230 },
      ],
      weeklyMilestones: ['W1 log meals', 'W2 water', 'W3 swaps', 'W4 review'],
      mascotGreeting: 'Let’s go!',
      generatedBy: 'opencode_go:deepseek-v4.1-flash',
    };
    const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      expect(url).toBe('https://demo.convex.site/ai/onboarding-plan');
      expect(init?.method).toBe('POST');
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        'Bearer ck_live_plan_token',
      );
      const body = JSON.parse(String(init?.body)) as { biometrics: UserBiometrics };
      expect(body.biometrics.currentWeightKg).toBe(78);
      return jsonResponse(serverPlan);
    });

    const plan = await generateAiOnboardingPlan(BIOMETRICS, 'https://demo.convex.site', {
      fetchImpl: fetchMock,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(plan).toEqual(serverPlan);
    expect(await getCachedOnboardingPlan()).toEqual(serverPlan);
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Convex upstream router helper                                           */
/* -------------------------------------------------------------------------- */

describe('convex callUpstreamLlm routing and key redaction', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.TOKEN_PASS_API_KEY;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const photoMessages = [
    { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } }] },
  ];

  it('tries Token Pass, then OpenCode Go, then OpenRouter', async () => {
    process.env.TOKEN_PASS_API_KEY = 'tp-secret';
    process.env.OPENCODE_GO_API_KEY = 'ocg-secret';
    process.env.OPENROUTER_API_KEY = 'or-secret';
    const calls: Array<{ host: string; body: Record<string, unknown> }> = [];
    const fetchMock = async (url: string, init?: RequestInit) => {
      const host = new URL(url).host;
      calls.push({ host, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return host === 'openrouter.ai'
        ? jsonResponse(openAiCompletion('ok'))
        : jsonResponse({ error: { message: 'used up' } }, 403);
    };
    const result = await withMockFetch(fetchMock as never, () =>
      callUpstreamLlm(request({ messages: photoMessages, hasVision: true })),
    );
    expect(calls.map((call) => [call.host, call.body.model])).toEqual([
      ['ai-gateway.vercel.sh', 'zai/glm-5.3-flash'],
      ['opencode.ai', 'glm-5.3-flash'],
      ['openrouter.ai', 'google/gemini-3.5-flash-lite'],
    ]);
    expect(calls[0].body.providerOptions).toEqual({ gateway: { only: ['token-pass'] } });
    expect(result.provider).toBe('openrouter');
  });

  it('keeps health notes off Token Pass', async () => {
    process.env.TOKEN_PASS_API_KEY = 'tp-secret';
    process.env.OPENCODE_GO_API_KEY = 'ocg-secret';
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => jsonResponse(openAiCompletion('ok')));
    const withNotes = await withMockFetch(fetchMock as never, () => callUpstreamLlm(request({ hasHealthNotes: true })));
    const without = await withMockFetch(fetchMock as never, () => callUpstreamLlm(request()));
    expect([withNotes.provider, without.provider]).toEqual(['opencode_go', 'token_pass']);
  });

  function request(overrides: Partial<UpstreamLlmRequest> = {}): UpstreamLlmRequest {
    return {
      messages: [{ role: 'user', content: 'Hello' }],
      stream: false,
      hasVision: false,
      ...overrides,
    };
  }

  it('routes text-only chat to OpenCode Go first with the required headers', async () => {
    process.env.OPENCODE_GO_API_KEY = 'ocg-secret';
    process.env.OPENROUTER_API_KEY = 'or-secret';
    delete process.env.OPENCODE_GO_BASE_URL;
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => jsonResponse(openAiCompletion('Hi from Go!')));
    const result = await withMockFetch(fetchMock as never, () =>
      callUpstreamLlm(request()),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions');
    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer ocg-secret');
    expect(headers['User-Agent']).toBe('otterlyfit/1.0');
    expect(headers['x-opencode-session']).toBe('caloriekaki');
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)) as {
      model: string;
    };
    expect(body.model).toBe('deepseek-v4.1-flash');
    expect(result.provider).toBe('opencode_go');
    expect(result.model).toBe('deepseek-v4.1-flash');
  });

  it('uses OpenRouter for vision and falls back through the vision chain', async () => {
    delete process.env.OPENCODE_GO_API_KEY;
    process.env.OPENROUTER_API_KEY = 'or-secret';
    const fetchMock = jest.fn(async (_url: string, init?: RequestInit): Promise<Response> => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      if (body.model !== 'deepseek/deepseek-v4.1-flash') {
        return jsonResponse({ error: { message: 'temporarily overloaded' } }, 503);
      }
      return jsonResponse(openAiCompletion('Vision answer'));
    });
    const visionRequest = request({
      hasVision: true,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is this?' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
          ],
        },
      ],
    });
    const result = await withMockFetch(fetchMock as never, () =>
      callUpstreamLlm(visionRequest),
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/chat/completions');
    const models = fetchMock.mock.calls.map(
      (call) =>
        (JSON.parse(String((call[1] as RequestInit).body)) as { model: string }).model,
    );
    expect(models).toEqual([
      'google/gemini-3.5-flash-lite',
      'openai/gpt-4o-mini',
      'deepseek/deepseek-v4.1-flash',
    ]);
    expect(result.provider).toBe('openrouter');
    expect(result.model).toBe('deepseek/deepseek-v4.1-flash');
  });

  it('ignores client-supplied model names and only calls server-allowlisted models', async () => {
    process.env.OPENCODE_GO_API_KEY = 'ocg-secret';
    process.env.OPENROUTER_API_KEY = 'or-secret';
    const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => {
      if (url.includes('opencode.ai')) {
        return jsonResponse({ error: { message: 'down' } }, 503);
      }
      return jsonResponse({ error: { message: 'model unavailable' } }, 404);
    });
    await expect(
      withMockFetch(fetchMock as never, () =>
        callUpstreamLlm(request({ model: 'openai/o1-pro' })),
      ),
    ).rejects.toThrow();
    const models = fetchMock.mock.calls.map(
      (call) =>
        (JSON.parse(String((call[1] as RequestInit | undefined)?.body)) as { model: string })
          .model,
    );
    expect(models).toEqual([
      'deepseek-v4.1-flash',
      'deepseek/deepseek-v4.1-flash',
      'google/gemini-3.5-flash-lite',
    ]);
  });

  it('treats HTTP 200 with an error JSON body as a failure and falls back to the next model', async () => {
    delete process.env.OPENCODE_GO_API_KEY;
    process.env.OPENROUTER_API_KEY = 'or-secret';
    const fetchMock = jest.fn(
      async (_url: string, init?: RequestInit): Promise<Response> => {
        const body = JSON.parse(String(init?.body)) as { model: string };
        if (body.model === 'deepseek/deepseek-v4.1-flash') {
          return jsonResponse({ error: { message: 'provider error inside 200' } });
        }
        return jsonResponse(openAiCompletion('Recovered from 200 error'));
      },
    );
    const result = await withMockFetch(fetchMock as never, () => callUpstreamLlm(request()));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.provider).toBe('openrouter');
    expect(result.model).toBe('google/gemini-3.5-flash-lite');
    const payload = (await result.response.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(payload.choices[0].message.content).toBe('Recovered from 200 error');
  });

  it('routes voice notes (input_audio) directly to OpenRouter gemini-3.5-flash-lite', async () => {
    process.env.OPENCODE_GO_API_KEY = 'ocg-secret';
    process.env.OPENROUTER_API_KEY = 'or-secret';
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse(openAiCompletion('Heard it')),
    );
    const audioRequest = request({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'listen to this' },
            {
              type: 'input_audio',
              input_audio: { data: 'QUJD', format: 'mp4' },
            },
          ],
        },
      ],
    });
    const result = await withMockFetch(fetchMock as never, () =>
      callUpstreamLlm(audioRequest),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/chat/completions');
    const body = JSON.parse(
      String((fetchMock.mock.calls[0][1] as RequestInit | undefined)?.body),
    ) as {
      model: string;
    };
    expect(body.model).toBe('google/gemini-3.5-flash-lite');
    expect(result.provider).toBe('openrouter');
    expect(result.model).toBe('google/gemini-3.5-flash-lite');
  });

  it('aborts a stalled OpenCode Go attempt after 18s and falls back to OpenRouter', async () => {
    process.env.OPENCODE_GO_API_KEY = 'ocg-secret';
    process.env.OPENROUTER_API_KEY = 'or-secret';
    jest.useFakeTimers();
    try {
      const fetchMock = jest.fn((url: string, init?: RequestInit): Promise<Response> => {
        if (url.includes('opencode.ai')) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const error = new Error('The operation was aborted');
              error.name = 'AbortError';
              reject(error);
            });
          });
        }
        return Promise.resolve(jsonResponse(openAiCompletion('Fallback after timeout')));
      });
      const pending = withMockFetch(fetchMock as never, () => callUpstreamLlm(request()));
      await jest.advanceTimersByTimeAsync(18_001);
      const result = await pending;
      expect(result.provider).toBe('openrouter');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('caps media at 4 images and falls back when a streaming vision model emits an error chunk', async () => {
    expect(MAX_MEDIA_PARTS).toBe(4);
    delete process.env.OPENCODE_GO_API_KEY;
    process.env.OPENROUTER_API_KEY = 'or-secret';
    const encoder = new TextEncoder();
    const sseErrorResponse = (): Response => {
      const body = `data: ${JSON.stringify({
        error: { message: 'This model is currently experiencing high demand.' },
      })}\n\n`;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(body));
          controller.close();
        },
      });
      return new Response(stream as unknown as BodyInit, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    };
    const fetchMock = jest.fn(
      async (_url: string, init?: RequestInit): Promise<Response> => {
        const body = JSON.parse(String(init?.body)) as { model: string };
        if (body.model === 'google/gemini-3.5-flash-lite') {
          return sseErrorResponse();
        }
        return jsonResponse(openAiCompletion('Recovered vision answer'));
      },
    );
    const visionRequest = request({
      stream: true,
      hasVision: true,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Identify this meal' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
          ],
        },
      ],
    });
    const result = await withMockFetch(fetchMock as never, () =>
      callUpstreamLlm(visionRequest),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.model).toBe('openai/gpt-4o-mini');
    result.finish?.();
    const payload = (await result.response.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(payload.choices[0].message.content).toBe('Recovered vision answer');
  });

  it('never exposes upstream API keys in thrown errors', async () => {
    process.env.TOKEN_PASS_API_KEY = 'tp-super-secret-key';
    process.env.OPENCODE_GO_API_KEY = 'ocg-super-secret-key';
    process.env.OPENROUTER_API_KEY = 'or-super-secret-key';
    const fetchMock = jest.fn(async (url: string, _init?: RequestInit) =>
      jsonResponse(
        { error: { message: `bad key tp-super-secret-key ocg-super-secret-key and or-super-secret-key at ${url}` } },
        401,
      ),
    );
    let caught: unknown;
    try {
      await withMockFetch(fetchMock as never, () => callUpstreamLlm(request()));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const message = (caught as Error).message;
    expect(message).not.toContain('tp-super-secret-key');
    expect(message).not.toContain('ocg-super-secret-key');
    expect(message).not.toContain('or-super-secret-key');
  });
});

/* -------------------------------------------------------------------------- */
/* 6. SSE provider resolution fix                                             */
/* -------------------------------------------------------------------------- */

describe('sseParser provider resolution', () => {
  it('resolves a gemini-model payload without OpenAI markers to gemini', () => {
    const accumulator = parseSseText('data: {"model":"gemini-3.5-flash-lite"}\n\n');
    expect(accumulator.provider).toBe('gemini');
  });

  it('still resolves OpenAI-compatible gemini chunks with choices to openai', () => {
    const accumulator = parseSseText(
      'data: {"model":"google/gemini-3.5-flash-lite","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n',
    );
    expect(accumulator.provider).toBe('openai');
    expect(accumulator.text).toBe('Hi');
  });
});
