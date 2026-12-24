import type { LatLng } from '../types';
import { haversineMeters } from './polyline';

/** Runs usually start at home, so this much around both ends is left out of shared pictures. */
export const HIDE_RADIUS_M = 200;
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

/** The parts of a route to draw. Hidden means every pass near either end, not only the first and last. */
export function shareSegments(path: readonly LatLng[], hideEnds: boolean): LatLng[][] {
  if (path.length < 2) return [];
  if (!hideEnds) return [[...path]];
  const ends = [path[0], path[path.length - 1]];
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
