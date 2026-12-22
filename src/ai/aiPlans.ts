/**
 * AI plans people already pay for and can use here with their own key: Vercel
 * Token Pass and OpenCode Go. Calls go straight from the phone to the provider;
 * keys stay in the Keychain and never reach our server.
 */
export type AiPlanId = 'token_pass' | 'opencode_go';

export interface AiPlan {
  id: AiPlanId;
  name: string;
  url: string;
  /** Default model per job, best first. Photo order was measured; see docs/PHOTO_ACCURACY.md. */
  photoModels: readonly string[];
  textModels: readonly string[];
  /** Fields every request needs, e.g. switching off slow hidden reasoning. */
  body: Record<string, unknown>;
}

export interface AiPlanKey {
  id: AiPlanId;
  key: string;
}

export const AI_PLANS: Record<AiPlanId, AiPlan> = {
  token_pass: {
    id: 'token_pass',
    name: 'Token Pass',
    url: 'https://ai-gateway.vercel.sh/v1/chat/completions',
    photoModels: ['zai/glm-5.3-flash', 'deepseek/deepseek-v4.1-flash'],
    textModels: ['deepseek/deepseek-v4.1-flash', 'zai/glm-5.3-flash'],
    body: {
      reasoning: { enabled: false },
      // Without this, an ordinary Vercel key moves on to the person's paid
      // credits once the pass runs out.
      providerOptions: { gateway: { only: ['token-pass'] } },
    },
  },
  opencode_go: {
    id: 'opencode_go',
    name: 'OpenCode Go',
    url: 'https://opencode.ai/inference/go/openai/v1/chat/completions',
    // DeepSeek needs a privacy setting most accounts don't have on, so GLM leads.
    photoModels: ['glm-5.3-flash', 'deepseek-v4.1-flash'],
    textModels: ['glm-5.3-flash', 'deepseek-v4.1-flash'],
    body: { thinking: { type: 'disabled' } },
  },
};
export const AI_PLAN_IDS = Object.keys(AI_PLANS) as AiPlanId[];
const GO_USAGE_URL = 'https://opencode.ai/inference/go/v1/usage';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type AiPlanProblem = 'bad_key' | 'limit' | 'no_plan' | 'busy';

export class AiPlanError extends Error {
  readonly problem: AiPlanProblem;
  readonly plan: AiPlanId;
  readonly status?: number;
  constructor(plan: AiPlanId, problem: AiPlanProblem, message: string, status?: number) {
    super(message);
    this.name = 'AiPlanError';
    this.plan = plan;
    this.problem = problem;
    this.status = status;
    Object.setPrototypeOf(this, AiPlanError.prototype);
  }
}

let launchSession = '';
/** Stable per app launch; OpenCode asks for one so it can route a conversation. */
function sessionId(): string {
  launchSession ||= `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return launchSession;
}

export function planHeaders(plan: AiPlanId, key: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${key.trim()}`,
    'User-Agent': 'CalorieKaki/1.0',
    ...(plan === 'opencode_go' ? { 'x-opencode-session': sessionId() } : {}),
  };
}

/** Sorts a provider's refusal into something the app can explain and act on. */
export function classifyPlanFailure(status: number, body: string): AiPlanProblem {
  if (status === 429 || /limit reached|usage limit|allowance|rate.?limit|exhausted|used up/i.test(body)) return 'limit';
  if (status === 401) return 'bad_key';
  if (status === 402 || status === 403) return 'no_plan';
  return 'busy';
}

function problemMessage(plan: AiPlanId, problem: AiPlanProblem, resetsAt?: string): string {
  const { name } = AI_PLANS[plan];
  switch (problem) {
    case 'bad_key':
      return `Your ${name} key was refused. Check it in Profile, under Developer options.`;
    case 'limit': {
      const reset = resetsAt ? new Date(resetsAt) : null;
      const when =
        reset && Number.isFinite(reset.getTime())
          ? ` It resets ${reset.toLocaleString('en-SG', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`
          : ' It resets by itself.';
      return `You’ve reached your ${name} limit for now.${when}`;
    }
    case 'no_plan':
      return plan === 'token_pass'
        ? 'Vercel refused this request. Your Token Pass may be used up for the month, or not active on this team.'
        : 'OpenCode refused this request. Check that Go is active on the workspace this key belongs to.';
    default:
      return `${name} isn’t responding right now. Try again in a moment.`;
  }
}

export interface PlanRequest {
  plans: readonly AiPlanKey[];
  hasPhotos: boolean;
  /** Everything except the model and plan-specific fields. */
  body: Record<string, unknown>;
  fetchFn: FetchLike;
  timeoutMs?: number;
  /** Told when a second connected plan takes over. */
  onSwitch?: (message: string) => void;
}

export interface PlanResponse {
  payload: unknown;
  plan: AiPlanId;
  model: string;
  attempts: number;
}

async function post(fetchFn: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends one chat request on the person's own plan. Tries the plan's next model
 * when one is unavailable, then their other connected plan. It never falls back
 * to anything they didn't connect.
 */
export async function requestOnPlan(request: PlanRequest): Promise<PlanResponse> {
  let attempts = 0;
  let lastError: AiPlanError | null = null;
  for (const [index, { id, key }] of request.plans.entries()) {
    const plan = AI_PLANS[id];
    if (index > 0) request.onSwitch?.(`Switching to your ${plan.name} plan…`);
    const models = request.hasPhotos ? plan.photoModels : plan.textModels;
    for (const model of models) {
      attempts += 1;
      let response: Response;
      try {
        response = await post(
          request.fetchFn,
          plan.url,
          { method: 'POST', headers: planHeaders(id, key), body: JSON.stringify({ ...request.body, ...plan.body, model }) },
          request.timeoutMs ?? 30_000,
        );
      } catch {
        lastError = new AiPlanError(id, 'busy', problemMessage(id, 'busy'));
        continue;
      }
      const text = await response.text().catch(() => '');
      if (response.ok) {
        try {
          const payload = JSON.parse(text) as Record<string, unknown>;
          if (payload && !payload.error) return { payload, plan: id, model, attempts };
        } catch {
          // Treated as a failed attempt below.
        }
        lastError = new AiPlanError(id, 'busy', problemMessage(id, 'busy'), response.status);
        continue;
      }
      const problem = classifyPlanFailure(response.status, text);
      const resetsAt = problem === 'limit' && id === 'opencode_go' ? await goResetTime(key, request.fetchFn) : undefined;
      lastError = new AiPlanError(id, problem, problemMessage(id, problem, resetsAt), response.status);
      // A limit or a bad key applies to every model on the plan; a refused model may not.
      if (problem === 'limit' || problem === 'bad_key') break;
    }
  }
  throw lastError ?? new Error('No AI plan is connected.');
}

export interface PlanUsage {
  label: string;
  percent: number;
  resetsAt?: string;
}

/** OpenCode Go reports how much of each limit is used. Vercel has no equivalent. */
export async function fetchGoUsage(key: string, fetchFn: FetchLike = fetch): Promise<PlanUsage[]> {
  try {
    const response = await post(fetchFn, GO_USAGE_URL, { headers: planHeaders('opencode_go', key) }, 8000);
    if (!response.ok) return [];
    const { usage } = (await response.json()) as {
      usage?: Record<string, { percent?: number; resetsAt?: string } | undefined>;
    };
    return (
      [
        ['5 hours', usage?.rolling],
        ['This week', usage?.weekly],
        ['This month', usage?.monthly],
      ] as const
    ).flatMap(([label, meter]) =>
      typeof meter?.percent === 'number'
        ? [{ label, percent: meter.percent, ...(meter.resetsAt ? { resetsAt: meter.resetsAt } : {}) }]
        : [],
    );
  } catch {
    return [];
  }
}

async function goResetTime(key: string, fetchFn: FetchLike): Promise<string | undefined> {
  const full = (await fetchGoUsage(key, fetchFn)).filter((meter) => meter.percent >= 100);
  // Every full limit has to reset before it works again, so the latest one counts.
  return full.map((meter) => meter.resetsAt ?? '').sort().pop() || undefined;
}

/** A tiny real request: a key can look valid while the plan behind it is inactive. */
export async function testPlanKey(
  id: AiPlanId,
  key: string,
  fetchFn: FetchLike = fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!key.trim()) return { ok: false, message: 'Paste your key first.' };
  try {
    await requestOnPlan({
      plans: [{ id, key }],
      hasPhotos: true,
      body: { messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 16, stream: false },
      fetchFn,
      timeoutMs: 20_000,
    });
    return { ok: true };
  } catch (error) {
    // Being at the limit proves the key works.
    if (error instanceof AiPlanError && error.problem === 'limit') return { ok: true };
    if (error instanceof AiPlanError && error.problem === 'bad_key') {
      return { ok: false, message: 'That key was refused. Check you copied all of it.' };
    }
    return { ok: false, message: error instanceof Error ? error.message : 'Could not check this key.' };
  }
}
