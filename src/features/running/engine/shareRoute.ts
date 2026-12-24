import type { LatLng } from '../types';
import { haversineMeters } from './polyline';

/** Runs usually start at home, so a circle this wide around both ends is left out of shared pictures. */
export const HIDE_RADIUS_M = 300;
/**
 * The cut edges give a circle away, and its centre with it. So the circle is
 * moved this far off the true spot, which still leaves 200 m hidden every way.
 */
const SHIFT_M = { least: 40, most: 100 };
const STEP_M = 10;
/** Below this there is no shape left worth drawing. */
const MIN_SHOWN_M = 400;

/** Adds points so no two are more than `STEP_M` apart, giving clean cuts. */
function densify(path: readonly LatLng[]): LatLng[] {
  const out: LatLng[] = path.length > 0 ? [path[0]] : [];
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    const steps = Math.max(1, Math.ceil(haversineMeters(a, b) / STEP_M));
    for (let s = 1; s <= steps; s += 1) {
      out.push({ lat: a.lat + ((b.lat - a.lat) * s) / steps, lng: a.lng + ((b.lng - a.lng) * s) / steps });
    }
  }
  return out;
}

/** Two numbers from 0 to 1 that always come out the same for the same text. */
function pairFrom(text: string): [number, number] {
  const hash = (seed: number) => {
    let h = seed;
    for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  return [hash(2166136261), hash(40389)];
}

/**
 * Where the hidden circles are centred: both ends moved the same way, so a loop
 * from one door gives one circle, not two to compare. `secret` belongs to the phone
 * and never changes, so many runs from one door all point to the same wrong spot
 * instead of averaging out to the right one.
 */
export function hiddenCentres(path: readonly LatLng[], secret: string): LatLng[] {
  const [turn, reach] = pairFrom(secret);
  const metres = SHIFT_M.least + reach * (SHIFT_M.most - SHIFT_M.least);
  return [path[0], path[path.length - 1]].map(({ lat, lng }) => ({
    lat: lat + (metres * Math.sin(turn * 2 * Math.PI)) / 111_320,
    lng: lng + (metres * Math.cos(turn * 2 * Math.PI)) / (111_320 * Math.cos((lat * Math.PI) / 180)),
  }));
}

/** The parts of a route to draw. Hidden means every pass near either end, not only the first and last. */
export function shareSegments(path: readonly LatLng[], hideEnds: boolean, secret: string): LatLng[][] {
  if (path.length < 2) return [];
  if (!hideEnds) return [[...path]];
  const ends = hiddenCentres(path, secret);
  const segments: LatLng[][] = [];
  let current: LatLng[] = [];
  for (const point of densify(path)) {
    if (ends.some((end) => haversineMeters(end, point) <= HIDE_RADIUS_M)) {
      if (current.length > 1) segments.push(current);
      current = [];
    } else {
      current.push(point);
    }
  }
  if (current.length > 1) segments.push(current);
  const shown = segments.reduce((sum, s) => sum + (s.length - 1) * STEP_M, 0);
  return shown >= MIN_SHOWN_M ? segments : [];
}

/** SVG path for the segments, fitted and centred in a box, and where the first and last points land. */
export function projectSegments(
  segments: readonly LatLng[][],
  width: number,
  height: number,
  pad: number,
): { d: string; start: [number, number]; end: [number, number] } | null {
  const all = segments.flat();
  if (all.length < 2) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const { lat, lng } of all) {
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
  }
  const squeeze = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = Math.max((maxLng - minLng) * squeeze, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offX = (width - spanX * scale) / 2;
  const offY = (height - spanY * scale) / 2;
  const xy = (c: LatLng): [number, number] => [
    Math.round((offX + (c.lng - minLng) * squeeze * scale) * 10) / 10,
    Math.round((offY + (maxLat - c.lat) * scale) * 10) / 10,
  ];
  return {
    d: segments.map((s) => s.map((c, i) => `${i ? 'L' : 'M'}${xy(c).join(',')}`).join('')).join(''),
    start: xy(all[0]),
    end: xy(all[all.length - 1]),
  };
}
