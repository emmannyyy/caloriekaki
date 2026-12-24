import type { ConditionsVerdict, LatLng, LiveConditions } from '../types';
import { haversineMeters } from './polyline';

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
const SINGAPORE_CENTRE: LatLng = { lat: 1.3521, lng: 103.8198 };

export interface DataGovPayloads {
  twoHrForecast?: unknown;
  rainfall?: unknown;
  wbgt?: unknown;
  airTemperature?: unknown;
  relativeHumidity?: unknown;
  psi?: unknown;
  uv?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function getSgtHour(nowMs: number): number {
  return new Date(nowMs + SGT_OFFSET_MS).getUTCHours();
}

function pickNearestStationValue(
  payload: unknown,
  target: LatLng,
): { name: string; value: number } | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (!data) return null;
  const stations = Array.isArray(data.stations) ? data.stations : [];
  const readings = Array.isArray(data.readings) ? data.readings : [];
  const latest = asRecord(readings[0]);
  const readingData = Array.isArray(latest?.data) ? latest!.data : [];

  const valuesById = new Map<string, number>();
  for (const row of readingData) {
    const r = asRecord(row);
    const id = typeof r?.stationId === 'string' ? r.stationId : null;
    const val = toNumber(r?.value);
    if (id && val !== null) valuesById.set(id, val);
  }

  let best: { name: string; value: number; dist: number } | null = null;
  for (const st of stations) {
    const s = asRecord(st);
    const id = typeof s?.id === 'string' ? s.id : null;
    const loc = asRecord(s?.location);
    const lat = toNumber(loc?.latitude);
    const lng = toNumber(loc?.longitude);
    if (!id || lat === null || lng === null || !valuesById.has(id)) continue;
    const dist = haversineMeters(target, { lat, lng });
    if (!best || dist < best.dist) {
      best = {
        name: typeof s?.name === 'string' ? s.name : id,
        value: valuesById.get(id)!,
        dist,
      };
    }
  }

  return best ? { name: best.name, value: best.value } : null;
}

function parseTwoHrForecast(payload: unknown, target: LatLng): { area: string; text: string } | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (!data) return null;
  const meta = Array.isArray(data.area_metadata) ? data.area_metadata : [];
  const items = Array.isArray(data.items) ? data.items : [];
  const forecasts = Array.isArray(asRecord(items[0])?.forecasts)
    ? (asRecord(items[0])!.forecasts as unknown[])
    : [];

  const textByArea = new Map<string, string>();
  for (const entry of forecasts) {
    const e = asRecord(entry);
    if (typeof e?.area === 'string' && typeof e?.forecast === 'string') {
      textByArea.set(e.area, e.forecast);
    }
  }

  let best: { area: string; text: string; dist: number } | null = null;
  for (const areaObj of meta) {
    const a = asRecord(areaObj);
    const name = typeof a?.name === 'string' ? a.name : null;
    const loc = asRecord(a?.label_location);
    const lat = toNumber(loc?.latitude);
    const lng = toNumber(loc?.longitude);
    if (!name || lat === null || lng === null || !textByArea.has(name)) continue;
    const dist = haversineMeters(target, { lat, lng });
    if (!best || dist < best.dist) {
      best = { area: name, text: textByArea.get(name)!, dist };
    }
  }
  return best ? { area: best.area, text: best.text } : null;
}

function parseWbgt(payload: unknown, target: LatLng): { wbgtC: number; heatStress?: string; station: string } | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  const records = Array.isArray(data?.records) ? data!.records : [];
  const item = asRecord(asRecord(records[0])?.item);
  const readings = Array.isArray(item?.readings) ? item!.readings : [];

  let best: { wbgtC: number; heatStress?: string; station: string; dist: number } | null = null;
  for (const row of readings) {
    const r = asRecord(row);
    const loc = asRecord(r?.location);
    const lat = toNumber(loc?.latitude);
    const lng = toNumber(loc?.longitude);
    const wbgtC = toNumber(r?.wbgt);
    if (lat === null || lng === null || wbgtC === null) continue;
    const stationObj = asRecord(r?.station);
    const station =
      typeof stationObj?.townCenter === 'string'
        ? stationObj.townCenter
        : typeof stationObj?.name === 'string'
          ? stationObj.name
          : 'Nearest station';
    const dist = haversineMeters(target, { lat, lng });
    if (!best || dist < best.dist) {
      best = {
        wbgtC,
        heatStress: typeof r?.heatStress === 'string' ? r.heatStress : undefined,
        station,
        dist,
      };
    }
  }
  return best ? { wbgtC: best.wbgtC, heatStress: best.heatStress, station: best.station } : null;
}

function parsePsi(payload: unknown, target: LatLng): { region: string; value: number } | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (!data) return null;
  const meta = Array.isArray(data.regionMetadata) ? data.regionMetadata : [];
  const items = Array.isArray(data.items) ? data.items : [];
  const readings = asRecord(asRecord(items[0])?.readings);
  const psi24 = asRecord(readings?.psi_twenty_four_hourly);
  if (!psi24) return null;

  let best: { region: string; value: number; dist: number } | null = null;
  for (const entry of meta) {
    const r = asRecord(entry);
    const name = typeof r?.name === 'string' ? r.name : null;
    const loc = asRecord(r?.labelLocation);
    const lat = toNumber(loc?.latitude);
    const lng = toNumber(loc?.longitude);
    const val = name ? toNumber(psi24[name]) : null;
    if (!name || lat === null || lng === null || val === null) continue;
    const dist = haversineMeters(target, { lat, lng });
    if (!best || dist < best.dist) {
      best = { region: name, value: val, dist };
    }
  }
  return best ? { region: best.region, value: best.value } : null;
}

function parseUv(payload: unknown): number | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  const records = Array.isArray(data?.records) ? data!.records : [];
  const index = Array.isArray(asRecord(records[0])?.index) ? (asRecord(records[0])!.index as unknown[]) : [];
  if (index.length === 0) return null;

  let newestTs = -Infinity;
  let newestVal: number | null = null;
  for (const entry of index) {
    const e = asRecord(entry);
    const val = toNumber(e?.value);
    const ts = typeof e?.hour === 'string' ? Date.parse(e.hour) : NaN;
    if (val === null) continue;
    if (Number.isFinite(ts)) {
      if (ts >= newestTs) {
        newestTs = ts;
        newestVal = val;
      }
    } else if (newestVal === null) {
      newestVal = val;
    }
  }
  return newestVal;
}

/** Parses island-wide data.gov.sg payloads for the station/area nearest `targetCoord`. */
export function parseDataGovConditions(
  payloads: DataGovPayloads,
  targetCoord: LatLng = SINGAPORE_CENTRE,
  nowMs = Date.now(),
): LiveConditions {
  const missingFeeds: string[] = [];

  const forecast = parseTwoHrForecast(payloads.twoHrForecast, targetCoord);
  if (!forecast) missingFeeds.push('forecast');

  const rainfall = pickNearestStationValue(payloads.rainfall, targetCoord);
  if (!rainfall) missingFeeds.push('rainfall');

  const wbgt = parseWbgt(payloads.wbgt, targetCoord);
  if (!wbgt) missingFeeds.push('wbgt');

  const temp = pickNearestStationValue(payloads.airTemperature, targetCoord);
  const humidity = pickNearestStationValue(payloads.relativeHumidity, targetCoord);

  const psi = parsePsi(payloads.psi, targetCoord);
  if (!psi) missingFeeds.push('psi');

  const uv = parseUv(payloads.uv);
  if (uv === null) missingFeeds.push('uv');

  return {
    fetchedAtMs: nowMs,
    forecastArea: forecast?.area,
    forecastText: forecast?.text.replace(/ \((?:Day|Night)\)$/, ''),
    rainfallMm: rainfall?.value,
    rainfallStation: rainfall?.name,
    wbgtC: wbgt?.wbgtC,
    heatStress: wbgt?.heatStress,
    wbgtStation: wbgt?.station,
    temperatureC: temp?.value,
    humidityPct: humidity?.value,
    psiRegion: psi?.region,
    psi: psi?.value,
    uvIndex: uv ?? undefined,
    missingFeeds,
  };
}

function formatSummaryDetail(c: LiveConditions): string {
  const parts: string[] = [];
  if (c.forecastText) parts.push(c.forecastText);
  if (c.rainfallMm !== undefined && c.rainfallMm > 0) parts.push(`${c.rainfallMm.toFixed(1)} mm rain`);
  if (c.wbgtC !== undefined) parts.push(`WBGT ${c.wbgtC.toFixed(1)}°C`);
  else if (c.temperatureC !== undefined) parts.push(`${c.temperatureC.toFixed(1)}°C`);
  if (c.psi !== undefined) parts.push(`PSI ${Math.round(c.psi)}`);
  if (c.uvIndex !== undefined && c.uvIndex > 0) parts.push(`UV ${c.uvIndex}`);
  return parts.join(' · ') || 'No live weather reading right now.';
}

/** Turns live readings into a plain-English outdoor running verdict. */
export function evaluateConditionsVerdict(
  conditions: LiveConditions,
  nowMs = conditions.fetchedAtMs,
): ConditionsVerdict {
  const hourSgt = getSgtHour(nowMs);
  const forecastLower = (conditions.forecastText ?? '').toLowerCase();
  const rain = conditions.rainfallMm ?? 0;
  const wbgt = conditions.wbgtC;
  const psi = conditions.psi;
  const uv = conditions.uvIndex;

  const hasAny =
    conditions.forecastText !== undefined ||
    conditions.rainfallMm !== undefined ||
    conditions.wbgtC !== undefined ||
    conditions.temperatureC !== undefined ||
    conditions.psi !== undefined ||
    conditions.uvIndex !== undefined;

  if (!hasAny) {
    return {
      level: 'caution',
      headline: 'Weather unavailable',
      detail: 'Could not reach data.gov.sg right now. Check outside before you head out.',
      conditions,
    };
  }

  // Danger tier
  if (rain >= 4 || forecastLower.includes('thundery') || forecastLower.includes('heavy rain')) {
    return {
      level: 'danger',
      headline: 'Thunderstorm or heavy rain — wait it out',
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }
  if (wbgt !== undefined && wbgt >= 33) {
    const headline =
      hourSgt >= 7 && hourSgt < 18
        ? `Too hot (WBGT ${wbgt.toFixed(1)}°C) — wait until 6 pm`
        : `Very humid heat (WBGT ${wbgt.toFixed(1)}°C) — rest or run indoors`;
    return {
      level: 'danger',
      headline,
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }
  if (psi !== undefined && psi > 150) {
    return {
      level: 'danger',
      headline: `Hazy (PSI ${Math.round(psi)}) — skip outdoor running today`,
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }

  // Caution tier
  if (rain >= 0.5 || forecastLower.includes('shower') || forecastLower.includes('rain')) {
    return {
      level: 'caution',
      headline: 'Light rain nearby — take care on wet paths',
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }
  if (wbgt !== undefined && wbgt >= 31) {
    const headline =
      hourSgt >= 11 && hourSgt < 17
        ? 'Hot and humid — better after 6 pm'
        : 'Warm and humid — slow down and carry water';
    return {
      level: 'caution',
      headline,
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }
  if (uv !== undefined && uv >= 8) {
    return {
      level: 'caution',
      headline: `Strong sun (UV ${uv}) — pick shade or wait until evening`,
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }
  if (psi !== undefined && psi > 100) {
    return {
      level: 'caution',
      headline: `Moderate haze (PSI ${Math.round(psi)}) — keep it short and easy`,
      detail: formatSummaryDetail(conditions),
      conditions,
    };
  }

  return {
    level: 'good',
    headline: 'Good to go',
    detail: formatSummaryDetail(conditions),
    conditions,
  };
}
