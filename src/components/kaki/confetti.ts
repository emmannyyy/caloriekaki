import { wave } from './motion';

export interface Confetto {
  /** Fractions of the celebration's size, measured from its middle. */
  x: number[];
  y: number[];
  rotate: number[];
  scale: number[];
  opacity: number[];
  colour: string;
  kind: 'strip' | 'dot' | 'star';
  /** Fraction of the celebration's size. */
  w: number;
}

const COLOURS = ['#E05224', '#F58A4B', '#F4B63A', '#1D4ED8', '#16803C', '#F6E3C8'];
/** How far through the burst looks best as a still picture. */
export const STILL = 0.42;

/** Pops out from behind Kaki, slows down, then drifts down and fades. Same every time. */
export function confetti(count = 34): Confetto[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = i * 2.39996;
    const chance = (k: number) => Math.abs(Math.sin(i * 12.9898 * k + k) * 43758.5453) % 1;
    const reach = 0.36 + 0.2 * chance(1);
    const late = 0.06 * chance(2);
    const drop = 0.3 + 0.2 * chance(3);
    const side = chance(4) > 0.5 ? 1 : -1;
    const u = (t: number) => Math.max(0, (t - late) / (1 - late));
    const out = (t: number) => 1 - (1 - Math.min(1, u(t) * 1.9)) ** 3;
    return {
      x: wave((t) => Math.cos(angle) * reach * out(t) + 0.025 * Math.sin(u(t) * 9 + i)),
      y: wave((t) => Math.sin(angle) * reach * 0.92 * out(t) - 0.06 * out(t) + drop * u(t) ** 2.2),
      rotate: wave((t) => i * 47 + side * 420 * u(t)),
      scale: wave((t) => Math.min(1, u(t) * 9)),
      opacity: wave((t) => (t < late ? 0 : Math.min(1, (1 - t) * 3.4))),
      colour: COLOURS[i % COLOURS.length],
      kind: i % 7 === 3 ? 'star' : i % 3 === 0 ? 'dot' : 'strip',
      w: 0.026 + 0.014 * chance(5),
    };
  });
}
