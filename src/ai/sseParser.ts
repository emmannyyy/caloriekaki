/**
 * Incremental Server-Sent Events (SSE) parser for LLM streams.
 *
 * Handles both:
 *  - OpenAI-compatible streams (OpenAI, DeepSeek, OpenRouter, our Supabase
 *    `ai-analyze-proxy`): `data: {"choices":[{"delta":{...}}]}` + `[DONE]`.
 *  - Google Gemini `streamGenerateContent?alt=sse`: `data: {"candidates":[...]}`
 *    where parts contain `text` or `functionCall` objects.
 *
 * Designed for React Native / Hermes, Node/Jest and browsers: no Node-only
 * imports, and bytes can be fed in arbitrarily fragmented chunks.
 */

export type SseProvider = 'auto' | 'openai' | 'gemini';
export type ResolvedSseProvider = 'openai' | 'gemini';

export interface ToolCallDelta {
  index: number;
  id?: string;
  name?: string;
  argumentsDelta?: string;
}

export type ParsedStreamEvent =
  | { type: 'text_delta'; text: string; provider?: ResolvedSseProvider }
  | ({
      type: 'tool_call_delta';
      provider?: ResolvedSseProvider;
    } & ToolCallDelta)
  | {
      type: 'tool_call';
      index: number;
      id: string;
      name: string;
      arguments: string;
      provider?: ResolvedSseProvider;
    }
  | { type: 'finish'; reason?: string; provider?: ResolvedSseProvider }
  | { type: 'usage'; usage: unknown; provider?: ResolvedSseProvider }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface AccumulatedToolCall {
  index: number;
  id: string;
  name: string;
  arguments: string;
}

export interface StreamAccumulator {
  /** Concatenated assistant text deltas (excluding reasoning/thought text). */
  text: string;
  /** Fully accumulated tool calls, sorted by provider index. */
  toolCalls: AccumulatedToolCall[];
  finishReason?: string;
  usage?: unknown;
  done: boolean;
  errors: string[];
  /**
   * Raw Gemini response parts (including thoughtSignature) in stream order,
   * so tool-call turns can be replayed back to Gemini without losing
   * signatures.
   */
  geminiParts: unknown[];
  provider?: ResolvedSseProvider;
}

export type StreamChunk = Uint8Array | string | ArrayBuffer;

export type SseStreamSource =
  | AsyncIterable<StreamChunk>
  | ReadableStream<StreamChunk>
  | { [Symbol.asyncIterator]: () => AsyncIterator<StreamChunk> };

export interface SseParserOptions {
  provider?: SseProvider;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/* -------------------------------------------------------------------------- */
/* UTF-8 decoding (TextDecoder with pure-JS fallback for old Hermes runtimes) */
/* -------------------------------------------------------------------------- */

class Utf8StreamDecoder {
  private decoder: TextDecoder | null = null;
  private pending: number[] = [];

  constructor() {
    try {
      if (typeof TextDecoder !== 'undefined') {
        this.decoder = new TextDecoder('utf-8');
      }
    } catch {
      this.decoder = null;
    }
  }

  decode(chunk: Uint8Array, final = false): string {
    if (this.decoder) {
      return this.decoder.decode(chunk, { stream: !final });
    }
    return this.decodeFallback(chunk, final);
  }

  private decodeFallback(chunk: Uint8Array, final: boolean): string {
    const bytes =
      this.pending.length > 0
        ? [...this.pending, ...Array.from(chunk)]
        : Array.from(chunk);
    this.pending = [];
    let out = '';
    let i = 0;

    const flushReplacement = () => {
      out += '\uFFFD';
    };

    while (i < bytes.length) {
      const b0 = bytes[i];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
        i += 1;
        continue;
      }

      let needed = 0;
      let codePoint = 0;
      let min = 0;
      if (b0 >= 0xc2 && b0 <= 0xdf) {
        needed = 2;
        codePoint = b0 & 0x1f;
        min = 0x80;
      } else if (b0 >= 0xe0 && b0 <= 0xef) {
        needed = 3;
        codePoint = b0 & 0x0f;
        min = 0x800;
      } else if (b0 >= 0xf0 && b0 <= 0xf4) {
        needed = 4;
        codePoint = b0 & 0x07;
        min = 0x10000;
      } else {
        flushReplacement();
        i += 1;
        continue;
      }

      if (i + needed > bytes.length) {
        if (!final) {
          this.pending = bytes.slice(i);
          break;
        }
        flushReplacement();
        break;
      }

      let valid = true;
      for (let k = 1; k < needed; k += 1) {
        const b = bytes[i + k];
        if ((b & 0xc0) !== 0x80) {
          valid = false;
          break;
        }
        codePoint = (codePoint << 6) | (b & 0x3f);
      }

      if (!valid || codePoint < min || codePoint > 0x10ffff) {
        flushReplacement();
        i += 1;
        continue;
      }
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
        flushReplacement();
        i += needed;
        continue;
      }

      out += String.fromCodePoint(codePoint);
      i += needed;
    }
    return out;
  }
}

/* -------------------------------------------------------------------------- */
/* Parser                                                                     */
/* -------------------------------------------------------------------------- */

function extractErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (isRecord(error)) {
    if (typeof error.message === 'string' && error.message) return error.message;
    if (isRecord(error.error)) return extractErrorMessage(error.error);
    if (typeof error.detail === 'string' && error.detail) return error.detail;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function parseJsonSafely(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export class SseParser {
  readonly accumulator: StreamAccumulator;

  private readonly onEvent: (event: ParsedStreamEvent) => void;
  private readonly providerOption: SseProvider;

  private decoder = new Utf8StreamDecoder();
  private textBuffer = '';
  private pendingDataLines: string[] = [];
  private pendingEventName: string | undefined;

  private readonly toolCallMap = new Map<number, AccumulatedToolCall>();
  private readonly finalizedToolIndexes = new Set<number>();
  private nextGeminiToolIndex = 0;
  private doneEmitted = false;
  private flushed = false;

  constructor(
    onEvent: (event: ParsedStreamEvent) => void = () => undefined,
    options: SseParserOptions = {},
  ) {
    this.onEvent = onEvent;
    this.providerOption = options.provider ?? 'auto';
    this.accumulator = {
      text: '',
      toolCalls: [],
      done: false,
      errors: [],
      geminiParts: [],
    };
  }

  push(chunk: StreamChunk): void {
    if (this.flushed) return;
    if (typeof chunk === 'string') {
      this.feedText(chunk);
      return;
    }
    let bytes: Uint8Array;
    if (chunk instanceof ArrayBuffer) {
      bytes = new Uint8Array(chunk);
    } else {
      bytes = chunk;
    }
    if (bytes.byteLength === 0) return;
    const decoded = this.decoder.decode(bytes, false);
    if (decoded) this.feedText(decoded);
  }

  flush(): StreamAccumulator {
    if (this.flushed) return this.accumulator;
    this.flushed = true;

    const tail = this.decoder.decode(new Uint8Array(0), true);
    if (tail) this.feedText(tail);

    if (this.textBuffer.length > 0) {
      const remaining = this.textBuffer.replace(/\r$/, '');
      this.textBuffer = '';
      if (remaining.length > 0) {
        this.processLine(remaining);
      }
    }
    this.dispatchPendingEvent();
    this.finalizeToolCalls();
    this.emitDone();
    return this.accumulator;
  }

  /* ------------------------------ line buffer ----------------------------- */

  private feedText(text: string): void {
    this.textBuffer += text;
    let newlineIndex = this.textBuffer.indexOf('\n');
    while (newlineIndex !== -1) {
      let line = this.textBuffer.slice(0, newlineIndex);
      this.textBuffer = this.textBuffer.slice(newlineIndex + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      this.processLine(line);
      newlineIndex = this.textBuffer.indexOf('\n');
    }
  }

  private processLine(line: string): void {
    if (line === '') {
      this.dispatchPendingEvent();
      return;
    }
    if (line.startsWith(':')) {
      // SSE comment / keep-alive.
      return;
    }

    const colonIndex = line.indexOf(':');
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    let value = colonIndex === -1 ? '' : line.slice(colonIndex + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'data') {
      // Be forgiving with servers that omit the blank line between events:
      // if the buffer already forms a complete JSON object (or [DONE]),
      // flush it before starting the next event.
      if (this.pendingDataLines.length > 0) {
        const pending = this.pendingDataLines.join('\n').trim();
        if (
          pending === '[DONE]' ||
          (pending.startsWith('{') && parseJsonSafely(pending) !== undefined) ||
          (pending.startsWith('[') && parseJsonSafely(pending) !== undefined)
        ) {
          this.dispatchPendingEvent();
        }
      }
      this.pendingDataLines.push(value);
      return;
    }

    if (field === 'event') {
      this.pendingEventName = value;
      return;
    }

    // `id`, `retry` and unknown fields are ignored.
  }

  private dispatchPendingEvent(): void {
    if (this.pendingDataLines.length === 0) {
      this.pendingEventName = undefined;
      return;
    }
    const raw = this.pendingDataLines.join('\n').trim();
    const eventName = this.pendingEventName;
    this.pendingDataLines = [];
    this.pendingEventName = undefined;

    if (!raw) return;
    if (raw === '[DONE]') {
      this.finalizeToolCalls();
      this.emitDone();
      return;
    }

    const parsed = parseJsonSafely(raw);
    if (parsed === undefined) {
      if (eventName === 'error' || /^\s*error\b/i.test(raw)) {
        this.recordError(raw);
      } else {
        this.recordError(`Malformed SSE JSON event: ${raw.slice(0, 200)}`);
      }
      return;
    }

    if (Array.isArray(parsed)) {
      // Some proxy endpoints emit a JSON array per SSE event.
      for (const entry of parsed) {
        if (isRecord(entry)) this.processPayload(entry);
      }
      return;
    }
    if (!isRecord(parsed)) return;
    this.processPayload(parsed);
  }

  /* --------------------------- provider dispatch -------------------------- */

  private resolveProvider(payload: UnknownRecord): ResolvedSseProvider {
    if (this.providerOption === 'openai' || this.providerOption === 'gemini') {
      return this.providerOption;
    }
    if (
      payload.candidates !== undefined ||
      payload.promptFeedback !== undefined ||
      payload.usageMetadata !== undefined
    ) {
      return 'gemini';
    }
    if (
      payload.choices !== undefined ||
      payload.object !== undefined ||
      payload.system_fingerprint !== undefined ||
      (typeof payload.model === 'string' && /gemini/i.test(payload.model) && !payload.choices)
    ) {
      return 'openai';
    }
    if (typeof payload.model === 'string' && /gemini/i.test(payload.model)) {
      return 'gemini';
    }
    return this.accumulator.provider ?? 'openai';
  }

  private processPayload(payload: UnknownRecord): void {
    const provider = this.resolveProvider(payload);
    this.accumulator.provider = this.accumulator.provider ?? provider;

    if (payload.error !== undefined && payload.error !== null) {
      this.recordError(extractErrorMessage(payload.error));
      return;
    }

    if (provider === 'gemini') {
      this.processGeminiPayload(payload);
    } else {
      this.processOpenAiPayload(payload);
    }
  }

  private processOpenAiPayload(payload: UnknownRecord): void {
    const choices = Array.isArray(payload.choices) ? payload.choices : [];
    choices.forEach((choice, choiceIndex) => {
      if (!isRecord(choice)) return;
      const delta = isRecord(choice.delta)
        ? choice.delta
        : isRecord(choice.message)
          ? choice.message
          : undefined;

      if (choice.error !== undefined && choice.error !== null) {
        this.recordError(extractErrorMessage(choice.error));
      }

      if (delta) {
        this.emitOpenAiContent(delta.content);
        const toolCalls = delta.tool_calls;
        if (Array.isArray(toolCalls)) {
          toolCalls.forEach((toolCall, toolIndex) => {
            if (isRecord(toolCall)) {
              this.processOpenAiToolCall(toolCall, toolIndex, choiceIndex);
            }
          });
        }
      }

      const finishReason = choice.finish_reason;
      if (typeof finishReason === 'string' && finishReason.length > 0) {
        this.handleFinish(finishReason, 'openai');
      }
    });

    if (payload.usage !== undefined && payload.usage !== null) {
      this.handleUsage(payload.usage, 'openai');
    }
  }

  private emitOpenAiContent(content: unknown): void {
    if (typeof content === 'string') {
      if (content.length > 0) this.emitText(content, 'openai');
      return;
    }
    if (Array.isArray(content)) {
      for (const part of content) {
        if (isRecord(part) && typeof part.text === 'string' && part.text.length > 0) {
          this.emitText(part.text, 'openai');
        }
      }
    }
  }

  private processOpenAiToolCall(
    toolCall: UnknownRecord,
    fallbackIndex: number,
    choiceIndex: number,
  ): void {
    const fn = isRecord(toolCall.function) ? toolCall.function : undefined;
    const rawIndex =
      typeof toolCall.index === 'number' && Number.isFinite(toolCall.index)
        ? toolCall.index
        : fallbackIndex;
    // With n>1 choices, offset so tool calls from different choices don't merge.
    const index = rawIndex + choiceIndex * 1000;

    const id = typeof toolCall.id === 'string' && toolCall.id ? toolCall.id : undefined;
    let name: string | undefined;
    let argumentsDelta: string | undefined;

    if (fn) {
      if (typeof fn.name === 'string' && fn.name.length > 0) {
        name = fn.name;
      }
      if (typeof fn.arguments === 'string') {
        argumentsDelta = fn.arguments;
      } else if (isRecord(fn.arguments)) {
        argumentsDelta = JSON.stringify(fn.arguments);
      }
    }

    this.applyToolCallDelta(
      {
        index,
        ...(id ? { id } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(argumentsDelta !== undefined ? { argumentsDelta } : {}),
      },
      'openai',
    );
  }

  private processGeminiPayload(payload: UnknownRecord): void {
    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];

    if (candidates.length === 0 && isRecord(payload.promptFeedback)) {
      const blockReason = payload.promptFeedback.blockReason;
      if (typeof blockReason === 'string' && blockReason) {
        this.recordError(`Gemini blocked the response: ${blockReason}`);
      }
    }

    for (const candidate of candidates) {
      if (!isRecord(candidate)) continue;
      const content = isRecord(candidate.content) ? candidate.content : undefined;
      const parts = content && Array.isArray(content.parts) ? content.parts : [];
      for (const part of parts) {
        if (!isRecord(part)) continue;
        this.accumulator.geminiParts.push(part);

        if (isRecord(part.functionCall)) {
          const functionCall = part.functionCall;
          const name =
            typeof functionCall.name === 'string' ? functionCall.name.trim() : '';
          if (!name) {
            this.recordError('Gemini returned a functionCall without a name.');
            continue;
          }
          let argumentsDelta: string;
          if (typeof functionCall.args === 'string') {
            argumentsDelta = functionCall.args;
          } else if (functionCall.args === undefined || functionCall.args === null) {
            argumentsDelta = '{}';
          } else {
            try {
              argumentsDelta = JSON.stringify(functionCall.args);
            } catch {
              argumentsDelta = '{}';
            }
          }
          const index = this.nextGeminiToolIndex;
          this.nextGeminiToolIndex += 1;
          const id =
            typeof functionCall.id === 'string' && functionCall.id
              ? functionCall.id
              : `gemini_call_${index}`;
          this.applyToolCallDelta(
            {
              index,
              id,
              name,
              argumentsDelta,
            },
            'gemini',
          );
        } else if (typeof part.text === 'string' && part.text.length > 0) {
          // Gemini 2.5 thinking models stream thought summaries with `thought: true`.
          // They are not part of the final answer, so keep them out of text tokens.
          if (part.thought !== true) {
            this.emitText(part.text, 'gemini');
          }
        }
      }

      const finishReason = candidate.finishReason;
      if (typeof finishReason === 'string' && finishReason.length > 0) {
        this.handleFinish(finishReason, 'gemini');
      }
    }

    if (payload.usageMetadata !== undefined && payload.usageMetadata !== null) {
      this.handleUsage(payload.usageMetadata, 'gemini');
    }
  }

  /* ----------------------------- shared events ---------------------------- */

  private emitText(text: string, provider: ResolvedSseProvider): void {
    this.accumulator.text += text;
    this.onEvent({ type: 'text_delta', text, provider });
  }

  private applyToolCallDelta(delta: ToolCallDelta, provider: ResolvedSseProvider): void {
    let call = this.toolCallMap.get(delta.index);
    if (!call) {
      call = { index: delta.index, id: '', name: '', arguments: '' };
      this.toolCallMap.set(delta.index, call);
    }
    if (delta.id) {
      call.id = delta.id;
    }
    if (delta.name) {
      if (!call.name) call.name = delta.name;
      else if (call.name !== delta.name) call.name += delta.name;
    }
    if (delta.argumentsDelta) {
      call.arguments += delta.argumentsDelta;
    }

    this.syncAccumulatedToolCalls();
    this.onEvent({
      type: 'tool_call_delta',
      ...delta,
      provider,
    });
  }

  private syncAccumulatedToolCalls(): void {
    this.accumulator.toolCalls = Array.from(this.toolCallMap.values())
      .sort((a, b) => a.index - b.index)
      .map((call) => ({ ...call }));
  }

  private finalizeToolCalls(): void {
    const calls = Array.from(this.toolCallMap.values()).sort(
      (a, b) => a.index - b.index,
    );
    for (const call of calls) {
      if (!call.name) continue;
      if (this.finalizedToolIndexes.has(call.index)) continue;
      this.finalizedToolIndexes.add(call.index);
      if (!call.id) call.id = `call_${call.index}`;
      this.syncAccumulatedToolCalls();
      this.onEvent({
        type: 'tool_call',
        index: call.index,
        id: call.id,
        name: call.name,
        arguments: call.arguments,
        provider: this.accumulator.provider,
      });
    }
  }

  private handleFinish(reason: string, provider: ResolvedSseProvider): void {
    if (this.accumulator.finishReason === reason) return;
    this.accumulator.finishReason = reason;
    this.finalizeToolCalls();
    this.onEvent({ type: 'finish', reason, provider });
  }

  private handleUsage(usage: unknown, provider: ResolvedSseProvider): void {
    this.accumulator.usage = usage;
    this.onEvent({ type: 'usage', usage, provider });
  }

  private recordError(message: string): void {
    const clean = message.trim() || 'Unknown streaming error';
    this.accumulator.errors.push(clean);
    this.onEvent({ type: 'error', message: clean });
  }

  private emitDone(): void {
    if (this.doneEmitted) return;
    this.doneEmitted = true;
    this.finalizeToolCalls();
    this.accumulator.done = true;
    this.onEvent({ type: 'done' });
  }
}

/* -------------------------------------------------------------------------- */
/* Stream helpers                                                             */
/* -------------------------------------------------------------------------- */

async function* iterateStreamSource(
  source: SseStreamSource,
): AsyncGenerator<StreamChunk, void, unknown> {
  if (
    source &&
    typeof (source as ReadableStream<StreamChunk>).getReader === 'function'
  ) {
    const reader = (source as ReadableStream<StreamChunk>).getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value !== undefined) yield value;
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore streams that don't support lock release.
      }
    }
    return;
  }

  if (source && typeof (source as AsyncIterable<StreamChunk>)[Symbol.asyncIterator] === 'function') {
    yield* source as AsyncIterable<StreamChunk>;
    return;
  }

  throw new Error('Unsupported SSE stream source: expected a ReadableStream or AsyncIterable.');
}

export interface ParseSseStreamOptions extends SseParserOptions {}

/**
 * Consumes an SSE stream (Web ReadableStream or async iterable of byte/string
 * chunks), invokes `onEvent` for each parsed delta, and resolves with the
 * accumulated text, tool calls, finish reason and usage.
 */
export async function parseSseStream(
  stream: SseStreamSource,
  onEvent: (event: ParsedStreamEvent) => void = () => undefined,
  options: ParseSseStreamOptions = {},
): Promise<StreamAccumulator> {
  const parser = new SseParser(onEvent, options);
  for await (const chunk of iterateStreamSource(stream)) {
    parser.push(chunk);
  }
  return parser.flush();
}

/** Convenience for tests and non-streaming/proxy full-body responses. */
export function parseSseText(
  text: string,
  onEvent: (event: ParsedStreamEvent) => void = () => undefined,
  options: ParseSseStreamOptions = {},
): StreamAccumulator {
  const parser = new SseParser(onEvent, options);
  parser.push(text);
  return parser.flush();
}
