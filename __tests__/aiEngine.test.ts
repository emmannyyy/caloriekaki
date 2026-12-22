/// <reference types="jest" />

import {
  AiEngineError,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_MAX_TOOL_ROUNDS,
  DEFAULT_OPENROUTER_MODEL,
  analyzeMealStream,
  parseMealDraftFromModelText,
  parsePartialMealDraftFromText,
  resolveModelForMode,
  resolveProxyUrl,
  type AnalyzerConfig,
  type DraftContext,
} from '../src/ai/analyzer';
import {
  JPEG_COMPRESSION_QUALITY,
  JPEG_QUALITY,
  MAX_IMAGE_WIDTH,
  estimateGeminiImageTokens,
  prepareMealImage,
} from '../src/ai/imagePrep';
import {
  LOCAL_HEURISTIC_MODEL,
  splitSingaporeMealText,
} from '../src/ai/localHeuristic';
import {
  FOOD_ESTIMATION_SYSTEM_PROMPT,
  buildMealUserPrompt,
  formatSgtClock,
  inferSgtMealType,
} from '../src/ai/prompts';
import {
  SseParser,
  parseSseStream,
  parseSseText,
  type ParsedStreamEvent,
  type StreamChunk,
} from '../src/ai/sseParser';
import {
  GEMINI_FUNCTION_DECLARATIONS,
  OPENAI_TOOL_DEFINITIONS,
  TOOL_DEFINITIONS,
  createToolExecutor,
  executeToolCall,
  formatToolResultForModel,
  getGeminiTools,
  getOpenAiTools,
  type ToolDependencies,
} from '../src/ai/tools';
import {
  lookupChainMenu as searchChainMenu,
  searchSgFoodDb as searchBundledSgFoodDb,
} from '../src/services/foodSearch';
import { clearAiTraces, getAiTraces } from '../src/services/aiTrace';
import type {
  MealDraft,
  MealType,
  SgFoodItem,
  StreamEvent,
} from '../src/types';

/* -------------------------------------------------------------------------- */
/* Shared fixtures + helpers                                                  */
/* -------------------------------------------------------------------------- */

const HPB_ROASTED_CHICKEN_RICE: SgFoodItem = {
  id: 'hpb_roasted_chicken_rice_001',
  name: 'Roasted Chicken Rice',
  aliases: ['roast chicken rice', 'roasted chicken rice', '烧鸡饭'],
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

const HPB_KOPI_O_KOSONG: SgFoodItem = {
  id: 'hpb_kopi_o_kosong_001',
  name: 'Kopi O Kosong',
  aliases: ['kopi o kosong', 'kopi o kosong peng'],
  category: 'Drink · Kopitiam',
  servingDesc: '1 cup (240 ml)',
  servingGrams: 240,
  calories: 3,
  proteinG: 0.2,
  carbsG: 0.5,
  fatG: 0.1,
  sodiumMg: 5,
  source: 'hpb_sg_foodid',
};

const CHAIN_MCSPICY: SgFoodItem = {
  id: 'mcd_sg_mcspicy_001',
  name: 'McSpicy',
  aliases: ['mcspicy', 'mcspicy burger'],
  category: 'Burger',
  servingDesc: '1 burger (185 g)',
  servingGrams: 185,
  calories: 530,
  proteinG: 27,
  carbsG: 44,
  fatG: 27,
  sodiumMg: 1020,
  source: 'sg_chain',
  chainName: "McDonald's",
};

const CHAIN_FRIES_MEDIUM: SgFoodItem = {
  id: 'mcd_sg_fries_medium_001',
  name: 'French Fries (Medium)',
  aliases: ['fries', 'medium fries', 'french fries'],
  category: 'Sides',
  servingDesc: '1 medium pack (113 g)',
  servingGrams: 113,
  calories: 330,
  proteinG: 4,
  carbsG: 42,
  fatG: 16,
  sodiumMg: 260,
  source: 'sg_chain',
  chainName: "McDonald's",
};

interface CollectedEvents {
  events: StreamEvent[];
  handler: (event: StreamEvent) => void;
  ofType: <T extends StreamEvent['type']>(
    type: T,
  ) => Array<Extract<StreamEvent, { type: T }>>;
}

function collectEvents(): CollectedEvents {
  const events: StreamEvent[] = [];
  return {
    events,
    handler: (event: StreamEvent) => {
      events.push(event);
    },
    ofType: <T extends StreamEvent['type']>(type: T) =>
      events.filter(
        (event): event is Extract<StreamEvent, { type: T }> => event.type === type,
      ),
  };
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function splitString(text: string, size: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

function asyncChunkSource(
  chunks: Array<string | Uint8Array>,
): AsyncIterable<StreamChunk> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        yield chunk;
      }
    },
  };
}

function sseResponse(
  chunks: string[],
  headers: Record<string, string> = { 'content-type': 'text/event-stream' },
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream as unknown as BodyInit, { status: 200, headers });
}

function openAiChunk(
  delta: Record<string, unknown>,
  finishReason: string | null = null,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1766281800,
    model: 'test-model',
    choices: [{ index: 0, delta, finish_reason: finishReason }],
    ...extra,
  };
}

function openAiData(payload: unknown): string {
  return `data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`;
}

function buildOpenAiTextSse(
  text: string,
  options: { chunkSize?: number; finishReason?: string; done?: boolean } = {},
): string {
  const chunkSize = options.chunkSize ?? 19;
  let out = openAiData(openAiChunk({ role: 'assistant', content: '' }));
  for (const piece of splitString(text, chunkSize)) {
    out += openAiData(openAiChunk({ content: piece }));
  }
  out += openAiData(openAiChunk({}, options.finishReason ?? 'stop'));
  out += openAiData({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 90 } });
  if (options.done !== false) out += openAiData('[DONE]');
  return out;
}

function buildOpenAiToolCallSse(
  calls: Array<{ id: string; name: string; argsChunks: string[] }>,
  finishReason = 'tool_calls',
): string {
  let out = openAiData(
    openAiChunk({
      role: 'assistant',
      content: null,
      tool_calls: calls.map((call, index) => ({
        index,
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.argsChunks[0] ?? '' },
      })),
    }),
  );
  const maxChunks = Math.max(...calls.map((call) => call.argsChunks.length));
  for (let step = 1; step < maxChunks; step += 1) {
    const toolCalls = calls
      .map((call, index) =>
        call.argsChunks[step] !== undefined
          ? { index, function: { arguments: call.argsChunks[step] } }
          : null,
      )
      .filter((value): value is { index: number; function: { arguments: string } } =>
        Boolean(value),
      );
    if (toolCalls.length > 0) {
      out += openAiData(openAiChunk({ tool_calls: toolCalls }));
    }
  }
  out += openAiData(openAiChunk({}, finishReason));
  out += openAiData('[DONE]');
  return out;
}

function geminiEvent(payload: Record<string, unknown>): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function buildGeminiTextSse(text: string, chunkSize = 37): string {
  const slices = splitString(text, chunkSize);
  return slices
    .map((slice, index) =>
      geminiEvent({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: slice }] },
            ...(index === slices.length - 1 ? { finishReason: 'STOP' } : {}),
            index: 0,
          },
        ],
        ...(index === slices.length - 1
          ? {
              usageMetadata: {
                promptTokenCount: 150,
                candidatesTokenCount: 85,
                totalTokenCount: 235,
              },
              modelVersion: 'gemini-2.5-flash',
            }
          : {}),
      }),
    )
    .join('');
}

function buildFinalMealJson(items: Array<Record<string, unknown>>, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const totalCalories = items.reduce((sum, item) => sum + Number(item.calories ?? 0), 0);
  const totalProteinG = items.reduce((sum, item) => sum + Number(item.proteinG ?? 0), 0);
  const totalCarbsG = items.reduce((sum, item) => sum + Number(item.carbsG ?? 0), 0);
  const totalFatG = items.reduce((sum, item) => sum + Number(item.fatG ?? 0), 0);
  return {
    title: 'Test Meal',
    mealType: 'lunch',
    items,
    totalCalories,
    totalProteinG: Math.round(totalProteinG * 10) / 10,
    totalCarbsG: Math.round(totalCarbsG * 10) / 10,
    totalFatG: Math.round(totalFatG * 10) / 10,
    uncertaintyPct: 8,
    reasoning: 'Grounded meal breakdown.',
    ...overrides,
  };
}

const ROASTED_CHICKEN_RICE_ITEM = {
  name: 'Roasted Chicken Rice',
  matchedFoodId: HPB_ROASTED_CHICKEN_RICE.id,
  source: 'hpb_sg_foodid',
  portionLabel: '1 plate (420 g)',
  portionMultiplier: 1,
  grams: 420,
  calories: 607,
  proteinG: 32,
  carbsG: 74,
  fatG: 18,
  fiberG: 2.1,
  sodiumMg: 900,
  uncertaintyPct: 6,
  confidence: 0.92,
  reasoning: 'Exact HPB match for one plate.',
};

const KOPI_O_KOSONG_ITEM = {
  name: 'Kopi O Kosong',
  matchedFoodId: HPB_KOPI_O_KOSONG.id,
  source: 'hpb_sg_foodid',
  portionLabel: '1 cup (240 ml)',
  portionMultiplier: 1,
  grams: 240,
  calories: 3,
  proteinG: 0.2,
  carbsG: 0.5,
  fatG: 0.1,
  sodiumMg: 5,
  uncertaintyPct: 6,
  confidence: 0.92,
  reasoning: 'Exact HPB match for kopi o kosong.',
};

const MCSPICY_ITEM = {
  name: 'McSpicy',
  matchedFoodId: CHAIN_MCSPICY.id,
  source: 'sg_chain',
  portionLabel: '1 burger (185 g)',
  portionMultiplier: 1,
  grams: 185,
  calories: 530,
  proteinG: 27,
  carbsG: 44,
  fatG: 27,
  sodiumMg: 1020,
  uncertaintyPct: 6,
  confidence: 0.95,
  reasoning: "McDonald's SG menu match for one McSpicy.",
};

const FRIES_ITEM = {
  name: 'French Fries (Medium)',
  matchedFoodId: CHAIN_FRIES_MEDIUM.id,
  source: 'sg_chain',
  portionLabel: '1 medium pack (113 g)',
  portionMultiplier: 1,
  grams: 113,
  calories: 330,
  proteinG: 4,
  carbsG: 42,
  fatG: 16,
  sodiumMg: 260,
  uncertaintyPct: 6,
  confidence: 0.93,
  reasoning: "McDonald's SG menu match for medium fries.",
};

function parseRequestBody(init?: RequestInit): Record<string, unknown> {
  const body = init?.body;
  if (typeof body !== 'string') throw new Error('Expected a JSON string request body.');
  return JSON.parse(body) as Record<string, unknown>;
}

/* -------------------------------------------------------------------------- */
/* 1. SSE parser                                                              */
/* -------------------------------------------------------------------------- */

describe('sseParser', () => {
  it('parses fragmented OpenAI/OpenRouter text chunks, CRLF, usage and [DONE]', async () => {
    const streamText =
      'data: {"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}\r\n\r\n' +
      openAiData(openAiChunk({ content: 'Roasted ' })) +
      openAiData(openAiChunk({ content: 'chicken ' })) +
      openAiData(openAiChunk({ content: 'rice + ' })) +
      openAiData(openAiChunk({ content: 'kopi o kosong' })) +
      openAiData(openAiChunk({}, 'stop')) +
      openAiData({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }) +
      openAiData('[DONE]');

    // Split at awkward places: mid-prefix, mid-JSON, mid-CRLF and mid-[DONE].
    const fragments = splitString(streamText, 7);
    const allChunks: Array<string | Uint8Array> = [];
    let byteOffset = 0;
    const fullBytes = bytes(streamText);
    for (const fragment of fragments) {
      const fragmentBytes = bytes(fragment);
      const next = fullBytes.slice(byteOffset, byteOffset + fragmentBytes.length);
      // Alternate string and byte fragments to exercise both input types.
      allChunks.push(byteOffset % 2 === 0 ? new TextDecoder().decode(next) : next);
      byteOffset += fragmentBytes.length;
    }

    const events: ParsedStreamEvent[] = [];
    const accumulator = await parseSseStream(
      asyncChunkSource(allChunks),
      (event) => events.push(event),
    );

    expect(accumulator.text).toBe('Roasted chicken rice + kopi o kosong');
    expect(accumulator.finishReason).toBe('stop');
    expect(accumulator.usage).toEqual({ prompt_tokens: 10, completion_tokens: 5 });
    expect(accumulator.done).toBe(true);
    expect(accumulator.errors).toEqual([]);
    expect(accumulator.provider).toBe('openai');

    const textDeltas = events
      .filter((event): event is Extract<ParsedStreamEvent, { type: 'text_delta' }> =>
        event.type === 'text_delta',
      )
      .map((event) => event.text);
    expect(textDeltas.join('')).toBe('Roasted chicken rice + kopi o kosong');
    expect(events[events.length - 1].type).toBe('done');
    expect(events.some((event) => event.type === 'finish' && event.reason === 'stop')).toBe(
      true,
    );
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1);
  });

  it('accumulates fragmented OpenAI tool_call deltas and emits completed tool calls', async () => {
    // Deliberately fragmented function name and arguments, with two calls interleaved.
    const streamText =
      openAiData(
        openAiChunk({
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_abc',
              type: 'function',
              function: { name: 'search_', arguments: '{"query":"roast' },
            },
          ],
        }),
      ) +
      openAiData(
        openAiChunk({
          tool_calls: [
            {
              index: 0,
              function: { name: 'sg_food_db', arguments: 'ed chicken rice",' },
            },
            {
              index: 1,
              id: 'call_def',
              type: 'function',
              function: { name: 'lookup_chain_menu', arguments: '{"chain_name":"KFC","item' },
            },
          ],
        }),
      ) +
      openAiData(
        openAiChunk({
          tool_calls: [
            { index: 0, function: { arguments: '"limit":5}' } },
            { index: 1, function: { arguments: '_query":"Zinger"}' } },
          ],
        }),
      ) +
      openAiData(openAiChunk({}, 'tool_calls')) +
      openAiData('[DONE]');

    const events: ParsedStreamEvent[] = [];
    const accumulator = await parseSseStream(
      asyncChunkSource(splitString(streamText, 11)),
      (event) => events.push(event),
    );

    expect(accumulator.errors).toEqual([]);
    expect(accumulator.finishReason).toBe('tool_calls');
    expect(accumulator.toolCalls).toHaveLength(2);

    const first = accumulator.toolCalls[0];
    expect(first.id).toBe('call_abc');
    expect(first.name).toBe('search_sg_food_db');
    expect(JSON.parse(first.arguments)).toEqual({ query: 'roasted chicken rice', limit: 5 });

    const second = accumulator.toolCalls[1];
    expect(second.id).toBe('call_def');
    expect(second.name).toBe('lookup_chain_menu');
    expect(JSON.parse(second.arguments)).toEqual({
      chain_name: 'KFC',
      item_query: 'Zinger',
    });

    const completed = events.filter(
      (event): event is Extract<ParsedStreamEvent, { type: 'tool_call' }> =>
        event.type === 'tool_call',
    );
    expect(completed).toHaveLength(2);
    expect(completed[0].id).toBe('call_abc');
    expect(completed[0].name).toBe('search_sg_food_db');
    expect(completed[1].name).toBe('lookup_chain_menu');
    expect(
      events.filter((event) => event.type === 'tool_call_delta').length,
    ).toBeGreaterThanOrEqual(4);

    const deltaNames = events
      .filter(
        (event): event is Extract<ParsedStreamEvent, { type: 'tool_call_delta' }> =>
          event.type === 'tool_call_delta',
      )
      .map((event) => event.name)
      .filter(Boolean);
    expect(deltaNames).toEqual(expect.arrayContaining(['search_', 'sg_food_db']));
  });

  it('parses Gemini SSE with thought parts skipped, UTF-8 across byte chunks, functionCall and signatures', async () => {
    const payload1 = {
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              { thought: true, text: 'Thinking about kopi o kosong sugar...' },
              { text: 'Kopi O Kosong 咖啡乌 ' },
            ],
          },
          index: 0,
        },
      ],
    };
    const payload2 = {
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              { text: 'costs ~3 kcal. ' },
              {
                thoughtSignature: 'sig_abc_123',
                functionCall: {
                  name: 'search_sg_food_db',
                  args: { query: 'kopi o kosong', limit: 3 },
                },
              },
            ],
          },
          finishReason: 'STOP',
          index: 0,
        },
      ],
      usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12, totalTokenCount: 52 },
      modelVersion: 'gemini-2.5-flash',
    };
    const streamText = geminiEvent(payload1) + geminiEvent(payload2);
    const encoded = bytes(streamText);

    // Slice bytes into tiny pieces so multi-byte Chinese UTF-8 crosses chunks.
    const byteChunks: Uint8Array[] = [];
    for (let i = 0; i < encoded.length; i += 5) {
      byteChunks.push(encoded.slice(i, i + 5));
    }

    const events: ParsedStreamEvent[] = [];
    const accumulator = await parseSseStream(
      asyncChunkSource(byteChunks),
      (event) => events.push(event),
      { provider: 'auto' },
    );

    expect(accumulator.provider).toBe('gemini');
    expect(accumulator.text).toBe('Kopi O Kosong 咖啡乌 costs ~3 kcal. ');
    expect(accumulator.text).not.toContain('Thinking');
    expect(accumulator.finishReason).toBe('STOP');
    expect(accumulator.done).toBe(true);
    expect(accumulator.errors).toEqual([]);
    expect(accumulator.usage).toEqual({
      promptTokenCount: 40,
      candidatesTokenCount: 12,
      totalTokenCount: 52,
    });
    expect(accumulator.toolCalls).toHaveLength(1);
    expect(accumulator.toolCalls[0].id).toBe('gemini_call_0');
    expect(accumulator.toolCalls[0].name).toBe('search_sg_food_db');
    expect(JSON.parse(accumulator.toolCalls[0].arguments)).toEqual({
      query: 'kopi o kosong',
      limit: 3,
    });
    // Raw Gemini parts (including thoughtSignature) are preserved for replay.
    expect(accumulator.geminiParts).toHaveLength(4);
    expect(
      (accumulator.geminiParts[3] as { thoughtSignature?: string }).thoughtSignature,
    ).toBe('sig_abc_123');

    const textDeltas = events
      .filter((event): event is Extract<ParsedStreamEvent, { type: 'text_delta' }> =>
        event.type === 'text_delta',
      )
      .map((event) => event.text);
    expect(textDeltas.join('')).toBe(accumulator.text);
    expect(textDeltas.join('')).not.toContain('Thinking');
    expect(events.some((event) => event.type === 'tool_call')).toBe(true);
    expect(events.some((event) => event.type === 'finish' && event.reason === 'STOP')).toBe(
      true,
    );
    expect(events[events.length - 1].type).toBe('done');
  });

  it('flushes Gemini-style streams without [DONE] and tolerates missing blank lines', () => {
    const geminiNoDone =
      geminiEvent({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: 'Part one. ' }] },
            index: 0,
          },
        ],
      }) +
      geminiEvent({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ functionCall: { name: 'lookup_barcode', args: { barcode: '12345678' } } }],
            },
            index: 0,
          },
        ],
      });
    const parser = new SseParser();
    parser.push(geminiNoDone.slice(0, 25));
    parser.push(geminiNoDone.slice(25));
    const accumulator = parser.flush();
    expect(accumulator.text).toBe('Part one. ');
    expect(accumulator.toolCalls).toHaveLength(1);
    expect(accumulator.toolCalls[0].name).toBe('lookup_barcode');
    expect(accumulator.toolCalls[0].id).toBe('gemini_call_0');
    expect(accumulator.done).toBe(true);
    expect(accumulator.errors).toEqual([]);

    // Two complete data events without blank-line separators should still parse.
    const noBlankLine =
      openAiData(openAiChunk({ content: 'A' })) +
      openAiData(openAiChunk({ content: 'B' })) +
      openAiData('[DONE]');
    const accumulator2 = parseSseText(noBlankLine);
    expect(accumulator2.text).toBe('AB');
    expect(accumulator2.done).toBe(true);
  });

  it('records provider error payloads as error events without throwing', () => {
    const events: ParsedStreamEvent[] = [];
    const eventsStream =
      openAiData({
        error: { code: 429, message: 'Daily quota exceeded for this account' },
      });
    const accumulator = parseSseText(eventsStream, (event) => events.push(event));
    expect(accumulator.errors).toEqual(['Daily quota exceeded for this account']);
    expect(events.some((event) => event.type === 'error')).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Tool schemas + executor                                                 */
/* -------------------------------------------------------------------------- */

describe('tools schemas and executeToolCall dispatcher', () => {
  it('exposes all five tools in OpenAI and Gemini compatible formats', () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual([
      'search_sg_food_db',
      'lookup_chain_menu',
      'lookup_barcode',
      'log_meal',
      'get_daily_summary',
    ]);
    expect(OPENAI_TOOL_DEFINITIONS).toHaveLength(5);
    expect(getOpenAiTools()).toBe(OPENAI_TOOL_DEFINITIONS);
    for (const tool of OPENAI_TOOL_DEFINITIONS) {
      expect(tool.type).toBe('function');
      expect(tool.function.parameters.type).toBe('object');
      expect(typeof tool.function.description).toBe('string');
      expect(tool.function.name).toBeTruthy();
    }
    const searchTool = OPENAI_TOOL_DEFINITIONS.find(
      (tool) => tool.function.name === 'search_sg_food_db',
    );
    expect(searchTool?.function.parameters.required).toEqual(['query']);
    expect(searchTool?.function.parameters.properties?.limit?.type).toBe('integer');
    const chainTool = OPENAI_TOOL_DEFINITIONS.find(
      (tool) => tool.function.name === 'lookup_chain_menu',
    );
    expect(chainTool?.function.parameters.required).toEqual(['chain_name', 'item_query']);
    const logTool = OPENAI_TOOL_DEFINITIONS.find(
      (tool) => tool.function.name === 'log_meal',
    );
    expect(logTool?.function.parameters.required).toEqual(['title', 'meal_type', 'items']);

    const geminiTools = getGeminiTools();
    expect(geminiTools).toHaveLength(1);
    expect(geminiTools[0].functionDeclarations).toHaveLength(5);
    expect(GEMINI_FUNCTION_DECLARATIONS.map((decl) => decl.name)).toEqual(
      TOOL_DEFINITIONS.map((tool) => tool.name),
    );
    for (const declaration of GEMINI_FUNCTION_DECLARATIONS) {
      expect(declaration.parameters.type).toBe('OBJECT');
      expect(JSON.stringify(declaration.parameters)).not.toContain('additionalProperties');
      expect(JSON.stringify(declaration.parameters)).not.toContain('"object"');
    }
    const geminiLog = GEMINI_FUNCTION_DECLARATIONS.find((decl) => decl.name === 'log_meal');
    expect(geminiLog?.parameters.properties?.meal_type?.type).toBe('STRING');
    expect(geminiLog?.parameters.properties?.items?.type).toBe('ARRAY');
    expect(geminiLog?.parameters.properties?.items?.items?.type).toBe('OBJECT');
  });

  it('dispatches search_sg_food_db, lookup_chain_menu and lookup_barcode with argument normalisation', async () => {
    const searchSgFoodDb = jest.fn(async (_query: string, _limit?: number) => [
      HPB_ROASTED_CHICKEN_RICE,
    ]);
    const lookupChainMenu = jest.fn(async (_chain: string, _item: string) => [CHAIN_MCSPICY]);
    const lookupBarcode = jest.fn(async (_barcode: string) => [HPB_KOPI_O_KOSONG]);
    const deps: ToolDependencies = { searchSgFoodDb, lookupChainMenu, lookupBarcode };

    const searchResult = await executeToolCall(
      'search_sg_food_db',
      { query: '  roasted chicken rice  ', limit: 500 },
      deps,
    );
    expect(searchResult.ok).toBe(true);
    expect(searchSgFoodDb).toHaveBeenCalledWith('roasted chicken rice', 20);
    expect(Array.isArray(searchResult.data)).toBe(true);
    expect(searchResult.summary).toContain('Roasted Chicken Rice');
    expect(searchResult.summary).toContain('607 kcal');
    expect(searchResult.summary).toContain(HPB_ROASTED_CHICKEN_RICE.id);

    const compact = JSON.parse(formatToolResultForModel(searchResult)) as {
      ok: boolean;
      name: string;
      data: SgFoodItem[];
      summary: string;
    };
    expect(compact.ok).toBe(true);
    expect(compact.name).toBe('search_sg_food_db');
    expect(compact.data[0].id).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(compact.data[0].calories).toBe(607);
    expect(compact.summary).toContain('Roasted Chicken Rice');

    const chainResult = await executeToolCall(
      'lookup_chain_menu',
      { chain_name: "McDonald's", item_query: 'McSpicy' },
      deps,
    );
    expect(chainResult.ok).toBe(true);
    expect(lookupChainMenu).toHaveBeenCalledWith("McDonald's", 'McSpicy');
    expect(chainResult.summary).toContain('McSpicy');

    const barcodeResult = await executeToolCall(
      'lookup_barcode',
      JSON.stringify({ barcode: '8888888888888' }),
      deps,
    );
    expect(barcodeResult.ok).toBe(true);
    expect(lookupBarcode).toHaveBeenCalledWith('8888888888888');
    expect(barcodeResult.summary).toContain('Kopi O Kosong');

    const executor = createToolExecutor(deps);
    const viaExecutor = await executor.execute('search_sg_food_db', { query: 'chicken rice' });
    expect(viaExecutor.ok).toBe(true);
  });

  it('dispatches log_meal and get_daily_summary, and returns structured failures', async () => {
    const logMeal = jest.fn(async () => ({ id: 'meal_123', totalCalories: 610 }));
    const getDailySummary = jest.fn(async (dateKey?: string) => ({
      dateKey: dateKey ?? '2026-12-21',
      totalCalories: 1450,
      totalProteinG: 82,
      mealCount: 3,
    }));
    const deps: ToolDependencies = { logMeal, getDailySummary };

    const logResult = await executeToolCall(
      'log_meal',
      {
        title: 'Chicken rice lunch',
        meal_type: 'LUNCH',
        items: [{ name: 'Roasted Chicken Rice', calories: 607 }],
        notes: 'Extra chilli',
      },
      deps,
    );
    expect(logResult.ok).toBe(true);
    expect(logMeal).toHaveBeenCalledWith({
      title: 'Chicken rice lunch',
      mealType: 'lunch',
      items: [{ name: 'Roasted Chicken Rice', calories: 607 }],
      notes: 'Extra chilli',
    });
    expect(logResult.summary).toContain('Chicken rice lunch');
    expect(logResult.summary).toContain('meal_123');
    expect(logResult.summary).toContain('610 kcal');

    const summaryResult = await executeToolCall(
      'get_daily_summary',
      { date_key: '2026-12-21' },
      deps,
    );
    expect(summaryResult.ok).toBe(true);
    expect(getDailySummary).toHaveBeenCalledWith('2026-12-21');
    expect(summaryResult.summary).toContain('1450 kcal');
    expect(summaryResult.summary).toContain('3 meal(s)');

    const badDate = await executeToolCall('get_daily_summary', { date_key: '21-12-2026' }, deps);
    expect(badDate.ok).toBe(false);
    expect(badDate.error).toContain('Invalid date_key');

    const missingQuery = await executeToolCall('search_sg_food_db', {}, deps);
    expect(missingQuery.ok).toBe(false);
    expect(missingQuery.error).toContain('query');

    const unconfigured = await executeToolCall('search_sg_food_db', { query: 'laksa' }, {});
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.error).toContain('not configured');

    const unknown = await executeToolCall('delete_everything', {}, deps);
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toContain('Unknown tool');

    const throwingDeps: ToolDependencies = {
      searchSgFoodDb: async () => {
        throw new Error('SQLite unavailable');
      },
    };
    const failure = await executeToolCall(
      'search_sg_food_db',
      { query: 'roti prata' },
      throwingDeps,
    );
    expect(failure.ok).toBe(false);
    expect(failure.error).toContain('SQLite unavailable');
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Local heuristic fallback                                                */
/* -------------------------------------------------------------------------- */

describe('local_heuristic fallback', () => {
  const buildDeps = () => {
    const searchSgFoodDb = jest.fn(
      async (query: string, _limit?: number): Promise<SgFoodItem[]> => {
        const lowered = query.toLowerCase();
        if (lowered.includes('roasted chicken rice')) return [HPB_ROASTED_CHICKEN_RICE];
        if (lowered.includes('kopi o kosong')) return [HPB_KOPI_O_KOSONG];
        if (lowered.includes('mcspicy')) return [CHAIN_MCSPICY];
        if (lowered.includes('fries')) return [CHAIN_FRIES_MEDIUM];
        return [];
      },
    );
    return { searchSgFoodDb, deps: { searchSgFoodDb } as ToolDependencies };
  };

  it('splits components and streams a grounded MealDraft for "roasted chicken rice + kopi o kosong"', async () => {
    const { searchSgFoodDb, deps } = buildDeps();
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      {
        text: 'roasted chicken rice + kopi o kosong',
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      { mode: 'local_heuristic' },
      deps,
      collector.handler,
    );

    expect(searchSgFoodDb).toHaveBeenCalledTimes(2);
    expect(searchSgFoodDb).toHaveBeenNthCalledWith(1, 'roasted chicken rice', 5);
    expect(searchSgFoodDb).toHaveBeenNthCalledWith(2, 'kopi o kosong', 5);

    expect(draft.aiProvider).toBe('local_heuristic');
    expect(draft.aiModel).toBe(LOCAL_HEURISTIC_MODEL);
    expect(draft.mealType).toBe('lunch');
    expect(draft.title).toBe('Roasted chicken rice + kopi o kosong');
    expect(draft.items).toHaveLength(2);

    const rice = draft.items[0];
    expect(rice.name).toBe('Roasted Chicken Rice');
    expect(rice.matchedFoodId).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(rice.source).toBe('hpb_sg_foodid');
    expect(rice.sourceLabel).toContain('HPB');
    expect(rice.portionLabel).toBe('1 plate (420 g)');
    expect(rice.portionMultiplier).toBe(1);
    expect(rice.grams).toBe(420);
    expect(rice.calories).toBe(607);
    expect(rice.proteinG).toBe(32);
    expect(rice.carbsG).toBe(74);
    expect(rice.fatG).toBe(18);
    expect(rice.uncertaintyPct).toBeLessThanOrEqual(10);
    expect((rice as unknown as { reasoning?: string }).reasoning).toContain(
      'search_sg_food_db',
    );
    expect((rice as unknown as { reasoning?: string }).reasoning).toContain(
      'Roasted Chicken Rice',
    );

    const kopi = draft.items[1];
    expect(kopi.name).toBe('Kopi O Kosong');
    expect(kopi.matchedFoodId).toBe(HPB_KOPI_O_KOSONG.id);
    expect(kopi.portionLabel).toBe('1 cup (240 ml)');
    expect(kopi.grams).toBe(240);
    expect(kopi.calories).toBe(3);
    expect((kopi as unknown as { reasoning?: string }).reasoning).toContain(
      'Kopi O Kosong',
    );

    expect(draft.totalCalories).toBe(610);
    expect(draft.totalProteinG).toBe(32.2);
    expect(draft.totalCarbsG).toBe(74.5);
    expect(draft.totalFatG).toBe(18.1);
    expect(draft.uncertaintyPct).toBeGreaterThanOrEqual(5);
    expect(draft.uncertaintyPct).toBeLessThanOrEqual(10);
    expect(draft.reasoning).toContain('Singapore food database');

    const statusEvents = collector.ofType('status');
    const toolCalls = collector.ofType('tool_call');
    const toolResults = collector.ofType('tool_result');
    const tokens = collector.ofType('token');
    const partials = collector.ofType('partial_meal');
    const finals = collector.ofType('final_meal');
    const errors = collector.ofType('error');

    expect(errors).toHaveLength(0);
    expect(statusEvents.length).toBeGreaterThanOrEqual(2);
    expect(toolCalls.map((event) => event.name)).toEqual([
      'search_sg_food_db',
      'search_sg_food_db',
    ]);
    expect(toolCalls[0].args).toEqual({ query: 'roasted chicken rice', limit: 5 });
    expect(toolCalls[1].args).toEqual({ query: 'kopi o kosong', limit: 5 });
    expect(toolResults).toHaveLength(2);
    expect(toolResults[0].summary).toContain('Roasted Chicken Rice');
    expect(toolResults[1].summary).toContain('Kopi O Kosong');
    expect(tokens.map((event) => event.text).join('')).toContain('Roasted Chicken Rice');
    expect(partials.length).toBeGreaterThanOrEqual(2);
    expect(partials[0].draft.items).toHaveLength(1);
    expect(partials[partials.length - 1].draft.totalCalories).toBe(610);
    expect(finals).toHaveLength(1);
    expect(finals[0].draft).toEqual(draft);
    expect(collector.events[collector.events.length - 1].type).toBe('final_meal');
  });

  it('splits "mcspicy meal with fries" into chain menu components with sg_chain sources', async () => {
    const { searchSgFoodDb, deps } = buildDeps();
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      {
        text: 'mcspicy meal with fries',
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      { mode: 'local_heuristic' },
      deps,
      collector.handler,
    );

    expect(searchSgFoodDb.mock.calls.map((call) => call[0])).toEqual([
      'mcspicy',
      'fries',
    ]);
    expect(draft.items).toHaveLength(2);

    const mcspicy = draft.items[0];
    expect(mcspicy.name).toBe('McSpicy');
    expect(mcspicy.matchedFoodId).toBe(CHAIN_MCSPICY.id);
    expect(mcspicy.source).toBe('sg_chain');
    expect(mcspicy.sourceLabel).toContain("McDonald's");
    expect(mcspicy.portionLabel).toBe('1 burger (185 g)');
    expect(mcspicy.grams).toBe(185);
    expect(mcspicy.calories).toBe(530);
    expect(mcspicy.proteinG).toBe(27);
    expect(mcspicy.carbsG).toBe(44);
    expect(mcspicy.fatG).toBe(27);

    const fries = draft.items[1];
    expect(fries.name).toBe('French Fries (Medium)');
    expect(fries.matchedFoodId).toBe(CHAIN_FRIES_MEDIUM.id);
    expect(fries.source).toBe('sg_chain');
    expect(fries.sourceLabel).toContain("McDonald's");
    expect(fries.portionLabel).toBe('1 medium pack (113 g)');
    expect(fries.grams).toBe(113);
    expect(fries.calories).toBe(330);

    expect(draft.totalCalories).toBe(860);
    expect(draft.totalProteinG).toBe(31);
    expect(draft.totalCarbsG).toBe(86);
    expect(draft.totalFatG).toBe(43);
    expect(draft.uncertaintyPct).toBeLessThanOrEqual(10);
    expect(draft.reasoning).toContain("McDonald's");

    expect(collector.ofType('tool_call')).toHaveLength(2);
    expect(collector.ofType('tool_result')).toHaveLength(2);
    expect(collector.ofType('partial_meal').length).toBeGreaterThanOrEqual(2);
    expect(collector.ofType('final_meal')).toHaveLength(1);
    expect(collector.ofType('error')).toHaveLength(0);
  });

  it('applies quantity and size multipliers, and labels the portion accordingly', async () => {
    const { deps } = buildDeps();
    const draft = await analyzeMealStream(
      { text: '2x roasted chicken rice + large fries', mealType: 'dinner' },
      { mode: 'local_heuristic' },
      deps,
      () => undefined,
    );

    expect(draft.items).toHaveLength(2);
    expect(draft.items[0].name).toBe('Roasted Chicken Rice');
    expect(draft.items[0].portionMultiplier).toBe(2);
    expect(draft.items[0].grams).toBe(840);
    expect(draft.items[0].calories).toBe(1214);
    expect(draft.items[0].portionLabel).toBe('2 plate (420 g)');
    expect(draft.items[0].proteinG).toBe(64);

    // The mock returns the medium fries row; "large" scales it by 1.3.
    expect(draft.items[1].name).toBe('French Fries (Medium)');
    expect(draft.items[1].portionMultiplier).toBeCloseTo(1.3, 5);
    expect(draft.items[1].calories).toBe(Math.round(330 * 1.3));
    expect(draft.totalCalories).toBe(1214 + 429);
  });

  it('uses the built-in SG reference table when tool results are empty, and handles photo-only fallback', async () => {
    const emptyDeps: ToolDependencies = {
      searchSgFoodDb: jest.fn(async () => []),
    };
    const draft = await analyzeMealStream(
      { text: 'roasted chicken rice + kopi o kosong', mealType: 'lunch' },
      { mode: 'local_heuristic' },
      emptyDeps,
      () => undefined,
    );
    expect(draft.items).toHaveLength(2);
    expect(draft.items[0].name).toBe('Roasted Chicken Rice');
    expect(draft.items[0].calories).toBe(607);
    expect(draft.items[1].name).toBe('Kopi O Kosong');
    expect(draft.items[1].calories).toBe(3);
    expect(draft.totalCalories).toBe(610);
    expect(draft.items[0].source).toBe('hpb_sg_foodid');
    expect(draft.uncertaintyPct).toBeGreaterThanOrEqual(10);

    const photoOnly = await analyzeMealStream(
      { imageUri: 'file://meal.jpg', mealType: 'snack' },
      { mode: 'local_heuristic' },
      {},
      () => undefined,
    );
    expect(photoOnly.items).toHaveLength(1);
    expect(photoOnly.items[0].source).toBe('ai_estimate');
    expect(photoOnly.items[0].uncertaintyPct).toBeGreaterThanOrEqual(20);
    expect(photoOnly.totalCalories).toBeGreaterThan(0);
    expect(photoOnly.aiProvider).toBe('local_heuristic');
  });

  it('keeps "sweet and sour pork" and "100 plus" intact when splitting text', () => {
    const components = splitSingaporeMealText(
      'cai fan with sweet and sour pork, 100 plus',
    );
    expect(components.map((component) => component.query)).toEqual([
      'cai fan',
      'sweet and sour pork',
      '100 plus',
    ]);
  });

  it('pulls real HPB + McDonald\'s SG numbers from the bundled food index', async () => {
    const deps: ToolDependencies = {
      searchSgFoodDb: async (query, limit) => searchBundledSgFoodDb(query, limit),
      lookupChainMenu: async (chainName, itemQuery) =>
        searchChainMenu(chainName, itemQuery),
    };

    const hpbDraft = await analyzeMealStream(
      { text: 'roasted chicken rice + kopi o kosong', mealType: 'lunch' },
      { mode: 'local_heuristic' },
      deps,
      () => undefined,
    );
    expect(hpbDraft.items).toHaveLength(2);
    expect(hpbDraft.items[0].matchedFoodId).toBe('hpb_F05100112');
    expect(hpbDraft.items[0].name).toBe('Roasted chicken rice');
    expect(hpbDraft.items[0].source).toBe('hpb_sg_foodid');
    expect(hpbDraft.items[0].calories).toBe(643); // 642.6 rounded
    expect(hpbDraft.items[0].grams).toBe(361);
    expect(hpbDraft.items[1].name.toLowerCase()).toBe('kopi o kosong');
    expect(hpbDraft.items[1].source).toBe('hpb_sg_foodid');
    expect(hpbDraft.items[1].calories).toBeGreaterThan(0);
    expect(hpbDraft.uncertaintyPct).toBeLessThanOrEqual(10);

    const chainDraft = await analyzeMealStream(
      { text: 'mcspicy meal with fries', mealType: 'lunch' },
      { mode: 'local_heuristic' },
      deps,
      () => undefined,
    );
    expect(chainDraft.items).toHaveLength(2);
    expect(chainDraft.items[0].name).toBe('McSpicy');
    expect(chainDraft.items[0].source).toBe('sg_chain');
    expect(chainDraft.items[0].sourceLabel).toContain("McDonald's");
    expect(chainDraft.items[0].calories).toBe(541);
    expect(chainDraft.items[1].name).toBe('French Fries (Medium)');
    expect(chainDraft.items[1].source).toBe('sg_chain');
    expect(chainDraft.items[1].calories).toBe(384);
    expect(chainDraft.totalCalories).toBe(541 + 384);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Gemini BYOK streaming tool loop                                         */
/* -------------------------------------------------------------------------- */

describe('gemini_byok streaming engine', () => {
  it('streams a Gemini functionCall round, executes tools, grounds the second turn and parses the final MealDraft', async () => {
    const searchSgFoodDb = jest.fn(
      async (query: string): Promise<SgFoodItem[]> => {
        if (query.toLowerCase().includes('roasted chicken rice')) {
          return [HPB_ROASTED_CHICKEN_RICE];
        }
        if (query.toLowerCase().includes('kopi o kosong')) {
          return [HPB_KOPI_O_KOSONG];
        }
        return [];
      },
    );
    const deps: ToolDependencies = { searchSgFoodDb };
    const collector = collectEvents();

    const finalPayload = buildFinalMealJson(
      [ROASTED_CHICKEN_RICE_ITEM, KOPI_O_KOSONG_ITEM],
      {
        title: 'Roasted Chicken Rice + Kopi O Kosong',
        mealType: 'lunch',
        uncertaintyPct: 6,
        reasoning: 'Both components matched HPB Food ID entries and were scaled per serving.',
      },
    );
    const finalJson = JSON.stringify(finalPayload);
    const finalSse = buildGeminiTextSse(finalJson, 37);

    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          // Round 1: two function calls with a thoughtSignature on each part.
          const sse = geminiEvent({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    {
                      thoughtSignature: 'sig_search_rice',
                      functionCall: {
                        name: 'search_sg_food_db',
                        args: { query: 'roasted chicken rice', limit: 5 },
                      },
                    },
                    {
                      thoughtSignature: 'sig_search_kopi',
                      functionCall: {
                        name: 'search_sg_food_db',
                        args: { query: 'kopi o kosong', limit: 5 },
                      },
                    },
                  ],
                },
                finishReason: 'STOP',
                index: 0,
              },
            ],
            usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 },
            modelVersion: 'gemini-2.5-flash',
          });
          return sseResponse(splitString(sse, 29));
        }
        return sseResponse(splitString(finalSse, 41));
      },
    );

    const config: AnalyzerConfig = {
      mode: 'gemini_byok',
      geminiApiKey: 'test-gemini-key',
      geminiModel: 'gemini-3.5-flash',
      fetchImpl: fetchMock,
    };
    const tinyJpegBase64 = btoa('fake-image-bytes-for-test');

    const draft = await analyzeMealStream(
      {
        text: 'roasted chicken rice + kopi o kosong',
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
        imageBase64: `data:image/jpeg;base64,${tinyJpegBase64}`,
      },
      config,
      deps,
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(searchSgFoodDb).toHaveBeenCalledTimes(2);
    expect(searchSgFoodDb).toHaveBeenNthCalledWith(1, 'roasted chicken rice', 5);
    expect(searchSgFoodDb).toHaveBeenNthCalledWith(2, 'kopi o kosong', 5);

    // Request 1: URL, key header, system prompt, tools, inline image.
    const firstUrl = fetchMock.mock.calls[0][0];
    expect(firstUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:streamGenerateContent?alt=sse',
    );
    const firstInit = fetchMock.mock.calls[0][1];
    const firstHeaders = firstInit?.headers as Record<string, string>;
    expect(firstHeaders['x-goog-api-key']).toBe('test-gemini-key');
    expect(firstHeaders['Content-Type']).toBe('application/json');
    const firstBody = parseRequestBody(firstInit);

    const systemInstruction = firstBody.systemInstruction as {
      parts: Array<{ text: string }>;
    };
    expect(systemInstruction.parts[0].text).toContain('search_sg_food_db');
    expect(firstBody.tools).toEqual(getGeminiTools());
    const generationConfig = firstBody.generationConfig as {
      temperature: number;
      maxOutputTokens: number;
    };
    expect(generationConfig.temperature).toBe(0.2);
    const firstContents = firstBody.contents as Array<{
      role: string;
      parts: Array<Record<string, unknown>>;
    }>;
    expect(firstContents).toHaveLength(1);
    expect(firstContents[0].role).toBe('user');
    expect(firstContents[0].parts[0].text).toContain('roasted chicken rice + kopi o kosong');
    expect(firstContents[0].parts[1]).toEqual({
      inlineData: { mimeType: 'image/jpeg', data: tinyJpegBase64 },
    });

    // Request 2: model function calls echoed (with signatures) + function responses with tool data.
    const secondBody = parseRequestBody(fetchMock.mock.calls[1][1]);
    const secondContents = secondBody.contents as Array<{
      role: string;
      parts: Array<Record<string, unknown>>;
    }>;
    expect(secondContents).toHaveLength(3);
    expect(secondContents[1].role).toBe('model');
    expect(secondContents[1].parts).toHaveLength(2);
    expect(
      (secondContents[1].parts[0] as { thoughtSignature?: string }).thoughtSignature,
    ).toBe('sig_search_rice');

    expect(secondContents[2].role).toBe('user');
    expect(secondContents[2].parts).toHaveLength(2);
    const firstResponse = secondContents[2].parts[0].functionResponse as {
      name: string;
      response: {
        ok: boolean;
        summary: string;
        data: SgFoodItem[];
      };
    };
    expect(firstResponse.name).toBe('search_sg_food_db');
    expect(firstResponse.response.ok).toBe(true);
    expect(firstResponse.response.data[0].id).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(firstResponse.response.summary).toContain('607 kcal');
    const secondResponse = secondContents[2].parts[1].functionResponse as {
      response: { data: SgFoodItem[] };
    };
    expect(secondResponse.response.data[0].id).toBe(HPB_KOPI_O_KOSONG.id);

    // Parsed meal draft.
    expect(draft.aiProvider).toBe('gemini_byok');
    expect(draft.aiModel).toBe('gemini-3.5-flash');
    expect(draft.title).toBe('Roasted Chicken Rice + Kopi O Kosong');
    expect(draft.mealType).toBe('lunch');
    expect(draft.items).toHaveLength(2);
    expect(draft.items[0].matchedFoodId).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(draft.items[0].source).toBe('hpb_sg_foodid');
    expect(draft.items[0].portionLabel).toBe('1 plate (420 g)');
    expect(draft.items[0].grams).toBe(420);
    expect(draft.items[0].calories).toBe(607);
    expect((draft.items[0] as unknown as { reasoning?: string }).reasoning).toBe(
      'Exact HPB match for one plate.',
    );
    expect(draft.items[1].matchedFoodId).toBe(HPB_KOPI_O_KOSONG.id);
    expect(draft.items[1].calories).toBe(3);
    expect(draft.totalCalories).toBe(610);
    expect(draft.totalProteinG).toBe(32.2);
    expect(draft.totalCarbsG).toBe(74.5);
    expect(draft.totalFatG).toBe(18.1);
    expect(draft.uncertaintyPct).toBe(6);
    expect(draft.reasoning).toContain('HPB Food ID');

    // Streaming events.
    const statuses = collector.ofType('status');
    const toolCalls = collector.ofType('tool_call');
    const toolResults = collector.ofType('tool_result');
    const tokens = collector.ofType('token');
    const partials = collector.ofType('partial_meal');
    const finals = collector.ofType('final_meal');

    expect(collector.ofType('error')).toHaveLength(0);
    expect(statuses.length).toBeGreaterThanOrEqual(3);
    expect(statuses[0].message).toContain('Optimising');
    expect(toolCalls).toHaveLength(2);
    expect(toolCalls[0].args).toEqual({ query: 'roasted chicken rice', limit: 5 });
    expect(toolCalls[1].args).toEqual({ query: 'kopi o kosong', limit: 5 });
    expect(toolResults).toHaveLength(2);
    expect(toolResults[0].summary).toContain('Roasted Chicken Rice');
    expect(tokens.map((event) => event.text).join('')).toBe(finalJson);
    expect(partials.length).toBeGreaterThanOrEqual(1);
    expect(partials[partials.length - 1].draft.items).toHaveLength(2);
    expect(partials[partials.length - 1].draft.totalCalories).toBe(610);
    expect(finals).toHaveLength(1);
    expect(finals[0].draft).toEqual(draft);
    expect(collector.events[collector.events.length - 1].type).toBe('final_meal');
  });

  it('caps tool-calling at the 4-round maximum and forces a final no-tool answer', async () => {
    const searchSgFoodDb = jest.fn(async () => [HPB_ROASTED_CHICKEN_RICE]);
    const deps: ToolDependencies = { searchSgFoodDb };
    const finalJson = JSON.stringify(buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM]));

    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        const callNumber = fetchMock.mock.calls.length;
        if (callNumber <= DEFAULT_MAX_TOOL_ROUNDS) {
          return sseResponse([
            geminiEvent({
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          name: 'search_sg_food_db',
                          args: { query: `attempt ${callNumber}` },
                        },
                      },
                    ],
                  },
                  finishReason: 'STOP',
                  index: 0,
                },
              ],
            }),
          ]);
        }
        return sseResponse([buildGeminiTextSse(finalJson)]);
      },
    );

    const result = await analyzeMealStream(
      { text: 'chicken rice', mealType: 'lunch', now: '2026-12-21T12:30:00+08:00' },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-key',
        fetchImpl: fetchMock,
      },
      deps,
      () => undefined,
    );

    expect(DEFAULT_MAX_TOOL_ROUNDS).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(searchSgFoodDb).toHaveBeenCalledTimes(4);
    const finalBody = parseRequestBody(fetchMock.mock.calls[4][1]);
    expect(finalBody.tools).toBeUndefined();
    expect(finalBody.toolConfig).toBeUndefined();
    expect(result.totalCalories).toBe(607);
  });

  it('retries through the Gemini fallback chain automatically on HTTP 404 model deprecation', async () => {
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM], {
        title: 'Roasted Chicken Rice',
        uncertaintyPct: 6,
        reasoning: 'HPB match for one plate.',
      }),
    );
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: 404,
                message:
                  'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite',
              },
            }),
            { status: 404, headers: { 'content-type': 'application/json' } },
          );
        }
        return sseResponse([buildGeminiTextSse(finalJson, 29)]);
      },
    );

    const draft = await analyzeMealStream(
      { text: 'roasted chicken rice', mealType: 'lunch', now: '2026-12-21T12:30:00+08:00' },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-key',
        geminiModel: 'gemini-2.5-flash',
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
      () => undefined,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse',
    );
    expect(draft.aiModel).toBe('gemini-3.5-flash-lite');
    expect(draft.totalCalories).toBe(607);
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
  });

  it('attaches all 3 meal photos as inlineData parts with a unified multi-photo prompt', async () => {
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM, KOPI_O_KOSONG_ITEM], {
        title: 'Multi-photo meal',
        uncertaintyPct: 8,
        reasoning: 'Combined all three photos into one meal.',
      }),
    );
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> =>
        sseResponse([buildGeminiTextSse(finalJson, 41)]),
    );
    const photoBases = [btoa('photo-one'), btoa('photo-two'), btoa('photo-three')];
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      {
        imageUris: photoBases.map((b64) => `data:image/jpeg;base64,${b64}`),
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-key',
        geminiModel: 'gemini-3.5-flash-lite',
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = parseRequestBody(fetchMock.mock.calls[0][1]);
    const contents = body.contents as Array<{
      role: string;
      parts: Array<Record<string, unknown>>;
    }>;
    expect(contents[0].parts).toHaveLength(4);
    expect(String(contents[0].parts[0].text)).toContain('3 photos from the SAME meal');
    expect(String(contents[0].parts[0].text)).toContain('without double-counting overlapping items');
    expect(contents[0].parts.slice(1)).toEqual(
      photoBases.map((b64) => ({ inlineData: { mimeType: 'image/jpeg', data: b64 } })),
    );
    expect(draft.totalCalories).toBe(610);
    expect(
      collector.ofType('status').some((event) => event.message.includes('3 meal photos')),
    ).toBe(true);
  });

  it('falls back from gemini-3.5-flash-lite to gemini-3.5-flash on HTTP 503 high demand with a friendly status', async () => {
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM], {
        title: 'Roasted Chicken Rice',
        uncertaintyPct: 6,
        reasoning: 'HPB match for one plate.',
      }),
    );
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: 503,
                message:
                  'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
              },
            }),
            { status: 503, headers: { 'content-type': 'application/json' } },
          );
        }
        return sseResponse([buildGeminiTextSse(finalJson, 29)]);
      },
    );
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      { text: 'roasted chicken rice', mealType: 'lunch', now: '2026-12-21T12:30:00+08:00' },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-key',
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain(
      '/models/gemini-3.5-flash-lite:streamGenerateContent',
    );
    expect(fetchMock.mock.calls[1][0]).toContain(
      '/models/gemini-3.5-flash:streamGenerateContent',
    );
    expect(draft.aiModel).toBe('gemini-3.5-flash');
    expect(draft.totalCalories).toBe(607);
    expect(
      collector
        .ofType('status')
        .some((event) => event.message === 'Switching to backup AI model...'),
    ).toBe(true);
    expect(collector.ofType('error')).toHaveLength(0);
  });

  it('falls back when gemini-3.5-flash-lite emits a mid-stream high demand error chunk', async () => {
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM], {
        title: 'Roasted Chicken Rice',
        uncertaintyPct: 6,
        reasoning: 'HPB match for one plate.',
      }),
    );
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return sseResponse([
            geminiEvent({
              error: {
                code: 503,
                message:
                  'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
              },
            }),
          ]);
        }
        return sseResponse([buildGeminiTextSse(finalJson, 31)]);
      },
    );
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      { text: 'roasted chicken rice', mealType: 'lunch', now: '2026-12-21T12:30:00+08:00' },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-key',
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain(
      '/models/gemini-3.5-flash:streamGenerateContent',
    );
    expect(draft.aiModel).toBe('gemini-3.5-flash');
    expect(draft.totalCalories).toBe(607);
    expect(
      collector
        .ofType('status')
        .some((event) => event.message === 'Switching to backup AI model...'),
    ).toBe(true);
    expect(collector.ofType('error')).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 4b. Fast single-shot vision + local SG grounding + trace                   */
/* -------------------------------------------------------------------------- */

describe('gemini_byok fast single-shot vision mode', () => {
  beforeEach(() => {
    clearAiTraces();
  });

  it('does one non-streaming generateContent round-trip and grounds items locally with a trace entry', async () => {
    const searchSgFoodDb = jest.fn(async (query: string) => {
      if (query.toLowerCase().includes('roasted chicken rice')) {
        return [HPB_ROASTED_CHICKEN_RICE];
      }
      return [];
    });
    const rawItem = {
      name: 'Roasted Chicken Rice',
      portionLabel: '1 plate',
      portionMultiplier: 1,
      grams: 420,
      calories: 620,
      proteinG: 30,
      carbsG: 74,
      fatG: 18,
      source: 'ai_estimate',
      uncertaintyPct: 15,
      reasoning: 'Photo shows a plate of roasted chicken rice.',
    };
    const payload = {
      candidates: [
        {
          index: 0,
          finishReason: 'STOP',
          content: {
            role: 'model',
            parts: [
              {
                text: JSON.stringify(
                  buildFinalMealJson([rawItem], {
                    title: 'Roasted Chicken Rice',
                    uncertaintyPct: 15,
                  }),
                ),
              },
            ],
          },
        },
      ],
    };
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      {
        imagesBase64: [{ base64: btoa('fast-vision-photo'), mimeType: 'image/jpeg' }],
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-gemini-key',
        geminiModel: 'gemini-3.5-flash-lite',
        fastVisionMode: true,
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    const body = parseRequestBody(fetchMock.mock.calls[0][1]);
    expect(body.tools).toBeUndefined();
    const generationConfig = body.generationConfig as {
      responseMimeType?: string;
      thinkingConfig?: { thinkingBudget?: number };
    };
    expect(generationConfig.responseMimeType).toBe('application/json');
    expect(generationConfig.thinkingConfig).toBeUndefined();

    expect(searchSgFoodDb).toHaveBeenCalledWith('Roasted Chicken Rice', 3);
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0].matchedFoodId).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(draft.items[0].source).toBe('hpb_sg_foodid');
    expect(draft.items[0].sourceLabel).toContain('HPB');
    expect(draft.items[0].calories).toBe(607);
    expect(draft.items[0].proteinG).toBe(32);
    expect(draft.items[0].uncertaintyPct).toBe(6);
    expect(draft.totalCalories).toBe(607);
    expect(draft.uncertaintyPct).toBe(6);
    expect(
      collector
        .ofType('status')
        .some((event) => event.detectedItem?.toLowerCase().includes('chicken rice')),
    ).toBe(true);
    expect(collector.ofType('error')).toHaveLength(0);

    const traces = getAiTraces();
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      operation: 'meal_scan',
      provider: 'gemini_byok',
      model: 'gemini-3.5-flash-lite',
      status: 'ok',
      httpStatus: 200,
      roundTrips: 1,
      imageCount: 1,
    });
    expect(traces[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('retries without thinkingConfig when Gemini returns generic HTTP 400 INVALID_ARGUMENT', async () => {
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return new Response(
            JSON.stringify({
              error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Request contains an invalid argument.' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                index: 0,
                content: {
                  role: 'model',
                  parts: [
                    {
                      text: JSON.stringify(
                        buildFinalMealJson([
                          {
                            name: 'Something Unknown',
                            portionMultiplier: 1,
                            grams: 200,
                            calories: 300,
                            proteinG: 10,
                            carbsG: 30,
                            fatG: 10,
                          },
                        ]),
                      ),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    );

    await analyzeMealStream(
      {
        imagesBase64: [{ base64: btoa('retry-photo'), mimeType: 'image/jpeg' }],
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-gemini-key',
        geminiModel: 'gemini-2.5-flash',
        fastVisionMode: true,
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [] },
      () => undefined,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = parseRequestBody(fetchMock.mock.calls[1][1]);
    const retryConfig = retryBody.generationConfig as {
      thinkingConfig?: unknown;
      responseMimeType?: string;
    };
    expect(retryConfig.thinkingConfig).toBeUndefined();
    expect(retryConfig.responseMimeType).toBe('application/json');
  });

  it('strips thoughtSignature/thought from prior Gemini model parts when falling back to another model', async () => {
    const searchSgFoodDb = jest.fn(async () => [HPB_ROASTED_CHICKEN_RICE]);
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM], {
        title: 'Roasted Chicken Rice',
        uncertaintyPct: 6,
        reasoning: 'HPB match for one plate.',
      }),
    );
    const toolSse = geminiEvent({
      candidates: [
        {
          index: 0,
          finishReason: 'STOP',
          content: {
            role: 'model',
            parts: [
              { thought: true, text: 'Let me search the SG food database first.' },
              {
                thoughtSignature: 'sig_from_lite',
                functionCall: {
                  name: 'search_sg_food_db',
                  args: { query: 'roasted chicken rice', limit: 5 },
                },
              },
            ],
          },
        },
      ],
    });
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        const call = fetchMock.mock.calls.length;
        if (call === 1) return sseResponse([toolSse]);
        if (call === 2) {
          return new Response(
            JSON.stringify({
              error: {
                code: 503,
                message:
                  'This model is currently experiencing high demand. Please try again later.',
              },
            }),
            { status: 503, headers: { 'content-type': 'application/json' } },
          );
        }
        return sseResponse([buildGeminiTextSse(finalJson, 41)]);
      },
    );
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      {
        text: 'roasted chicken rice',
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'gemini_byok',
        geminiApiKey: 'test-key',
        geminiModel: 'gemini-3.5-flash-lite',
        fastVisionMode: false,
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toContain(
      '/models/gemini-3.5-flash:streamGenerateContent',
    );
    const thirdBody = parseRequestBody(fetchMock.mock.calls[2][1]);
    const thirdContents = thirdBody.contents as Array<{
      role: string;
      parts: Array<Record<string, unknown>>;
    }>;
    const modelTurn = thirdContents.find((content) => content.role === 'model');
    expect(modelTurn).toBeDefined();
    expect(modelTurn?.parts.some((part) => part.functionCall)).toBe(true);
    for (const part of modelTurn?.parts ?? []) {
      expect(part.thoughtSignature).toBeUndefined();
      expect(part.thought).toBeUndefined();
    }

    expect(draft.aiModel).toBe('gemini-3.5-flash');
    expect(draft.totalCalories).toBe(607);
    const traces = getAiTraces();
    expect(traces[0]).toMatchObject({
      operation: 'meal_scan',
      provider: 'gemini_byok',
      model: 'gemini-3.5-flash',
      status: 'fallback',
      roundTrips: 3,
      httpStatus: 200,
    });
  });
});

/* -------------------------------------------------------------------------- */
/* 5. OpenRouter paid proxy streaming tool loop + quota handling              */
/* -------------------------------------------------------------------------- */

describe('openrouter_paid proxy engine', () => {
  it('streams OpenAI-compatible tool calls through ai-analyze-proxy and grounds the final feed', async () => {
    const lookupChainMenu = jest.fn(
      async (chainName: string, itemQuery: string): Promise<SgFoodItem[]> => {
        if (chainName === "McDonald's" && /mcspicy/i.test(itemQuery)) return [CHAIN_MCSPICY];
        return [];
      },
    );
    const searchSgFoodDb = jest.fn(async (query: string): Promise<SgFoodItem[]> =>
      /fries/i.test(query) ? [CHAIN_FRIES_MEDIUM] : [],
    );
    const deps: ToolDependencies = { lookupChainMenu, searchSgFoodDb };
    const collector = collectEvents();

    const finalJson = JSON.stringify(
      buildFinalMealJson([MCSPICY_ITEM, FRIES_ITEM], {
        title: 'McSpicy Meal with Fries',
        mealType: 'lunch',
        uncertaintyPct: 6,
        reasoning: "Matched both components against McDonald's SG menu entries.",
      }),
    );
    const toolRoundSse = buildOpenAiToolCallSse([
      {
        id: 'call_mcd_1',
        name: 'lookup_chain_menu',
        argsChunks: ['{"chain_name":"McDonald\'s",', '"item_query":"McSpicy"}'],
      },
      {
        id: 'call_mcd_2',
        name: 'search_sg_food_db',
        argsChunks: ['{"query":"fries",', '"limit":5}'],
      },
    ]);
    const finalSse = buildOpenAiTextSse(finalJson, { chunkSize: 23 });

    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return sseResponse(splitString(toolRoundSse, 31));
        }
        return sseResponse(splitString(finalSse, 29));
      },
    );

    const draft = await analyzeMealStream(
      {
        text: 'mcspicy meal with fries',
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'openrouter_paid',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        authToken: 'user-jwt',
        fetchImpl: fetchMock,
      },
      deps,
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(lookupChainMenu).toHaveBeenCalledWith("McDonald's", 'McSpicy');
    expect(searchSgFoodDb).toHaveBeenCalledWith('fries', 5);

    // Request 1 contract.
    const firstUrl = fetchMock.mock.calls[0][0];
    expect(firstUrl).toBe('https://demo.supabase.co/functions/v1/ai-analyze-proxy');
    const firstInit = fetchMock.mock.calls[0][1];
    const firstHeaders = firstInit?.headers as Record<string, string>;
    expect(firstHeaders.Authorization).toBe('Bearer user-jwt');
    expect(firstHeaders.apikey).toBe('anon-key');
    const firstBody = parseRequestBody(firstInit);
    expect(firstBody.model).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(firstBody.stream).toBe(true);
    expect(firstBody.mode).toBe('openrouter_paid');
    expect(firstBody.fallbackModel).toContain('gemini-3.5-flash-lite');
    expect(firstBody.temperature).toBe(0.2);
    expect(firstBody.mealType).toBe('lunch');
    const firstTools = firstBody.tools as Array<{ function: { name: string } }>;
    expect(firstTools.map((tool) => tool.function.name)).toEqual(
      OPENAI_TOOL_DEFINITIONS.map((tool) => tool.function.name),
    );
    const firstMessages = firstBody.messages as Array<{
      role: string;
      content: string;
    }>;
    expect(firstMessages[0].role).toBe('system');
    expect(firstMessages[0].content).toContain('search_sg_food_db');
    expect(firstMessages[1].role).toBe('user');
    expect(firstMessages[1].content).toContain('mcspicy meal with fries');

    // Request 2: assistant tool calls + tool result grounding content.
    const secondBody = parseRequestBody(fetchMock.mock.calls[1][1]);
    const secondMessages = secondBody.messages as Array<Record<string, unknown>>;
    expect(secondMessages).toHaveLength(5);
    expect(secondMessages[2].role).toBe('assistant');
    const assistantToolCalls = secondMessages[2].tool_calls as Array<{
      id: string;
      function: { name: string; arguments: string };
    }>;
    expect(assistantToolCalls).toHaveLength(2);
    expect(assistantToolCalls[0].id).toBe('call_mcd_1');
    expect(assistantToolCalls[0].function.name).toBe('lookup_chain_menu');
    expect(JSON.parse(assistantToolCalls[0].function.arguments)).toEqual({
      chain_name: "McDonald's",
      item_query: 'McSpicy',
    });

    expect(secondMessages[3].role).toBe('tool');
    expect(secondMessages[3].tool_call_id).toBe('call_mcd_1');
    const firstToolContent = JSON.parse(String(secondMessages[3].content)) as {
      ok: boolean;
      data: SgFoodItem[];
      summary: string;
    };
    expect(firstToolContent.ok).toBe(true);
    expect(firstToolContent.data[0].id).toBe(CHAIN_MCSPICY.id);
    expect(firstToolContent.data[0].calories).toBe(530);
    expect(firstToolContent.summary).toContain('McSpicy');

    expect(secondMessages[4].tool_call_id).toBe('call_mcd_2');
    const secondToolContent = JSON.parse(String(secondMessages[4].content)) as {
      data: SgFoodItem[];
    };
    expect(secondToolContent.data[0].id).toBe(CHAIN_FRIES_MEDIUM.id);

    // Final parsed draft.
    expect(draft.aiProvider).toBe('openrouter_paid');
    expect(draft.aiModel).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(draft.title).toBe('McSpicy Meal with Fries');
    expect(draft.mealType).toBe('lunch');
    expect(draft.items).toHaveLength(2);
    expect(draft.items[0].name).toBe('McSpicy');
    expect(draft.items[0].matchedFoodId).toBe(CHAIN_MCSPICY.id);
    expect(draft.items[0].source).toBe('sg_chain');
    expect(draft.items[0].sourceLabel).toBe('SG Chain Menu');
    expect(draft.items[0].portionLabel).toBe('1 burger (185 g)');
    expect(draft.items[0].grams).toBe(185);
    expect(draft.items[0].calories).toBe(530);
    expect((draft.items[0] as unknown as { reasoning?: string }).reasoning).toContain(
      "McDonald's SG menu",
    );
    expect(draft.items[1].matchedFoodId).toBe(CHAIN_FRIES_MEDIUM.id);
    expect(draft.items[1].calories).toBe(330);
    expect(draft.totalCalories).toBe(860);
    expect(draft.totalProteinG).toBe(31);
    expect(draft.totalCarbsG).toBe(86);
    expect(draft.totalFatG).toBe(43);
    expect(draft.uncertaintyPct).toBe(6);

    // Events.
    const toolCalls = collector.ofType('tool_call');
    const toolResults = collector.ofType('tool_result');
    const tokens = collector.ofType('token');
    expect(collector.ofType('error')).toHaveLength(0);
    expect(toolCalls.map((event) => event.name)).toEqual([
      'lookup_chain_menu',
      'search_sg_food_db',
    ]);
    expect(toolCalls[0].args).toEqual({
      chain_name: "McDonald's",
      item_query: 'McSpicy',
    });
    expect(toolResults[0].summary).toContain('McSpicy');
    expect(toolResults[1].summary).toContain('French Fries');
    expect(tokens.map((event) => event.text).join('')).toBe(finalJson);
    expect(collector.ofType('partial_meal').length).toBeGreaterThanOrEqual(1);
    expect(collector.ofType('final_meal')).toHaveLength(1);
    expect(collector.events[collector.events.length - 1].type).toBe('final_meal');
  });

  it('attaches all 3 photos as image_url parts in one user message for the proxy', async () => {
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM, KOPI_O_KOSONG_ITEM], {
        title: '3-photo meal',
        uncertaintyPct: 8,
        reasoning: 'Combined all photos into one meal.',
      }),
    );
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> =>
        sseResponse(splitString(buildOpenAiTextSse(finalJson, { chunkSize: 41 }), 37)),
    );
    const collector = collectEvents();
    const b64One = btoa('proxy-photo-1');
    const b64Two = btoa('proxy-photo-2');
    const b64Three = btoa('proxy-photo-3');

    const draft = await analyzeMealStream(
      {
        imagesBase64: [
          { base64: b64One, mimeType: 'image/jpeg' },
          { base64: `data:image/png;base64,${b64Two}`, mimeType: 'image/png' },
          { base64: b64Three, mimeType: 'image/jpeg' },
        ],
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'openrouter_paid',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = parseRequestBody(fetchMock.mock.calls[0][1]);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(messages[1].role).toBe('user');
    const parts = messages[1].content as Array<Record<string, unknown>>;
    expect(parts).toHaveLength(4);
    expect(parts[0].type).toBe('text');
    expect(String(parts[0].text)).toContain('3 photos from the SAME meal');
    expect(parts[1]).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${b64One}` },
    });
    expect(parts[2]).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${b64Two}` },
    });
    expect(parts[3]).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${b64Three}` },
    });
    expect(draft.totalCalories).toBe(610);
    expect(
      collector
        .ofType('status')
        .some((event) => event.message.includes('Optimising your 3 meal photos')),
    ).toBe(true);
  });

  it('uses the OpenRouter vision fallback chain for BYOK photo scans', async () => {
    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM], {
        title: 'Roasted Chicken Rice',
        uncertaintyPct: 6,
        reasoning: 'HPB match for one plate.',
      }),
    );
    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return new Response(
            JSON.stringify({
              error: { message: 'This model is currently experiencing high demand.' },
            }),
            { status: 503, headers: { 'content-type': 'application/json' } },
          );
        }
        return sseResponse(splitString(buildOpenAiTextSse(finalJson, { chunkSize: 41 }), 37));
      },
    );
    const collector = collectEvents();

    const draft = await analyzeMealStream(
      {
        imagesBase64: [{ base64: btoa('byok-photo'), mimeType: 'image/jpeg' }],
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
      },
      {
        mode: 'openrouter_paid',
        openRouterByokKey: 'sk-or-v1-user',
        fetchImpl: fetchMock,
      },
      { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const models = fetchMock.mock.calls.map(
      (call) => (parseRequestBody(call[1]).model as string),
    );
    expect(models).toEqual(['google/gemini-3.5-flash-lite', 'google/gemini-2.5-flash']);
    expect(draft.aiModel).toBe('google/gemini-2.5-flash');
    expect(draft.totalCalories).toBe(607);
    expect(
      collector
        .ofType('status')
        .some((event) => event.message === 'Switching to backup AI model...'),
    ).toBe(true);
  });

  it('surfaces proxy quota/rate-limit errors with quotaExceeded and error event', async () => {
    const collector = collectEvents();
    const fetchMock = jest.fn(
      async (): Promise<Response> =>
        new Response(
          JSON.stringify({
            error: {
              code: 'daily_quota_exceeded',
              message: 'Daily limit of 10 AI scans reached',
            },
          }),
          {
            status: 429,
            headers: {
              'content-type': 'application/json',
              'retry-after': '3600',
            },
          },
        ),
    );

    let caught: unknown;
    try {
      await analyzeMealStream(
        { text: 'chicken rice', mealType: 'lunch' },
        {
          mode: 'openrouter_paid',
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'anon-key',
          fetchImpl: fetchMock,
        },
        { searchSgFoodDb: async () => [HPB_ROASTED_CHICKEN_RICE] },
        collector.handler,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AiEngineError);
    const engineError = caught as AiEngineError;
    expect(engineError.status).toBe(429);
    expect(engineError.quotaExceeded).toBe(true);
    expect(engineError.code).toBe('daily_quota_exceeded');
    expect(engineError.retryAfterSeconds).toBe(3600);
    expect(engineError.message).toContain('Daily limit of 10 AI scans reached');
    expect(engineError.message).toContain('quota/rate limit');

    const errors = collector.ofType('error');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('Daily limit of 10 AI scans reached');
    expect(collector.ofType('final_meal')).toHaveLength(0);
  });

  it('fails fast with a missing-config error for proxy mode and missing key for Gemini mode', async () => {
    await expect(
      analyzeMealStream(
        { text: 'laksa', mealType: 'lunch' },
        { mode: 'openrouter_paid' },
        {},
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'missing_proxy_config' });

    const geminiCollector = collectEvents();
    await expect(
      analyzeMealStream(
        { text: 'laksa', mealType: 'lunch' },
        {
          mode: 'gemini_byok',
          fetchImpl: async () => {
            throw new Error('should not be called without a key');
          },
        },
        {},
        geminiCollector.handler,
      ),
    ).rejects.toMatchObject({ code: 'missing_api_key', provider: 'gemini' });
    expect(geminiCollector.ofType('error')).toHaveLength(1);
    expect(geminiCollector.ofType('error')[0].message).toContain('Gemini API key is missing');
  });
});

/* -------------------------------------------------------------------------- */
/* 6. DeepSeek BYOK direct streaming + vision + tool loop                     */
/* -------------------------------------------------------------------------- */

describe('deepseek_byok streaming engine', () => {
  it('calls DeepSeek directly with a vision data URL and completes a tool-calling loop', async () => {
    const searchSgFoodDb = jest.fn(async () => [HPB_ROASTED_CHICKEN_RICE]);
    const deps: ToolDependencies = { searchSgFoodDb };
    const collector = collectEvents();

    const finalJson = JSON.stringify(
      buildFinalMealJson([ROASTED_CHICKEN_RICE_ITEM], {
        title: 'Roasted Chicken Rice',
        uncertaintyPct: 6,
        reasoning: 'HPB Food ID match for one plate of roasted chicken rice.',
      }),
    );
    const toolRoundSse = buildOpenAiToolCallSse([
      {
        id: 'call_ds_1',
        name: 'search_sg_food_db',
        argsChunks: ['{"query":"roasted', ' chicken rice","limit":5}'],
      },
    ]);
    const finalSse = buildOpenAiTextSse(finalJson, { chunkSize: 31 });

    const fetchMock = jest.fn(
      async (_url: string, _init?: RequestInit): Promise<Response> => {
        if (fetchMock.mock.calls.length === 1) {
          return sseResponse(splitString(toolRoundSse, 21));
        }
        return sseResponse(splitString(finalSse, 19));
      },
    );

    const tinyBase64 = btoa('deepseek-vision-test');
    const draft = await analyzeMealStream(
      {
        text: 'roasted chicken rice',
        mealType: 'lunch',
        now: '2026-12-21T12:30:00+08:00',
        imageBase64: `data:image/jpeg;base64,${tinyBase64}`,
      },
      {
        mode: 'deepseek_byok',
        deepseekApiKey: 'sk-deepseek-test',
        deepseekModel: 'deepseek-v4.1-flash',
        fetchImpl: fetchMock,
      },
      deps,
      collector.handler,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(searchSgFoodDb).toHaveBeenCalledWith('roasted chicken rice', 5);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');
    const firstInit = fetchMock.mock.calls[0][1];
    const firstHeaders = firstInit?.headers as Record<string, string>;
    expect(firstHeaders.Authorization).toBe('Bearer sk-deepseek-test');

    const firstBody = parseRequestBody(firstInit);
    expect(firstBody.model).toBe('deepseek-v4.1-flash');
    expect(firstBody.stream).toBe(true);
    expect(firstBody.tool_choice).toBe('auto');
    const firstMessages = firstBody.messages as Array<{
      role: string;
      content: string | Array<Record<string, unknown>>;
    }>;
    expect(firstMessages[0].role).toBe('system');
    expect(firstMessages[0].content).toContain('search_sg_food_db');
    expect(firstMessages[1].role).toBe('user');
    expect(Array.isArray(firstMessages[1].content)).toBe(true);
    const userParts = firstMessages[1].content as Array<Record<string, unknown>>;
    expect(userParts[0]).toMatchObject({ type: 'text' });
    expect(userParts[1]).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${tinyBase64}` },
    });

    const secondBody = parseRequestBody(fetchMock.mock.calls[1][1]);
    const secondMessages = secondBody.messages as Array<Record<string, unknown>>;
    expect(secondMessages).toHaveLength(4);
    expect(secondMessages[2].role).toBe('assistant');
    expect((secondMessages[2].tool_calls as unknown[]).length).toBe(1);
    expect(secondMessages[3].role).toBe('tool');
    expect(secondMessages[3].tool_call_id).toBe('call_ds_1');
    const toolContent = JSON.parse(String(secondMessages[3].content)) as {
      ok: boolean;
      data: SgFoodItem[];
    };
    expect(toolContent.ok).toBe(true);
    expect(toolContent.data[0].id).toBe(HPB_ROASTED_CHICKEN_RICE.id);

    expect(draft.aiProvider).toBe('deepseek_byok');
    expect(draft.aiModel).toBe('deepseek-v4.1-flash');
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0].matchedFoodId).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(draft.totalCalories).toBe(607);
    expect(draft.totalProteinG).toBe(32);
    expect(collector.ofType('tool_call')).toHaveLength(1);
    expect(collector.ofType('tool_result')).toHaveLength(1);
    expect(collector.ofType('partial_meal').length).toBeGreaterThanOrEqual(1);
    expect(collector.ofType('final_meal')).toHaveLength(1);
    expect(collector.ofType('error')).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 7. Output parsing, config, prompts, image prep                             */
/* -------------------------------------------------------------------------- */

describe('draft parsing and normalisation', () => {
  const ctx: DraftContext = {
    input: { text: 'roasted chicken rice', title: 'Lunch' },
    mealType: 'lunch',
    aiProvider: 'gemini_byok',
    aiModel: DEFAULT_GEMINI_MODEL,
    now: new Date('2026-12-21T04:30:00Z'),
  };

  it('extracts fenced JSON, recomputes totals from items and preserves per-item reasoning', () => {
    const responseText = `Here is the breakdown:\n\`\`\`json\n${JSON.stringify({
      title: 'Roasted Chicken Rice',
      mealType: 'lunch',
      items: [
        {
          ...ROASTED_CHICKEN_RICE_ITEM,
          matchedFoodId: HPB_ROASTED_CHICKEN_RICE.id,
          source: 'hpb_sg_foodid',
          reasoning: 'HPB exact match, one plate.',
        },
      ],
      totalCalories: 9999,
      totalProteinG: 999,
      totalCarbsG: 0,
      totalFatG: 0,
      uncertaintyPct: 8,
      reasoning: 'Grounded in HPB data.',
    })}\n\`\`\``;

    const draft = parseMealDraftFromModelText(responseText, ctx);
    expect(draft.title).toBe('Roasted Chicken Rice');
    expect(draft.mealType).toBe('lunch');
    expect(draft.aiProvider).toBe('gemini_byok');
    expect(draft.aiModel).toBe(DEFAULT_GEMINI_MODEL);
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0].matchedFoodId).toBe(HPB_ROASTED_CHICKEN_RICE.id);
    expect(draft.items[0].source).toBe('hpb_sg_foodid');
    expect(draft.items[0].portionLabel).toBe('1 plate (420 g)');
    expect(draft.items[0].grams).toBe(420);
    expect(draft.items[0].uncertaintyPct).toBe(6);
    expect((draft.items[0] as unknown as { reasoning?: string }).reasoning).toBe(
      'HPB exact match, one plate.',
    );
    expect(draft.totalCalories).toBe(607);
    expect(draft.totalProteinG).toBe(32);
    expect(draft.totalCarbsG).toBe(74);
    expect(draft.totalFatG).toBe(18);
    expect(draft.uncertaintyPct).toBe(8);
    expect(draft.reasoning).toBe('Grounded in HPB data.');
  });

  it('normalises missing/unknown fields and salvages complete items from a truncated stream', () => {
    const truncated =
      '{"title":"Cai Fan","mealType":"lunch","items":[' +
      '{"name":"Rice","source":"hpb_sg_foodid","matchedFoodId":"hpb_rice","portionLabel":"1 bowl","grams":200,"calories":260,"proteinG":5,"carbsG":56,"fatG":0.6,"uncertaintyPct":8,"reasoning":"HPB rice"},' +
      '{"name":"Sweet and sour pork","matchedFoodId":null,"source":"weird_source","portionLabel":"1 scoop","grams":120,"calories":320,"proteinG":15,"carbsG":20,"fatG":20,"uncertaintyPct":10,"reasoning":"HPB dish"},';

    const partial = parsePartialMealDraftFromText(truncated, ctx);
    expect(partial).not.toBeNull();
    expect(partial?.items).toHaveLength(2);
    expect(partial?.totalCalories).toBe(580);
    expect(partial?.totalProteinG).toBe(20);
    expect(partial?.totalCarbsG).toBe(76);
    expect(partial?.totalFatG).toBe(20.6);
    expect(partial?.title).toBe('Cai Fan');
    expect(partial?.items?.[0].id).toBeTruthy();

    const draft = parseMealDraftFromModelText(truncated, ctx);
    expect(draft.items).toHaveLength(2);
    expect(draft.items[1].source).toBe('ai_estimate');
    expect(draft.items[1].matchedFoodId).toBeUndefined();
    expect(draft.items[1].sourceLabel).toContain('AI Estimate');
    expect(draft.totalCalories).toBe(580);
    expect(draft.reasoning).toContain('HPB rice');
    expect((draft.items[1] as unknown as { reasoning?: string }).reasoning).toBe(
      'HPB dish',
    );

    expect(() => parseMealDraftFromModelText('not json at all', ctx)).toThrow(
      AiEngineError,
    );
  });

  it('resolves provider model defaults and proxy URLs', () => {
    expect(resolveModelForMode({ mode: 'gemini_byok' })).toBe(DEFAULT_GEMINI_MODEL);
    expect(resolveModelForMode({ mode: 'gemini_byok', geminiModel: 'gemini-3.5-flash' })).toBe(
      'gemini-3.5-flash',
    );
    expect(resolveModelForMode({ mode: 'deepseek_byok' })).toBe(DEFAULT_DEEPSEEK_MODEL);
    expect(
      resolveModelForMode({ mode: 'deepseek_byok', deepseekModel: 'deepseek-v4.1-flash' }),
    ).toBe('deepseek-v4.1-flash');
    expect(resolveModelForMode({ mode: 'openrouter_paid' })).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(resolveModelForMode({ mode: 'local_heuristic' })).toBe(LOCAL_HEURISTIC_MODEL);

    expect(resolveProxyUrl({ mode: 'openrouter_paid', supabaseUrl: 'https://x.supabase.co/' })).toBe(
      'https://x.supabase.co/functions/v1/ai-analyze-proxy',
    );
    expect(
      resolveProxyUrl({
        mode: 'openrouter_paid',
        functionsBaseUrl: 'https://x.supabase.co/functions/v1/',
      }),
    ).toBe('https://x.supabase.co/functions/v1/ai-analyze-proxy');
    expect(
      resolveProxyUrl({
        mode: 'openrouter_paid',
        proxyUrl: 'https://custom.example/analyze',
      }),
    ).toBe('https://custom.example/analyze');
  });
});

describe('prompts and image preparation', () => {
  it('prompt mandates tool grounding per component and SG-specific guidance + JSON fields', () => {
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('search_sg_food_db');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('lookup_chain_menu');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('lookup_barcode');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT.toLowerCase()).toContain('cai fan');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT.toLowerCase()).toContain('kopi');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('kosong');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('siu dai');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toMatch(/MUST ground every detected component/i);
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('matchedFoodId');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('portionLabel');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('grams');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('uncertaintyPct');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('reasoning');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('±5-10%');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('hpb_sg_foodid');
    expect(FOOD_ESTIMATION_SYSTEM_PROMPT).toContain('sg_chain');

    const clock = formatSgtClock('2026-12-21T04:30:00Z');
    expect(clock.dateKey).toBe('2026-12-21');
    expect(clock.timeLabel).toBe('12:30');
    expect(clock.mealType).toBe('lunch');
    expect(inferSgtMealType('2026-12-21T00:30:00Z')).toBe('breakfast');
    expect(inferSgtMealType('2026-12-21T04:30:00Z')).toBe('lunch');
    expect(inferSgtMealType('2026-12-21T11:30:00Z')).toBe('dinner');
    expect(inferSgtMealType('2026-12-21T16:30:00Z')).toBe('snack');

    const prompt = buildMealUserPrompt({
      text: 'roasted chicken rice + kopi o kosong',
      mealType: 'lunch',
      hasImage: true,
      barcode: '88888888',
      notes: 'Less rice',
      now: '2026-12-21T04:30:00Z',
    });
    expect(prompt).toContain('roasted chicken rice + kopi o kosong');
    expect(prompt).toContain('Meal type to use in the JSON: lunch');
    expect(prompt).toContain('A meal photo is attached');
    expect(prompt).toContain('88888888');
    expect(prompt).toContain('Less rice');
    expect(prompt).toContain('search_sg_food_db');
  });

  it('falls back to pure-TS passthrough for image prep in Node and keeps target compression constants', async () => {
    expect(MAX_IMAGE_WIDTH).toBe(896);
    expect(JPEG_COMPRESSION_QUALITY).toBe(0.72);
    expect(JPEG_QUALITY).toBe(JPEG_COMPRESSION_QUALITY);

    const dataUrl = 'data:image/png;base64,AAAABBBBCCCC';
    const prepared = await prepareMealImage(dataUrl);
    expect(prepared.method).toBe('passthrough');
    expect(prepared.compressed).toBe(false);
    expect(prepared.mimeType).toBe('image/png');
    expect(prepared.base64).toBe('AAAABBBBCCCC');
    expect(prepared.dataUrl).toBe(dataUrl);
    expect(prepared.uri).toBe(dataUrl);
    expect(prepared.byteLength).toBe(9);

    const rawBase64 = btoa('hello meal photo!');
    const fromRaw = await prepareMealImage({ base64: rawBase64, mimeType: 'image/jpeg' });
    expect(fromRaw.method).toBe('passthrough');
    expect(fromRaw.base64).toBe(rawBase64);
    expect(fromRaw.dataUrl).toBe(`data:image/jpeg;base64,${rawBase64}`);
    expect(fromRaw.byteLength).toBe('hello meal photo!'.length);

    const uriOnly = await prepareMealImage({ uri: 'file:///tmp/lunch.jpg', width: 4032, height: 3024 });
    expect(uriOnly.base64).toBe('');
    expect(uriOnly.dataUrl).toBe('');
    expect(uriOnly.width).toBe(4032);
    expect(uriOnly.height).toBe(3024);
    expect(uriOnly.mimeType).toBe('image/jpeg');

    const skippedNative = await prepareMealImage(
      `data:image/jpeg;base64,${rawBase64}`,
      { allowNative: false, maxWidth: 640, quality: 0.5 },
    );
    expect(skippedNative.method).toBe('passthrough');
    expect(skippedNative.base64).toBe(rawBase64);

    await expect(prepareMealImage('')).rejects.toThrow('No image source provided');
    await expect(prepareMealImage({})).rejects.toThrow('No image source provided');

    // 896x672 fits 2x1 tiles => 516 tokens; 384x384 fits one tile => 258 tokens.
    expect(estimateGeminiImageTokens(896, 672)).toBe(516);
    expect(estimateGeminiImageTokens(384, 384)).toBe(258);
    expect(estimateGeminiImageTokens(0, 0)).toBeNull();
  });
});
