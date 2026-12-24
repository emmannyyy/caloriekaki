import { circle, curve, group, line, n, oval, path, rect, twinkle, type Pt, type Shape } from './core';
import { ORANGE } from './paint';

/** Barbell centred on its grip, about 290 wide. */
export function barbell(gold: boolean): Shape[] {
  const plate = (x: number, h: number, w: number, fill: string, rim: string) => [
    rect(x - w / 2, -h / 2, w, h, Math.min(6, w / 2.2), fill, { stroke: '#14151B', strokeWidth: 1.4, strokeOpacity: 0.45 }),
    rect(x - w / 2 + 2, -h / 2 + 4, 2.6, h - 8, 1.3, rim, { opacity: 0.6 }),
  ];
  const out: Shape[] = [rect(-150, -4, 300, 8, 4, 'url(#steel)', { stroke: '#4B5260', strokeWidth: 1, strokeOpacity: 0.5 })];
  for (const s of [-1, 1]) {
    out.push(
      ...plate(s * 113, 70, 15, gold ? 'url(#gold)' : 'url(#orange)', '#FFFFFF'),
      ...plate(s * 128, 56, 13, 'url(#iron)', '#9AA2B4'),
      rect(s * 138 - 4, -8, 8, 16, 3, 'url(#steel)', { stroke: '#4B5260', strokeWidth: 1, strokeOpacity: 0.5 }),
      rect(s * 101 - 3.5, -8, 7, 16, 3, 'url(#steel)', { stroke: '#4B5260', strokeWidth: 1, strokeOpacity: 0.5 }),
    );
  }
  return out;
}

/** A kopitiam bowl of noodles; 0,0 is the middle of the rim. */
export function bowlBack(): Shape[] {
  return [
    oval(0, 0, 48, 13, '#8E2A0C'),
    oval(0, 1, 44, 10.5, '#F3B65C'),
    path('M-42 -1C-40 -15 -22 -19 -8 -17C6 -22 30 -19 42 -1C30 8 -30 8 -42 -1Z', '#F8CF7C'),
    line('M-36 -3C-30 -14 -20 -12 -16 -5M-26 -10C-14 -18 -6 -12 -4 -4M-10 -14C2 -20 10 -12 10 -4M34 -4C32 -12 24 -14 18 -10', '#E3A544', 2.6),
    // Egg, greens and a prawn.
    group([oval(0, 0, 12.5, 10, '#FFFFFF', { stroke: '#D9CDB9', strokeWidth: 1 }), circle(-0.5, 0, 5.6, '#F8A62B'), circle(-2, -2, 1.7, '#FFE1A0')], { transform: 'translate(-24 -11) rotate(-14)' }),
    path('M16 -13C18 -25 32 -26 38 -17C34 -15 34 -9 28 -6C22 -6 18 -8 16 -13Z', '#2E9B55'),
    line('M20 -11C25 -16 29 -18 34 -18', '#BFE7C9', 1.8),
  ];
}

export function bowlFront(): Shape[] {
  return [
    path('M-48 0C-48 11 48 11 48 0C48 25 32 43 17 46H-17C-32 43 -48 25 -48 0Z', 'url(#bowl)', { stroke: '#7A220A', strokeWidth: 1.5, strokeOpacity: 0.5 }),
    path('M-19 45H19V50Q0 54 -19 50Z', '#8E2A0C'),
    line('M-47.500 1.500C-44 11 44 11 47.500 1.500', '#FFF3E4', 3.4),
    line('M-38 20C-26 28 26 28 38 20', '#FFF3E4', 2.6, { opacity: 0.85 }),
    line('M-41 12C-39 25 -33 33 -26 38', '#FFFFFF', 3.4, { opacity: 0.35 }),
    circle(0, 32, 5, '#FFF3E4'),
    circle(0, 32, 2, ORANGE),
  ];
}

/** Noodles held up from the bowl, and the sticks that hold them. */
export function noodles(from: Pt, to: Pt): Shape[] {
  const strand = (dx: number, k: number, w: number) =>
    line(curve([[from[0] + dx * 0.4, from[1]], [from[0] + dx + k, from[1] + (to[1] - from[1]) * 0.35], [to[0] + dx - k, from[1] + (to[1] - from[1]) * 0.7], [to[0] + dx * 1.3, to[1]]]), w > 3.4 ? '#F8CF7C' : '#E3A544', w);
  return [strand(-8, 2, 5), strand(-3.5, -2, 3), strand(0.5, 2, 5), strand(4.5, -1.5, 3), strand(8, 2, 5)];
}

export function chopsticks(tip: Pt, end: Pt): Shape[] {
  const d = (o: number, p: number) => `M${n(tip[0])} ${n(tip[1] + p)}L${n(end[0])} ${n(end[1] + o)}`;
  return [
    line(d(6, 3), '#5A2B12', 5),
    line(d(6, 3), '#A65A2A', 2.6),
    line(d(-3, -2), '#5A2B12', 5),
    line(d(-3, -2), '#C77439', 2.6),
  ];
}

/** Kopi in the coffee-shop cup with the green flowers; 0,0 is the rim. */
export function kopi(): Shape[] {
  return [
    path('M19 6C34 2 36 24 16 23', 'none', { stroke: '#E9E1D6', strokeWidth: 5.5, strokeLinecap: 'round' }),
    path('M-22 0C-22 9 22 9 22 0C22 17 16 28 9 31H-9C-16 28 -22 17 -22 0Z', 'url(#china)', { stroke: '#8A7A66', strokeWidth: 1.3, strokeOpacity: 0.55 }),
    oval(0, 0, 22, 6.6, '#FFFFFF', { stroke: '#8A7A66', strokeWidth: 1.1, strokeOpacity: 0.5 }),
    oval(0, 0.8, 18.5, 4.8, '#4A2413'),
    oval(-5, -0.4, 7, 1.7, '#9A5A32', { opacity: 0.85 }),
    ...[-9, 7].flatMap((x) => [circle(x - 3.2, 17, 2.8, 'url(#green)'), circle(x + 3.2, 17, 2.8, 'url(#green)'), circle(x, 13.6, 2.8, 'url(#green)'), circle(x, 19.6, 2.8, 'url(#green)'), circle(x, 16.8, 1.8, '#F4B63A')]),
    line('M-19 9.500C-10 13 10 13 19 9.500', '#16803C', 1.6),
  ];
}

export const steam = (x: number, y: number, k = 1): Shape => line(`M${x} ${y}c${-7 * k} ${-8 * k} ${7 * k} ${-13 * k} 0 ${-22 * k}`, '#C9B9A6', 4.4 * k, { opacity: 0.75 });

export function pillow(): Shape[] {
  return [
    path('M-86 -6C-92 -26 -78 -32 -60 -28C-24 -34 24 -34 60 -28C78 -32 92 -26 86 -6C90 16 80 24 62 19C24 26 -24 26 -62 19C-80 24 -90 16 -86 -6Z', 'url(#blue)', { stroke: '#10276B', strokeWidth: 1.5, strokeOpacity: 0.4 }),
    path('M-86 4C-60 20 60 20 86 4C88 18 78 24 62 19C24 26 -24 26 -62 19C-78 24 -88 18 -86 4Z', '#10276B', { opacity: 0.28 }),
    line('M-74 -20C-40 -26 -10 -27 20 -26', '#FFFFFF', 3.4, { opacity: 0.4 }),
  ];
}

export function zed(x: number, y: number, k: number): Shape {
  const d = `M${n(x - 8 * k)} ${n(y - 9 * k)}H${n(x + 8 * k)}L${n(x - 8 * k)} ${n(y + 9 * k)}H${n(x + 8 * k)}`;
  return group([line(d, '#FFFFFF', 8.5 * k), line(d, '#2A5BE0', 5 * k)]);
}

export function thought(): Shape[] {
  return [
    path('M-42 -4C-50 -26 -26 -40 -12 -32C-2 -46 26 -42 28 -28C46 -30 54 -6 38 4C36 20 12 24 2 16C-12 26 -36 18 -42 -4Z', '#FFFFFF', { stroke: '#DBD4C8', strokeWidth: 2.4 }),
    path('M-41 0C-34 18 -12 24 2 14C14 22 34 18 38 3C36 20 12 24 2 16C-12 26 -36 18 -41 0Z', '#EAE2D6'),
  ];
}

export function water(front: boolean): Shape[] {
  if (!front) {
    return [
      oval(200, 292, 190, 38, 'url(#waterBack)'),
      line('M44 284q14 -7 28 0M322 276q12 -6 24 0M286 266q9 -5 18 0', '#FFFFFF', 3.4, { opacity: 0.9 }),
    ];
  }
  return [
    path('M12 300C30 289 46 289 64 299C82 309 100 309 118 299C136 289 154 289 172 299C190 309 208 309 226 299C244 289 262 289 280 299C298 309 316 309 334 299C352 289 370 289 388 299C388 338 300 366 200 366C100 366 12 338 12 300Z', 'url(#water)'),
    line('M12 300C30 289 46 289 64 299C82 309 100 309 118 299C136 289 154 289 172 299C190 309 208 309 226 299C244 289 262 289 280 299C298 309 316 309 334 299C352 289 370 289 388 299', '#FFFFFF', 4, { opacity: 0.92 }),
    line('M84 324q16 -8 32 0t32 0M210 332q14 -7 28 0t28 0M300 320q11 -6 22 0', '#FFFFFF', 3.4, { opacity: 0.55 }),
  ];
}

export const sparkle = (x: number, y: number, r: number, fill = '#F4B63A'): Shape =>
  path(twinkle(x, y, r), fill, { stroke: '#FFFFFF', strokeWidth: 1.4, strokeOpacity: 0.7 });

