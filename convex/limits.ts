/** Checks on what callers may send to the routes that don't use AI. No database here. */

type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A problem with the request that the caller can be told about. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

export const LIMITS = {
  title: 200,
  notes: 2000,
  items: 40,
  /** One meal's item list as saved, in bytes. */
  itemsBytes: 12_000,
  itemName: 200,
  itemLabel: 200,
  habitName: 80,
  memory: 1000,
  memoriesPerPerson: 200,
  mealsPerPerson: 8000,
  mealsPerDate: 100,
  mealChangesDefaultLimit: 50,
  mealChangesMaxLimit: 100,
  habitLogsPerPerson: 8000,
  habitsPerDate: 50,
  tokensPerPerson: 10,
  /** Requests a minute from one person. AI has a tighter limit of its own as well. */
  requestsPerMinute: 120,
  /** The same from everyone on one network, outside AI. A hundred people opening the app together make about 700. */
  networkRequestsPerMinute: 1200,
  /** Requests a minute from one network that have no valid token, or ask AI for something malformed. */
  badRequestsPerMinute: 300,
  writesPerMinute: 60,
  writesPerDay: 1000,
  /** Without a paid plan. A busy day of logging is about 30. */
  freeWritesPerDay: 150,
  /** Everyone without a paid plan on one network. */
  networkWritesPerDay: 3000,
  /** Bytes one person can read a day. Syncing a year of meals takes about 1 MB. */
  freeReadBytesPerDay: 20_000_000,
  paidReadBytesPerDay: 200_000_000,
  /** Everyone without a paid plan on one network. */
  networkReadBytesPerDay: 500_000_000,
  /** Replies up to this size aren't added up, so ordinary requests don't gain a write. */
  smallReplyBytes: 4096,
  exportsPerDay: 10,
  claimsPerHour: 20,
  attestChallengesPerHour: 10,
  /** Requests a minute from one network to routes that need no token. */
  publicPerMinute: 120,
} as const;

/** How old a token's `lastUsedAt` can be before it is written again. */
export const TOKEN_TOUCH_MS = 60 * 60 * 1000;
/** A connector token nobody has used for this long stops working. */
export const CONNECTOR_UNUSED_MS = 90 * 24 * 60 * 60 * 1000;

/** Reads a JSON body of at most `maxChars`. An empty body reads as null. */
export async function readJson(request: Request, maxChars: number): Promise<unknown> {
  const tooLarge = () => new RequestError(413, 'Request too large');
  if (Number(request.headers.get('content-length')) > maxChars * 4) throw tooLarge();
  const text = await request.text();
  if (text.length > maxChars) throw tooLarge();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError(400, 'Invalid JSON body');
  }
}

/**
 * One key per network. A home or phone gets a whole /64 of IPv6 addresses, so
 * only the first half says who it is.
 */
export function networkKey(ip: string | null | undefined): string {
  const address = (ip ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const mapped = /^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (mapped) return mapped[1];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return address;
  if (!/^[0-9a-f:.]{2,45}$/.test(address) || !address.includes(':')) return 'unknown';
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const gap = address.includes('::') ? Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0') : [];
  const groups = [...left, ...gap, ...right].slice(0, 4).map((group) => (parseInt(group, 16) || 0).toString(16));
  // ::ffff:a.b.c.d written in hex.
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(address)) {
    const [high, low] = address.split(':').slice(-2).map((group) => parseInt(group, 16));
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
  }
  return `${groups.join(':')}::/64`;
}

/** The /48 an IPv6 network sits in, which one customer can hold all of. Null for IPv4. */
export function widerNetwork(network: string): string | null {
  return network.endsWith('::/64') ? `${network.slice(0, -5).split(':').slice(0, 3).join(':')}::/48` : null;
}

/**
 * One limit for a network, and twice that for the /48 around it. None when the
 * network isn't known, so the people there don't end up sharing one limit.
 */
export function networkLimits(name: string, network: string, limit: number): Array<{ key: string; limit: number }> {
  if (network === 'unknown') return [];
  const wider = widerNetwork(network);
  return [{ key: `${name}:${network}`, limit }, ...(wider ? [{ key: `${name}:${wider}`, limit: 2 * limit }] : [])];
}

export function readDateKey(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value);
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  const real = Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text;
  if (!real || time < Date.parse('2000-01-01') || time > Date.now() + 400 * 86_400_000) {
    throw new RequestError(400, 'The date must be a real day written as YYYY-MM-DD');
  }
  return text;
}

function readAmount(value: unknown, name: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) {
    throw new RequestError(400, `${name} must be a number from 0 to ${max}`);
  }
  return value;
}

export interface MealItemInput {
  name: string;
  matchedFoodId?: string;
  portionLabel?: string;
  portionMultiplier?: number;
  grams?: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  source?: string;
  sourceLabel?: string;
  uncertaintyPct?: number;
}

function readItem(raw: unknown): MealItemInput {
  if (!isRecord(raw) || typeof raw.name !== 'string' || !raw.name.trim()) throw new RequestError(400, 'Every item needs a name');
  const text = (key: string, max: number) =>
    typeof raw[key] === 'string' && raw[key] ? { [key]: (raw[key] as string).slice(0, max) } : {};
  const amount = (key: string, max: number) =>
    raw[key] === undefined || raw[key] === null ? {} : { [key]: readAmount(raw[key], key, max) };
  const portionLabel = raw.portionLabel ?? raw.portion_label;
  return {
    name: raw.name.trim().slice(0, LIMITS.itemName),
    calories: readAmount(raw.calories ?? raw.kcal, 'calories', 20_000),
    proteinG: readAmount(raw.proteinG ?? raw.protein_g, 'proteinG', 5000),
    carbsG: readAmount(raw.carbsG ?? raw.carbs_g, 'carbsG', 5000),
    fatG: readAmount(raw.fatG ?? raw.fat_g, 'fatG', 5000),
    ...amount('grams', 50_000),
    ...amount('portionMultiplier', 1000),
    ...amount('uncertaintyPct', 1000),
    ...text('matchedFoodId', 100),
    ...(typeof portionLabel === 'string' && portionLabel ? { portionLabel: portionLabel.slice(0, LIMITS.itemLabel) } : {}),
    ...text('source', 100),
    ...text('sourceLabel', LIMITS.itemLabel),
  };
}

function readItems(raw: unknown[]): MealItemInput[] {
  if (raw.length > LIMITS.items) throw new RequestError(400, `A meal can have at most ${LIMITS.items} items`);
  const bytes = (items: MealItemInput[]) => new TextEncoder().encode(JSON.stringify(items)).length;
  const items = raw.map(readItem);
  if (bytes(items) <= LIMITS.itemsBytes) return items;
  // Labels are only for show, so they go before the meal is refused.
  const short = items.map(({ portionLabel: _portion, sourceLabel: _source, ...item }) => item);
  if (bytes(short) > LIMITS.itemsBytes) throw new RequestError(413, 'That meal is too large');
  return short;
}

export interface MealFields {
  title?: string;
  mealType?: string;
  dateKey?: string;
  notes?: string;
  items?: MealItemInput[];
}

/** The meal fields present in a request. Long text is shortened; wrong numbers are refused. */
export function readMealFields(raw: unknown): MealFields {
  if (!isRecord(raw)) throw new RequestError(400, 'A meal is required');
  const rawMealType = raw.meal_type ?? raw.mealType;
  const mealType = rawMealType === undefined ? undefined : String(rawMealType).trim().toLowerCase();
  if (mealType !== undefined && !['breakfast', 'lunch', 'dinner', 'snack'].includes(mealType)) {
    throw new RequestError(400, 'meal_type must be breakfast, lunch, dinner or snack');
  }
  if (raw.items !== undefined && !Array.isArray(raw.items)) throw new RequestError(400, 'items must be a list');
  const dateKey = readDateKey(raw.date_key ?? raw.dateKey ?? raw.date);
  return {
    ...(typeof raw.title === 'string' && raw.title.trim() ? { title: raw.title.trim().slice(0, LIMITS.title) } : {}),
    ...(mealType !== undefined ? { mealType } : {}),
    ...(dateKey ? { dateKey } : {}),
    ...(typeof raw.notes === 'string' ? { notes: raw.notes.slice(0, LIMITS.notes) } : {}),
    ...(Array.isArray(raw.items) ? { items: readItems(raw.items) } : {}),
  };
}

export type ChangeCursor =
  | { kind: 'start' }
  | { kind: 'legacy'; createdAt: number; mealId: string }
  | { kind: 'seq'; seq: number };

export function readChangeCursor(value: string | null | undefined): ChangeCursor {
  const text = (value ?? '').trim();
  if (!text || text === '0') return { kind: 'start' };
  const seqMatch = /^s:(\d{1,16})$/.exec(text);
  if (seqMatch) return { kind: 'seq', seq: Number(seqMatch[1]) };
  const legacyMatch = /^l:(\d{1,16}):([\w.:-]{1,128})$/.exec(text);
  if (legacyMatch) return { kind: 'legacy', createdAt: Number(legacyMatch[1]), mealId: legacyMatch[2] };
  throw new RequestError(400, 'Invalid cursor');
}

export function readChangesLimit(value: string | null | undefined): number {
  if (value === null || value === undefined || !value.trim()) return LIMITS.mealChangesDefaultLimit;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return LIMITS.mealChangesDefaultLimit;
  return Math.min(LIMITS.mealChangesMaxLimit, Math.max(1, Math.floor(parsed)));
}

export function readClientId(value: unknown, label = 'clientId'): string {
  if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) throw new RequestError(400, `Invalid ${label}`);
  return value;
}

export interface GoalsFields {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl?: number;
  goalMode?: 'cut' | 'maintain' | 'bulk';
  updatedAt?: number;
}

export function readGoalsFields(raw: unknown): GoalsFields {
  if (!isRecord(raw)) throw new RequestError(400, 'Goals are required');
  const caloriesKcal = Math.round(readAmount(raw.caloriesKcal, 'caloriesKcal', 15_000));
  if (caloriesKcal < 500) throw new RequestError(400, 'caloriesKcal must be a number from 500 to 15000');
  const proteinG = Math.round(readAmount(raw.proteinG, 'proteinG', 1000) * 10) / 10;
  const carbsG = Math.round(readAmount(raw.carbsG, 'carbsG', 2000) * 10) / 10;
  const fatG = Math.round(readAmount(raw.fatG, 'fatG', 1000) * 10) / 10;
  const waterMl =
    raw.waterMl === undefined || raw.waterMl === null
      ? undefined
      : Math.round(readAmount(raw.waterMl, 'waterMl', 20_000));
  let goalMode: 'cut' | 'maintain' | 'bulk' | undefined;
  if (raw.goalMode !== undefined && raw.goalMode !== null) {
    if (raw.goalMode !== 'cut' && raw.goalMode !== 'maintain' && raw.goalMode !== 'bulk') {
      throw new RequestError(400, 'goalMode must be cut, maintain or bulk');
    }
    goalMode = raw.goalMode;
  }
  let updatedAt: number | undefined;
  if (raw.updatedAt !== undefined && raw.updatedAt !== null) {
    if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt) || raw.updatedAt <= 0) {
      throw new RequestError(400, 'updatedAt must be a positive timestamp');
    }
    updatedAt = Math.floor(raw.updatedAt);
  }
  return {
    caloriesKcal,
    proteinG,
    carbsG,
    fatG,
    ...(waterMl !== undefined ? { waterMl } : {}),
    ...(goalMode !== undefined ? { goalMode } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

export function readHabitDelta(value: unknown): number {
  if (value === undefined || value === null) return 1;
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 10_000) {
    throw new RequestError(400, 'delta must be a number from -10000 to 10000');
  }
  return value;
}
