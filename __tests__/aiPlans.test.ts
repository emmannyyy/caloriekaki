import { describe, expect, it, jest } from '@jest/globals';
import { analyzeMealStream } from '../src/ai/analyzer';
import {
  classifyPlanFailure,
  requestOnPlan,
  shouldShowDeveloperByokControls,
  testPlanKey,
  type AiPlanKey,
} from '../src/ai/aiPlans';
import { sendCoachMessage } from '../src/ai/coachChat';
import { createEmptyCoachMemory } from '../src/services/coachMemory';
import { clearAllSecureKeys, getAiPlanSettings, saveAiPlanSettings } from '../src/services/secureKeys';

const VERCEL: AiPlanKey = { id: 'token_pass', key: 'vck_secret' };
const GO: AiPlanKey = { id: 'opencode_go', key: 'oc_sk_secret' };
const reply = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status: 200 });
type Call = { url: string; headers: Record<string, string>; body: Record<string, any> };
function server(...responses: Array<() => Response>) {
  const calls: Call[] = [];
  const fetchFn = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : {} });
    return (responses.shift() ?? (() => reply('ok')))();
  });
  return { calls, fetchFn };
}
const status = (code: number, message = '') => () => new Response(JSON.stringify({ error: { message } }), { status: code });
const ask = (plans: AiPlanKey[], fetchFn: any, hasPhotos = true) =>
  requestOnPlan({ plans, hasPhotos, body: { messages: [] }, fetchFn });

describe('requests on a personal plan', () => {
  it('can never spend a Vercel customer’s paid credits', async () => {
    const { calls, fetchFn } = server();
    await ask([VERCEL], fetchFn);
    expect(calls[0].url).toBe('https://ai-gateway.vercel.sh/v1/chat/completions');
    expect(calls[0].headers.Authorization).toBe('Bearer vck_secret');
    expect(calls[0].body.providerOptions).toEqual({ gateway: { only: ['token-pass'] } });
  });
  it('identifies itself honestly to OpenCode with a stable session', async () => {
    const { calls, fetchFn } = server();
    await ask([GO], fetchFn);
    await ask([GO], fetchFn);
    expect(calls[0].headers['User-Agent']).toBe('OtterlyFit/1.0');
    expect(calls[0].headers['x-opencode-session']).toBeTruthy();
    expect(calls[1].headers['x-opencode-session']).toBe(calls[0].headers['x-opencode-session']);
  });
  it('tries the next model when one is unavailable', async () => {
    const { calls, fetchFn } = server(status(404), () => reply('ok'));
    expect((await ask([GO], fetchFn)).attempts).toBe(2);
    expect(calls[0].body.model).not.toBe(calls[1].body.model);
  });
  it('moves to the other connected plan at the limit, and says so', async () => {
    const onSwitch = jest.fn();
    const { calls, fetchFn } = server(status(429), () => reply('ok'));
    const result = await requestOnPlan({ plans: [VERCEL, GO], hasPhotos: true, body: {}, fetchFn, onSwitch });
    expect(result.plan).toBe('opencode_go');
    expect(calls).toHaveLength(2);
    expect(onSwitch).toHaveBeenCalledWith(expect.stringContaining('OpenCode Go'));
  });
  it('says when OpenCode Go resets', async () => {
    const usage = () => new Response(JSON.stringify({ usage: { rolling: { percent: 100, resetsAt: '2026-12-22T09:00:00Z' }, weekly: { percent: 40 } } }), { status: 200 });
    const { fetchFn } = server(status(429), usage);
    await expect(ask([GO], fetchFn)).rejects.toThrow(/reached your OpenCode Go limit.*resets/i);
  });
  it('stops at a bad key and never leaks it', async () => {
    const { calls, fetchFn } = server(status(401, 'invalid key vck_secret'));
    const error = await ask([VERCEL], fetchFn).catch((e: Error) => e as Error);
    expect(calls).toHaveLength(1);
    expect((error as Error).message).toMatch(/key was refused/);
    expect((error as Error).message).not.toContain('vck_secret');
  });
  it('sorts refusals', () => {
    expect(classifyPlanFailure(429, '')).toBe('limit');
    expect(classifyPlanFailure(403, 'monthly allowance used up')).toBe('limit');
    expect(classifyPlanFailure(403, 'model not included')).toBe('no_plan');
    expect(classifyPlanFailure(500, '')).toBe('busy');
  });
  it('accepts a working key that happens to be at its limit', async () => {
    expect(await testPlanKey('token_pass', 'k', server(status(429)).fetchFn as any)).toEqual({ ok: true });
    expect((await testPlanKey('token_pass', 'k', server(status(401)).fetchFn as any)).ok).toBe(false);
    expect((await testPlanKey('token_pass', '  ')).ok).toBe(false);
  });
});

describe('features on a personal plan', () => {
  it('scans a photo in one direct call and explains a limit', async () => {
    const meal = '{"title":"Eggs","scale":"plate","items":[{"name":"Fried egg","kind":"component","grams":50,"kcal100":200,"confidence":0.9,"maybe":[]}]}';
    const scan = (fetchImpl: any) =>
      analyzeMealStream({ imagesBase64: [{ base64: 'QUJD', mimeType: 'image/jpeg' }] }, { mode: 'own_plan', aiPlans: [VERCEL], fetchImpl }, {}, () => undefined);
    const good = server(() => reply(meal));
    const draft = await scan(good.fetchFn);
    expect(draft.items[0].name).toBe('Fried egg');
    expect(draft.aiProvider).toBe('own_plan');
    expect(good.calls).toHaveLength(1);
    await expect(scan(server(status(429)).fetchFn)).rejects.toMatchObject({ code: 'plan_limit', message: expect.stringContaining('Token Pass') });
  });
  it('keeps saved health notes on the phone when Token Pass answers', async () => {
    const memory = createEmptyCoachMemory();
    memory.facts.push({ id: 'f', category: 'allergy', content: 'Allergic to zebrafruit', createdAt: '', updatedAt: '' } as any);
    const chat = async (plan: AiPlanKey) => {
      const { calls, fetchFn } = server(() => reply('Hi!'));
      const result = await sendCoachMessage({ text: 'hello', mode: 'own_plan', aiPlans: [plan], fetchImpl: fetchFn as any, memory });
      expect(result.providerUsed).toBe('own_plan');
      return JSON.stringify(calls[0].body.messages);
    };
    const vercel = await chat(VERCEL);
    expect(vercel).not.toMatch(/zebrafruit/i);
    expect(vercel).toMatch(/ask once about allergies/);
    expect(await chat(GO)).toMatch(/zebrafruit/i);
  });
});

it('stores both keys, and forgets the choice when its key is removed', async () => {
  await saveAiPlanSettings({ keys: { token_pass: 'a', opencode_go: 'b' }, active: 'token_pass' });
  expect(await getAiPlanSettings()).toEqual({ keys: { token_pass: 'a', opencode_go: 'b' }, active: 'token_pass' });
  await saveAiPlanSettings({ keys: { opencode_go: 'b' }, active: 'token_pass' });
  expect(await getAiPlanSettings()).toEqual({ keys: { opencode_go: 'b' }, active: null });
  await clearAllSecureKeys();
  expect(await getAiPlanSettings()).toEqual({ keys: {}, active: null });
});

test('hides developer engine picker and keys when BYOK is off or an own plan is active', () => {
  expect(shouldShowDeveloperByokControls({ developerModeEnabled: false, activePlan: null })).toBe(false);
  expect(shouldShowDeveloperByokControls({ developerModeEnabled: false, activePlan: 'token_pass' })).toBe(false);
  expect(shouldShowDeveloperByokControls({ developerModeEnabled: true, activePlan: 'token_pass' })).toBe(false);
  expect(shouldShowDeveloperByokControls({ developerModeEnabled: true, activePlan: 'opencode_go' })).toBe(false);
  expect(shouldShowDeveloperByokControls({ developerModeEnabled: true, activePlan: null })).toBe(true);
});
