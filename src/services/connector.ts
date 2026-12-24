/**
 * The AI agent connector. While it is on, meals logged on this phone are copied
 * to our server so the person's own AI agent can read them, later edits and
 * deletes follow, and meals the agent logs are pulled back onto this phone.
 * Nothing here may hold up or fail logging on the phone.
 */
import type { DailyGoals, FoodSource, MealItem, MealLog, MealType } from '../types';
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
export async function sendMealChange(
  change: MealChange,
  options?: CloudRequestOptions & { onAck?: (id: string, updatedAt: number) => void },
): Promise<boolean> {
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
  if (response.ok && change.op !== 'delete' && options?.onAck) {
    const data = (await response.json().catch(() => null)) as { updatedAt?: unknown } | null;
    if (typeof data?.updatedAt === 'number' && Number.isFinite(data.updatedAt) && data.updatedAt > 0) {
      options.onAck(change.id, data.updatedAt);
    }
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
  private loading: Promise<void> | null = null;
  /** Goes up on every stop, so older work knows not to touch the list. */
  private round = 0;

  constructor(private readonly deps: MealSyncDeps) {}

  async start(): Promise<void> {
    if (this.on) {
      await this.loading;
      return;
    }
    this.on = true;
    const { round } = this;
    this.loading = this.deps
      .load()
      .catch(() => [])
      .then((saved) => {
        if (round !== this.round) return;
        this.waiting = [...saved, ...this.waiting];
        this.loaded = true;
        if (this.waiting.length > saved.length) this.persist();
        void this.flush();
      })
      .finally(() => {
        this.loading = null;
      });
    await this.loading;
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

  hasPending(id: string): boolean {
    return this.waiting.some((entry) => entry.id === id) || this.sending?.id === id;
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
const PULL_STATE_FILE = 'connector-sync.json';
const GOALS_STATE_FILE = 'connector-goals.json';
let writing: Promise<unknown> = Promise.resolve();
let writingPull: Promise<unknown> = Promise.resolve();
let writingGoals: Promise<unknown> = Promise.resolve();

async function storageFile(name: string) {
  const fs = await import('expo-file-system/legacy');
  return { fs, uri: `${fs.documentDirectory}${name}` };
}

/* ----------------------------- Pulling changes ---------------------------- */

const SAFE_ID_RE = /^[\w.:-]{1,128}$/;
const SAFE_CURSOR_RE = /^(?:0|s:\d{1,16}|l:\d{1,16}:[\w.:-]{1,128})$/;
const MEAL_TYPES: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const FOOD_SOURCES: readonly FoodSource[] = [
  'hpb_sg_foodid',
  'sg_chain',
  'open_food_facts',
  'ai_estimate',
  'user_custom',
  'recipe_estimate',
];
const MAX_PULL_ITEMS = 40;
const MAX_PULL_PAGES = 200;
const MAX_DELETED_IDS = 5000;
const MAX_MAP_IDS = 5000;
const DAY_MS = 86_400_000;

export const AGENT_MEAL_MODEL = 'mcp_agent';

export interface RemoteMealChange {
  localId: string;
  serverId: string;
  origin: 'phone' | 'agent';
  lastEditedBy?: 'phone' | 'agent';
  updatedAt: number;
  deleted: boolean;
  meal?: MealLog;
}

export interface MealChangesPage {
  changes: RemoteMealChange[];
  nextCursor: string;
  hasMore: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
};

const safeString = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

const validDateKey = (value: unknown, now: number): string | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  if (time < Date.parse('2000-01-01') || time > now + 400 * DAY_MS) return null;
  return value;
};

const validLoggedAt = (value: unknown, dateKey: string): string => {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return `${dateKey}T12:00:00+08:00`;
};

function parseRemoteItem(raw: unknown, localId: string, index: number): MealItem | null {
  if (!isRecord(raw)) return null;
  const name = safeString(raw.name, 200);
  if (!name) return null;
  const rawSource = typeof raw.source === 'string' ? raw.source : '';
  const source: FoodSource = (FOOD_SOURCES as readonly string[]).includes(rawSource)
    ? (rawSource as FoodSource)
    : 'ai_estimate';
  return {
    id: `${localId}-item-${index}`,
    name,
    ...(safeString(raw.matchedFoodId, 100) ? { matchedFoodId: safeString(raw.matchedFoodId, 100) } : {}),
    portionLabel: safeString(raw.portionLabel, 200) ?? '1 serving',
    portionMultiplier: clampNumber(raw.portionMultiplier, 0, 1000, 1),
    grams: Math.round(clampNumber(raw.grams, 0, 50_000, 0)),
    calories: Math.round(clampNumber(raw.calories, 0, 20_000, 0)),
    proteinG: round1(clampNumber(raw.proteinG, 0, 5000, 0)),
    carbsG: round1(clampNumber(raw.carbsG, 0, 5000, 0)),
    fatG: round1(clampNumber(raw.fatG, 0, 5000, 0)),
    source,
    sourceLabel: safeString(raw.sourceLabel, 200) ?? (source === 'ai_estimate' ? 'AI agent' : 'Food DB'),
    confidence: clampNumber(raw.confidence, 0, 1, 0.7),
    uncertaintyPct: Math.round(clampNumber(raw.uncertaintyPct, 0, 100, 15)),
  };
}

/** Validates and clamps one meal entry from the server. Returns null if unusable. */
export function parseRemoteMeal(raw: unknown, now = Date.now()): RemoteMealChange | null {
  if (!isRecord(raw)) return null;
  const serverId = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!SAFE_ID_RE.test(serverId)) return null;
  const rawClientId = typeof raw.clientId === 'string' ? raw.clientId.trim() : '';
  const clientId = rawClientId && SAFE_ID_RE.test(rawClientId) ? rawClientId : undefined;
  const localId = clientId ?? serverId;
  const origin: 'phone' | 'agent' =
    raw.origin === 'phone' ? 'phone' : raw.origin === 'agent' ? 'agent' : clientId ? 'phone' : 'agent';
  const lastEditedBy =
    raw.lastEditedBy === 'phone' ? 'phone' : raw.lastEditedBy === 'agent' ? 'agent' : undefined;
  const rawUpdatedAt = clampNumber(raw.updatedAt, 0, now + DAY_MS, 0);

  if (raw.deleted === true) {
    return { localId, serverId, origin, lastEditedBy, updatedAt: rawUpdatedAt, deleted: true };
  }

  const dateKey = validDateKey(raw.dateKey, now);
  if (!dateKey) return null;
  const loggedAt = validLoggedAt(raw.loggedAt, dateKey);
  const updatedAt = rawUpdatedAt > 0 ? rawUpdatedAt : Math.max(0, Math.min(now + DAY_MS, Date.parse(loggedAt) || 0));
  const rawMealType = typeof raw.mealType === 'string' ? raw.mealType.trim().toLowerCase() : '';
  const mealType: MealType = (MEAL_TYPES as readonly string[]).includes(rawMealType)
    ? (rawMealType as MealType)
    : 'lunch';
  const title = safeString(raw.title, 200) ?? 'Meal';
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 2000) : undefined;
  const rawItems = Array.isArray(raw.items) ? raw.items.slice(0, MAX_PULL_ITEMS) : [];
  const items = rawItems
    .map((item, index) => parseRemoteItem(item, localId, index))
    .filter((item): item is MealItem => item !== null);

  const hasItems = items.length > 0;
  const totalCalories = hasItems
    ? Math.round(items.reduce((sum, item) => sum + item.calories, 0))
    : Math.round(clampNumber(raw.totalCalories, 0, 50_000, 0));
  const totalProteinG = hasItems
    ? round1(items.reduce((sum, item) => sum + item.proteinG, 0))
    : round1(clampNumber(raw.totalProteinG, 0, 10_000, 0));
  const totalCarbsG = hasItems
    ? round1(items.reduce((sum, item) => sum + item.carbsG, 0))
    : round1(clampNumber(raw.totalCarbsG, 0, 10_000, 0));
  const totalFatG = hasItems
    ? round1(items.reduce((sum, item) => sum + item.fatG, 0))
    : round1(clampNumber(raw.totalFatG, 0, 10_000, 0));
  const uncertaintyPct = hasItems
    ? Math.round(items.reduce((sum, item) => sum + item.uncertaintyPct, 0) / items.length)
    : Math.round(clampNumber(raw.uncertaintyPct, 0, 100, 15));

  return {
    localId,
    serverId,
    origin,
    lastEditedBy,
    updatedAt,
    deleted: false,
    meal: {
      id: localId,
      loggedAt,
      dateKey,
      mealType,
      title,
      ...(notes ? { notes } : {}),
      totalCalories,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      uncertaintyPct,
      aiProvider: 'local_heuristic',
      aiModel: AGENT_MEAL_MODEL,
      items,
      syncedAt: new Date(updatedAt).toISOString(),
    },
  };
}

export function parseMealChangesResponse(raw: unknown, fallbackCursor: string, now = Date.now()): MealChangesPage | null {
  if (!isRecord(raw) || !Array.isArray(raw.meals)) return null;
  const rawCursor = typeof raw.nextCursor === 'string' ? raw.nextCursor.trim() : '';
  const nextCursor = SAFE_CURSOR_RE.test(rawCursor) ? rawCursor : fallbackCursor;
  const changes = raw.meals
    .map((entry) => parseRemoteMeal(entry, now))
    .filter((entry): entry is RemoteMealChange => entry !== null);
  return {
    changes,
    nextCursor,
    hasMore: raw.hasMore === true && nextCursor !== fallbackCursor,
  };
}

export async function fetchMealChanges(since: string, options?: CloudRequestOptions): Promise<MealChangesPage | null> {
  const query = new URLSearchParams({ limit: '50' });
  if (since) query.set('since', since);
  const response = await authedRequest(`/api/meals/changes?${query.toString()}`, { method: 'GET' }, options);
  if (!response?.ok) return null;
  const raw: unknown = await response.json().catch(() => null);
  return parseMealChangesResponse(raw, since);
}

export interface MealPullState {
  cursor: string;
  deletedIds: string[];
  editedAt: Record<string, number>;
  ackAt: Record<string, number>;
}

const emptyPullState = (): MealPullState => ({ cursor: '', deletedIds: [], editedAt: {}, ackAt: {} });

function trimMap(map: Record<string, number>, max: number): Record<string, number> {
  const entries = Object.entries(map);
  if (entries.length <= max) return map;
  return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, max));
}

function normalizePullState(raw: unknown): MealPullState {
  if (!isRecord(raw)) return emptyPullState();
  const cursor = typeof raw.cursor === 'string' && SAFE_CURSOR_RE.test(raw.cursor) ? raw.cursor : '';
  const deletedIds = Array.isArray(raw.deletedIds)
    ? Array.from(new Set(raw.deletedIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id)))).slice(-MAX_DELETED_IDS)
    : [];
  const cleanTimes = (input: unknown): Record<string, number> => {
    if (!isRecord(input)) return {};
    const out: Record<string, number> = {};
    for (const [id, time] of Object.entries(input)) {
      if (SAFE_ID_RE.test(id) && typeof time === 'number' && Number.isFinite(time) && time > 0) out[id] = time;
    }
    return trimMap(out, MAX_MAP_IDS);
  };
  return {
    cursor,
    deletedIds,
    editedAt: cleanTimes(raw.editedAt),
    ackAt: cleanTimes(raw.ackAt),
  };
}

export interface MealPullerDeps {
  fetchPage: (since: string) => Promise<MealChangesPage | null>;
  flushOutbox: () => Promise<void>;
  hasPending: (id: string) => boolean;
  getMeal: (id: string) => Promise<MealLog | null>;
  saveMeal: (meal: MealLog) => Promise<void>;
  deleteMeal: (id: string) => Promise<void>;
  loadState: () => Promise<MealPullState>;
  saveState: (state: MealPullState) => Promise<void>;
  onApplied?: () => Promise<void> | void;
  now?: () => number;
}

/** Pulls meals added or changed on the server while preventing duplicates and preserving phone edits/deletes. */
export class MealPuller {
  private on = false;
  private loaded = false;
  private state: MealPullState = emptyPullState();
  private deletedSet = new Set<string>();
  private loading: Promise<void> | null = null;
  private pulling: Promise<number> | null = null;
  private round = 0;

  constructor(private readonly deps: MealPullerDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loading) {
      const { round } = this;
      this.loading = this.deps
        .loadState()
        .catch(() => emptyPullState())
        .then((saved) => {
          if (round !== this.round) return;
          const mergedDeleted = new Set([...saved.deletedIds, ...this.deletedSet]);
          const mergedEdited = trimMap({ ...saved.editedAt, ...this.state.editedAt }, MAX_MAP_IDS);
          const mergedAck = trimMap({ ...saved.ackAt, ...this.state.ackAt }, MAX_MAP_IDS);
          this.deletedSet = mergedDeleted;
          this.state = {
            cursor: this.state.cursor || saved.cursor,
            deletedIds: Array.from(mergedDeleted).slice(-MAX_DELETED_IDS),
            editedAt: mergedEdited,
            ackAt: mergedAck,
          };
          this.loaded = true;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    await this.loading;
  }

  private persist(): Promise<void> {
    if (!this.loaded) return Promise.resolve();
    this.state.deletedIds = Array.from(this.deletedSet).slice(-MAX_DELETED_IDS);
    this.state.editedAt = trimMap(this.state.editedAt, MAX_MAP_IDS);
    this.state.ackAt = trimMap(this.state.ackAt, MAX_MAP_IDS);
    return this.deps.saveState(this.state).catch(() => undefined);
  }

  async start(): Promise<void> {
    if (!this.on) {
      this.on = true;
    }
    await this.ensureLoaded();
  }

  /** Stops pulling while keeping local tombstones and cursor so turning back on won't resurrect deleted meals. */
  async stop(): Promise<void> {
    this.on = false;
    this.round += 1;
    await this.pulling;
  }

  /** Clears all saved pull state (for full local data reset). */
  async reset(): Promise<void> {
    this.on = false;
    this.loaded = false;
    this.round += 1;
    this.state = emptyPullState();
    this.deletedSet = new Set();
    await this.pulling;
    await this.deps.saveState(emptyPullState()).catch(() => undefined);
  }

  recordEdit(id: string, at = this.now()): void {
    if (!SAFE_ID_RE.test(id)) return;
    this.state.editedAt[id] = Math.max(this.state.editedAt[id] ?? 0, at);
    this.deletedSet.delete(id);
    if (this.loaded) void this.persist();
  }

  recordDelete(id: string): void {
    if (!SAFE_ID_RE.test(id)) return;
    this.deletedSet.add(id);
    delete this.state.editedAt[id];
    if (this.loaded) void this.persist();
  }

  recordAck(id: string, serverUpdatedAt: number): void {
    if (!SAFE_ID_RE.test(id) || !Number.isFinite(serverUpdatedAt) || serverUpdatedAt <= 0) return;
    this.state.ackAt[id] = Math.max(this.state.ackAt[id] ?? 0, serverUpdatedAt);
    if (this.loaded) void this.persist();
  }

  pull(): Promise<number> {
    if (!this.on) return Promise.resolve(0);
    if (!this.pulling) {
      this.pulling = this.run(this.round).finally(() => {
        this.pulling = null;
      });
    }
    return this.pulling;
  }

  private async run(round: number): Promise<number> {
    await this.ensureLoaded();
    if (!this.on || round !== this.round) return 0;

    // Push pending phone edits and deletes first so we don't pull stale server copies over them.
    await this.deps.flushOutbox().catch(() => undefined);
    if (!this.on || round !== this.round) return 0;

    let applied = 0;
    let cursor = this.state.cursor;

    for (let pageIndex = 0; pageIndex < MAX_PULL_PAGES; pageIndex += 1) {
      const page = await this.deps.fetchPage(cursor).catch(() => null);
      if (!page || !this.on || round !== this.round) break;

      let pageApplied = 0;
      for (const entry of page.changes) {
        if (!this.on || round !== this.round) break;
        const { localId } = entry;
        if (this.deletedSet.has(localId) || this.deps.hasPending(localId)) continue;

        const existing = await this.deps.getMeal(localId);
        const localEditedAt = this.state.editedAt[localId] ?? 0;

        if (entry.deleted) {
          if (existing && localEditedAt < entry.updatedAt) {
            await this.deps.deleteMeal(localId);
            delete this.state.editedAt[localId];
            this.deletedSet.add(localId);
            pageApplied += 1;
          } else if (!existing && entry.origin === 'agent') {
            this.deletedSet.add(localId);
          }
          continue;
        }

        const remoteMeal = entry.meal;
        if (!remoteMeal) continue;

        if (!existing) {
          // The phone's own meal, gone from the phone: it was deleted here, maybe while the connector was off.
          if (entry.origin === 'phone') continue;
          await this.deps.saveMeal(remoteMeal);
          pageApplied += 1;
          continue;
        }

        const ackedAt = this.state.ackAt[localId];
        if (ackedAt !== undefined && entry.updatedAt <= ackedAt) continue;
        if (localEditedAt >= entry.updatedAt) continue;
        if (entry.origin === 'phone' && entry.lastEditedBy !== 'agent') continue;

        const existingSyncedMs = existing.syncedAt ? Date.parse(existing.syncedAt) : NaN;
        if (Number.isFinite(existingSyncedMs) && entry.updatedAt <= existingSyncedMs) continue;

        await this.deps.saveMeal({
          ...remoteMeal,
          ...(existing.photoUri ? { photoUri: existing.photoUri } : {}),
          ...(existing.photoUris ? { photoUris: existing.photoUris } : {}),
          ...(existing.costSgd !== undefined ? { costSgd: existing.costSgd } : {}),
        });
        pageApplied += 1;
      }

      if (!this.on || round !== this.round) break;
      applied += pageApplied;
      const nextCursor = page.nextCursor;
      const cursorMoved = nextCursor !== cursor;
      cursor = nextCursor;
      this.state.cursor = cursor;
      await this.persist();
      if (!page.hasMore || !cursorMoved) break;
    }

    if (applied > 0 && this.on && round === this.round) {
      await this.deps.onApplied?.();
    }
    return applied;
  }
}

export const mealSync = new MealSync({
  send: (change) =>
    sendMealChange(change, {
      onAck: (id, updatedAt) => mealPullerRef.current?.recordAck(id, updatedAt),
    }),
  load: async () => {
    const { fs, uri } = await storageFile(FILE);
    if (!(await fs.getInfoAsync(uri)).exists) return [];
    const saved: unknown = JSON.parse(await fs.readAsStringAsync(uri));
    return Array.isArray(saved) ? (saved as MealChange[]) : [];
  },
  save: (waiting) => {
    const contents = JSON.stringify(waiting);
    const next = writing.then(async () => {
      const { fs, uri } = await storageFile(FILE);
      if (contents === '[]') await fs.deleteAsync(uri, { idempotent: true });
      else await fs.writeAsStringAsync(uri, contents);
    });
    writing = next.catch(() => undefined);
    return next;
  },
});

const mealPullerRef: { current: MealPuller | null } = { current: null };

export async function loadMealPullState(): Promise<MealPullState> {
  const { fs, uri } = await storageFile(PULL_STATE_FILE);
  if (!(await fs.getInfoAsync(uri)).exists) return emptyPullState();
  const saved: unknown = JSON.parse(await fs.readAsStringAsync(uri));
  return normalizePullState(saved);
}

export function saveMealPullState(state: MealPullState): Promise<void> {
  const empty =
    !state.cursor &&
    state.deletedIds.length === 0 &&
    Object.keys(state.editedAt).length === 0 &&
    Object.keys(state.ackAt).length === 0;
  const contents = JSON.stringify(state);
  const next = writingPull.then(async () => {
    const { fs, uri } = await storageFile(PULL_STATE_FILE);
    if (empty) await fs.deleteAsync(uri, { idempotent: true });
    else await fs.writeAsStringAsync(uri, contents);
  });
  writingPull = next.catch(() => undefined);
  return next;
}

export function bindMealPuller(puller: MealPuller): void {
  mealPullerRef.current = puller;
}

/* ------------------------------- Goals sync ------------------------------- */

export interface SyncedGoalsPayload {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl?: number;
  goalMode?: DailyGoals['goalMode'];
}

export interface ServerGoalsState {
  goalsKnown: boolean;
  goals: SyncedGoalsPayload | null;
  updatedAt: number;
}

export interface GoalsSyncState {
  syncedKey: string;
  localUpdatedAt: number;
  serverUpdatedAt: number;
}

const emptyGoalsSyncState = (): GoalsSyncState => ({ syncedKey: '', localUpdatedAt: 0, serverUpdatedAt: 0 });

const VALID_GOAL_MODES: readonly DailyGoals['goalMode'][] = ['cut', 'maintain', 'bulk'];

export function goalsPayload(goals: DailyGoals): SyncedGoalsPayload {
  return {
    caloriesKcal: Math.round(goals.caloriesKcal),
    proteinG: round1(goals.proteinG),
    carbsG: round1(goals.carbsG),
    fatG: round1(goals.fatG),
    waterMl: Math.round(goals.waterMl),
    goalMode: goals.goalMode,
  };
}

export function goalsKey(goals: Pick<SyncedGoalsPayload, 'caloriesKcal' | 'proteinG' | 'carbsG' | 'fatG' | 'waterMl' | 'goalMode'>): string {
  return JSON.stringify([
    Math.round(goals.caloriesKcal),
    round1(goals.proteinG),
    round1(goals.carbsG),
    round1(goals.fatG),
    goals.waterMl === undefined ? null : Math.round(goals.waterMl),
    goals.goalMode ?? 'maintain',
  ]);
}

function parseServerGoals(raw: unknown): ServerGoalsState | null {
  if (!isRecord(raw)) return null;
  if (raw.goalsKnown !== true) {
    return { goalsKnown: false, goals: null, updatedAt: 0 };
  }
  const g = raw.goals;
  if (
    !isRecord(g) ||
    typeof g.caloriesKcal !== 'number' ||
    !Number.isFinite(g.caloriesKcal) ||
    typeof g.proteinG !== 'number' ||
    !Number.isFinite(g.proteinG) ||
    typeof g.carbsG !== 'number' ||
    !Number.isFinite(g.carbsG) ||
    typeof g.fatG !== 'number' ||
    !Number.isFinite(g.fatG)
  ) {
    return null;
  }
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : 0;
  const waterMl = typeof g.waterMl === 'number' && Number.isFinite(g.waterMl) ? Math.round(g.waterMl) : undefined;
  const goalMode =
    typeof g.goalMode === 'string' && (VALID_GOAL_MODES as readonly string[]).includes(g.goalMode)
      ? (g.goalMode as DailyGoals['goalMode'])
      : undefined;
  return {
    goalsKnown: true,
    goals: {
      caloriesKcal: Math.round(g.caloriesKcal),
      proteinG: round1(g.proteinG),
      carbsG: round1(g.carbsG),
      fatG: round1(g.fatG),
      ...(waterMl !== undefined ? { waterMl } : {}),
      ...(goalMode !== undefined ? { goalMode } : {}),
    },
    updatedAt,
  };
}

export async function fetchServerGoals(options?: CloudRequestOptions): Promise<ServerGoalsState | null> {
  const response = await authedRequest('/api/goals', { method: 'GET' }, options);
  if (!response?.ok) return null;
  const raw: unknown = await response.json().catch(() => null);
  return parseServerGoals(raw);
}

/** Returns the server's saved updatedAt on success, or null to retry later. */
export async function sendGoals(
  goals: DailyGoals,
  updatedAt: number,
  options?: CloudRequestOptions,
): Promise<{ updatedAt: number; unsupported?: boolean } | null> {
  const response = await authedRequest(
    '/api/goals',
    { method: 'PUT', body: { ...goalsPayload(goals), updatedAt } },
    options,
  );
  if (!response) return null;
  if (response.status === 404) return { updatedAt: 0, unsupported: true };
  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as { updatedAt?: unknown } | null;
  const savedAt =
    typeof data?.updatedAt === 'number' && Number.isFinite(data.updatedAt) && data.updatedAt > 0
      ? data.updatedAt
      : updatedAt;
  return { updatedAt: savedAt };
}

function normalizeGoalsSyncState(raw: unknown): GoalsSyncState {
  if (!isRecord(raw)) return emptyGoalsSyncState();
  return {
    syncedKey: typeof raw.syncedKey === 'string' ? raw.syncedKey : '',
    localUpdatedAt: typeof raw.localUpdatedAt === 'number' && Number.isFinite(raw.localUpdatedAt) && raw.localUpdatedAt > 0 ? raw.localUpdatedAt : 0,
    serverUpdatedAt: typeof raw.serverUpdatedAt === 'number' && Number.isFinite(raw.serverUpdatedAt) && raw.serverUpdatedAt > 0 ? raw.serverUpdatedAt : 0,
  };
}

export interface GoalsSyncDeps {
  fetch: () => Promise<ServerGoalsState | null>;
  send: (goals: DailyGoals, updatedAt: number) => Promise<{ updatedAt: number; unsupported?: boolean } | null>;
  loadState: () => Promise<GoalsSyncState>;
  saveState: (state: GoalsSyncState) => Promise<void>;
  now?: () => number;
}

/** Keeps the person's daily goals copied to the server while the connector is on. */
export class GoalsSync {
  private on = false;
  private paused = false;
  private loaded = false;
  private state: GoalsSyncState = emptyGoalsSyncState();
  private pendingGoals: DailyGoals | null = null;
  private pendingForce = false;
  private loading: Promise<void> | null = null;
  private sending: Promise<void> | null = null;
  private round = 0;

  constructor(private readonly deps: GoalsSyncDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loading) {
      const { round } = this;
      this.loading = this.deps
        .loadState()
        .catch(() => emptyGoalsSyncState())
        .then((saved) => {
          if (round !== this.round) return;
          this.state = {
            syncedKey: this.state.localUpdatedAt > saved.localUpdatedAt ? this.state.syncedKey : saved.syncedKey,
            localUpdatedAt: Math.max(saved.localUpdatedAt, this.state.localUpdatedAt),
            serverUpdatedAt: Math.max(saved.serverUpdatedAt, this.state.serverUpdatedAt),
          };
          this.loaded = true;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    await this.loading;
  }

  private persist(): Promise<void> {
    if (!this.loaded) return Promise.resolve();
    return this.deps.saveState(this.state).catch(() => undefined);
  }

  async start(): Promise<void> {
    this.on = true;
    await this.ensureLoaded();
    if (this.pendingGoals && !this.paused) void this.flushPending();
  }

  async pause(): Promise<void> {
    this.paused = true;
    await this.sending;
  }

  resume(): void {
    this.paused = false;
    if (this.pendingGoals) void this.flushPending();
  }

  async stop(): Promise<void> {
    this.on = false;
    this.paused = false;
    this.loaded = false;
    this.round += 1;
    this.pendingGoals = null;
    this.pendingForce = false;
    this.state = emptyGoalsSyncState();
    await this.sending;
    await this.deps.saveState(emptyGoalsSyncState()).catch(() => undefined);
  }

  push(goals: DailyGoals, options?: { force?: boolean }): Promise<void> {
    if (!this.on) return Promise.resolve();
    const force = options?.force === true;
    const key = goalsKey(goals);
    if (!force && this.loaded && key === this.state.syncedKey && this.state.serverUpdatedAt > 0 && !this.pendingGoals) {
      return Promise.resolve();
    }
    this.pendingGoals = goals;
    this.pendingForce = this.pendingForce || force;
    this.state.localUpdatedAt = Math.max(this.now(), this.state.localUpdatedAt + 1, this.state.serverUpdatedAt + 1);
    void this.persist();
    return this.flushPending();
  }

  private flushPending(): Promise<void> {
    if (!this.on || this.paused || this.sending) return this.sending ?? Promise.resolve();
    const { round } = this;
    this.sending = (async () => {
      await this.ensureLoaded();
      while (this.on && !this.paused && round === this.round && this.pendingGoals) {
        const goals = this.pendingGoals;
        const force = this.pendingForce;
        this.pendingGoals = null;
        this.pendingForce = false;
        const key = goalsKey(goals);
        if (!force && key === this.state.syncedKey && this.state.serverUpdatedAt > 0) continue;
        const sentAt = this.state.localUpdatedAt || this.now();
        const result = await this.deps.send(goals, sentAt).catch(() => null);
        if (!this.on || round !== this.round) return;
        if (!result) {
          // Keep the newest pending goals for the next open/foreground retry.
          if (!this.pendingGoals) {
            this.pendingGoals = goals;
            this.pendingForce = force;
          }
          await this.persist();
          return;
        }
        if (result.unsupported) return;
        this.state.syncedKey = key;
        this.state.serverUpdatedAt = Math.max(this.state.serverUpdatedAt, result.updatedAt);
        await this.persist();
      }
    })().finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  /** Sends current goals when the server has none yet, is older, or holds different targets. */
  async sync(goals: DailyGoals): Promise<void> {
    if (!this.on || this.paused) return;
    await this.ensureLoaded();
    const { round } = this;
    if (!this.on || this.paused || round !== this.round) return;
    if (this.pendingGoals) {
      await this.flushPending();
      return;
    }
    const server = await this.deps.fetch().catch(() => null);
    if (!server || !this.on || this.paused || round !== this.round) return;
    const key = goalsKey(goals);
    const serverMatches =
      server.goalsKnown &&
      server.goals !== null &&
      server.updatedAt >= this.state.localUpdatedAt &&
      goalsKey(server.goals) === key;
    if (serverMatches) {
      if (this.state.syncedKey !== key || this.state.serverUpdatedAt !== server.updatedAt) {
        this.state.syncedKey = key;
        this.state.serverUpdatedAt = Math.max(this.state.serverUpdatedAt, server.updatedAt);
        await this.persist();
      }
      return;
    }
    this.state.localUpdatedAt = Math.max(this.state.localUpdatedAt, server.updatedAt + 1, this.now());
    this.pendingGoals = goals;
    this.pendingForce = true;
    await this.persist();
    await this.flushPending();
  }
}

export async function loadGoalsSyncState(): Promise<GoalsSyncState> {
  const { fs, uri } = await storageFile(GOALS_STATE_FILE);
  if (!(await fs.getInfoAsync(uri)).exists) return emptyGoalsSyncState();
  const saved: unknown = JSON.parse(await fs.readAsStringAsync(uri));
  return normalizeGoalsSyncState(saved);
}

export function saveGoalsSyncState(state: GoalsSyncState): Promise<void> {
  const empty = !state.syncedKey && state.localUpdatedAt === 0 && state.serverUpdatedAt === 0;
  const contents = JSON.stringify(state);
  const next = writingGoals.then(async () => {
    const { fs, uri } = await storageFile(GOALS_STATE_FILE);
    if (empty) await fs.deleteAsync(uri, { idempotent: true });
    else await fs.writeAsStringAsync(uri, contents);
  });
  writingGoals = next.catch(() => undefined);
  return next;
}

export const goalsSync = new GoalsSync({
  fetch: () => fetchServerGoals(),
  send: (goals, updatedAt) => sendGoals(goals, updatedAt),
  loadState: loadGoalsSyncState,
  saveState: saveGoalsSyncState,
});
