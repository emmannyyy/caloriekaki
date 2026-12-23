import type { Pt, Shape } from './core';

/** One looping movement. Every list has the same length and spans one loop. */
export interface Motion {
  ms: number;
  /** The still point for turns and stretches, in drawing units. */
  origin: Pt;
  x?: number[];
  y?: number[];
  rotate?: number[];
  scaleX?: number[];
  scaleY?: number[];
  opacity?: number[];
}

/** A drawing cut into pieces that can move. Without motion it is just a group. */
export interface Part {
  key: string;
  motion?: Motion;
  /** Decoration that is left out of the locked dark shape. */
  fx?: boolean;
  c: (Part | Shape)[];
}

export const isPart = (v: Part | Shape): v is Part => 'key' in v;

const STEPS = 24;
export const wave = (fn: (t: number) => number): number[] =>
  Array.from({ length: STEPS + 1 }, (_, i) => Math.round(fn(i / STEPS) * 10000) / 10000);
/** Starts and ends at `rest`, so the first frame is the still drawing. */
export const swing = (amount: number, turns = 1, rest = 0) => wave((t) => rest + amount * Math.sin(t * turns * 2 * Math.PI));
/** Goes from rest to `amount` and back, softly. */
export const pulse = (amount: number, rest = 0, turns = 1) =>
  wave((t) => rest + (amount * (1 - Math.cos(t * turns * 2 * Math.PI))) / 2);

export function valueAt(list: number[] | undefined, t: number, fallback: number): number {
  if (!list) return fallback;
  const f = (((t % 1) + 1) % 1) * (list.length - 1);
  const i = Math.floor(f);
  return list[i] + ((list[i + 1] ?? list[i]) - list[i]) * (f - i);
}
