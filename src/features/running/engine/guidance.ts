import type { LatLng, RunningRoute } from '../types';
import { haversineMeters } from './polyline';

/** Within this distance the runner is treated as standing at the start. */
export const AT_START_M = 40;
/** Further than this, "walk there" is unhelpful and we offer full directions. */
export const WALKABLE_M = 1_500;

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** Initial bearing from a to b in degrees, 0 = north, clockwise. */
export function bearingDegrees(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLng = (b.lng - a.lng) * rad;
  const y = Math.sin(dLng) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLng);
  return ((Math.atan2(y, x) / rad) + 360) % 360;
}

export const compassWord = (deg: number): string => COMPASS[Math.round(deg / 45) % 8];

export function formatMetres(metres: number): string {
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

export interface StartGuidance {
  atStart: boolean;
  walkable: boolean;
  distanceM: number;
  /** e.g. "north-east" */
  direction: string;
  /** e.g. "320 m north-east of you" */
  where: string;
}

export function guideToStart(user: LatLng, start: LatLng): StartGuidance {
  const distanceM = haversineMeters(user, start);
  const direction = compassWord(bearingDegrees(user, start));
  return {
    atStart: distanceM <= AT_START_M,
    walkable: distanceM <= WALKABLE_M,
    distanceM,
    direction,
    where: `${formatMetres(distanceM)} ${direction} of you`,
  };
}

function cumulative(points: readonly LatLng[]): number[] {
  const cum = [0];
  for (let i = 1; i < points.length; i += 1) cum.push(cum[i - 1] + haversineMeters(points[i - 1], points[i]));
  return cum;
}

function pointAt(points: readonly LatLng[], cum: readonly number[], metres: number): LatLng {
  for (let i = 1; i < points.length; i += 1) {
    if (cum[i] >= metres) {
      const seg = cum[i] - cum[i - 1];
      const t = seg > 0 ? (metres - cum[i - 1]) / seg : 0;
      return {
        lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * t,
        lng: points[i - 1].lng + (points[i].lng - points[i - 1].lng) * t,
      };
    }
  }
  return points[points.length - 1];
}

/** Direction-of-travel arrows. Out-and-back routes only get them on the way out. */
export function directionArrows(
  route: Pick<RunningRoute, 'kind'>,
  points: readonly LatLng[],
  count = 5,
): Array<{ coord: LatLng; bearing: number }> {
  if (points.length < 2) return [];
  const cum = cumulative(points);
  const span = route.kind === 'out_and_back' ? cum[cum.length - 1] / 2 : cum[cum.length - 1];
  if (span < 200) return [];
  const out: Array<{ coord: LatLng; bearing: number }> = [];
  for (let i = 0; i < count; i += 1) {
    // Offset from even spacing so arrows sit between the start label and the km markers.
    const at = (span * (i + 0.35)) / count;
    const from = pointAt(points, cum, Math.max(0, at - 25));
    const to = pointAt(points, cum, Math.min(span, at + 25));
    out.push({ coord: pointAt(points, cum, at), bearing: bearingDegrees(from, to) });
  }
  return out;
}

/**
 * Cuts a line wherever it doubles back. MapKit draws pointed joins, so a hairpin
 * would otherwise show as a long spike.
 */
export function splitAtHairpins(points: readonly LatLng[]): LatLng[][] {
  const parts: LatLng[][] = [];
  let part: LatLng[] = [];
  for (let i = 0; i < points.length; i += 1) {
    part.push(points[i]);
    if (i === 0 || i === points.length - 1) continue;
    const turn = Math.abs(bearingDegrees(points[i - 1], points[i]) - bearingDegrees(points[i], points[i + 1]));
    if (Math.min(turn, 360 - turn) > 110) {
      parts.push(part);
      part = [points[i]];
    }
  }
  if (part.length > 1) parts.push(part);
  return parts;
}

/** Where an out-and-back route turns round. */
export function turnaroundPoint(points: readonly LatLng[]): LatLng | null {
  if (points.length < 3) return null;
  const cum = cumulative(points);
  return pointAt(points, cum, cum[cum.length - 1] / 2);
}

/** Drops km labels that a photo pin would cover. */
export function clearOfPhotos<T extends { coord: LatLng }>(
  markers: readonly T[],
  photos: ReadonlyArray<{ coord: LatLng }>,
  routeKm: number,
): T[] {
  // Pin size in metres grows with how far out the map has to zoom to fit the route.
  const clearance = routeKm * 60;
  return markers.filter((m) => photos.every((p) => haversineMeters(m.coord, p.coord) > clearance));
}

/** Keeps km labels readable: every km on short routes, every 2 or 5 km on long ones. */
export function thinKmMarkers<T extends { km: number }>(markers: readonly T[]): T[] {
  const step = markers.length > 14 ? 5 : markers.length > 6 ? 2 : 1;
  return markers.filter((m) => m.km % step === 0);
}

export function routeKindText(kind: RunningRoute['kind']): string {
  if (kind === 'one_way') return 'One way, ends somewhere else';
  if (kind === 'out_and_back') return 'Out and back to the start';
  return 'Loop, ends where it starts';
}

/**
 * Labels for the ends of a run. On a loop they sit on top of each other, so
 * one label says both. How close is too close depends on how far out the map is.
 */
export function runEndLabels(
  path: readonly LatLng[],
): Array<{ id: string; text: string; coord: LatLng; tone: 'start' | 'finish' }> {
  if (path.length === 0) return [];
  const start = path[0];
  const finish = path[path.length - 1];
  if (path.length === 1) return [{ id: 'start', text: 'START', coord: start, tone: 'start' }];
  const lats = path.map((p) => p.lat);
  const lngs = path.map((p) => p.lng);
  const across = haversineMeters(
    { lat: Math.min(...lats), lng: Math.min(...lngs) },
    { lat: Math.max(...lats), lng: Math.max(...lngs) },
  );
  if (haversineMeters(start, finish) <= Math.max(40, across * 0.2)) {
    return [{ id: 'start-finish', text: 'START / FINISH', coord: finish, tone: 'start' }];
  }
  return [
    { id: 'finish', text: 'FINISH', coord: finish, tone: 'finish' },
    { id: 'start', text: 'START', coord: start, tone: 'start' },
  ];
}

const BUTTONS_PT = 74;
const EDGE_PT = 46;
/** Half of the native "START / FINISH" label. The short ones already fit. */
const WIDE_LABEL_HALF_PT = 60;

/** Room to leave left and right of a route so a wide label at its edge isn't cut off or under the map buttons. */
export function labelSides(points: readonly LatLng[], labels: ReadonlyArray<{ text: string; coord: LatLng }>): { left: number; right: number } {
  const wide = labels.filter((label) => label.text.length > 8);
  if (wide.length === 0 || points.length < 2) return { left: EDGE_PT, right: BUTTONS_PT };
  const lngs = points.map((point) => point.lng);
  const west = Math.min(...lngs);
  const across = Math.max(1e-9, Math.max(...lngs) - west);
  const at = wide.map((label) => (label.coord.lng - west) / across);
  return {
    left: Math.min(...at) < 0.2 ? WIDE_LABEL_HALF_PT + 8 : EDGE_PT,
    right: Math.max(...at) > 0.7 ? BUTTONS_PT + WIDE_LABEL_HALF_PT - 12 : BUTTONS_PT,
  };
}
