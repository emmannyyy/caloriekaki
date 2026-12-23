import { circle, line, n, oval, path, place, star, type Pt, type Shape } from './core';
import { headBack, headBase, headDefs, headEyes, headFront, type HeadLook } from './head';
import type { Part } from './motion';
import { sparkle } from './props';
import type { Scene } from './scene';
import { flatten } from './svg';

export const MILESTONE_DAYS = [3, 7, 14, 30, 50, 100, 200, 365] as const;
export type MilestoneDays = (typeof MILESTONE_DAYS)[number];

// Chunky numerals on a 20 x 30 box, drawn so they look the same on every phone.
const DIGITS: Record<string, string> = {
  '0': 'M10 1C16 1 18.500 7 18.500 15S16 29 10 29S1.500 23 1.500 15S4 1 10 1Z',
  '1': 'M4 7L11 1.500V29',
  '2': 'M2.500 9C2.500 4 6 1 10.500 1C15 1 18 4 18 8.500C18 16 3 20 2 29H18.500',
  '3': 'M2.500 5C4 2.500 7 1 10 1C14.500 1 17.500 4 17.500 7.500C17.500 11.500 14.500 14 10 14C15 14 18.500 17 18.500 21.500C18.500 26 15 29 10 29C6.500 29 3.500 27.500 2 25',
  '5': 'M17 1.500H5L3.500 13C5.500 11.500 7.500 11 10 11C15 11 18.500 14.500 18.500 20C18.500 25.500 15 29 10 29C6.500 29 3.500 27.500 2 25',
  '4': 'M13.500 29V1.500L1.500 21H19',
  '6': 'M16 3C14 1.500 12.500 1 10.500 1C5 1 1.500 7 1.500 17.500C1.500 25 5 29 10 29C15 29 18.500 25.500 18.500 20.500C18.500 15.500 15 12.500 10.500 12.500C6 12.500 2.500 15.500 1.800 19',
  '7': 'M2 1.500H18.500C13 9 9 18 8 29',
};

function number(days: number, y: number, tall: number, fill: string, edge: string): Shape[] {
  const text = String(days);
  const k = tall / 30;
  const step = (text.length > 2 ? 26 : 27) * k;
  const wide = step * (text.length - 1) + 20 * k;
  return [edge, fill].flatMap((colour, pass) =>
    [...text].map((d, i) => {
      const nudge = pass ? 0 : 1.6;
      return place({ x: -wide / 2 + i * step, y: y - tall / 2 + nudge, s: k }, [line(DIGITS[d], colour, pass ? 7.2 : 12.5)]);
    }),
  );
}

/** A coin edge with `points` soft bumps. */
function scallop(points: number, r: number, dip: number): string {
  let d = '';
  for (let i = 0; i < points; i += 1) {
    const a = (i / points) * 2 * Math.PI - Math.PI / 2;
    const b = ((i + 1) / points) * 2 * Math.PI - Math.PI / 2;
    const m = (a + b) / 2;
    const p = (t: number, q: number) => `${n(Math.cos(t) * q)} ${n(Math.sin(t) * q)}`;
    d += `${i ? '' : `M${p(a, r - dip)}`}Q${p(m, r + dip)} ${p(b, r - dip)}`;
  }
  return `${d}Z`;
}

function polygon(sides: number, r: number, round = 0.16, turn = -90): string {
  const pts = Array.from({ length: sides }, (_, i): Pt => {
    const a = ((turn + (i * 360) / sides) * Math.PI) / 180;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  return `${pts
    .map((p, i) => {
      const a = pts[(i + sides - 1) % sides];
      const c = pts[(i + 1) % sides];
      const at = (q: Pt) => `${n(p[0] + (q[0] - p[0]) * round)} ${n(p[1] + (q[1] - p[1]) * round)}`;
      return `${i ? 'L' : 'M'}${at(a)}Q${n(p[0])} ${n(p[1])} ${at(c)}`;
    })
    .join('')}Z`;
}

function laurel(r: number, count: number, fill: string, edge: string): Shape[] {
  return [-1, 1].flatMap((s) =>
    Array.from({ length: count }, (_, i) => {
      const a = ((90 - s * (22 + i * 19)) * Math.PI) / 180;
      return path('M0 0C5 -11 18 -14 30 -7C24 6 11 9 0 0Z', fill, {
        stroke: edge,
        strokeWidth: 1.2,
        transform: `translate(${n(Math.cos(a) * r)} ${n(Math.sin(a) * r)}) rotate(${s > 0 ? -16 - i * 19 : 196 + i * 19}) scale(1 ${s})`,
      });
    }),
  );
}

function ribbons(fill: string, deep: string): Shape[] {
  return [-1, 1].flatMap((s) => [
    path(`M${s * 6} 40L${s * 30} 96L${s * 40} 84L${s * 57} 88L${s * 38} 34Z`, s < 0 ? fill : deep),
    path(`M${s * 17} 44L${s * 37} 89L${s * 42} 86L${s * 25} 40Z`, '#FFFFFF', { opacity: 0.55 }),
  ]);
}

function flame(x: number, y: number, k: number): Shape {
  return place({ x, y, s: k }, [
    path('M0 -30C6 -16 20 -10 20 6C20 18 11 26 0 26C-11 26 -20 18 -20 6C-20 -2 -15 -7 -11 -13C-9 -8 -7 -6 -4 -5C-6 -14 -4 -23 0 -30Z', 'url(#orange)', { stroke: '#FFFFFF', strokeWidth: 3 }),
    path('M1 -6C4 2 11 5 11 13C11 20 6 24 0 24C-6 24 -11 20 -11 13C-11 8 -7 6 -5 1C-3 4 -1 3 1 -6Z', '#FFD466'),
  ]);
}

function wings(fill: string, edge: string): Shape[] {
  return [-1, 1].map((s) =>
    path('M44 -8C60 -34 82 -40 97 -34C95 -26 91 -21 85 -18C91 -17 94 -16 96 -13C92 -5 86 -2 79 -1C84 1 86 3 87 6C80 14 66 16 48 14Z', fill, { stroke: edge, strokeWidth: 1.6, strokeLinejoin: 'round', transform: `scale(${s} 1)` }),
  );
}

function head(o: HeadLook, y: number, s: number): Shape[] {
  return [place({ x: 0, y, s }, [...headBack(o), ...headBase(o), ...headEyes(o), ...headFront(o)])];
}

interface Look {
  shape: string;
  inner: string;
  rim: string;
  face: string;
  edge: string;
}

const looks: Record<MilestoneDays, Look> = {
  3: { shape: scallop(24, 68, 0), inner: scallop(24, 55, 0), rim: 'url(#paw)', face: 'url(#limb)', edge: '#472818' },
  7: { shape: scallop(10, 72, 5), inner: scallop(24, 55, 0), rim: 'url(#orangeDeep)', face: 'url(#orange)', edge: '#7A220A' },
  14: { shape: scallop(14, 75, 5), inner: scallop(24, 57, 0), rim: 'url(#blueDeep)', face: 'url(#blue)', edge: '#10276B' },
  30: { shape: polygon(6, 82), inner: polygon(6, 66), rim: 'url(#goldFlat)', face: 'url(#green)', edge: '#0A4420' },
  50: { shape: polygon(8, 80, 0.2, -67.5), inner: polygon(8, 65, 0.2, -67.5), rim: 'url(#steel)', face: 'url(#blue)', edge: '#10276B' },
  100: { shape: scallop(16, 74, 5), inner: scallop(24, 56, 0), rim: 'url(#gold)', face: 'url(#orange)', edge: '#7A220A' },
  200: { shape: polygon(6, 80), inner: polygon(6, 64), rim: 'url(#gold)', face: 'url(#blue)', edge: '#10276B' },
  365: { shape: scallop(20, 76, 5), inner: scallop(24, 58, 0), rim: 'url(#gold)', face: 'url(#orangeDeep)', edge: '#5F1A06' },
};

const LOCKED = { rim: '#CFC7BA', face: '#E4DED3', edge: '#CFC7BA', mark: '#A79E91', extra: '#D8D1C5' };

/** Each badge keeps what the one before had and adds something. */
export function buildBadge(days: MilestoneDays, locked = false): Scene {
  const look = looks[days];
  const y = days >= 100 ? 16 : days >= 14 ? 4 : 0;
  const back: Shape[] = [];
  const front: Shape[] = [];

  if (days === 365) {
    for (let i = 0; i < 14; i += 1) back.push(path('M0 0L-13 -98Q0 -102 13 -98Z', 'url(#sun)', { transform: `rotate(${(i * 360) / 14}) scale(${i % 2 ? 0.86 : 1})` }));
  }
  if (days >= 200) back.push(...wings('url(#white)', '#B9AE9F').map((w) => ({ ...w, a: { ...w.a, transform: `translate(0 ${y - 6}) ${w.a.transform}` } })));
  if (days >= 50) back.push(...ribbons(days === 50 ? 'url(#orange)' : days === 200 ? 'url(#orange)' : 'url(#blue)', days === 50 || days === 200 ? 'url(#orangeDeep)' : 'url(#blueDeep)'));

  if (days === 7) front.push(flame(0, -66, 0.8));
  if (days === 14) front.push(flame(-17, -62, 0.62), flame(17, -62, 0.62), flame(0, -70, 0.86));
  if (days === 30) front.push(...laurel(76, 5, 'url(#goldFlat)', '#A8650F'), path(star(0, -74, 17, 8.5), 'url(#gold)', { stroke: '#FFFFFF', strokeWidth: 3, strokeLinejoin: 'round' }));
  if (days === 50) front.push(...[-1, 0, 1].map((i) => path(star(i * 27, -70 + Math.abs(i) * 8, i ? 12 : 17, i ? 6 : 8.5), 'url(#gold)', { stroke: '#FFFFFF', strokeWidth: 3, strokeLinejoin: 'round' })));
  if (days === 100) front.push(...head({ mood: 'proud', stage: 'athlete', look: [0, 0] }, -52, 0.5));
  if (days === 200) front.push(...head({ mood: 'happy', stage: 'champion', look: [0, 0] }, -50, 0.52), ...laurel(72, 4, 'url(#goldFlat)', '#A8650F').map((l) => ({ ...l, a: { ...l.a, transform: `translate(0 ${y}) ${l.a.transform}` } })));
  if (days === 365) front.push(...head({ mood: 'proud', stage: 'legend', outfit: 'crown', look: [0, 0] }, -36, 0.47), ...laurel(74, 5, 'url(#goldFlat)', '#A8650F').map((l) => ({ ...l, a: { ...l.a, transform: `translate(0 ${y}) ${l.a.transform}` } })));

  const tall = days < 10 ? 58 : days < 100 ? 48 : 36;
  const numeralY = days >= 100 ? 14 : days === 7 || days === 14 ? 6 : 2;
  const seat: Shape[] = locked
    ? [
        path(look.shape, LOCKED.rim),
        path(look.inner, LOCKED.face),
        ...number(days, numeralY, tall, LOCKED.mark, LOCKED.face),
      ]
    : [
        path(look.shape, '#3B2416', { opacity: 0.16, transform: 'translate(0 5)' }),
        path(look.shape, look.rim, { stroke: look.edge, strokeWidth: 1.6, strokeOpacity: 0.5 }),
        path(look.inner, look.face, { stroke: look.edge, strokeWidth: 2.4, strokeOpacity: 0.55 }),
        line('M-47 -14C-42 -34 -26 -46 -6 -48', '#FFFFFF', 5, { opacity: 0.4 }),
        oval(0, 40, 34, 9, '#FFFFFF', { opacity: 0.1 }),
        ...number(days, numeralY, tall, '#FFFFFF', look.edge),
      ];
  if (days === 3 && !locked) seat.push(circle(-34, 34, 3.4, '#FFD466'), circle(0, 48, 3.4, '#FFD466'), circle(34, 34, 3.4, '#FFD466'));
  if (days >= 100 && !locked) front.push(sparkle(-78, -58, 9, '#FFCF57'), sparkle(80, -52, 11, '#FFCF57'));
  if (days === 365 && !locked) front.push(sparkle(-84, 46, 9, '#FFCF57'), sparkle(84, 52, 8, '#F58A4B'), sparkle(58, -84, 7, '#F58A4B'));

  const quiet = (items: Shape[]) => (locked ? (flatten(items.filter((s) => s.a.fill !== 'url(#sun)'), LOCKED.extra) as Shape[]) : items);
  const parts: Part[] = [{ key: 'badge', c: [...quiet(back), place({ x: 0, y }, seat), ...quiet(front)] }];
  return { view: [-100, -100, 200], defs: headDefs, parts };
}
