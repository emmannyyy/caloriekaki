import { normalizeTesterCode } from './testerCode';
import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { COACH_TOOL_NAMES, KAKI_POLICY, SCAN_POLICY, screenMessage } from '../src/ai/guard';

declare const process: { env: Record<string, string | undefined> };

const http = httpRouter();

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
};

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, ...extraHeaders },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function resolveClientIp(request: Request): string {
  const cfConnectingIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfConnectingIp) return cfConnectingIp;
  const forwarded = (request.headers.get('x-forwarded-for') || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (forwarded.length > 0) return forwarded[forwarded.length - 1];
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

function clampRequestMaxTokens(body: Record<string, unknown>): number {
  const requested = body.max_tokens ?? body.maxTokens;
  return Math.min(Math.max(1, Number(requested) || 1200), 2500);
}

/** Generous for the app, too small to use the server as a general AI service. */
const MAX_SYSTEM_CHARS = 28_000;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_TOTAL_CHARS = 60_000;
const MAX_CHAT_TOKENS = 1024;
const ALLOWED_TOOLS: ReadonlySet<string> = new Set(COACH_TOOL_NAMES);

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : '')).join('\n');
}

/**
 * Puts our rules last in the system prompt and drops any other system message,
 * so a caller can add context but can't replace what the AI is for.
 */
function withPolicy(messages: Array<Record<string, unknown>>, policy: string): Array<Record<string, unknown>> {
  const [first] = messages;
  const context =
    first?.role === 'system' ? textOf(first.content).split(policy).join('').trim().slice(0, MAX_SYSTEM_CHARS) : '';
  return [
    { role: 'system', content: context ? `${context}\n\n${policy}` : policy },
    ...messages.filter((message) => message.role === 'user' || message.role === 'assistant' || message.role === 'tool'),
  ];
}

/** Coach's saved notes, added by the app or by us, can hold allergies and conditions. */
function hasSavedNotes(messages: Array<Record<string, unknown>>): boolean {
  return messages.some(
    (message) =>
      message.role === 'system' &&
      /## User memory|## Earlier conversation summary|Saved user facts from shared (?:Otterly Fit|CalorieKaki) memory/.test(
        textOf(message.content),
      ),
  );
}

function textTooLong(messages: Array<Record<string, unknown>>): boolean {
  let total = 0;
  for (const message of messages) {
    const length = textOf(message.content).length;
    if (message.role !== 'system' && length > MAX_MESSAGE_CHARS) return true;
    total += length;
  }
  return total > MAX_TOTAL_CHARS;
}

/** Known tools only, so the AI can't be handed someone else's. */
function allowedTools(value: unknown): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(value)) return undefined;
  const tools = value
    .filter(isRecord)
    .filter((tool) => isRecord(tool.function) && ALLOWED_TOOLS.has(String(tool.function.name)));
  return tools.length > 0 && JSON.stringify(tools).length <= 24_000 ? tools : undefined;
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
  return await ctx.runQuery(internal.core.resolveApiToken, { tokenHash });
}

/* -------------------------------------------------------------------------- */
/* Upstream routing (Token Pass -> OpenCode Go -> OpenRouter) + key redaction  */
/* -------------------------------------------------------------------------- */

class UpstreamConfigError extends Error {
  constructor(message = 'No upstream AI provider configured') {
    super(message);
    this.name = 'UpstreamConfigError';
  }
}

function redactUpstreamText(input: string): string {
  let out = input;
  const candidates = [
    process.env.TOKEN_PASS_API_KEY,
    process.env.TOKEN_PASS_API_KEY?.trim(),
    process.env.OPENCODE_GO_API_KEY,
    process.env.OPENROUTER_API_KEY,
    process.env.OPENCODE_GO_API_KEY?.trim(),
    process.env.OPENROUTER_API_KEY?.trim(),
  ];
  for (const key of candidates) {
    if (key && key.length >= 4) {
      out = out.split(key).join('[REDACTED]');
    }
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]');
  out = out.replace(/([?&](?:key|api_key)=)[^&\s"']+/gi, '$1[REDACTED]');
  return out;
}

export interface UpstreamLlmRequest {
  messages: Array<Record<string, unknown>>;
  tools?: Array<Record<string, unknown>>;
  tool_choice?: unknown;
  stream?: boolean;
  hasVision?: boolean;
  maxTokens?: number;
  temperature?: number;
  /** Forwarded so JSON scans are guaranteed to parse. */
  jsonMode?: boolean;
  /** Strict reply schema; only sent to vision models, which support it. */
  jsonSchema?: Record<string, unknown>;
  /** Allowlisted vision route key; unknown keys fall back to the default order. */
  visionRoute?: string;
  /** Body details or saved health notes. Vercel's AI terms bar health information, so these skip Token Pass. */
  hasHealthNotes?: boolean;
  /** Ignored: client-supplied model names are never honoured (server allowlist only). */
  model?: string;
}

export interface UpstreamLlmResult {
  response: Response;
  provider: 'token_pass' | 'opencode_go' | 'openrouter';
  model: string;
}

function buildChatPayload(
  request: UpstreamLlmRequest,
  model: string,
): Record<string, unknown> {
  const stream = request.stream === true;
  return {
    model,
    messages: request.messages,
    stream,
    temperature:
      typeof request.temperature === 'number' && Number.isFinite(request.temperature)
        ? request.temperature
        : 0.2,
    max_tokens:
      typeof request.maxTokens === 'number' &&
      Number.isFinite(request.maxTokens) &&
      request.maxTokens > 0
        ? Math.min(2500, Math.max(1, Math.floor(request.maxTokens)))
        : stream
          ? 2048
          : 1024,
    ...(request.tools && request.tools.length > 0 ? { tools: request.tools } : {}),
    ...(request.tool_choice !== undefined ? { tool_choice: request.tool_choice } : {}),
    ...(request.jsonSchema
      ? { response_format: { type: 'json_schema', json_schema: request.jsonSchema } }
      : request.jsonMode
        ? { response_format: { type: 'json_object' } }
        : {}),
  };
}

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

const UPSTREAM_ATTEMPT_TIMEOUT_MS = 25_000;
const OPENCODE_GO_MODEL = 'deepseek-v4.1-flash';
const OPENROUTER_MODELS = [
  'deepseek/deepseek-v4.1-flash',
  'google/gemini-3.5-flash-lite',
] as const;
const OPENROUTER_VISION_MODELS = [
  'google/gemini-3.5-flash-lite',
  'openai/gpt-4o-mini',
  'deepseek/deepseek-v4.1-flash',
] as const;
const TOKEN_PASS_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions';
/** The same models under Vercel's names. */
const TOKEN_PASS_MODELS: Record<string, string> = {
  'deepseek-v4.1-flash': 'deepseek/deepseek-v4.1-flash',
  'glm-5.3-flash': 'zai/glm-5.3-flash',
};
/** More accurate than DeepSeek on photos; see docs/PHOTO_ACCURACY.md. */
const PLAN_VISION_MODEL = 'glm-5.3-flash';
/** Vision models a scan may ask for by name. */
const PLAN_VISION_ROUTES: Record<string, string> = {
  deepseek: 'deepseek-v4.1-flash',
  glm: 'glm-5.3-flash',
};
const OPENROUTER_AUDIO_MODEL = 'google/gemini-3.5-flash-lite';
/** Maximum image/media parts accepted per /ai/analyze or /ai/chat request. */
export const MAX_MEDIA_PARTS = 4;
/** Bound total inline base64 media size (characters) per request. */
export const MAX_MEDIA_BASE64_CHARS = 6_000_000;

function extractUpstreamErrorDetail(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (
        isRecord(parsed) &&
        parsed.error !== undefined &&
        parsed.error !== null &&
        !Array.isArray(parsed.choices) &&
        !Array.isArray(parsed.candidates)
      ) {
        return typeof parsed.error === 'string'
          ? parsed.error
          : JSON.stringify(parsed.error);
      }
    } catch {
      // Not complete JSON yet.
    }
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith('data:')) continue;
    const data = trimmedLine.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const parsed: unknown = JSON.parse(data);
      if (
        isRecord(parsed) &&
        parsed.error !== undefined &&
        parsed.error !== null &&
        !Array.isArray(parsed.choices) &&
        !Array.isArray(parsed.candidates)
      ) {
        return typeof parsed.error === 'string'
          ? parsed.error
          : JSON.stringify(parsed.error);
      }
    } catch {
      // Partial JSON chunk; keep reading.
    }
  }
  return null;
}

/**
 * Peeks the first SSE data event of a streaming upstream response so an
 * immediate error chunk (e.g. "high demand") can trigger a clean fallback
 * before any tokens reach the client. The peeked bytes are replayed intact.
 */
async function peekStreamingResponse(
  response: Response,
): Promise<{ response: Response; errorDetail?: string }> {
  if (!response.body) return { response };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: Uint8Array[] = [];
  let text = '';
  let finished = false;
  try {
    while (chunks.length < 4 && text.length < 8192) {
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      if (!value) continue;
      chunks.push(value);
      text += decoder.decode(value, { stream: true });
      const errorDetail = extractUpstreamErrorDetail(text);
      if (errorDetail) {
        try {
          await reader.cancel();
        } catch {
          // Ignore cancel failures.
        }
        return { response: new Response(null, { status: 200 }), errorDetail };
      }
      if (/(?:^|\n)\s*data:\s*(?:\{|\[DONE\])[^\n]*\n/.test(text)) break;
    }
  } catch {
    // Fall through and replay whatever we read.
  }

  if (finished && chunks.length === 0) {
    return { response };
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (finished) {
        controller.close();
        return;
      }
      const pump = (): void => {
        reader
          .read()
          .then(({ value, done }) => {
            if (done) {
              controller.close();
              return;
            }
            if (value) controller.enqueue(value);
            pump();
          })
          .catch((error) => controller.error(error));
      };
      pump();
    },
    cancel(reason) {
      return reader.cancel(reason).catch(() => {});
    },
  });

  return {
    response: new Response(stream as unknown as BodyInit, {
      status: response.status,
      headers: response.headers,
    }),
  };
}

function countRequestMedia(messages: Array<Record<string, unknown>>): {
  parts: number;
  base64Chars: number;
} {
  let parts = 0;
  let base64Chars = 0;
  for (const message of messages) {
    const content = message.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!isRecord(part)) continue;
      const type = typeof part.type === 'string' ? part.type.toLowerCase() : '';
      const isImage =
        type.includes('image') ||
        Boolean(part.image_url) ||
        Boolean(part.inline_data) ||
        Boolean(part.inlineData);
      const isAudio =
        type === 'input_audio' || type.includes('audio') || Boolean(part.input_audio);
      if (!isImage && !isAudio) continue;
      if (isImage) parts += 1;
      const candidates: unknown[] = [
        isRecord(part.image_url) ? part.image_url.url : part.image_url,
        isRecord(part.inline_data) ? part.inline_data.data : undefined,
        isRecord(part.inlineData) ? part.inlineData.data : undefined,
        isRecord(part.input_audio) ? part.input_audio.data : undefined,
        typeof part.data === 'string' ? part.data : undefined,
      ];
      for (const value of candidates) {
        if (typeof value === 'string') base64Chars += value.length;
      }
    }
  }
  return { parts, base64Chars };
}

function validateMediaPayload(
  messages: Array<Record<string, unknown>>,
): { ok: true } | { ok: false; status: number; error: string } {
  const media = countRequestMedia(messages);
  if (media.parts > MAX_MEDIA_PARTS) {
    return {
      ok: false,
      status: 400,
      error: `Too many images (max ${MAX_MEDIA_PARTS} per request)`,
    };
  }
  if (media.base64Chars > MAX_MEDIA_BASE64_CHARS) {
    return {
      ok: false,
      status: 413,
      error: 'Image payload too large',
    };
  }
  return { ok: true };
}

interface UpstreamAttemptConfig {
  url: string;
  provider: 'token_pass' | 'opencode_go' | 'openrouter';
  model: string;
  headers: Record<string, string>;
  request: UpstreamLlmRequest;
  failures: string[];
  /** Provider-specific body fields, e.g. switching off hidden reasoning. */
  extraBody?: Record<string, unknown>;
}

async function attemptUpstream({
  url,
  provider,
  model,
  headers,
  request,
  failures,
  extraBody,
}: UpstreamAttemptConfig): Promise<UpstreamLlmResult | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), UPSTREAM_ATTEMPT_TIMEOUT_MS)
    : null;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...buildChatPayload(request, model), ...extraBody }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (response.ok) {
      if (request.stream) {
        const peek = await peekStreamingResponse(response);
        if (peek.errorDetail) {
          const detail = redactUpstreamText(peek.errorDetail);
          failures.push(`${provider} stream error: ${detail.slice(0, 160)}`);
          return null;
        }
        return { response: peek.response, provider, model };
      }
      // Some upstreams return HTTP 200 with `{ error: ... }` in JSON; treat that
      // as a failure so we can fall back to the next allowlisted model/provider.
      const rawText = await response.text();
      let payload: unknown = null;
      try {
        payload = JSON.parse(rawText);
      } catch {
        payload = null;
      }
      if (isRecord(payload) && payload.error !== undefined && payload.error !== null) {
        const detail = redactUpstreamText(
          typeof payload.error === 'string' ? payload.error : JSON.stringify(payload.error),
        );
        failures.push(`${provider} 200 error: ${detail.slice(0, 160)}`);
        return null;
      }
      return {
        response: new Response(rawText, {
          status: response.status,
          headers: {
            'Content-Type': response.headers.get('content-type') || 'application/json',
          },
        }),
        provider,
        model,
      };
    }
    let detail = '';
    try {
      detail = redactUpstreamText(await response.text());
    } catch {
      detail = '';
    }
    failures.push(`${provider} ${response.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const reason = controller?.signal.aborted ? 'timeout' : 'network';
    failures.push(`${provider} ${reason}: ${redactUpstreamText(message).slice(0, 120)}`);
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Tries each provider in turn:
 *  1. Vercel Token Pass, except for requests with health notes.
 *  2. OpenCode Go.
 *  3. OpenRouter. Voice notes start here because the plans' models can't hear.
 *
 * Client-supplied model names are ignored: only the server allowlist is used.
 * Never includes upstream API keys in returned errors.
 */
export async function callUpstreamLlm(
  request: UpstreamLlmRequest,
): Promise<UpstreamLlmResult> {
  const tokenPassKey = process.env.TOKEN_PASS_API_KEY?.trim();
  const openCodeKey = process.env.OPENCODE_GO_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const failures: string[] = [];
  let attempted = false;

  const hasAudio = messagesHaveAudio(request.messages);
  const hasVision =
    request.hasVision === true || messagesHaveVision(request.messages);

  const planModel = hasVision
    ? (PLAN_VISION_ROUTES[request.visionRoute ?? ''] ?? PLAN_VISION_MODEL)
    : OPENCODE_GO_MODEL;
  // Hidden reasoning makes scans slow without making them more accurate.
  const quick = hasVision || request.jsonMode === true;

  if (!hasAudio && !request.hasHealthNotes && tokenPassKey) {
    attempted = true;
    const result = await attemptUpstream({
      url: TOKEN_PASS_URL,
      provider: 'token_pass',
      model: TOKEN_PASS_MODELS[planModel],
      extraBody: {
        ...(quick ? { reasoning: { enabled: false } } : {}),
        // Never moves on to paid Vercel credits when the pass runs out.
        providerOptions: { gateway: { only: ['token-pass'] } },
      },
      headers: {
        Authorization: `Bearer ${tokenPassKey}`,
        'Content-Type': 'application/json',
        Accept: request.stream ? 'text/event-stream' : 'application/json',
        'User-Agent': 'otterlyfit/1.0',
      },
      request,
      failures,
    });
    if (result) return result;
  }

  if (!hasAudio && openCodeKey) {
    attempted = true;
    const base = (process.env.OPENCODE_GO_BASE_URL?.trim() || 'https://opencode.ai/inference/go/openai/v1').replace(
      /\/+$/,
      '',
    );
    const result = await attemptUpstream({
      url: `${base}/chat/completions`,
      provider: 'opencode_go',
      model: planModel,
      ...(quick ? { extraBody: { thinking: { type: 'disabled' } } } : {}),
      headers: {
        Authorization: `Bearer ${openCodeKey}`,
        'Content-Type': 'application/json',
        Accept: request.stream ? 'text/event-stream' : 'application/json',
        'User-Agent': 'otterlyfit/1.0',
        'x-opencode-session': 'caloriekaki',
      },
      request,
      failures,
    });
    if (result) return result;
  }

  if (openRouterKey) {
    attempted = true;
    const models = dedupeStrings(
      hasVision
        ? [...OPENROUTER_VISION_MODELS]
        : hasAudio
          ? [OPENROUTER_AUDIO_MODEL]
          : [...OPENROUTER_MODELS],
    );
    for (const model of models) {
      const result = await attemptUpstream({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        provider: 'openrouter',
        model,
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          Accept: request.stream ? 'text/event-stream' : 'application/json',
          'HTTP-Referer': 'https://otterlyfit.emmanbuilds.com',
          'X-Title': 'Otterly Fit',
        },
        request,
        failures,
      });
      if (result) return result;
    }
  }

  if (!attempted) throw new UpstreamConfigError();
  // Keys are redacted before failures are recorded.
  console.error('AI providers failed', redactUpstreamText(failures.join(' | ')));
  throw new Error(
    redactUpstreamText(
      `All upstream AI providers failed${failures.length ? `: ${failures.join('; ')}` : ''}`,
    ),
  );
}

function messagesHaveVision(messages: Array<Record<string, unknown>>): boolean {
  for (const message of messages) {
    const content = message.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!isRecord(part)) continue;
      const type = typeof part.type === 'string' ? part.type.toLowerCase() : '';
      if (
        type.includes('image') ||
        part.image_url ||
        part.inline_data ||
        part.inlineData
      ) {
        return true;
      }
    }
  }
  return false;
}

function messagesHaveAudio(messages: Array<Record<string, unknown>>): boolean {
  for (const message of messages) {
    const content = message.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!isRecord(part)) continue;
      const type = typeof part.type === 'string' ? part.type.toLowerCase() : '';
      if (type === 'input_audio' || type.includes('audio') || Boolean(part.input_audio)) {
        return true;
      }
    }
  }
  return false;
}

function streamResponseFromUpstream(
  upstream: UpstreamLlmResult,
): Response {
  if (!upstream.response.body) {
    return jsonResponse({ error: 'Upstream AI provider returned an empty stream' }, 503);
  }
  const upstreamType = upstream.response.headers.get('content-type') || '';
  const contentType = upstreamType.includes('text/event-stream')
    ? 'text/event-stream; charset=utf-8'
    : upstreamType || 'text/event-stream; charset=utf-8';
  return new Response(upstream.response.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      ...CORS_HEADERS,
      'x-caloriekaki-provider': upstream.provider,
      'x-caloriekaki-model': upstream.model,
    },
  });
}

async function readUpstreamJsonBody(upstream: UpstreamLlmResult): Promise<unknown> {
  try {
    return await upstream.response.json();
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Onboarding plan server-side generation + deterministic fallback            */
/* -------------------------------------------------------------------------- */

const ONBOARDING_SYSTEM_PROMPT = `You are Otterly Fit's Singapore nutrition coach. Create a deeply tailored, plain-English fitness and nutrition plan for one user using their biometric profile. Use Singapore hawker, kopitiam and chain context (chicken rice, cai fan, kopi o kosong, teh c, McSpicy etc.) and be realistic, specific and encouraging.

Return ONLY one valid JSON object with exactly this shape (no markdown fences, no commentary):
{
  "headline": "short motivating headline",
  "summary": "2-3 sentence plan summary referencing their numbers",
  "whyThisTarget": "plain-English explanation of BMR, TDEE, their deficit/surplus and target macros",
  "dailyStrategy": ["3-5 concrete daily habits"],
  "sgMealSwaps": [
    { "insteadOf": "typical SG food/drink", "tryThis": "smarter SG swap", "savedKcal": 120 }
  ],
  "weeklyMilestones": ["4 short weekly milestones"],
  "mascotGreeting": "1-2 sentence friendly greeting from Kaki the Bishan otter"
}
Include 4-6 dailyStrategy items, 3-5 sgMealSwaps with realistic numeric savedKcal, and 4 weeklyMilestones.`;

interface OnboardingPlan {
  headline: string;
  summary: string;
  whyThisTarget: string;
  dailyStrategy: string[];
  sgMealSwaps: Array<{ insteadOf: string; tryThis: string; savedKcal: number }>;
  weeklyMilestones: string[];
  mascotGreeting: string;
  generatedBy: string;
}

function readNumeric(record: Record<string, unknown>, key: string, fallback: number): number {
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function roundPlanNumber(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function formatPlanKg(value: number): string {
  return `${Math.round(value * 10) / 10} kg`;
}

function buildFallbackOnboardingPlan(
  biometrics: Record<string, unknown>,
  generatedBy = 'caloriekaki-smart-fallback',
): OnboardingPlan {
  const sex = typeof biometrics.sex === 'string' ? biometrics.sex : 'unspecified';
  const age = Math.max(13, readNumeric(biometrics, 'age', 30));
  const heightCm = Math.max(120, readNumeric(biometrics, 'heightCm', 170));
  const currentWeightKg = Math.max(35, readNumeric(biometrics, 'currentWeightKg', 70));
  const targetWeightKg = Math.max(35, readNumeric(biometrics, 'targetWeightKg', currentWeightKg));
  const activity = typeof biometrics.activityLevel === 'string' ? biometrics.activityLevel : 'moderate';
  const goalType = typeof biometrics.goalType === 'string' ? biometrics.goalType : 'maintain';
  const goalLabels: Record<string, string> = {
    lose_fat: 'fat loss',
    recomp: 'body recomposition',
    maintain: 'maintenance',
    lean_bulk: 'lean gain',
    race_performance: 'race-ready performance',
  };
  const goalLabel = goalLabels[goalType] ?? 'healthy living';
  const trainingStyles = Array.isArray(biometrics.trainingStyles)
    ? biometrics.trainingStyles.filter((v): v is string => typeof v === 'string')
    : [];
  const defaultRate =
    goalType === 'lose_fat'
      ? -0.5
      : goalType === 'lean_bulk'
        ? 0.25
        : goalType === 'recomp'
          ? -0.15
          : 0;
  const weeklyRateKg = readNumeric(biometrics, 'weeklyRateKg', defaultRate);
  const computedBmr =
    10 * currentWeightKg +
    6.25 * heightCm -
    5 * age +
    (sex === 'male' ? 5 : sex === 'female' ? -161 : -78);
  const bmrKcal = readNumeric(biometrics, 'bmrKcal', computedBmr);
  const activityMultipliers: Record<string, number> = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    very_active: 1.725,
    athlete: 1.9,
  };
  const tdeeKcal = readNumeric(
    biometrics,
    'tdeeKcal',
    computedBmr * (activityMultipliers[activity] ?? 1.55),
  );
  const floor = sex === 'female' ? 1200 : 1400;
  const targetCalories = Math.max(
    floor,
    roundPlanNumber(tdeeKcal + (weeklyRateKg * 7700) / 7, 10),
  );
  const proteinFactor =
    goalType === 'lose_fat' || goalType === 'recomp'
      ? 2.0
      : goalType === 'lean_bulk' || goalType === 'race_performance'
        ? 1.8
        : 1.6;
  const targetProteinG = Math.max(60, Math.round(currentWeightKg * proteinFactor));
  const rateLabel =
    Math.abs(weeklyRateKg) > 0.01
      ? `${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg.toFixed(2)} kg/week`
      : 'steady maintenance';
  const diff = Math.abs(targetWeightKg - currentWeightKg);
  const projectedWeeks = readNumeric(
    biometrics,
    'projectedWeeks',
    diff > 0.1 && Math.abs(weeklyRateKg) > 0.01 ? Math.ceil(diff / Math.abs(weeklyRateKg)) : 0,
  );
  const timeline =
    projectedWeeks > 0
      ? `about ${Math.round(projectedWeeks)} week${Math.round(projectedWeeks) === 1 ? '' : 's'} to reach ${formatPlanKg(targetWeightKg)}`
      : `holding around ${formatPlanKg(currentWeightKg)}`;
  const trainingLine =
    trainingStyles.length > 0
      ? `Anchor your week around ${trainingStyles.join(', ')} sessions and keep training days fuelled.`
      : 'Add 2-3 strength sessions and 6-8k steps daily so the calorie target works with your training.';
  const milestoneWeight = (week: number) => formatPlanKg(currentWeightKg + weeklyRateKg * week);

  return {
    headline:
      goalType === 'maintain'
        ? `${targetCalories} kcal + ${targetProteinG}g protein to maintain at ${formatPlanKg(currentWeightKg)}`
        : `${targetCalories} kcal + ${targetProteinG}g protein for ${goalLabel} (${formatPlanKg(currentWeightKg)} → ${formatPlanKg(targetWeightKg)})`,
    summary: `Built around your resting burn (~${Math.round(bmrKcal)} kcal) and daily burn (~${Math.round(tdeeKcal)} kcal), this ${goalLabel} plan targets ${targetCalories} kcal and ${targetProteinG}g protein daily with ${rateLabel} — ${timeline}. It is designed around Singapore hawker and kopitiam choices so you can keep eating the way you live.`,
    whyThisTarget: `Your body burns roughly ${Math.round(tdeeKcal)} kcal a day including your activity, while your resting needs are about ${Math.round(bmrKcal)} kcal. Adjusting intake by the equivalent of ${rateLabel} sets ${targetCalories} kcal as a sustainable target; ${targetProteinG}g protein protects muscle and keeps you full between Singapore meals.`,
    dailyStrategy: [
      `Hit about ${targetCalories} kcal and ${targetProteinG}g protein per day — build each meal around a palm-sized protein plus veg and a controlled portion of rice/noodles.`,
      'Order kopi/teh o kosong or teh c kosong instead of default condensed-milk drinks to save 80-130 kcal per cup.',
      'Use cai fan as 1 carb + 2 veg + 1 lean protein (steamed egg, tofu, fish); ask for less rice and extra gravy on the side.',
      trainingLine,
      `Drink ~${Math.max(2000, Math.round((currentWeightKg * 35) / 100) * 100)} ml water daily and keep a light protein snack (soy milk, yoghurt, eggs) ready for hungry afternoons.`,
    ],
    sgMealSwaps: [
      {
        insteadOf: 'Kaya toast set with default kopi (condensed milk + sugar)',
        tryThis: 'Kaya toast set with kopi o kosong',
        savedKcal: 112,
      },
      {
        insteadOf: 'Roasted chicken rice with extra rice + sweet iced tea',
        tryThis: 'Roasted chicken rice (normal rice) + teh o kosong',
        savedKcal: 190,
      },
      {
        insteadOf: 'McSpicy meal with medium fries + regular Coca-Cola',
        tryThis: 'McSpicy + medium fries + Coca-Cola Zero Sugar',
        savedKcal: 150,
      },
      {
        insteadOf: 'Char kway teow with extra egg and sweet drink',
        tryThis: 'Fishball noodles with extra veg + kopi o kosong',
        savedKcal: 230,
      },
    ],
    weeklyMilestones: [
      `Week 1: log 5 days of meals and hit ${targetProteinG}g protein on at least 4 days.`,
      `Week 2: nail your water goal and keep kopi/teh kosong as the default drink (projected weight ~${milestoneWeight(2)}).`,
      `Week 3: repeat your best SG meal swaps consistently; projected weight ~${milestoneWeight(3)}.`,
      `Week 4: review your weekly average and energy — projected weight ~${milestoneWeight(4)}, aiming for ${formatPlanKg(targetWeightKg)}.`,
    ],
    mascotGreeting: `Eh, Kaki here! Your ${goalLabel} mission is set — ${targetCalories} kcal and ${targetProteinG}g protein a day, one kopi o kosong at a time. Let's make Singapore hawker food work for you!`,
    generatedBy,
  };
}

function extractJsonObjectFromText(text: string): Record<string, unknown> | null {
  const cleaned = text
    .replace(/```(?:json|JSON)?\s*/g, '')
    .replace(/```/g, '')
    .trim();
  const tryParse = (value: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(value);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(cleaned);
  if (direct) return direct;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return tryParse(cleaned.slice(start, end + 1));
  }
  return null;
}

function extractOpenAiCompletionText(payload: unknown): string {
  if (!isRecord(payload)) return '';
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : {};
  const message = isRecord(first.message) ? first.message : {};
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (isRecord(part) && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

function normalizeOnboardingPlan(
  raw: unknown,
  fallback: OnboardingPlan,
  generatedBy: string,
): OnboardingPlan {
  if (!isRecord(raw)) return { ...fallback, generatedBy };
  const readString = (value: unknown, fallbackValue: string): string =>
    typeof value === 'string' && value.trim() ? value.trim() : fallbackValue;
  const readStrings = (value: unknown, fallbackValue: string[], minimum: number): string[] => {
    if (!Array.isArray(value)) return fallbackValue;
    const cleaned = value
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
    return cleaned.length >= minimum ? cleaned : fallbackValue;
  };
  const swaps = Array.isArray(raw.sgMealSwaps)
    ? raw.sgMealSwaps
        .filter(isRecord)
        .map((entry) => ({
          insteadOf:
            typeof entry.insteadOf === 'string' && entry.insteadOf.trim()
              ? entry.insteadOf.trim()
              : '',
          tryThis:
            typeof entry.tryThis === 'string' && entry.tryThis.trim() ? entry.tryThis.trim() : '',
          savedKcal: Math.max(0, Math.round(readNumeric(entry, 'savedKcal', 0))),
        }))
        .filter((entry) => entry.insteadOf && entry.tryThis)
    : [];
  if (typeof raw.headline !== 'string' || !raw.headline.trim()) {
    return { ...fallback, generatedBy };
  }
  return {
    headline: readString(raw.headline, fallback.headline),
    summary: readString(raw.summary, fallback.summary),
    whyThisTarget: readString(raw.whyThisTarget, fallback.whyThisTarget),
    dailyStrategy: readStrings(raw.dailyStrategy, fallback.dailyStrategy, 2),
    sgMealSwaps: swaps.length >= 2 ? swaps : fallback.sgMealSwaps,
    weeklyMilestones: readStrings(raw.weeklyMilestones, fallback.weeklyMilestones, 2),
    mascotGreeting: readString(raw.mascotGreeting, fallback.mascotGreeting),
    generatedBy,
  };
}

/* -------------------------------------------------------------------------- */
/* MCP tools (shared food diary + persistent Coach memory)                   */
/* -------------------------------------------------------------------------- */

function mealsToCsv(
  meals: Array<{
    dateKey: string;
    mealType: string;
    title: string;
    totalCalories: number;
    totalProteinG: number;
    totalCarbsG: number;
    totalFatG: number;
    uncertaintyPct: number;
  }>,
): string {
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
  {
    name: 'save_memory',
    description:
      'Save a persistent Coach memory fact about the user (preference, allergy, schedule, goal, note). Shared with the in-app Coach.',
    inputSchema: {
      type: 'object',
      properties: {
        memory_id: { type: 'string', description: 'Optional stable memory id' },
        category: {
          type: 'string',
          enum: ['preference', 'allergy', 'schedule', 'goal', 'note'],
        },
        content: { type: 'string', description: 'Fact content e.g. "Allergic to peanuts"' },
      },
      required: ['content'],
    },
  },
  {
    name: 'list_memories',
    description: 'List all persistent Coach memory facts saved for the user.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'forget_memory',
    description: 'Delete a persistent Coach memory fact by id or matching content.',
    inputSchema: {
      type: 'object',
      properties: {
        memory_id: { type: 'string' },
        query: { type: 'string', description: 'Substring to match against saved memory content' },
      },
    },
  },
];

// CORS preflight
for (const path of [
  '/health',
  '/mcp',
  '/ai/analyze',
  '/ai/chat',
  '/ai/onboarding-plan',
  '/auth/device-session',
  '/auth/usage',
  '/api/foods',
  '/api/summary',
  '/api/meals',
  '/api/habits/log',
  '/api/export',
  '/api/tokens',
]) {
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
    const stats = await ctx.runQuery(internal.foods.getStats, {});
    return jsonResponse({
      ok: true,
      service: 'caloriekaki-convex',
      version: '3.0.0',
      foods: stats,
    });
  }),
});

http.route({
  path: '/api/tokens',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const body = (await request.json().catch(() => ({}))) as { label?: unknown };
    // Always mint for the authenticated user — never trust a client-supplied userKey.
    const userKey = auth.userKey;
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim()
        : 'Personal AI Agent';
    const rawToken = `ck_live_${randomHex(20)}`;
    const tokenHash = await sha256Hex(rawToken);
    await ctx.runMutation(internal.core.registerApiToken, { userKey, label, tokenHash });
    return jsonResponse({ token: rawToken, userKey, label }, 201);
  }),
});

http.route({
  path: '/billing/apple',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const body = (await request.json().catch(() => null)) as { transactions?: unknown } | null;
    const transactions = Array.isArray(body?.transactions)
      ? body.transactions.filter((item): item is string => typeof item === 'string' && item.length < 20_000).slice(0, 10)
      : [];
    if (transactions.length === 0) return jsonResponse({ error: 'transactions is required' }, 400);
    return jsonResponse(await ctx.runAction(internal.purchases.claim, { userKey: auth.userKey, transactions }));
  }),
});

http.route({
  path: '/auth/tester-code',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof body?.code === 'string' ? normalizeTesterCode(body.code.slice(0, 80)) : '';
    if (!code) return jsonResponse({ error: 'code is required' }, 400);
    const result = await ctx.runMutation(internal.testers.redeem, { userKey: auth.userKey, codeHash: await sha256Hex(code) });
    return jsonResponse(result, result.ok ? 200 : 400);
  }),
});

/** Set this address in App Store Connect, under App Store Server Notifications (version 2). */
http.route({
  path: '/billing/apple-notifications',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => null)) as { signedPayload?: unknown } | null;
    if (typeof body?.signedPayload !== 'string' || body.signedPayload.length > 60_000) return jsonResponse({ error: 'Invalid' }, 400);
    const ok = await ctx.runAction(internal.purchases.notify, { signedPayload: body.signedPayload });
    return jsonResponse({ ok }, ok ? 200 : 400);
  }),
});

http.route({
  path: '/api/account',
  method: 'DELETE',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    for (let round = 0; round < 50; round += 1) {
      const { done } = await ctx.runMutation(internal.core.deleteUserData, { userKey: auth.userKey });
      if (done) return jsonResponse({ ok: true });
    }
    return jsonResponse({ error: 'Not finished. Please try again.' }, 503);
  }),
});

/* ----------------------------- v3.0 Auth routes ---------------------------- */

http.route({
  path: '/auth/device-session',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = (await request.json().catch(() => null)) as { deviceId?: unknown } | null;
    const deviceId =
      body && typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    if (!deviceId) {
      return jsonResponse({ error: 'deviceId is required' }, 400);
    }
    const resolvedIp = resolveClientIp(request);
    const ip = resolvedIp === 'unknown' ? '' : resolvedIp;
    const deviceFingerprint = await sha256Hex(deviceId);
    const userKey = `dev_${deviceFingerprint.slice(0, 24)}`;
    const rawToken = `ck_live_${randomHex(24)}`;
    const tokenHash = await sha256Hex(rawToken);
    const result = await ctx.runMutation(internal.core.createDeviceSession, {
      userKey,
      deviceFingerprint,
      tokenHash,
      ip,
    });
    if (!result.allowed) {
      return jsonResponse(
        {
          error: 'Too many device sessions — try again later',
          reason: result.reason,
          ...(result.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: result.retryAfterSeconds }
            : {}),
        },
        429,
      );
    }
    return jsonResponse(
      {
        token: rawToken,
        userKey: result.userKey,
        tier: result.tier,
        trialExpiresAt: result.trialExpiresAt,
        spendCapUsd: result.spendCapUsd,
        spendUsedUsd: result.spendUsedUsd,
      },
      200,
    );
  }),
});

http.route({
  path: '/auth/usage',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);
    const usage = await ctx.runQuery(internal.core.getUsage, { userKey: auth.userKey });
    return jsonResponse(usage);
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
    const results = await ctx.runQuery(internal.foods.searchFoods, {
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
    const summary = await ctx.runQuery(internal.core.getDailySummary, { userKey: auth.userKey, dateKey });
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
    const saved = await ctx.runMutation(internal.core.logMeal, {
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
    const res = await ctx.runMutation(internal.core.logHabit, {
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
    const bundle = await ctx.runQuery(internal.core.exportUserData, { userKey: auth.userKey });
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
          serverInfo: { name: 'caloriekaki-mcp', version: '3.0.0' },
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
            payload = await ctx.runQuery(internal.foods.searchFoods, {
              query: String(args.query ?? ''),
              chainName: args.chain ? String(args.chain) : undefined,
              limit: typeof args.limit === 'number' ? args.limit : 8,
            });
            break;
          case 'log_meal':
            payload = await ctx.runMutation(internal.core.logMeal, {
              userKey: auth.userKey,
              title: String(args.title ?? 'Meal'),
              mealType: String(args.meal_type ?? 'lunch'),
              dateKey: args.date_key ? String(args.date_key) : undefined,
              notes: args.notes ? String(args.notes) : undefined,
              items: Array.isArray(args.items) ? args.items : [],
            });
            break;
          case 'get_daily_summary':
            payload = await ctx.runQuery(internal.core.getDailySummary, {
              userKey: auth.userKey,
              dateKey: args.date_key ? String(args.date_key) : undefined,
            });
            break;
          case 'log_habit':
            payload = await ctx.runMutation(internal.core.logHabit, {
              userKey: auth.userKey,
              habitNameOrId: String(args.habit ?? 'water'),
              delta: typeof args.delta === 'number' ? args.delta : 1,
              dateKey: args.date_key ? String(args.date_key) : undefined,
            });
            break;
          case 'get_goals':
            payload = await ctx.runQuery(internal.core.getGoals, { userKey: auth.userKey });
            break;
          case 'export_data': {
            const bundle = await ctx.runQuery(internal.core.exportUserData, { userKey: auth.userKey });
            payload = args.format === 'csv' ? mealsToCsv(bundle.meals) : bundle;
            break;
          }
          case 'save_memory': {
            const content = String(args.content ?? args.fact ?? '').trim();
            if (!content) throw new Error('save_memory requires content');
            const rawCategory = String(args.category ?? 'note').toLowerCase();
            const category = ['preference', 'allergy', 'schedule', 'goal', 'note'].includes(rawCategory)
              ? rawCategory
              : 'note';
            const memoryId = String(args.memory_id ?? args.memoryId ?? `mem_${randomHex(6)}`).trim();
            payload = await ctx.runMutation(internal.core.saveCoachMemory, {
              userKey: auth.userKey,
              memoryId: memoryId || `mem_${randomHex(6)}`,
              category,
              content,
            });
            break;
          }
          case 'list_memories':
            payload = await ctx.runQuery(internal.core.listCoachMemories, { userKey: auth.userKey });
            break;
          case 'forget_memory': {
            const memoryId = args.memory_id ?? args.memoryId;
            const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
            if (memoryId) {
              payload = await ctx.runMutation(internal.core.deleteCoachMemory, {
                userKey: auth.userKey,
                memoryId: String(memoryId),
              });
            } else if (query) {
              const memories = await ctx.runQuery(internal.core.listCoachMemories, {
                userKey: auth.userKey,
              });
              let deleted = 0;
              for (const memory of memories) {
                if (String(memory.content).toLowerCase().includes(query)) {
                  await ctx.runMutation(internal.core.deleteCoachMemory, {
                    userKey: auth.userKey,
                    memoryId: memory.id,
                  });
                  deleted += 1;
                }
              }
              payload = { ok: true, deleted };
            } else {
              throw new Error('forget_memory requires memory_id or query');
            }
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

/* ------------------------- v3.0 AI onboarding plan ------------------------- */

http.route({
  path: '/ai/onboarding-plan',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const biometrics =
      body && isRecord(body.biometrics)
        ? body.biometrics
        : isRecord(body)
          ? body
          : {};
    let biometricsJson = '';
    try {
      biometricsJson = JSON.stringify(biometrics);
    } catch {
      return jsonResponse({ error: 'Invalid biometrics payload' }, 400);
    }
    if (biometricsJson.length > 4096) {
      return jsonResponse({ error: 'biometrics payload too large' }, 413);
    }
    const fallback = buildFallbackOnboardingPlan(biometrics);

    const budget = await ctx.runMutation(internal.core.consumeBudgetAndRateLimit, {
      userKey: auth.userKey,
      endpoint: 'onboarding_plan',
      estimatedUsd: 0.02,
    });
    if (!budget.allowed) {
      return jsonResponse(
        {
          error: 'AI onboarding plan limit reached',
          reason: budget.reason,
          tier: budget.tier,
          status: 429,
          onboardingPlansUsed: budget.onboardingPlansUsed,
          spendCapUsd: budget.spendCapUsd,
          spendUsedUsd: budget.spendUsedUsd,
          remainingUsd: budget.remainingUsd,
        },
        429,
      );
    }

    try {
      const now = new Date();
      const sgt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const clockLabel = `${sgt.toISOString().slice(0, 10)} ${sgt
        .toISOString()
        .slice(11, 16)} SGT`;
      const upstream = await callUpstreamLlm({
        hasHealthNotes: true,
        jsonMode: true,
        messages: [
          { role: 'system', content: ONBOARDING_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Create the personalised Otterly Fit plan for this user biometrics JSON:\n${biometricsJson}\nCurrent Singapore clock: ${clockLabel}. Return ONLY the JSON object.`,
          },
        ],
        stream: false,
        hasVision: false,
        maxTokens: 2500,
        temperature: 0.4,
      });
      const upstreamJson = await readUpstreamJsonBody(upstream);
      const modelText = extractOpenAiCompletionText(upstreamJson);
      const parsed = extractJsonObjectFromText(modelText);
      const generatedBy = `${upstream.provider}:${upstream.model}`;
      if (!parsed) {
        return jsonResponse(fallback);
      }
      const plan = normalizeOnboardingPlan(parsed, fallback, generatedBy);
      return jsonResponse(plan);
    } catch (error) {
      if (error instanceof UpstreamConfigError) {
        return jsonResponse(fallback);
      }
      // Upstream failed/rate-limited: fall back cleanly without leaking details.
      return jsonResponse(fallback);
    }
  }),
});

/* ------------------------------- v3.0 AI chat ------------------------------ */

http.route({
  path: '/ai/chat',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!isRecord(body) || !Array.isArray(body.messages)) {
      return jsonResponse({ error: 'messages array is required' }, 400);
    }
    const messages = body.messages.filter(isRecord);
    if (messages.length === 0) {
      return jsonResponse({ error: 'messages array is required' }, 400);
    }
    if (messages.length > 30) {
      return jsonResponse({ error: 'Too many messages (max 30)' }, 400);
    }
    const mediaCheck = validateMediaPayload(messages);
    if (!mediaCheck.ok) {
      return jsonResponse({ error: mediaCheck.error }, mediaCheck.status);
    }
    if (textTooLong(messages)) return jsonResponse({ error: 'Message too long' }, 413);

    // Clear-cut cases get a ready answer: no AI, no cost.
    const asked = messages.filter((message) => message.role === 'user').pop();
    const guarded = asked ? screenMessage(textOf(asked.content)) : null;
    if (guarded) {
      return jsonResponse(
        { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: guarded.reply } }] },
        200,
        { 'x-caloriekaki-provider': 'guard', 'x-caloriekaki-model': guarded.kind },
      );
    }

    // A photo sent to Coach is a photo scan. The follow-up rounds of the same answer are chat.
    const newPhoto = messages[messages.length - 1].role === 'user' && messagesHaveVision(messages);
    const giveBack = async () => {
      if (newPhoto) await ctx.runMutation(internal.core.refundPhoto, { userKey: auth.userKey });
    };
    const budget = await ctx.runMutation(internal.core.consumeBudgetAndRateLimit, {
      userKey: auth.userKey,
      endpoint: newPhoto ? 'photo' : 'chat',
      estimatedUsd: 0.015,
    });
    if (!budget.allowed) {
      return jsonResponse(
        {
          error: 'AI chat quota exceeded',
          reason: newPhoto && budget.reason === 'daily_limit' ? 'daily_photo_limit' : budget.reason,
          tier: budget.tier,
          status: budget.status,
          spendCapUsd: budget.spendCapUsd,
          spendUsedUsd: budget.spendUsedUsd,
          remainingUsd: budget.remainingUsd,
          trialExpiresAt: budget.trialExpiresAt,
        },
        budget.status,
      );
    }

    // Inject shared persistent Coach memories (saved via app OR MCP) if any,
    // unless the client's system prompt already carries them.
    let outgoingMessages = messages;
    try {
      const firstMessage = messages[0];
      const existingSystemPrompt =
        firstMessage &&
        firstMessage.role === 'system' &&
        typeof firstMessage.content === 'string'
          ? firstMessage.content
          : '';
      const clientAlreadyInjectedMemory = /user memory|persistent memory/i.test(
        existingSystemPrompt,
      );
      if (!clientAlreadyInjectedMemory) {
        const memories = await ctx.runQuery(internal.core.listCoachMemories, {
          userKey: auth.userKey,
        });
        if (memories.length > 0) {
          const memoryBlock = [
            'Saved user facts from shared Otterly Fit memory (honour allergies strictly):',
            ...memories.slice(-40).map((memory) => `- [${memory.category}] ${memory.content}`),
          ].join('\n');
          if (existingSystemPrompt) {
            outgoingMessages = [
              { ...firstMessage, content: `${existingSystemPrompt}\n\n${memoryBlock}` },
              ...messages.slice(1),
            ];
          } else {
            outgoingMessages = [{ role: 'system', content: memoryBlock }, ...messages];
          }
        }
      }
    } catch {
      // Memory injection is best-effort.
    }

    outgoingMessages = withPolicy(outgoingMessages, KAKI_POLICY);
    const tools = allowedTools(body.tools);
    const toolChoice = body.tool_choice ?? body.toolChoice;
    const stream = body.stream === true;
    const hasVision = messagesHaveVision(outgoingMessages);
    const maxTokens = Math.min(MAX_CHAT_TOKENS, clampRequestMaxTokens(body));
    const temperature = typeof body.temperature === 'number' ? body.temperature : undefined;

    try {
      const upstream = await callUpstreamLlm({
        messages: outgoingMessages,
        hasHealthNotes: hasSavedNotes(outgoingMessages),
        tools,
        tool_choice: tools ? toolChoice : undefined,
        stream,
        hasVision,
        maxTokens,
        temperature,
      });
      if (stream) return streamResponseFromUpstream(upstream);
      const payload = await readUpstreamJsonBody(upstream);
      if (payload === null) {
        await giveBack();
        return jsonResponse({ error: 'Upstream returned an invalid response' }, 503);
      }
      return jsonResponse(payload, 200, {
        'x-caloriekaki-provider': upstream.provider,
        'x-caloriekaki-model': upstream.model,
      });
    } catch (error) {
      await giveBack();
      if (error instanceof UpstreamConfigError) {
        return jsonResponse({ error: 'No upstream AI provider configured' }, 503);
      }
      return jsonResponse({ error: 'AI is temporarily unavailable. Please try again later.' }, 503);
    }
  }),
});

// Streaming SSE AI proxy (scan / meal analysis)
http.route({
  path: '/ai/analyze',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateBearer(ctx, request);
    if (!auth) return jsonResponse({ error: 'Unauthorized' }, 401);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!isRecord(body)) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    let messages = Array.isArray(body.messages) ? body.messages.filter(isRecord) : [];
    if (messages.length === 0 && typeof body.prompt === 'string' && body.prompt.trim()) {
      messages = [{ role: 'user', content: body.prompt.trim() }];
    }
    if (messages.length === 0) {
      return jsonResponse({ error: 'messages array is required' }, 400);
    }
    if (messages.length > 30) {
      return jsonResponse({ error: 'Too many messages (max 30)' }, 400);
    }
    const mediaCheck = validateMediaPayload(messages);
    if (!mediaCheck.ok) {
      return jsonResponse({ error: mediaCheck.error }, mediaCheck.status);
    }
    if (textTooLong(messages)) return jsonResponse({ error: 'Description too long' }, 413);
    messages = withPolicy(messages, SCAN_POLICY);

    const hasVision =
      body.hasVision === true ||
      Boolean(body.image || body.imageBase64 || body.imageUrl) ||
      Array.isArray(body.imagesBase64) ||
      Array.isArray(body.images) ||
      messagesHaveVision(messages);
    const scanId =
      hasVision && typeof body.scan_id === 'string' && /^[\w-]{8,64}$/.test(body.scan_id) ? body.scan_id : undefined;

    const budget = await ctx.runMutation(internal.core.consumeBudgetAndRateLimit, {
      userKey: auth.userKey,
      endpoint: hasVision ? 'photo' : 'scan',
      estimatedUsd: 0.02,
      ...(scanId ? { scanId } : {}),
    });
    const giveBack = async () => {
      if (hasVision) await ctx.runMutation(internal.core.refundPhoto, { userKey: auth.userKey, ...(scanId ? { scanId } : {}) });
    };
    if (!budget.allowed) {
      return jsonResponse(
        {
          error: `Quota exceeded: ${budget.reason}`,
          reason: budget.reason,
          tier: budget.tier,
          status: budget.status,
          spendCapUsd: budget.spendCapUsd,
          spendUsedUsd: budget.spendUsedUsd,
          remainingUsd: budget.remainingUsd,
          trialExpiresAt: budget.trialExpiresAt,
        },
        budget.status,
      );
    }

    const tools = allowedTools(body.tools);
    const toolChoice = body.tool_choice ?? body.toolChoice;
    const stream = body.stream !== false;
    const maxTokens = clampRequestMaxTokens(body);
    const temperature = typeof body.temperature === 'number' ? body.temperature : undefined;

    try {
      // Client-supplied model names are ignored; the server picks allowlisted models.
      const upstream = await callUpstreamLlm({
        messages,
        tools,
        tool_choice: tools ? toolChoice : undefined,
        stream,
        hasVision,
        maxTokens,
        temperature,
        jsonMode:
          isRecord(body.response_format) &&
          (body.response_format.type === 'json_object' || body.response_format.type === 'json_schema'),
        ...(hasVision &&
        isRecord(body.response_format) &&
        isRecord(body.response_format.json_schema) &&
        JSON.stringify(body.response_format.json_schema).length < 6000
          ? { jsonSchema: body.response_format.json_schema }
          : {}),
        ...(typeof body.visionRoute === 'string' ? { visionRoute: body.visionRoute } : {}),
      });
      if (stream) return streamResponseFromUpstream(upstream);
      const payload = await readUpstreamJsonBody(upstream);
      if (payload === null) {
        await giveBack();
        return jsonResponse({ error: 'Upstream returned an invalid response' }, 503);
      }
      return jsonResponse(payload, 200, {
        'x-caloriekaki-provider': upstream.provider,
        'x-caloriekaki-model': upstream.model,
      });
    } catch (error) {
      await giveBack();
      if (error instanceof UpstreamConfigError) {
        return jsonResponse({ error: 'No upstream AI provider configured' }, 503);
      }
      return jsonResponse({ error: 'AI is temporarily unavailable. Please try again later.' }, 503);
    }
  }),
});

export default http;
