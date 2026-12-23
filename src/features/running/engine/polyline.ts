import type { LatLng } from '../types';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

/** Standard Google-encoded polyline (precision 1e-5, ~1.1 m). */
export function encodePolyline(points: readonly LatLng[]): string {
  let lastLat = 0;
  let lastLng = 0;
  let result = '';

  const encodeValue = (value: number): string => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    let out = '';
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
    return out;
  };

  for (const pt of points) {
    const lat = Math.round(pt.lat * 1e5);
    const lng = Math.round(pt.lng * 1e5);
    result += encodeValue(lat - lastLat) + encodeValue(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }
  return result;
}

/** Decodes a standard 1e-5 encoded polyline string into coordinates. */
export function decodePolyline(encoded: string): LatLng[] {
  const coords: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return coords;
}

/** Great-circle distance between two WGS-84 coordinates in metres. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const p1 = a.lat * DEG_TO_RAD;
  const p2 = b.lat * DEG_TO_RAD;
  const dp = p2 - p1;
  const dl = (b.lng - a.lng) * DEG_TO_RAD;
  const sinP = Math.sin(dp / 2);
  const sinL = Math.sin(dl / 2);
  const h = sinP * sinP + Math.cos(p1) * Math.cos(p2) * sinL * sinL;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Total polyline length in metres. */
export function polylineLengthMeters(points: readonly LatLng[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineMeters(points[i - 1], points[i]);
  }
  return total;
}

/**
 * Generates 1 km marker positions along a route.
 * For multi-lap tracks (`laps > 1`), wraps cleanly around the single-lap loop.
 */
export function kmMarkersForRoute(
  points: readonly LatLng[],
  laps = 1,
): Array<{ km: number; coord: LatLng }> {
  if (points.length < 2) return [];
  const lapLen = polylineLengthMeters(points);
  if (lapLen <= 0) return [];
  const repeat = Math.max(1, Math.round(laps));
  const totalLen = lapLen * repeat;
  const totalFullKm = Math.floor((totalLen - 150) / 1000);
  if (totalFullKm < 1) return [];

  const cum: number[] = [0];
  for (let i = 1; i < points.length; i += 1) {
    cum.push(cum[i - 1] + haversineMeters(points[i - 1], points[i]));
  }

  const pointAtLapDist = (targetM: number): LatLng => {
    const wrapped = ((targetM % lapLen) + lapLen) % lapLen;
    for (let i = 1; i < cum.length; i += 1) {
      if (cum[i] >= wrapped) {
        const seg = cum[i] - cum[i - 1];
        const t = seg > 0 ? (wrapped - cum[i - 1]) / seg : 0;
        return {
          lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * t,
          lng: points[i - 1].lng + (points[i].lng - points[i - 1].lng) * t,
        };
      }
    }
    return points[points.length - 1];
  };

  const markers: Array<{ km: number; coord: LatLng }> = [];
  for (let km = 1; km <= totalFullKm; km += 1) {
    markers.push({ km, coord: pointAtLapDist(km * 1000) });
  }
  return markers;
}

/**
 * Shortest distance from `point` to polyline `line` using local equirectangular
 * projection around Singapore (accurate to < 0.1% over city-scale routes).
 */
export function distanceToPolylineMeters(
  point: LatLng,
  line: readonly LatLng[],
): { distanceM: number; alongM: number; nearestIndex: number } {
  if (line.length === 0) return { distanceM: Infinity, alongM: 0, nearestIndex: 0 };
  if (line.length === 1) {
    return { distanceM: haversineMeters(point, line[0]), alongM: 0, nearestIndex: 0 };
  }

  const refLatRad = point.lat * DEG_TO_RAD;
  const mPerDegLat = 111_132.92;
  const mPerDegLng = 111_412.84 * Math.cos(refLatRad);

  const toXY = (c: LatLng): [number, number] => [
    (c.lng - point.lng) * mPerDegLng,
    (c.lat - point.lat) * mPerDegLat,
  ];

  let bestDistSq = Infinity;
  let bestAlong = 0;
  let bestIdx = 0;
  let alongSoFar = 0;

  for (let i = 1; i < line.length; i += 1) {
    const [x1, y1] = toXY(line[i - 1]);
    const [x2, y2] = toXY(line[i]);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const segLenSq = dx * dx + dy * dy;
    const segLen = Math.sqrt(segLenSq);

    const t = segLenSq > 0 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / segLenSq)) : 0;
    const px = x1 + t * dx;
    const py = y1 + t * dy;
    const distSq = px * px + py * py;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestAlong = alongSoFar + t * segLen;
      bestIdx = t < 0.5 ? i - 1 : i;
    }
    alongSoFar += segLen;
  }

  return {
    distanceM: Math.sqrt(bestDistSq),
    alongM: bestAlong,
    nearestIndex: bestIdx,
  };
}

export interface MapViewport {
  width: number;
  height: number;
  /** Space kept clear on each side, in screen points, e.g. for floating buttons. */
  padding?: { top: number; right: number; bottom: number; left: number };
}

/**
 * Apple Maps camera that fits every point in the given view.
 * expo-maps turns `zoom` into a square region of 360 / 2^zoom degrees, which
 * MapKit then fits to the view's shorter side.
 */
export function cameraForCoordinates(
  points: readonly LatLng[],
  { width, height, padding = { top: 44, right: 44, bottom: 44, left: 44 } }: MapViewport = { width: 325, height: 260 },
): { latitude: number; longitude: number; zoom: number } {
  if (points.length === 0) {
    // Singapore overview centre
    return { latitude: 1.3521, longitude: 103.8198, zoom: 11 };
  }
  if (points.length === 1) {
    return { latitude: points[0].lat, longitude: points[0].lng, zoom: 15 };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const usableW = Math.max(60, width - padding.left - padding.right);
  const usableH = Math.max(60, height - padding.top - padding.bottom);
  const degPerPoint = Math.max((maxLat - minLat) / usableH, (maxLng - minLng) / usableW);
  const span = Math.max(0.0015, degPerPoint * Math.min(width, height));
  const zoom = Math.max(9.5, Math.min(17.2, Math.log2(360 / span)));
  // Shift the centre so the points sit in the middle of the clear area.
  const scale = 360 / 2 ** zoom / Math.min(width, height);
  return {
    latitude: (minLat + maxLat) / 2 + ((padding.top - padding.bottom) / 2) * scale,
    longitude: (minLng + maxLng) / 2 + ((padding.right - padding.left) / 2) * scale,
    zoom: Math.round(zoom * 100) / 100,
  };
}

/** Simplifies coordinates down to roughly `toleranceM` using Ramer–Douglas–Peucker. */
export function simplifyPolyline(points: readonly LatLng[], toleranceM = 4): LatLng[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    let maxDist = -1;
    let maxIdx = start;
    const segLine = [points[start], points[end]];
    for (let i = start + 1; i < end; i += 1) {
      const d = distanceToPolylineMeters(points[i], segLine).distanceM;
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceM) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: LatLng[] = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}
