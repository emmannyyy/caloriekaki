/**
 * Adaptive expenditure (MacroFactor-style): smooth the scale with an EMA trend
 * weight, then back out real-world TDEE from intake vs. trend change.
 *
 * Weight logs persist locally via expo-secure-store (Keychain / Keystore),
 * with an in-memory fallback for Node / Jest.
 */

export interface WeightLogEntry {
  dateKey: string; // YYYY-MM-DD (SGT)
  weightKg: number;
  loggedAt: string; // ISO 8601
  /** Came from Apple Health, so it is never written back there. Missing when typed in here. */
  source?: 'health';
}

export interface AdaptiveTdeeEstimate {
  latestWeightKg: number | null;
  trendWeightKg: number | null;
  weeklyWeightDeltaKg: number | null;
  avgDailyIntakeKcal: number | null;
  estimatedTdeeKcal: number | null;
  suggestedDailyKcal: number | null;
  confidence: 'calibrating' | 'emerging' | 'confident';
  daysLogged: number;
  summaryText: string;
}

const KCAL_PER_KG = 7700;
const MIN_LOGS = 5;
const EMERGING_SPAN_DAYS = 6;
const CONFIDENT_SPAN_DAYS = 12;
const TDEE_CLAMP_KCAL = 600;
const SAFE_FLOOR_KCAL = 1200;

/* ------------------------------ pure maths ------------------------------ */

function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

function sortedUniqueByDate(entries: WeightLogEntry[]): WeightLogEntry[] {
  const byDate = new Map<string, WeightLogEntry>();
  for (const entry of entries) {
    if (!entry || !/^\d{4}-\d{2}-\d{2}$/.test(entry.dateKey) || !Number.isFinite(entry.weightKg)) continue;
    const prev = byDate.get(entry.dateKey);
    if (!prev || entry.loggedAt >= prev.loggedAt) byDate.set(entry.dateKey, entry);
  }
  return [...byDate.values()].sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0));
}

/**
 * Exponentially-smoothed trend weight, sorted by dateKey ascending.
 * The first weigh-in seeds the trend. When days are skipped the trend decays
 * towards the new reading as if each missing day carried the same alpha, so a
 * long gap trusts the new reading more.
 */
export function computeEmaTrend(
  entries: WeightLogEntry[],
  alpha = 0.25,
): Array<{ dateKey: string; rawKg: number; trendKg: number }> {
  const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0.01, alpha)) : 0.25;
  const sorted = sortedUniqueByDate(entries);
  const out: Array<{ dateKey: string; rawKg: number; trendKg: number }> = [];
  let trend: number | null = null;
  let prevDay = 0;
  for (const entry of sorted) {
    const day = dayNumber(entry.dateKey);
    if (trend === null) {
      trend = entry.weightKg;
    } else {
      const gap = Math.max(1, day - prevDay);
      const effective = 1 - Math.pow(1 - a, gap);
      trend = trend + effective * (entry.weightKg - trend);
    }
    prevDay = day;
    out.push({ dateKey: entry.dateKey, rawKg: entry.weightKg, trendKg: Math.round(trend * 100) / 100 });
  }
  return out;
}

function regressionSlopePerDay(points: Array<{ day: number; kg: number }>): number {
  const n = points.length;
  const meanX = points.reduce((a, p) => a + p.day, 0) / n;
  const meanY = points.reduce((a, p) => a + p.kg, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.day - meanX) * (p.kg - meanY);
    den += (p.day - meanX) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function computeAdaptiveTdee(params: {
  weights: WeightLogEntry[];
  dailyIntakes: Array<{ dateKey: string; calories: number }>;
  baselineTdeeKcal: number;
  targetWeeklyRateKg: number;
}): AdaptiveTdeeEstimate {
  const { baselineTdeeKcal, targetWeeklyRateKg } = params;
  const trend = computeEmaTrend(params.weights);
  const latest = trend.length ? trend[trend.length - 1] : null;
  const daysLogged = trend.length;

  const empty: AdaptiveTdeeEstimate = {
    latestWeightKg: latest ? latest.rawKg : null,
    trendWeightKg: latest ? latest.trendKg : null,
    weeklyWeightDeltaKg: null,
    avgDailyIntakeKcal: null,
    estimatedTdeeKcal: null,
    suggestedDailyKcal: null,
    confidence: 'calibrating',
    daysLogged,
    summaryText: '',
  };

  // Intake per day (a day logged twice is summed upstream; here last-wins would
  // hide meals, so merge duplicates by summing).
  const intakeByDay = new Map<string, number>();
  for (const row of params.dailyIntakes) {
    if (!row || !Number.isFinite(row.calories) || row.calories <= 0) continue;
    intakeByDay.set(row.dateKey, (intakeByDay.get(row.dateKey) ?? 0) + row.calories);
  }

  if (trend.length < MIN_LOGS || intakeByDay.size < MIN_LOGS) {
    const needWeights = Math.max(0, MIN_LOGS - trend.length);
    const needMeals = Math.max(0, MIN_LOGS - intakeByDay.size);
    return {
      ...empty,
      summaryText:
        `Calibrating: log ${needWeights > 0 ? `${needWeights} more weigh-in${needWeights === 1 ? '' : 's'}` : ''}` +
        `${needWeights > 0 && needMeals > 0 ? ' and ' : ''}` +
        `${needMeals > 0 ? `${needMeals} more day${needMeals === 1 ? '' : 's'} of meals` : ''}` +
        ` to unlock your adaptive calorie target.`,
    };
  }

  const firstDay = dayNumber(trend[0].dateKey);
  const lastDay = dayNumber(trend[trend.length - 1].dateKey);
  const spanDays = lastDay - firstDay;
  if (spanDays < EMERGING_SPAN_DAYS) {
    return {
      ...empty,
      summaryText: `Calibrating: weigh-ins span ${spanDays} day${spanDays === 1 ? '' : 's'}; need at least ${EMERGING_SPAN_DAYS + 1} days of history.`,
    };
  }

  // Weekly change: least-squares slope across the window. An EMA lags a steady
  // slope while it warms up (it would under-read a 0.5 kg/week cut as ~0.3),
  // whereas a regression line over the same readings is unbiased and still
  // robust to single-day water noise.
  const weeklyDelta = regressionSlopePerDay(trend.map((t) => ({ day: dayNumber(t.dateKey), kg: t.rawKg }))) * 7;

  // Average intake over the same window (only days that were actually logged).
  let intakeSum = 0;
  let intakeDays = 0;
  for (const [dateKey, kcal] of intakeByDay) {
    const d = dayNumber(dateKey);
    if (d >= firstDay && d <= lastDay) {
      intakeSum += kcal;
      intakeDays++;
    }
  }
  if (intakeDays < MIN_LOGS) {
    return { ...empty, weeklyWeightDeltaKg: round1(weeklyDelta), summaryText: 'Calibrating: log meals on more of your weigh-in days.' };
  }
  const avgIntake = Math.round(intakeSum / intakeDays);

  const rawTdee = avgIntake - (weeklyDelta * KCAL_PER_KG) / 7;
  const lo = baselineTdeeKcal - TDEE_CLAMP_KCAL;
  const hi = baselineTdeeKcal + TDEE_CLAMP_KCAL;
  const estimatedTdee = Math.round(Math.min(hi, Math.max(lo, rawTdee)));
  const suggested = Math.max(SAFE_FLOOR_KCAL, Math.round(estimatedTdee + (targetWeeklyRateKg * KCAL_PER_KG) / 7));
  const confidence: AdaptiveTdeeEstimate['confidence'] = spanDays >= CONFIDENT_SPAN_DAYS ? 'confident' : 'emerging';

  const diff = estimatedTdee - baselineTdeeKcal;
  const diffText =
    Math.abs(diff) < 50
      ? 'right on your formula estimate'
      : `${Math.abs(diff)} kcal ${diff > 0 ? 'above' : 'below'} your formula estimate`;
  const trendText =
    Math.abs(weeklyDelta) < 0.05 ? 'holding steady' : `${weeklyDelta < 0 ? 'losing' : 'gaining'} ${Math.abs(round1(weeklyDelta))} kg/week`;

  return {
    latestWeightKg: latest!.rawKg,
    trendWeightKg: latest!.trendKg,
    weeklyWeightDeltaKg: round1(weeklyDelta),
    avgDailyIntakeKcal: avgIntake,
    estimatedTdeeKcal: estimatedTdee,
    suggestedDailyKcal: suggested,
    confidence,
    daysLogged,
    summaryText:
      `Your trend weight is ${trendText}. Real expenditure is about ${estimatedTdee} kcal/day (${diffText}). ` +
      `Aim for ${suggested} kcal/day${confidence === 'emerging' ? ' (early estimate, improves with more days)' : ''}.`,
  };
}

/* ------------------------------ persistence ----------------------------- */

const STORE_KEY = 'caloriekaki.weight_logs';
/** Health-imported weights stay on this phone only (excluded from backups). */
const HEALTH_STORE_KEY = 'caloriekaki.weight_logs.health';
const CHUNK = 1800; // stay under SecureStore's ~2KB per-value guidance
const memory = new Map<string, string>();

type SecureStoreOptions = { keychainAccessible?: number };

type SecureStoreModule = {
  getItemAsync: (key: string, options?: SecureStoreOptions) => Promise<string | null>;
  setItemAsync: (key: string, value: string, options?: SecureStoreOptions) => Promise<void>;
  deleteItemAsync: (key: string, options?: SecureStoreOptions) => Promise<void>;
  WHEN_UNLOCKED_THIS_DEVICE_ONLY?: number;
};

async function loadSecureStore(): Promise<SecureStoreModule | null> {
  try {
    const mod = (await import('expo-secure-store')) as Partial<SecureStoreModule> & { isAvailableAsync?: () => Promise<boolean> };
    if (mod.isAvailableAsync && !(await mod.isAvailableAsync())) return null;
    if (typeof mod.getItemAsync === 'function' && typeof mod.setItemAsync === 'function' && typeof mod.deleteItemAsync === 'function') {
      return mod as SecureStoreModule;
    }
  } catch {
    // Node / Jest: no native module.
  }
  return null;
}

function storeOptions(store: SecureStoreModule, thisDeviceOnly: boolean): SecureStoreOptions | undefined {
  if (!thisDeviceOnly || store.WHEN_UNLOCKED_THIS_DEVICE_ONLY === undefined) return undefined;
  return { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
}

/** "3" is three chunks saved by an older version. "3:b" is three chunks in set b. */
function parsePointer(raw: string | null): { count: number; set: string } {
  const [count, set = ''] = (raw ?? '').split(':');
  return { count: parseInt(count, 10) || 0, set };
}
const chunkKey = (key: string, set: string, i: number) => (set ? `${key}.${set}.${i}` : `${key}.${i}`);

/** What was saved is damaged, as opposed to the phone refusing to hand it over just now. */
class DamagedLogError extends Error {
  constructor() {
    super('Your weight history could not be read.');
  }
}

/** Throws when the phone won't give it up, or a piece is missing. Null only when nothing was ever saved. */
async function readChunked(key: string, whatsLeft = false, thisDeviceOnly = false): Promise<string | null> {
  const store = await loadSecureStore();
  if (!store) return memory.get(key) ?? null;
  const opts = storeOptions(store, thisDeviceOnly);
  const { count, set } = parsePointer(await store.getItemAsync(`${key}.n`, opts));
  let out = '';
  for (let i = 0; i < count; i++) {
    const chunk = await store.getItemAsync(chunkKey(key, set, i), opts);
    if (chunk === null && !whatsLeft) throw new DamagedLogError();
    out += chunk ?? '';
  }
  return count > 0 ? out : null;
}

/** Writes a second set beside the first and only then points to it, so stopping halfway leaves the old one whole. */
async function writeChunked(key: string, value: string, thisDeviceOnly = false): Promise<void> {
  const store = await loadSecureStore();
  if (!store) {
    memory.set(key, value);
    return;
  }
  const opts = storeOptions(store, thisDeviceOnly);
  const old = parsePointer(await store.getItemAsync(`${key}.n`, opts));
  const set = old.set === 'a' ? 'b' : 'a';
  const count = Math.ceil(value.length / CHUNK);
  for (let i = 0; i < count; i++) await store.setItemAsync(chunkKey(key, set, i), value.slice(i * CHUNK, (i + 1) * CHUNK), opts);
  await store.setItemAsync(`${key}.n`, `${count}:${set}`, opts);
  for (let i = 0; i < old.count; i++) await store.deleteItemAsync(chunkKey(key, old.set, i), opts).catch(() => undefined);
}

function isWeightLog(value: unknown): value is WeightLogEntry {
  const v = value as WeightLogEntry;
  return !!v && typeof v.dateKey === 'string' && typeof v.weightKg === 'number' && Number.isFinite(v.weightKg) && typeof v.loggedAt === 'string';
}

export function sgtTodayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

let last: Promise<unknown> = Promise.resolve();
/** One at a time: a weight typed during an import must not be built on a list that is about to change. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = last.then(job, job);
  last = next.catch(() => undefined);
  return next;
}

async function readStoreLogs(key: string, thisDeviceOnly: boolean): Promise<WeightLogEntry[]> {
  const raw = await readChunked(key, false, thisDeviceOnly);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new DamagedLogError();
  }
  if (!Array.isArray(parsed)) throw new DamagedLogError();
  return sortedUniqueByDate(parsed.filter(isWeightLog));
}

/** Older versions could leave two saves mixed together. Every whole entry in there is still good. */
async function readStoreLogsToChange(key: string, thisDeviceOnly: boolean): Promise<WeightLogEntry[]> {
  try {
    return await readStoreLogs(key, thisDeviceOnly);
  } catch (error) {
    if (!(error instanceof DamagedLogError)) throw error;
    const raw = (await readChunked(key, true, thisDeviceOnly)) ?? '';
    const whole = (raw.match(/\{[^{}]*\}/g) ?? []).flatMap((text) => {
      try {
        const entry: unknown = JSON.parse(text);
        return isWeightLog(entry) ? [entry] : [];
      } catch {
        return [];
      }
    });
    return sortedUniqueByDate(whole);
  }
}

/** Merges hand-typed and Health-imported weigh-ins; hand-typed always wins on the same day. */
function mergeWeightLists(typed: WeightLogEntry[], health: WeightLogEntry[]): WeightLogEntry[] {
  const byDate = new Map<string, WeightLogEntry>();
  for (const entry of health) byDate.set(entry.dateKey, entry);
  for (const entry of typed) byDate.set(entry.dateKey, entry);
  return [...byDate.values()].sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0));
}

/**
 * Moves any legacy Health-imported weights out of the backed-up main store into
 * the this-device-only health store: copy -> verify -> rewrite main.
 * Safe to interrupt and idempotent to run twice.
 */
async function readSplitLogs(rescueDamaged: boolean): Promise<{ typed: WeightLogEntry[]; health: WeightLogEntry[] }> {
  const readFn = rescueDamaged ? readStoreLogsToChange : readStoreLogs;
  const mainAll = await readFn(STORE_KEY, false);
  const existingHealth = await readFn(HEALTH_STORE_KEY, true);

  const legacyHealth = mainAll.filter((entry) => entry.source === 'health');
  if (legacyHealth.length === 0) {
    return { typed: mainAll, health: existingHealth };
  }

  const typedOnly = mainAll.filter((entry) => entry.source !== 'health');
  const nextHealth = sortedUniqueByDate([...existingHealth, ...legacyHealth]);
  // 1. Copy to this-device-only health store.
  await writeChunked(HEALTH_STORE_KEY, JSON.stringify(nextHealth), true);
  // 2. Verify every migrated date is present in health store before touching main.
  const verified = await readStoreLogs(HEALTH_STORE_KEY, true);
  const verifiedDates = new Set(verified.map((entry) => entry.dateKey));
  if (legacyHealth.some((entry) => !verifiedDates.has(entry.dateKey))) {
    throw new Error('Health weight migration verification failed.');
  }
  // 3. Rewrite main store with hand-typed weights only.
  await writeChunked(STORE_KEY, JSON.stringify(typedOnly), false);
  return { typed: typedOnly, health: verified };
}

/** All weight logs, oldest first. Throws when they can't be read, which is not the same as having none. */
export async function listWeightLogs(): Promise<WeightLogEntry[]> {
  return inTurn(async () => {
    const { typed, health } = await readSplitLogs(false);
    return mergeWeightLists(typed, health);
  });
}

/** Insert or replace the weigh-in for `dateKey` (default: today in SGT). One from Health never replaces a day that has one. */
export async function upsertWeightLog(weightKg: number, dateKey: string = sgtTodayKey(), source?: 'health'): Promise<WeightLogEntry[]> {
  if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) throw new Error('Weight must be between 20 and 400 kg.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error('dateKey must be YYYY-MM-DD.');
  return inTurn(async () => {
    const { typed, health } = await readSplitLogs(true);
    const merged = mergeWeightLists(typed, health);
    if (source === 'health') {
      if (merged.some((log) => log.dateKey === dateKey)) return merged;
      const nextHealth = sortedUniqueByDate([
        ...health.filter((log) => log.dateKey !== dateKey),
        { dateKey, weightKg: Math.round(weightKg * 10) / 10, loggedAt: new Date().toISOString(), source: 'health' },
      ]);
      await writeChunked(HEALTH_STORE_KEY, JSON.stringify(nextHealth), true);
      return mergeWeightLists(typed, nextHealth);
    }
    const nextTyped = sortedUniqueByDate([
      ...typed.filter((log) => log.dateKey !== dateKey),
      { dateKey, weightKg: Math.round(weightKg * 10) / 10, loggedAt: new Date().toISOString() },
    ]);
    await writeChunked(STORE_KEY, JSON.stringify(nextTyped), false);
    let nextHealth = health;
    if (health.some((log) => log.dateKey === dateKey)) {
      nextHealth = health.filter((log) => log.dateKey !== dateKey);
      await writeChunked(HEALTH_STORE_KEY, JSON.stringify(nextHealth), true);
    }
    return mergeWeightLists(nextTyped, nextHealth);
  });
}

export async function deleteWeightLog(dateKey: string): Promise<WeightLogEntry[]> {
  return inTurn(async () => {
    const { typed, health } = await readSplitLogs(true);
    const nextTyped = typed.filter((log) => log.dateKey !== dateKey);
    const nextHealth = health.filter((log) => log.dateKey !== dateKey);
    if (nextTyped.length !== typed.length) {
      await writeChunked(STORE_KEY, JSON.stringify(nextTyped), false);
    }
    if (nextHealth.length !== health.length) {
      await writeChunked(HEALTH_STORE_KEY, JSON.stringify(nextHealth), true);
    }
    return mergeWeightLists(nextTyped, nextHealth);
  });
}

/** Deletes every weigh-in, readable or not. */
export async function clearWeightLogs(): Promise<void> {
  return inTurn(async () => {
    await writeChunked(STORE_KEY, '[]', false);
    await writeChunked(HEALTH_STORE_KEY, '[]', true);
  });
}
