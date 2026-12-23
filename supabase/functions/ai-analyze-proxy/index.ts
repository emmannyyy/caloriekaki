// @ts-nocheck
/**
 * Otterly Fit streaming AI proxy — Supabase Edge Function (Deno).
 *
 * Authenticates the caller with their Supabase Auth JWT, atomically consumes
 * an AI scan from `public.increment_ai_scan_quota` (3 lifetime trial scans for
 * `byok_free`, 10/day for `paid_pro`), then streams an OpenAI-compatible SSE
 * response from OpenRouter using the server-side `OPENROUTER_API_KEY`.
 *
 * Primary model:  deepseek/deepseek-v4.1-flash
 * Fallback model: google/gemini-2.5-flash (used automatically on failure)
 *
 * Vision images (data URLs / base64 / http URLs), tool definitions, tool
 * choices, prior messages, and sampling parameters are forwarded to OpenRouter
 * so the iOS client can stream meal analysis + tool-call deltas directly.
 */

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
  Deno.env.get('SUPABASE_SECRET_KEY') ??
  '';
const ANON_KEY =
  Deno.env.get('SUPABASE_ANON_KEY') ??
  Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ??
  SERVICE_KEY;

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const PRIMARY_MODEL =
  Deno.env.get('OPENROUTER_PRIMARY_MODEL') ?? 'deepseek/deepseek-v4.1-flash';
const FALLBACK_MODEL =
  Deno.env.get('OPENROUTER_FALLBACK_MODEL') ?? 'google/gemini-2.5-flash';

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Accept, apikey, X-Client-Info',
    'Access-Control-Expose-Headers':
      'X-CalorieKaki-Model, X-CalorieKaki-Fallback, Retry-After',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

function getSgtDateKey(date: Date = new Date()): string {
  return new Date(date.getTime() + SGT_OFFSET_MS).toISOString().slice(0, 10);
}

function serviceHeaders(): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    'Content-Type': 'application/json',
  };
}

/* ------------------------------- auth + quota ----------------------------- */

async function authenticate(req: Request): Promise<string | null> {
  if (!SUPABASE_URL) return null;
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const jwt = match[1].trim();
  if (!jwt || jwt.startsWith('ck_live_')) return null;

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: ANON_KEY,
        Authorization: `Bearer ${jwt}`,
      },
    });
    if (!response.ok) return null;
    const user = await response.json();
    return user && typeof user.id === 'string' ? user.id : null;
  } catch {
    return null;
  }
}

async function consumeScanQuota(userId: string): Promise<any> {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error('Supabase service credentials are not configured');
  }
  const dateKey = getSgtDateKey(new Date());
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/rpc/increment_ai_scan_quota`,
    {
      method: 'POST',
      headers: serviceHeaders(),
      body: JSON.stringify({
        p_user_id: userId,
        p_date_key: dateKey,
      }),
    },
  );
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `increment_ai_scan_quota failed (${response.status}): ${text.slice(0, 240)}`,
    );
  }
  const data = await response.json();
  // Defensive support if the SQL function is ever replaced by a boolean RPC.
  if (typeof data === 'boolean') {
    return { allowed: data, reason: data ? 'ok' : 'quota_exceeded' };
  }
  return data;
}

/* ------------------------------ request parsing --------------------------- */

function isDataUrl(value: string): boolean {
  return /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(value);
}

function sniffMime(base64: string, fallback: string): string {
  const compact = base64.slice(0, 32);
  if (compact.startsWith('iVBORw0KGgo')) return 'image/png';
  if (compact.startsWith('/9j/')) return 'image/jpeg';
  if (compact.startsWith('R0lGOD')) return 'image/gif';
  if (compact.startsWith('UklGR')) return 'image/webp';
  return fallback || 'image/jpeg';
}

function makeImagePart(
  input: unknown,
  fallbackMime = 'image/jpeg',
): { type: 'image_url'; image_url: { url: string } } | null {
  let url: string | null = null;

  if (typeof input === 'string') {
    const value = input.trim();
    if (!value) return null;
    if (isDataUrl(value) || /^https?:\/\//i.test(value)) {
      url = value;
    } else if (value.startsWith('data:')) {
      url = value;
    } else {
      const compact = value.replace(/\s+/g, '');
      url = `data:${sniffMime(compact, fallbackMime)};base64,${compact}`;
    }
  } else if (isObject(input)) {
    const direct =
      input.url ??
      input.data_url ??
      input.dataUrl ??
      input.image_url ??
      input.imageUrl ??
      (isObject(input.image_url) ? input.image_url.url : undefined);
    const mimeRaw =
      input.mime_type ??
      input.mimeType ??
      input.media_type ??
      input.mediaType ??
      input.content_type ??
      input.contentType ??
      fallbackMime;
    const mime = typeof mimeRaw === 'string' && mimeRaw ? mimeRaw : fallbackMime;

    if (typeof direct === 'string' && direct.trim()) {
      const value = direct.trim();
      if (value.startsWith('data:') || /^https?:\/\//i.test(value)) {
        url = value;
      } else {
        const compact = value.replace(/\s+/g, '');
        url = `data:${sniffMime(compact, mime)};base64,${compact}`;
      }
    } else {
      const b64Raw =
        input.base64 ??
        input.data ??
        input.image_base64 ??
        input.imageBase64 ??
        input.photo_base64 ??
        input.photoBase64 ??
        input.bytes_base64;
      if (typeof b64Raw === 'string' && b64Raw.trim()) {
        const value = b64Raw.trim();
        if (value.startsWith('data:')) {
          url = value;
        } else {
          const compact = value.replace(/\s+/g, '');
          url = `data:${mime};base64,${compact}`;
        }
      }
    }
  }

  if (!url) return null;
  return { type: 'image_url', image_url: { url } };
}

function collectImageParts(body: Record<string, any>): Array<{
  type: 'image_url';
  image_url: { url: string };
}> {
  const parts: Array<{ type: 'image_url'; image_url: { url: string } }> = [];
  const add = (value: unknown, mime?: string) => {
    const part = makeImagePart(value, mime);
    if (part) parts.push(part);
  };

  const mimeFallback =
    body.image_mime_type ??
    body.imageMimeType ??
    body.photo_mime_type ??
    body.photoMimeType ??
    body.mime_type ??
    body.mimeType;

  if (Array.isArray(body.images)) {
    for (const image of body.images) add(image, mimeFallback);
  } else if (body.images !== undefined && body.images !== null) {
    add(body.images, mimeFallback);
  }

  if (Array.isArray(body.image_urls)) {
    for (const image of body.image_urls) add(image, mimeFallback);
  }

  for (const key of [
    'image_data_url',
    'imageDataUrl',
    'photo_data_url',
    'photoDataUrl',
    'image_url',
    'imageUrl',
    'image',
    'photo',
  ]) {
    if (body[key] !== undefined && body[key] !== null) {
      add(body[key], mimeFallback);
    }
  }

  for (const key of [
    'image_base64',
    'imageBase64',
    'photo_base64',
    'photoBase64',
  ]) {
    if (body[key] !== undefined && body[key] !== null) {
      add(
        {
          base64: body[key],
          mime_type:
            mimeFallback ??
            body.image_media_type ??
            body.imageMediaType ??
            'image/jpeg',
        },
        mimeFallback,
      );
    }
  }

  // De-duplicate identical images.
  const seen = new Set<string>();
  return parts.filter((part) => {
    const url = part.image_url.url;
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

function buildMessages(
  body: Record<string, any>,
  imageParts: Array<{ type: 'image_url'; image_url: { url: string } }>,
): { messages: any[] } | { error: string } {
  const ALLOWED_MESSAGE_KEYS = [
    'role',
    'content',
    'name',
    'tool_calls',
    'tool_call_id',
    'refusal',
    'reasoning_content',
  ];

  let messages: any[] = [];

  if (Array.isArray(body.messages) && body.messages.length > 0) {
    messages = body.messages
      .filter((message: unknown) => isObject(message) && typeof message.role === 'string')
      .map((message: Record<string, any>) => {
        const clean: Record<string, any> = { role: message.role };
        for (const key of ALLOWED_MESSAGE_KEYS) {
          if (message[key] !== undefined) clean[key] = message[key];
        }
        return clean;
      });

    if (imageParts.length > 0) {
      let lastUserIndex = -1;
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index].role === 'user') {
          lastUserIndex = index;
          break;
        }
      }
      if (lastUserIndex === -1) {
        messages.push({ role: 'user', content: [...imageParts] });
      } else {
        const target = messages[lastUserIndex];
        if (Array.isArray(target.content)) {
          messages[lastUserIndex] = {
            ...target,
            content: [...target.content, ...imageParts],
          };
        } else if (typeof target.content === 'string' && target.content.length > 0) {
          messages[lastUserIndex] = {
            ...target,
            content: [{ type: 'text', text: target.content }, ...imageParts],
          };
        } else {
          messages[lastUserIndex] = { ...target, content: [...imageParts] };
        }
      }
    }
  } else {
    const promptRaw =
      body.prompt ?? body.text ?? body.message ?? body.query ?? body.input;
    const prompt = typeof promptRaw === 'string' ? promptRaw : '';
    const systemRaw =
      body.system ?? body.system_prompt ?? body.systemPrompt ?? body.instructions;
    const system = typeof systemRaw === 'string' ? systemRaw : '';

    if (!prompt.trim() && imageParts.length === 0) {
      return {
        error:
          'Provide messages, or a prompt/text (optionally with one or more images)',
      };
    }

    if (system.trim()) {
      messages.push({ role: 'system', content: system });
    }

    if (imageParts.length > 0) {
      const content: any[] = [];
      if (prompt.trim()) content.push({ type: 'text', text: prompt });
      content.push(...imageParts);
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: prompt });
    }
  }

  if (messages.length === 0) {
    return { error: 'messages must contain at least one valid message' };
  }
  return { messages };
}

function normalizeTools(raw: unknown): any[] {
  if (!Array.isArray(raw)) return [];
  const normalized: any[] = [];
  for (const tool of raw) {
    if (!isObject(tool)) continue;
    // Already in OpenAI / OpenRouter function-tool shape.
    if (
      tool.type === 'function' &&
      isObject(tool.function) &&
      typeof tool.function.name === 'string'
    ) {
      normalized.push(tool);
      continue;
    }
    // Neutral Otterly Fit ToolDefinition: { name, description, parameters }.
    if (typeof tool.name === 'string' && tool.name.trim()) {
      const parameters = isObject(tool.parameters)
        ? tool.parameters
        : isObject(tool.inputSchema)
          ? tool.inputSchema
          : { type: 'object', properties: {} };
      normalized.push({
        type: 'function',
        function: {
          name: tool.name,
          ...(typeof tool.description === 'string'
            ? { description: tool.description }
            : {}),
          parameters,
        },
      });
      continue;
    }
    // Unknown shape: forward untouched.
    normalized.push(tool);
  }
  return normalized;
}

function buildBasePayload(
  body: Record<string, any>,
  messages: any[],
): { payload: Record<string, any>; wantStream: boolean } {
  const wantStream = body.stream !== false;
  const payload: Record<string, any> = {
    messages,
    stream: wantStream,
  };

  for (const key of [
    'temperature',
    'top_p',
    'max_tokens',
    'max_completion_tokens',
    'presence_penalty',
    'frequency_penalty',
    'response_format',
    'seed',
    'stop',
    'parallel_tool_calls',
    'reasoning_effort',
  ]) {
    if (body[key] !== undefined && body[key] !== null) {
      payload[key] = body[key];
    }
  }

  const rawTools = Array.isArray(body.tools)
    ? body.tools
    : Array.isArray(body.tool_definitions)
      ? body.tool_definitions
      : Array.isArray(body.functions)
        ? body.functions
        : [];
  const tools = normalizeTools(rawTools);
  if (tools.length > 0) {
    payload.tools = tools;
    if (body.tool_choice !== undefined && body.tool_choice !== null) {
      payload.tool_choice = body.tool_choice;
    }
  }

  if (wantStream && isObject(body.stream_options)) {
    payload.stream_options = body.stream_options;
  }

  return { payload, wantStream };
}

/* ---------------------------- OpenRouter proxying ------------------------- */

function redact(text: string, secret: string): string {
  let safe = String(text ?? '');
  if (secret) safe = safe.split(secret).join('[redacted]');
  return safe.slice(0, 400);
}

async function callOpenRouter(
  apiKey: string,
  payload: Record<string, any>,
): Promise<Response> {
  const wantStream = payload.stream !== false;
  return await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: wantStream ? 'text/event-stream' : 'application/json',
      'HTTP-Referer':
        Deno.env.get('OPENROUTER_SITE_URL') ?? 'https://otterlyfit.emmanbuilds.com',
      'X-Title': 'Otterly Fit',
    },
    body: JSON.stringify(payload),
  });
}

async function proxyWithFallback(
  apiKey: string,
  basePayload: Record<string, any>,
  wantStream: boolean,
): Promise<{
  upstream: Response | null;
  model: string | null;
  fallbackUsed: boolean;
  attempts: Array<Record<string, any>>;
}> {
  const models = [PRIMARY_MODEL];
  if (FALLBACK_MODEL && FALLBACK_MODEL !== PRIMARY_MODEL) {
    models.push(FALLBACK_MODEL);
  }
  const attempts: Array<Record<string, any>> = [];

  for (let index = 0; index < models.length; index += 1) {
    const model = models[index];
    const startedAt = Date.now();
    try {
      const upstream = await callOpenRouter(apiKey, {
        ...basePayload,
        model,
      });
      const contentType = (
        upstream.headers.get('content-type') ?? ''
      ).toLowerCase();

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        attempts.push({
          model,
          status: upstream.status,
          ms: Date.now() - startedAt,
          error: redact(text, apiKey),
        });
        continue;
      }

      if (wantStream && !contentType.includes('text/event-stream')) {
        const text = await upstream.text().catch(() => '');
        attempts.push({
          model,
          status: upstream.status,
          ms: Date.now() - startedAt,
          error: `expected text/event-stream, got ${contentType || 'unknown'}: ${redact(text, apiKey)}`,
        });
        continue;
      }

      if (!upstream.body) {
        attempts.push({
          model,
          status: upstream.status,
          ms: Date.now() - startedAt,
          error: 'upstream returned an empty body',
        });
        continue;
      }

      return {
        upstream,
        model,
        fallbackUsed: index > 0,
        attempts,
      };
    } catch (error) {
      attempts.push({
        model,
        status: 0,
        ms: Date.now() - startedAt,
        error: redact(
          error instanceof Error ? error.message : String(error),
          apiKey,
        ),
      });
    }
  }

  return { upstream: null, model: null, fallbackUsed: false, attempts };
}

/* --------------------------------- server --------------------------------- */

Deno.serve(async (req: Request): Promise<Response> => {
  try {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (req.method !== 'POST') {
      return jsonResponse(
        {
          error: 'method_not_allowed',
          message: 'Use POST with a JSON body to stream an AI analysis',
        },
        405,
        { Allow: 'POST, OPTIONS' },
      );
    }

    const userId = await authenticate(req);
    if (!userId) {
      return jsonResponse(
        {
          error: 'unauthorized',
          message: 'A valid Supabase Auth Bearer JWT is required',
        },
        401,
        { 'WWW-Authenticate': 'Bearer realm="caloriekaki"' },
      );
    }

    const apiKey = Deno.env.get('OPENROUTER_API_KEY');
    if (!apiKey) {
      return jsonResponse(
        {
          error: 'server_misconfigured',
          message: 'OPENROUTER_API_KEY is not configured on the server',
        },
        500,
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return jsonResponse(
        { error: 'invalid_json', message: 'Request body must be valid JSON' },
        400,
      );
    }
    if (!isObject(body)) {
      return jsonResponse(
        {
          error: 'invalid_body',
          message: 'Request body must be a JSON object',
        },
        400,
      );
    }

    const imageParts = collectImageParts(body);
    const built = buildMessages(body, imageParts);
    if ('error' in built) {
      return jsonResponse(
        { error: 'invalid_request', message: built.error },
        400,
      );
    }

    const { payload: basePayload, wantStream } = buildBasePayload(
      body,
      built.messages,
    );

    // Consume quota only after the request body has been validated.
    let quota: any;
    try {
      quota = await consumeScanQuota(userId);
    } catch (error) {
      console.error(
        'ai-analyze-proxy quota check failed:',
        error instanceof Error ? error.message : error,
      );
      return jsonResponse(
        {
          error: 'quota_check_failed',
          message: 'Could not verify AI scan quota. Please try again.',
        },
        500,
      );
    }

    if (!quota || quota.allowed === false) {
      const reason = quota?.reason ?? 'quota_exceeded';
      const message =
        reason === 'trial_exhausted'
          ? 'Your 3 free trial AI scans are used up. Add your own API key in Settings or upgrade to Pro.'
          : reason === 'daily_limit_reached'
            ? 'Daily AI scan limit reached (10 scans per day on Pro). Try again tomorrow.'
            : 'AI scan quota exceeded.';
      const headers: Record<string, string> = {};
      if (reason === 'daily_limit_reached') headers['Retry-After'] = '3600';
      return jsonResponse(
        { error: 'quota_exceeded', message, reason, quota },
        429,
        headers,
      );
    }

    const proxied = await proxyWithFallback(apiKey, basePayload, wantStream);
    if (!proxied.upstream || !proxied.model) {
      console.error(
        'ai-analyze-proxy upstream failed for all models:',
        JSON.stringify(proxied.attempts),
      );
      return jsonResponse(
        {
          error: 'upstream_failed',
          message: 'AI provider is temporarily unavailable. Please try again.',
          attempts: proxied.attempts,
        },
        502,
      );
    }

    const commonHeaders: Record<string, string> = {
      'X-CalorieKaki-Model': proxied.model,
      'X-CalorieKaki-Fallback': proxied.fallbackUsed ? '1' : '0',
      ...corsHeaders(),
    };

    if (wantStream) {
      return new Response(proxied.upstream.body, {
        status: 200,
        headers: {
          ...commonHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    return new Response(proxied.upstream.body, {
      status: 200,
      headers: {
        ...commonHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error(
      'ai-analyze-proxy unexpected error:',
      error instanceof Error ? error.message : error,
    );
    return jsonResponse(
      {
        error: 'internal_error',
        message: 'Unexpected proxy error',
      },
      500,
    );
  }
});
