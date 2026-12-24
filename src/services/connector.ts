/**
 * The AI agent connector. While it is on, meals logged on this phone are copied
 * to our server so the person's own AI agent can read them, and later edits and
 * deletes follow. Nothing here may hold up or fail logging on the phone.
 */
import type { MealLog } from '../types';
import { authedRequest, type CloudRequestOptions } from './cloudSession';
import { getCloudSessionToken, getCloudUserKey } from './secureKeys';

/* --------------------------------- Token ---------------------------------- */

/** Makes a new connector token, which also cancels earlier ones. Throws with what to tell the person. */
export async function createConnectorToken(options?: CloudRequestOptions): Promise<string> {
  if (!(await getCloudUserKey())) {
    throw new Error('The connector uses our server. Start the free trial or Pro first, then try again.');
  }
  const response = await authedRequest('/api/tokens', { method: 'POST', body: { label: 'Personal AI Agent' } }, options);
  const data = response?.ok ? ((await response.json().catch(() => null)) as { token?: unknown } | null) : null;
  const token = typeof data?.token === 'string' ? data.token.trim() : '';
  // The phone's own session token can do far more, so it must never be handed out.
  if (!token || token === (await getCloudSessionToken())) {
    throw new Error('We couldn’t make a token. Check your internet and try again.');
  }
  return token;
}

/** `unsupported` is a server that can't cancel tokens yet. */
export async function revokeConnectorTokens(options?: CloudRequestOptions): Promise<'revoked' | 'unsupported' | 'failed'> {
  const response = await authedRequest('/api/tokens', { method: 'DELETE' }, options);
  if (response?.ok) return 'revoked';
  return response?.status === 404 ? 'unsupported' : 'failed';
}

/* ------------------------------- Meal sync -------------------------------- */

export type MealChange = ({ op: 'add' | 'edit'; id: string; meal: MealLog } | { op: 'delete'; id: string }) & {
  /** Times the server answered with an error of its own. */
  errors?: number;
};

const MAX_SERVER_ERRORS = 5;

const round1 = (value: number) => Math.round(value * 10) / 10;

function mealBody(meal: MealLog) {
  return {
    title: meal.title,
    meal_type: meal.mealType,
    date_key: meal.dateKey,
    notes: meal.notes ?? '',
    items: meal.items.map((item) => ({
      name: item.name,
      ...(item.matchedFoodId ? { matchedFoodId: item.matchedFoodId } : {}),
      portionLabel: item.portionLabel,
      portionMultiplier: item.portionMultiplier,
      grams: item.grams,
      calories: Math.round(item.calories || 0),
      proteinG: round1(item.proteinG || 0),
      carbsG: round1(item.carbsG || 0),
      fatG: round1(item.fatG || 0),
      source: item.source,
      sourceLabel: item.sourceLabel,
      uncertaintyPct: Math.round(item.uncertaintyPct || 0),
    })),
  };
}

/** False when it should be tried again later. */
export async function sendMealChange(change: MealChange, options?: CloudRequestOptions): Promise<boolean> {
  const path = `/api/meals/by-client-id/${encodeURIComponent(change.id)}`;
  const response = await (change.op === 'add'
    ? authedRequest('/api/meals', { method: 'POST', body: { ...mealBody(change.meal), clientId: change.id } }, options)
    : change.op === 'edit'
      ? authedRequest(path, { method: 'PATCH', body: mealBody(change.meal) }, options)
      : authedRequest(path, { method: 'DELETE' }, options));
  if (!response || response.status === 401 || response.status === 429) return false;
  if (response.status >= 500) {
    // One bad meal mustn't hold up the rest for good.
    change.errors = (change.errors ?? 0) + 1;
    return change.errors >= MAX_SERVER_ERRORS;
  }
  // 404: logged before the connector was on, already gone, or a server without these routes.
  // Other refusals won't change on a second try either.
  return true;
}

interface MealSyncDeps {
  send: (change: MealChange) => Promise<boolean>;
  load: () => Promise<MealChange[]>;
  save: (waiting: MealChange[]) => Promise<void>;
}

/** Sends changes one at a time in order, and keeps what couldn't be sent for later. */
export class MealSync {
  private on = false;
  /** Changes are still kept, but not sent. */
  private paused = false;
  /** The saved list has been read. Until then nothing is sent or written over it. */
  private loaded = false;
  private waiting: MealChange[] = [];
  private sending: MealChange | null = null;
  private running: Promise<void> | null = null;
  /** Goes up on every stop, so older work knows not to touch the list. */
  private round = 0;

  constructor(private readonly deps: MealSyncDeps) {}

  async start(): Promise<void> {
    if (this.on) return;
    this.on = true;
    const { round } = this;
    const saved = await this.deps.load().catch(() => []);
    if (round !== this.round) return;
    this.waiting = [...saved, ...this.waiting];
    this.loaded = true;
    if (this.waiting.length > saved.length) this.persist();
    void this.flush();
  }

  /** Holds back sending, for example while asking the server to turn off. Waits for a request already on its way. */
  async pause(): Promise<void> {
    this.paused = true;
    await this.running;
  }

  resume(): void {
    this.paused = false;
    void this.flush();
  }

  /** Turns syncing off and forgets everything unsent. Only for once the server has confirmed. */
  async stop(): Promise<void> {
    this.on = false;
    this.paused = false;
    this.loaded = false;
    this.round += 1;
    this.waiting = [];
    await this.running;
    await this.deps.save([]).catch(() => undefined);
  }

  private persist(): void {
    if (this.loaded) void this.deps.save(this.waiting).catch(() => undefined);
  }

  push(change: MealChange): void {
    if (!this.on) return;
    const unsent = this.waiting.filter((entry) => entry !== this.sending);
    if (change.op === 'delete') {
      // Earlier changes to a deleted meal no longer matter.
      this.waiting = this.waiting.filter((entry) => entry === this.sending || entry.id !== change.id);
      this.waiting.push(change);
    } else {
      const last = unsent.filter((entry) => entry.id === change.id).pop();
      if (change.op === 'edit' && last && last.op !== 'delete') last.meal = change.meal;
      else this.waiting.push({ ...change });
    }
    this.persist();
    void this.flush();
  }

  flush(): Promise<void> {
    if (this.on && this.loaded && !this.paused && !this.running) {
      this.running = this.run(this.round).finally(() => {
        this.running = null;
      });
    }
    return this.running ?? Promise.resolve();
  }

  private async run(round: number): Promise<void> {
    while (round === this.round && !this.paused && this.waiting.length > 0) {
      const change = this.waiting[0];
      this.sending = change;
      const done = await this.deps.send(change).catch(() => false);
      this.sending = null;
      if (round !== this.round) return;
      if (!done) return this.persist();
      this.waiting = this.waiting.filter((entry) => entry !== change);
      this.persist();
    }
  }
}

const FILE = 'pending-meal-sync.json';
let writing: Promise<unknown> = Promise.resolve();

async function outbox() {
  const fs = await import('expo-file-system/legacy');
  return { fs, uri: `${fs.documentDirectory}${FILE}` };
}

export const mealSync = new MealSync({
  send: sendMealChange,
  load: async () => {
    const { fs, uri } = await outbox();
    if (!(await fs.getInfoAsync(uri)).exists) return [];
    const saved: unknown = JSON.parse(await fs.readAsStringAsync(uri));
    return Array.isArray(saved) ? (saved as MealChange[]) : [];
  },
  save: (waiting) => {
    const contents = JSON.stringify(waiting);
    const next = writing.then(async () => {
      const { fs, uri } = await outbox();
      if (contents === '[]') await fs.deleteAsync(uri, { idempotent: true });
      else await fs.writeAsStringAsync(uri, contents);
    });
    writing = next.catch(() => undefined);
    return next;
  },
});
