import {
  evaluateConditionsVerdict,
  parseDataGovConditions,
  type DataGovPayloads,
} from '../engine/conditions';
import type { ConditionsVerdict, LatLng } from '../types';

const BASE_URL = 'https://api-open.data.gov.sg/v2/real-time/api';
const CACHE_TTL_MS = 8 * 60 * 1000;
const GENERIC_HEADERS = {
  'User-Agent': 'SingaporeRunningGuide/1.0',
  Accept: 'application/json',
};

let cachedPayloads: DataGovPayloads | null = null;
let cachedAtMs = 0;
let inFlight: Promise<DataGovPayloads> | null = null;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function fetchJsonWithRetry(url: string): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
      try {
        const resp = await fetch(url, {
          headers: GENERIC_HEADERS,
          signal: controller?.signal,
        });
        if (resp.status === 429 && attempt === 0) {
          await sleep(1600);
          continue;
        }
        if (!resp.ok) return undefined;
        return await resp.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      if (attempt === 0) await sleep(600);
    }
  }
  return undefined;
}

/**
 * Fetches island-wide weather, rainfall, WBGT, temperature, humidity, PSI and UV
 * from data.gov.sg with NO user coordinates sent over the network.
 */
async function fetchAllIslandFeeds(forceRefresh = false): Promise<DataGovPayloads> {
  if (!forceRefresh && cachedPayloads && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return cachedPayloads;
  }
  if (inFlight && !forceRefresh) return inFlight;

  inFlight = (async () => {
    // Stagger unkeyed requests in two small groups to avoid data.gov.sg 429 bursts.
    const [twoHrForecast, rainfall, wbgt] = await Promise.all([
      fetchJsonWithRetry(`${BASE_URL}/two-hr-forecast`),
      fetchJsonWithRetry(`${BASE_URL}/rainfall`),
      fetchJsonWithRetry(`${BASE_URL}/weather?api=wbgt`),
    ]);
    await sleep(350);
    const [psi, uv, airTemperature, relativeHumidity] = await Promise.all([
      fetchJsonWithRetry(`${BASE_URL}/psi`),
      fetchJsonWithRetry(`${BASE_URL}/uv`),
      fetchJsonWithRetry(`${BASE_URL}/air-temperature`),
      fetchJsonWithRetry(`${BASE_URL}/relative-humidity`),
    ]);

    const payloads: DataGovPayloads = {
      twoHrForecast,
      rainfall,
      wbgt,
      psi,
      uv,
      airTemperature,
      relativeHumidity,
    };
    const anyOk = Object.values(payloads).some((v) => v !== undefined);
    if (anyOk) {
      cachedPayloads = payloads;
      cachedAtMs = Date.now();
    }
    return payloads;
  })().finally(() => {
    inFlight = null;
  });

  return inFlight;
}

/**
 * Returns live conditions and a plain-English verdict for `targetCoord` (usually a
 * library route's start point). Nearest-station matching happens strictly on the phone.
 */
export async function getConditionsForPoint(
  targetCoord: LatLng,
  options: { forceRefresh?: boolean } = {},
): Promise<ConditionsVerdict> {
  const payloads = await fetchAllIslandFeeds(Boolean(options.forceRefresh));
  const nowMs = Date.now();
  const conditions = parseDataGovConditions(payloads, targetCoord, nowMs);
  return evaluateConditionsVerdict(conditions, nowMs);
}

export function clearConditionsCache(): void {
  cachedPayloads = null;
  cachedAtMs = 0;
}
