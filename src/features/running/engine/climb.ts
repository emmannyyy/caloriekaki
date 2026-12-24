/**
 * Climb from a phone's altitude readings. They wander by a few metres even on
 * flat ground, and adding up every wobble turns a flat run into a hilly one.
 */
export interface AltitudePoint {
  cumulativeDistanceM: number;
  altitudeM?: number | null;
  verticalAccuracyM?: number | null;
}

/** Readings within this distance either side are averaged together. */
const SMOOTH_M = 75;
/** A rise or fall smaller than this is treated as noise. */
const MIN_SWING_M = 6;
const MAX_SWING_M = 8;
const WORST_ACCURACY_M = 15;
const MIN_READINGS = 5;

/** Averages altitude over nearby ground, trusting the more accurate readings more. */
export function smoothAltitude(points: readonly AltitudePoint[]): number[] {
  const out: number[] = [];
  let from = 0;
  let to = 0;
  let sum = 0;
  let weight = 0;
  const weightOf = (p: AltitudePoint) => 1 / Math.max(1, p.verticalAccuracyM ?? 5) ** 2;
  for (const point of points) {
    const at = point.cumulativeDistanceM;
    while (to < points.length && points[to].cumulativeDistanceM <= at + SMOOTH_M) {
      sum += points[to].altitudeM! * weightOf(points[to]);
      weight += weightOf(points[to]);
      to += 1;
    }
    while (points[from].cumulativeDistanceM < at - SMOOTH_M) {
      sum -= points[from].altitudeM! * weightOf(points[from]);
      weight -= weightOf(points[from]);
      from += 1;
    }
    out.push(sum / weight);
  }
  return out;
}

/** Adds up rises, counting a turn only once the ground has moved `swingM` the other way. */
export function climbWithHysteresis(altitudes: readonly number[], swingM: number): number {
  if (altitudes.length === 0) return 0;
  let low = altitudes[0];
  let high = altitudes[0];
  let direction: 'unknown' | 'up' | 'down' = 'unknown';
  let gain = 0;
  for (const alt of altitudes) {
    if (direction === 'up') {
      high = Math.max(high, alt);
      if (high - alt >= swingM) {
        gain += high - low;
        direction = 'down';
        low = alt;
      }
      continue;
    }
    low = Math.min(low, alt);
    if (direction === 'unknown') high = Math.max(high, alt);
    if (alt - low >= swingM) {
      direction = 'up';
      high = alt;
    } else if (direction === 'unknown' && high - alt >= swingM) {
      direction = 'down';
    }
  }
  return direction === 'up' ? gain + high - low : gain;
}

/** Metres climbed, or null when there aren't enough trustworthy readings to say. */
export function climbFromPoints(points: readonly AltitudePoint[]): number | null {
  const usable = points.filter(
    (p) =>
      p.altitudeM != null &&
      Number.isFinite(p.altitudeM) &&
      (p.verticalAccuracyM == null || (p.verticalAccuracyM > 0 && p.verticalAccuracyM <= WORST_ACCURACY_M)),
  );
  if (usable.length < MIN_READINGS || usable.length < points.length / 2) return null;
  const accuracies = usable.map((p) => p.verticalAccuracyM ?? MIN_SWING_M).sort((a, b) => a - b);
  const typical = accuracies[Math.floor(accuracies.length / 2)];
  return climbWithHysteresis(smoothAltitude(usable), Math.min(MAX_SWING_M, Math.max(MIN_SWING_M, typical)));
}
