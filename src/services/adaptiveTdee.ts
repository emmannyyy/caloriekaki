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
const CHUNK = 1800; // stay under SecureStore's ~2KB per-value guidance
const memory = new Map<string, string>();

type SecureStoreModule = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

async function loadSecureStore(): Promise<SecureStoreModule | null> {
  try {
    const mod = (await import('expo-secure-store')) as Partial<SecureStoreModule>;
    if (typeof mod.getItemAsync === 'function' && typeof mod.setItemAsync === 'function' && typeof mod.deleteItemAsync === 'function') {
      return mod as SecureStoreModule;
    }
  } catch {
    // Node / Jest: no native module.
  }
  return null;
}

async function readChunked(key: string): Promise<string | null> {
  const store = await loadSecureStore();
  if (store) {
    try {
      const countRaw = await store.getItemAsync(`${key}.n`);
      const count = countRaw ? parseInt(countRaw, 10) : 0;
      if (count > 0) {
        let out = '';
        for (let i = 0; i < count; i++) out += (await store.getItemAsync(`${key}.${i}`)) ?? '';
        return out;
      }
    } catch {
      // fall through to memory
    }
  }
  return memory.get(key) ?? null;
}

async function writeChunked(key: string, value: string): Promise<void> {
  const store = await loadSecureStore();
  if (store) {
    try {
      const oldCount = parseInt((await store.getItemAsync(`${key}.n`)) ?? '0', 10) || 0;
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK) chunks.push(value.slice(i, i + CHUNK));
      for (let i = 0; i < chunks.length; i++) await store.setItemAsync(`${key}.${i}`, chunks[i]);
      for (let i = chunks.length; i < oldCount; i++) await store.deleteItemAsync(`${key}.${i}`);
      await store.setItemAsync(`${key}.n`, String(chunks.length));
      memory.delete(key);
      return;
    } catch {
      // fall through to memory
    }
  }
  memory.set(key, value);
}

function isWeightLog(value: unknown): value is WeightLogEntry {
  const v = value as WeightLogEntry;
  return !!v && typeof v.dateKey === 'string' && typeof v.weightKg === 'number' && Number.isFinite(v.weightKg) && typeof v.loggedAt === 'string';
}

export function sgtTodayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** All weight logs, oldest first. */
export async function listWeightLogs(): Promise<WeightLogEntry[]> {
  const raw = await readChunked(STORE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? sortedUniqueByDate(parsed.filter(isWeightLog)) : [];
  } catch {
    return [];
  }
}

/** Insert or replace the weigh-in for `dateKey` (default: today in SGT). */
export async function upsertWeightLog(weightKg: number, dateKey: string = sgtTodayKey(), source?: 'health'): Promise<WeightLogEntry[]> {
  if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) throw new Error('Weight must be between 20 and 400 kg.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error('dateKey must be YYYY-MM-DD.');
  const logs = (await listWeightLogs()).filter((log) => log.dateKey !== dateKey);
  logs.push({ dateKey, weightKg: Math.round(weightKg * 10) / 10, loggedAt: new Date().toISOString(), ...(source ? { source } : {}) });
  const next = sortedUniqueByDate(logs);
  await writeChunked(STORE_KEY, JSON.stringify(next));
  return next;
}

export async function deleteWeightLog(dateKey: string): Promise<WeightLogEntry[]> {
  const next = (await listWeightLogs()).filter((log) => log.dateKey !== dateKey);
  await writeChunked(STORE_KEY, JSON.stringify(next));
  return next;
}
