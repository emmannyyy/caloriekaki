import { describe, expect, it, jest } from '@jest/globals';
import {
  ANTHROPIC_API_VERSION,
  ANTHROPIC_MESSAGES_URL,
  ANTHROPIC_MODELS_URL,
  fromAnthropicResponse,
  toAnthropicRequest,
} from '../src/ai/anthropicAdapter';
import { AI_PLANS, classifyPlanFailure, requestOnPlan, testPlanKey, type AiPlanKey } from '../src/ai/aiPlans';
import { analyzeMealStream } from '../src/ai/analyzer';
import { sendCoachMessage } from '../src/ai/coachChat';
import { createEmptyCoachMemory } from '../src/services/coachMemory';
import { clearAllSecureKeys, getAiPlanSettings, saveAiPlanSettings } from '../src/services/secureKeys';

const CLAUDE: AiPlanKey = { id: 'claude', key: 'sk-ant-test-secret' };
const OPENAI: AiPlanKey = { id: 'openai', key: 'sk-openai-test-secret' };
const GO: AiPlanKey = { id: 'opencode_go', key: 'oc_sk_secret' };

type Call = { url: string; method: string; headers: Record<string, string>; body: Record<string, any> };

function mockServer(...responses: Array<() => Response>) {
  const calls: Call[] = [];
  const fetchFn = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : {},
    });
    return (responses.shift() ?? (() => anthropicText('ok')))();
  });
  return { calls, fetchFn };
}

const anthropicText = (text: string, stopReason = 'end_turn') =>
  new Response(
    JSON.stringify({
      id: 'msg_01abc',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [
        { type: 'thinking', thinking: 'internal thought must not leak' },
        { type: 'text', text },
      ],
      stop_reason: stopReason,
      usage: { input_tokens: 120, output_tokens: 45 },
    }),
    { status: 200 },
  );

const anthropicToolUse = (id: string, name: string, input: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      id: 'msg_01tool',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [{ type: 'tool_use', id, name, input }],
      stop_reason: 'tool_use',
      usage: { input_tokens: 200, output_tokens: 30 },
    }),
    { status: 200 },
  );

const openAiText = (content: string) =>
  new Response(
    JSON.stringify({
      id: 'chatcmpl_1',
      model: 'gpt-6-luna',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
    }),
    { status: 200 },
  );

const openAiToolUse = (id: string, name: string, args: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      id: 'chatcmpl_tool',
      model: 'gpt-6-luna',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
          },
          finish_reason: 'tool_calls',
        },
      ],
    }),
    { status: 200 },
  );

const errResponse = (status: number, body: Record<string, unknown>) => () =>
  new Response(JSON.stringify(body), { status });

describe('anthropicAdapter', () => {
  it('converts system prompt, vision image, json schema, tools and omits removed params', () => {
    const req = toAnthropicRequest(
      {
        messages: [
          { role: 'system', content: 'You are helpful.' },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What is this?' },
              { type: 'image_url', image_url: { url: 'data:image/jpg;base64,QUJD' } },
            ],
          },
        ],
        temperature: 0.2,
        top_p: 0.9,
        top_k: 40,
        stream: false,
        max_tokens: 512,
        response_format: { type: 'json_schema', json_schema: { name: 'meal', schema: { type: 'object' } } },
        tools: [
          {
            type: 'function',
            function: {
              name: 'search_sg_food_db',
              description: 'Search SG foods',
              parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
            },
          },
        ],
        tool_choice: 'auto',
      },
      'claude-haiku-5-5',
    );

    expect(req.model).toBe('claude-haiku-5-5');
    expect(req.max_tokens).toBe(2048);
    expect(req.output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema: { type: 'object' } } });
    expect(req).not.toHaveProperty('temperature');
    expect(req).not.toHaveProperty('top_p');
    expect(req).not.toHaveProperty('top_k');
    expect(req).not.toHaveProperty('stream');
    expect(req).not.toHaveProperty('response_format');
    expect(req.system).toBe('You are helpful.');
    expect(req.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this?' },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
        ],
      },
    ]);
    expect(req.tools).toEqual([
      {
        name: 'search_sg_food_db',
        description: 'Search SG foods',
        input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      },
    ]);
    expect(req.tool_choice).toEqual({ type: 'auto' });
  });

  it('merges consecutive tool results into one user message and omits empty assistant text', () => {
    const req = toAnthropicRequest(
      {
        messages: [
          { role: 'user', content: 'Log lunch' },
          {
            role: 'assistant',
            content: null,
            tool_calls: [
              { id: 'toolu_1', type: 'function', function: { name: 'a', arguments: '{"x":1}' } },
              { id: 'toolu_2', type: 'function', function: { name: 'b', arguments: 'bad-json' } },
            ],
          },
          { role: 'tool', tool_call_id: 'toolu_1', content: '{"ok":true}' },
          { role: 'tool', tool_call_id: 'toolu_2', content: '{"ok":false}' },
        ],
      },
      'claude-haiku-5-5',
    );

    expect(req.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Log lunch' }] },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'a', input: { x: 1 } },
          { type: 'tool_use', id: 'toolu_2', name: 'b', input: {} },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '{"ok":true}' },
          { type: 'tool_result', tool_use_id: 'toolu_2', content: '{"ok":false}' },
        ],
      },
    ]);
  });

  it('maps text, tool_use, thinking stripping, stop reasons and usage from Anthropic response', () => {
    const res = fromAnthropicResponse({
      id: 'msg_9',
      model: 'claude-sonnet-5-6',
      stop_reason: 'tool_use',
      content: [
        { type: 'thinking', thinking: 'secret chain' },
        { type: 'redacted_thinking', data: 'abc' },
        { type: 'text', text: 'Checking that now.' },
        { type: 'tool_use', id: 'toolu_9', name: 'get_goals', input: {} },
      ],
      usage: { input_tokens: 10, output_tokens: 20 },
    }) as any;

    expect(res.choices[0].finish_reason).toBe('tool_calls');
    expect(res.choices[0].message.content).toBe('Checking that now.');
    expect(res.choices[0].message.content).not.toContain('secret chain');
    expect(res.choices[0].message.tool_calls).toEqual([
      { id: 'toolu_9', type: 'function', function: { name: 'get_goals', arguments: '{}' } },
    ]);
    expect(res.usage).toEqual({ prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 });
    expect((fromAnthropicResponse({ content: [], stop_reason: 'max_tokens' }) as any).choices[0].finish_reason).toBe('length');
    expect((fromAnthropicResponse({ content: [], stop_reason: 'refusal' }) as any).choices[0].finish_reason).toBe('content_filter');
  });
});

describe('Claude and OpenAI API key plans', () => {
  it('checks keys with free GET /v1/models requests and handles errors cleanly', async () => {
    const claudeOk = mockServer(() => new Response(JSON.stringify({ data: [{ id: 'claude-haiku-5-5' }] }), { status: 200 }));
    expect(await testPlanKey('claude', 'sk-ant-ok', claudeOk.fetchFn as any)).toEqual({ ok: true });
    expect(claudeOk.calls[0].method).toBe('GET');
    expect(claudeOk.calls[0].url).toBe(ANTHROPIC_MODELS_URL);
    expect(claudeOk.calls[0].headers['x-api-key']).toBe('sk-ant-ok');
    expect(claudeOk.calls[0].headers['anthropic-version']).toBe(ANTHROPIC_API_VERSION);
    expect(claudeOk.calls[0].headers.Authorization).toBeUndefined();

    const openAiOk = mockServer(() => new Response(JSON.stringify({ data: [{ id: 'gpt-6-luna' }] }), { status: 200 }));
    expect(await testPlanKey('openai', 'sk-ok', openAiOk.fetchFn as any)).toEqual({ ok: true });
    expect(openAiOk.calls[0].method).toBe('GET');
    expect(openAiOk.calls[0].url).toBe('https://api.openai.com/v1/models');
    expect(openAiOk.calls[0].headers.Authorization).toBe('Bearer sk-ok');

    expect((await testPlanKey('claude', 'bad', mockServer(errResponse(401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } })).fetchFn as any)).ok).toBe(false);
    expect(await testPlanKey('openai', 'sk-limited', mockServer(errResponse(429, { error: { type: 'tokens', code: 'rate_limit_exceeded' } })).fetchFn as any)).toEqual({ ok: true });
    expect(await testPlanKey('openai', 'sk-empty', mockServer(errResponse(429, { error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } })).fetchFn as any)).toEqual({
      ok: false,
      message: expect.stringContaining('credit and billing'),
    });
    expect(await testPlanKey('claude', 'sk-empty', mockServer(errResponse(400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } })).fetchFn as any)).toEqual({
      ok: false,
      message: expect.stringContaining('credit and billing'),
    });
  });

  it('sends a tool turn back to Claude untouched, thinking included, and never to anyone else', async () => {
    const blocks = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 'toolu_1', name: 'search_sg_food_db', input: { query: 'laksa' } },
    ];
    const reply = fromAnthropicResponse({ content: blocks, stop_reason: 'tool_use' }) as any;
    const turn = reply.choices[0].message;
    const messages = [{ role: 'user', content: 'Laksa?' }, turn, { role: 'tool', tool_call_id: 'toolu_1', content: '590 kcal' }];
    expect((toAnthropicRequest({ messages }, 'claude-haiku-5-5').messages as any[])[1]).toEqual({ role: 'assistant', content: blocks });

    const server = mockServer(() => openAiText('590 kcal.'));
    await requestOnPlan({ plans: [OPENAI], hasPhotos: false, body: { messages }, fetchFn: server.fetchFn as any });
    expect(JSON.stringify(server.calls[0].body)).not.toContain('anthropic_blocks');
    expect(server.calls[0].body.messages[1].tool_calls).toHaveLength(1);
  });

  it('sorts credit exhaustion, rate limit, bad key and overloaded errors accurately', () => {
    expect(classifyPlanFailure(400, '{"error":{"message":"Your credit balance is too low"}}')).toBe('no_plan');
    expect(classifyPlanFailure(429, '{"error":{"code":"insufficient_quota"}}')).toBe('no_plan');
    expect(classifyPlanFailure(429, '{"error":{"type":"rate_limit_error"}}')).toBe('limit');
    expect(classifyPlanFailure(401, '{"error":{"message":"invalid key"}}')).toBe('bad_key');
    expect(classifyPlanFailure(529, '{"error":{"type":"overloaded_error"}}')).toBe('busy');
    expect(classifyPlanFailure(500, '')).toBe('busy');
  });

  it('scans a photo on Claude and OpenAI with exact native payloads', async () => {
    const mealJson =
      '{"title":"Chicken Rice","scale":"plate","items":[{"name":"Roasted chicken rice","kind":"dish","grams":300,"kcal100":180,"confidence":0.9,"maybe":[]}]}';

    const claudeServer = mockServer(() => anthropicText(mealJson));
    const claudeDraft = await analyzeMealStream(
      { imagesBase64: [{ base64: 'QUJD', mimeType: 'image/jpeg' }] },
      { mode: 'own_plan', aiPlans: [CLAUDE], fetchImpl: claudeServer.fetchFn as any },
      {},
      () => undefined,
    );
    expect(claudeDraft.items[0].name).toBe('Roasted chicken rice');
    expect(claudeDraft.aiProvider).toBe('own_plan');
    expect(claudeServer.calls[0].url).toBe(ANTHROPIC_MESSAGES_URL);
    expect(claudeServer.calls[0].headers['x-api-key']).toBe(CLAUDE.key);
    expect(claudeServer.calls[0].headers['anthropic-version']).toBe(ANTHROPIC_API_VERSION);
    expect(claudeServer.calls[0].body.model).toBe(AI_PLANS.claude.photoModels[0]);
    expect(claudeServer.calls[0].body).not.toHaveProperty('temperature');
    expect(claudeServer.calls[0].body.messages[0].content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }),
      ]),
    );

    const openAiServer = mockServer(() => openAiText(mealJson));
    const openAiDraft = await analyzeMealStream(
      { imagesBase64: [{ base64: 'QUJD', mimeType: 'image/jpeg' }] },
      { mode: 'own_plan', aiPlans: [OPENAI], fetchImpl: openAiServer.fetchFn as any },
      {},
      () => undefined,
    );
    expect(openAiDraft.items[0].name).toBe('Roasted chicken rice');
    expect(openAiDraft.aiProvider).toBe('own_plan');
    expect(openAiServer.calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(openAiServer.calls[0].headers.Authorization).toBe(`Bearer ${OPENAI.key}`);
    expect(openAiServer.calls[0].body.model).toBe(AI_PLANS.openai.photoModels[0]);
    expect(openAiServer.calls[0].body.reasoning_effort).toBe('none');
    expect(openAiServer.calls[0].body.max_completion_tokens).toBeGreaterThan(0);
    expect(openAiServer.calls[0].body).not.toHaveProperty('max_tokens');
    expect(openAiServer.calls[0].body).not.toHaveProperty('temperature');
  });

  it('handles typed meal corrections on Claude and OpenAI', async () => {
    const correctedJson =
      '{"title":"Chicken Rice","scale":"plate","items":[{"name":"Steamed chicken rice","kind":"dish","grams":250,"kcal100":160,"confidence":0.9,"maybe":[]}]}';
    for (const [plan, makeReply] of [
      [CLAUDE, () => anthropicText(correctedJson)],
      [OPENAI, () => openAiText(correctedJson)],
    ] as const) {
      const server = mockServer(makeReply);
      const draft = await analyzeMealStream(
        { text: 'chicken rice', notes: 'Correction: steamed instead of roasted, half rice' },
        { mode: 'own_plan', aiPlans: [plan], fetchImpl: server.fetchFn as any },
        {},
        () => undefined,
      );
      expect(draft.items[0].name).toBe('Steamed chicken rice');
      expect(draft.aiProvider).toBe('own_plan');
      expect(JSON.stringify(server.calls[0].body)).toContain('steamed instead of roasted');
    }
  });

  it('runs a Coach tool round trip on Claude and OpenAI', async () => {
    const claudeServer = mockServer(
      () => anthropicToolUse('toolu_search', 'search_sg_food_db', { query: 'chicken rice', limit: 2 }),
      () => anthropicText('Chicken rice is around 600 kcal.'),
    );
    const claudeResult = await sendCoachMessage({
      text: 'How many calories in chicken rice?',
      mode: 'own_plan',
      aiPlans: [CLAUDE],
      fetchImpl: claudeServer.fetchFn as any,
      memory: createEmptyCoachMemory(),
      toolDeps: {
        searchSgFoodDb: async () => [
          { id: 'sg-1', name: 'Chicken rice', servingLabel: '1 plate', grams: 300, calories: 600, proteinG: 28, carbsG: 70, fatG: 22, source: 'hpb' } as any,
        ],
      },
    });
    expect(claudeResult.providerUsed).toBe('own_plan');
    expect(claudeResult.reply).toBe('Chicken rice is around 600 kcal.');
    expect(claudeServer.calls).toHaveLength(2);
    expect(claudeServer.calls[0].body.tools[0]).toHaveProperty('input_schema');
    expect(claudeServer.calls[1].body.messages[1]).toEqual({
      role: 'assistant',
      content: [expect.objectContaining({ type: 'tool_use', id: 'toolu_search', name: 'search_sg_food_db' })],
    });
    expect(claudeServer.calls[1].body.messages[2]).toEqual({
      role: 'user',
      content: [expect.objectContaining({ type: 'tool_result', tool_use_id: 'toolu_search' })],
    });

    const openAiServer = mockServer(
      () => openAiToolUse('call_search', 'search_sg_food_db', { query: 'laksa', limit: 2 }),
      () => openAiText('Laksa is around 590 kcal.'),
    );
    const openAiResult = await sendCoachMessage({
      text: 'How many calories in laksa?',
      mode: 'own_plan',
      aiPlans: [OPENAI],
      fetchImpl: openAiServer.fetchFn as any,
      memory: createEmptyCoachMemory(),
      toolDeps: {
        searchSgFoodDb: async () => [
          { id: 'sg-2', name: 'Laksa', servingLabel: '1 bowl', grams: 400, calories: 590, proteinG: 20, carbsG: 65, fatG: 28, source: 'hpb' } as any,
        ],
      },
    });
    expect(openAiResult.providerUsed).toBe('own_plan');
    expect(openAiResult.reply).toBe('Laksa is around 590 kcal.');
    expect(openAiServer.calls).toHaveLength(2);
    expect(openAiServer.calls[0].body.reasoning_effort).toBe('none');
    expect(openAiServer.calls[1].body.messages[2]).toEqual(
      expect.objectContaining({ role: 'assistant', tool_calls: [expect.objectContaining({ id: 'call_search' })] }),
    );
    expect(openAiServer.calls[1].body.messages[3]).toEqual(
      expect.objectContaining({ role: 'tool', tool_call_id: 'call_search', name: 'search_sg_food_db' }),
    );
  });

  it('falls back to stronger model on 404/529, and switches plans on credit/limit/bad-key without leaking keys', async () => {
    const modelFallback = mockServer(
      errResponse(404, { error: { type: 'not_found_error', message: 'model missing' } }),
      () => anthropicText('fallback ok'),
    );
    const res1 = await requestOnPlan({ plans: [CLAUDE], hasPhotos: true, body: { messages: [] }, fetchFn: modelFallback.fetchFn as any });
    expect(res1.model).toBe('claude-sonnet-5-6');
    expect(res1.attempts).toBe(2);

    const onSwitch = jest.fn();
    const creditFallback = mockServer(
      errResponse(400, { error: { message: 'Your credit balance is too low' } }),
      () => openAiText('backup ok'),
    );
    const res2 = await requestOnPlan({ plans: [CLAUDE, OPENAI], hasPhotos: false, body: { messages: [] }, fetchFn: creditFallback.fetchFn as any, onSwitch });
    expect(res2.plan).toBe('openai');
    expect(creditFallback.calls).toHaveLength(2);
    expect(onSwitch).toHaveBeenCalledWith(expect.stringContaining('OpenAI'));

    const badKeyServer = mockServer(errResponse(401, { error: { message: `bad ${CLAUDE.key}` } }));
    const err = await requestOnPlan({ plans: [CLAUDE], hasPhotos: true, body: { messages: [] }, fetchFn: badKeyServer.fetchFn as any }).catch((e: Error) => e);
    expect(badKeyServer.calls).toHaveLength(1);
    expect((err as Error).message).not.toContain(CLAUDE.key);
  });

  it('keeps saved health notes on the phone for Claude and OpenAI', async () => {
    const memory = createEmptyCoachMemory();
    memory.facts.push({ id: 'f1', category: 'allergy', content: 'Allergic to moonmelon', createdAt: '', updatedAt: '' } as any);

    for (const [plan, makeReply] of [
      [CLAUDE, () => anthropicText('Hi!')],
      [OPENAI, () => openAiText('Hi!')],
    ] as const) {
      const server = mockServer(makeReply);
      await sendCoachMessage({ text: 'hello', mode: 'own_plan', aiPlans: [plan], fetchImpl: server.fetchFn as any, memory });
      const sent = JSON.stringify(server.calls[0].body);
      expect(sent).not.toMatch(/moonmelon/i);
      expect(sent).toMatch(/ask once about allergies/);
    }

    const goServer = mockServer(() => openAiText('Hi!'));
    await sendCoachMessage({ text: 'hello', mode: 'own_plan', aiPlans: [GO], fetchImpl: goServer.fetchFn as any, memory });
    expect(JSON.stringify(goServer.calls[0].body)).toMatch(/moonmelon/i);
  });

  it('persists Claude and OpenAI keys and removes them on clearAllSecureKeys', async () => {
    await saveAiPlanSettings({
      keys: { claude: 'sk-ant-1', openai: 'sk-oa-2', token_pass: 'vck-3' },
      active: 'claude',
    });
    expect(await getAiPlanSettings()).toEqual({
      keys: { claude: 'sk-ant-1', openai: 'sk-oa-2', token_pass: 'vck-3' },
      active: 'claude',
    });
    await saveAiPlanSettings({ keys: { openai: 'sk-oa-2' }, active: 'claude' });
    expect(await getAiPlanSettings()).toEqual({ keys: { openai: 'sk-oa-2' }, active: null });
    await clearAllSecureKeys();
    expect(await getAiPlanSettings()).toEqual({ keys: {}, active: null });
  });
});
