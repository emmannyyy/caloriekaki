/**
 * Small adapter between our internal OpenAI-shaped chat requests/responses and
 * Anthropic's Messages API (`anthropic-version: 2026-10-21`).
 */

export const ANTHROPIC_API_VERSION = '2026-10-21';
export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_MODELS_URL = 'https://api.anthropic.com/v1/models?limit=1';

const MIN_MAX_TOKENS = 2048;
const ALLOWED_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/** Where a turn that called tools keeps Claude's original blocks. Only ever sent back to Anthropic. */
export const NATIVE_BLOCKS = 'anthropic_blocks';

type Block = Record<string, unknown>;
type Msg = Record<string, unknown>;

export function anthropicHeaders(key: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'x-api-key': key.trim(),
    'anthropic-version': ANTHROPIC_API_VERSION,
    'User-Agent': 'OtterlyFit/1.0',
  };
}

function isObj(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (isObj(raw)) return raw;
  if (typeof raw !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isObj(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function dataUrlToImageBlock(url: string): Block | null {
  const marker = ';base64,';
  if (!url.startsWith('data:')) return null;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const rawMime = url.slice('data:'.length, idx).trim().toLowerCase();
  const data = url.slice(idx + marker.length).trim();
  if (!data) return null;
  const normalized = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const mediaType = ALLOWED_MEDIA_TYPES.has(normalized) ? normalized : 'image/jpeg';
  return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
}

function toContentBlocks(content: unknown): Block[] {
  if (typeof content === 'string') {
    return content.trim() ? [{ type: 'text', text: content }] : [];
  }
  if (!Array.isArray(content)) return [];
  const blocks: Block[] = [];
  for (const part of content) {
    if (typeof part === 'string') {
      if (part.trim()) blocks.push({ type: 'text', text: part });
      continue;
    }
    if (!isObj(part)) continue;
    if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      blocks.push({ type: 'text', text: part.text });
    } else if (part.type === 'image_url' && isObj(part.image_url) && typeof part.image_url.url === 'string') {
      const imageBlock = dataUrlToImageBlock(part.image_url.url);
      if (imageBlock) blocks.push(imageBlock);
    }
  }
  return blocks;
}

/** Claude can hold itself to a schema; plain JSON mode has no equivalent, so that is asked for in words. */
function schemaFormat(responseFormat: unknown): Block | undefined {
  if (!isObj(responseFormat) || responseFormat.type !== 'json_schema' || !isObj(responseFormat.json_schema)) return undefined;
  const { schema } = responseFormat.json_schema;
  return isObj(schema) ? { type: 'json_schema', schema } : undefined;
}

function formatInstruction(responseFormat: unknown): string {
  if (!isObj(responseFormat)) return '';
  if (responseFormat.type === 'json_object') {
    return 'Reply with valid JSON only. No markdown fences or extra text.';
  }
  return '';
}

function pushMessage(out: Msg[], role: 'user' | 'assistant', blocks: Block[]): void {
  if (blocks.length === 0) return;
  const last = out[out.length - 1];
  // Anthropic requires consecutive tool_result blocks (and adjacent same-role turns) in one message.
  if (last && last.role === role && Array.isArray(last.content)) {
    (last.content as Block[]).push(...blocks);
    return;
  }
  out.push({ role, content: blocks });
}

function convertTools(rawTools: unknown): Block[] {
  if (!Array.isArray(rawTools)) return [];
  const tools: Block[] = [];
  for (const tool of rawTools) {
    if (!isObj(tool) || tool.type !== 'function' || !isObj(tool.function)) continue;
    const fn = tool.function;
    if (typeof fn.name !== 'string' || !fn.name) continue;
    tools.push({
      name: fn.name,
      ...(typeof fn.description === 'string' ? { description: fn.description } : {}),
      input_schema: isObj(fn.parameters) ? fn.parameters : { type: 'object', properties: {} },
    });
  }
  return tools;
}

function convertToolChoice(rawChoice: unknown): Block | undefined {
  if (rawChoice === 'auto') return { type: 'auto' };
  if (rawChoice === 'none') return { type: 'none' };
  if (rawChoice === 'required') return { type: 'any' };
  if (isObj(rawChoice) && rawChoice.type === 'function' && isObj(rawChoice.function) && typeof rawChoice.function.name === 'string') {
    return { type: 'tool', name: rawChoice.function.name };
  }
  return undefined;
}

export function toAnthropicRequest(body: Record<string, unknown>, model: string): Record<string, unknown> {
  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const systemParts: string[] = [];
  const messages: Msg[] = [];

  for (const raw of rawMessages) {
    if (!isObj(raw)) continue;
    const role = raw.role;
    if (role === 'system') {
      const text = typeof raw.content === 'string' ? raw.content.trim() : '';
      if (text) systemParts.push(text);
      continue;
    }
    if (role === 'user') {
      pushMessage(messages, 'user', toContentBlocks(raw.content));
      continue;
    }
    if (role === 'assistant') {
      // Claude's own turn goes back exactly as it came: it needs its thinking blocks beside the tool results.
      if (Array.isArray(raw[NATIVE_BLOCKS])) {
        pushMessage(messages, 'assistant', [...(raw[NATIVE_BLOCKS] as Block[])]);
        continue;
      }
      const blocks = toContentBlocks(raw.content);
      const toolCalls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
      for (const call of toolCalls) {
        if (!isObj(call) || !isObj(call.function) || typeof call.function.name !== 'string') continue;
        blocks.push({
          type: 'tool_use',
          id: typeof call.id === 'string' && call.id ? call.id : `toolu_${blocks.length}`,
          name: call.function.name,
          input: parseJsonObject(call.function.arguments),
        });
      }
      pushMessage(messages, 'assistant', blocks);
      continue;
    }
    if (role === 'tool') {
      const toolUseId = typeof raw.tool_call_id === 'string' ? raw.tool_call_id : '';
      if (!toolUseId) continue;
      const content = typeof raw.content === 'string' ? raw.content : JSON.stringify(raw.content ?? '');
      pushMessage(messages, 'user', [{ type: 'tool_result', tool_use_id: toolUseId, content }]);
    }
  }

  const format = schemaFormat(body.response_format);
  const fmtHint = formatInstruction(body.response_format);
  if (fmtHint) systemParts.push(fmtHint);

  const requestedMax = typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens) ? Math.floor(body.max_tokens) : MIN_MAX_TOKENS;
  const maxTokens = Math.max(requestedMax, MIN_MAX_TOKENS);
  const tools = convertTools(body.tools);
  const toolChoice = tools.length > 0 ? convertToolChoice(body.tool_choice) : undefined;

  // API version 2026-10-21 rejects temperature/top_p/top_k; use effort to keep thinking fast and cheap.
  return {
    model,
    max_tokens: maxTokens,
    output_config: { effort: 'low', ...(format ? { format } : {}) },
    ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
    messages,
    ...(tools.length > 0 ? { tools } : {}),
    ...(toolChoice ? { tool_choice: toolChoice } : {}),
  };
}

function mapStopReason(stopReason: unknown): string {
  switch (stopReason) {
    case 'tool_use':
      return 'tool_calls';
    case 'max_tokens':
      return 'length';
    case 'refusal':
      return 'content_filter';
    default:
      return 'stop';
  }
}

export function fromAnthropicResponse(payload: unknown): Record<string, unknown> {
  const record = isObj(payload) ? payload : {};
  const blocks = Array.isArray(record.content) ? record.content : [];
  const textParts: string[] = [];
  const toolCalls: Array<Record<string, unknown>> = [];

  for (const block of blocks) {
    if (!isObj(block)) continue;
    // Skip thinking / redacted_thinking blocks so internal reasoning never leaks into replies.
    if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text);
    } else if (block.type === 'tool_use' && typeof block.name === 'string' && block.name) {
      toolCalls.push({
        id: typeof block.id === 'string' && block.id ? block.id : `call_${toolCalls.length}`,
        type: 'function',
        function: {
          name: block.name,
          arguments: JSON.stringify(isObj(block.input) ? block.input : {}),
        },
      });
    }
  }

  const message: Record<string, unknown> = {
    role: 'assistant',
    content: textParts.join('\n').trim(),
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls, [NATIVE_BLOCKS]: blocks } : {}),
  };

  const usage = isObj(record.usage) ? record.usage : null;
  const promptTokens = typeof usage?.input_tokens === 'number' ? usage.input_tokens : 0;
  const completionTokens = typeof usage?.output_tokens === 'number' ? usage.output_tokens : 0;

  return {
    ...(typeof record.id === 'string' ? { id: record.id } : {}),
    ...(typeof record.model === 'string' ? { model: record.model } : {}),
    choices: [
      {
        index: 0,
        message,
        finish_reason: mapStopReason(record.stop_reason),
      },
    ],
    ...(usage ? { usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens } } : {}),
  };
}
