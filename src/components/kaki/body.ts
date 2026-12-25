import { along, circle, clip, cuff, curve, endAngle, line, n, oval, path, place, star, tube, type Defs, type Frame, type Pt, type Shape } from './core';
import { paw } from './head';
import { EDGE } from './paint';
import type { KakiOutfit, KakiStage } from './types';

/** Body measurements in drawing units. The hips are at 0,0 and up is negative. */
export interface Build {
  stage: KakiStage;
  /** Hips to neck. */
  tall: number;
  shoulder: number;
  waist: number;
  hip: number;
  head: number;
  arm: number;
  leg: number;
  scale: number;
}

export const builds: Record<KakiStage, Build> = {
  pup: { stage: 'pup', tall: 74, shoulder: 33, waist: 43, hip: 45, head: 1.06, arm: 12.5, leg: 15, scale: 0.92 },
  paddler: { stage: 'paddler', tall: 98, shoulder: 36, waist: 45, hip: 48, head: 1, arm: 13.5, leg: 16, scale: 1.02 },
  athlete: { stage: 'athlete', tall: 120, shoulder: 43, waist: 45, hip: 50, head: 0.96, arm: 15.5, leg: 18, scale: 1.08 },
  champion: { stage: 'champion', tall: 128, shoulder: 60, waist: 47, hip: 50, head: 0.92, arm: 20, leg: 20, scale: 1.1 },
  legend: { stage: 'legend', tall: 132, shoulder: 62, waist: 48, hip: 51, head: 0.92, arm: 20.5, leg: 20.5, scale: 1.1 },
};

export interface Spine {
  b: Build;
  /** Sideways bow of the body. */
  bend: number;
}

/** Edge of the body: `u` runs 0 at the hips to 1 at the neck, `side` -1 to 1. */
export function edge({ b, bend }: Spine, u: number, side: number): Pt {
  const keys = [b.hip * 0.62, b.hip * 0.9, b.hip, b.waist * 1.0, (b.waist + b.shoulder) / 2, b.shoulder, b.shoulder * 0.72];
  const ys = [-0.13, -0.03, 0.14, 0.42, 0.64, 0.84, 1.02];
  let w = keys[keys.length - 1];
  for (let i = 0; i < ys.length - 1; i += 1) {
    if (u <= ys[i + 1]) {
      const t = Math.max(0, (u - ys[i]) / (ys[i + 1] - ys[i]));
      w = keys[i] + (keys[i + 1] - keys[i]) * t;
      break;
    }
  }
  const mid = Math.max(0, Math.min(1, u));
  return [bend * 4 * mid * (1 - mid) + side * w, -u * b.tall];
}

const LEVELS = [-0.12, -0.02, 0.14, 0.42, 0.64, 0.84, 1.02];
export function bodyPath(s: Spine): string {
  const left = LEVELS.map((u) => edge(s, u, -1));
  const right = LEVELS.map((u) => edge(s, u, 1)).reverse();
  return curve([[0, s.b.tall * 0.12 + 6], ...left, ...right], true);
}

export function bodyDefs(s: Spine): Defs {
  return { body: { t: 'clip', d: bodyPath(s) } };
}

/** A wrap-around band of cloth between two heights. */
function wrap(s: Spine, u0: number, u1: number, sag = 7, out = 1.03): string {
  const [ax, ay] = edge(s, u0, -out);
  const [bx, by] = edge(s, u0, out);
  const [cx, cy] = edge(s, u1, out);
  const [dx, dy] = edge(s, u1, -out);
  const [ex, ey] = edge(s, (u0 + u1) / 2, out);
  const [fx, fy] = edge(s, (u0 + u1) / 2, -out);
  return `M${n(ax)} ${n(ay)}Q${n((ax + bx) / 2)} ${n(ay + sag * 2)} ${n(bx)} ${n(by)}Q${n(2 * ex - (bx + cx) / 2)} ${n(2 * ey - (by + cy) / 2)} ${n(cx)} ${n(cy)}Q${n((cx + dx) / 2)} ${n(cy + sag * 2)} ${n(dx)} ${n(dy)}Q${n(2 * fx - (dx + ax) / 2)} ${n(2 * fy - (dy + ay) / 2)} ${n(ax)} ${n(ay)}Z`;
}

export function torso(s: Spine, look = 0): Shape[] {
  const { b } = s;
  const strong = b.stage === 'champion' || b.stage === 'legend';
  const bx = look * 9;
  const bellyLevels: [number, number][] = [[0.02, 0.5], [0.16, 0.68], [0.4, 0.72], [0.64, strong ? 0.72 : 0.66], [0.84, strong ? 0.56 : 0.52], [1.02, 0.3]];
  const side = (k: number) => bellyLevels.map(([u, w]) => { const [x, y] = edge(s, u, k * w); return [x + bx, y] as Pt; });
  const belly = curve([[bx, b.tall * 0.06 + 2], ...side(-1), ...side(1).reverse()], true);
  const [sx, sy] = edge(s, 0.62, 0);
  const inner: Shape[] = [
    path(belly, 'url(#belly)'),
    // Light on the left flank, shadow down the right, and the head's shadow on the chest.
    path(tube([0.04, 0.2, 0.42, 0.62, 0.78].map((u) => edge(s, u, -0.91)), [0.4, 2.6, 3, 2.6, 0.4]), '#FFD9A8', { opacity: 0.32 }),
    path(`${curve([-0.1, 0.1, 0.3, 0.5, 0.7, 0.9].map((u) => edge(s, u, 0.72)))}L90 ${-b.tall}V20Z`, '#2E170C', { opacity: 0.13 }),
    oval(bx * 0.5, -b.tall + 4 * b.head, b.shoulder * 1.6, 44 * b.head, 'url(#under)'),
  ];
  if (strong) {
    inner.push(
      line(`M${n(sx + bx - 27)} ${n(sy - 2)}Q${n(sx + bx - 13)} ${n(sy + 9)} ${n(sx + bx)} ${n(sy)}Q${n(sx + bx + 13)} ${n(sy + 9)} ${n(sx + bx + 27)} ${n(sy - 2)}`, '#B98755', 3.2, { opacity: 0.6 }),
      line(`M${n(sx + bx)} ${n(sy + 1)}V${n(sy + 42)}M${n(sx + bx - 14)} ${n(sy + 22)}q7 4 13 0M${n(sx + bx + 1)} ${n(sy + 22)}q7 4 13 0`, '#B98755', 2.6, { opacity: 0.42 }),
    );
  } else {
    const [fx, fy] = edge(s, 0.7, 0);
    inner.push(line(`M${n(fx + bx - 9)} ${n(fy)}l4 6l4 -5l4 6l4 -6`, '#D0A373', 2.6, { opacity: 0.8 }));
  }
  return [path(bodyPath(s), 'url(#fur)'), clip('body', inner)];
}

export type Grip = 'open' | 'fist' | 'mitt';

export interface ArmPose {
  /** Elbow then wrist, measured like the body. */
  to: readonly [Pt, Pt];
  hand?: Grip;
  /** Which side of the body it hangs from. */
  side: -1 | 1;
  from?: Pt;
  /** Turns the hand away from the direction of the forearm. */
  turn?: number;
}

export const shoulderOf = (s: Spine, side: number): Pt => {
  const [x, y] = edge(s, 0.8, side);
  return [x - side * (s.b.arm * 0.72), y];
};

export function arm(s: Spine, pose: ArmPose, outfit?: KakiOutfit): Shape[] {
  const { b } = s;
  const from = pose.from ?? shoulderOf(s, pose.side);
  const pts: Pt[] = [from, pose.to[0], pose.to[1]];
  const strong = b.stage === 'champion' || b.stage === 'legend';
  const widths = strong ? [b.arm * 1.08, b.arm * 0.88, b.arm * 0.66] : [b.arm, b.arm * 0.88, b.arm * 0.74];
  const out: Shape[] = [];
  const d = tube(pts, widths);
  const [hx, hy] = pts[2];
  const ang = endAngle(pts) + (pose.turn ?? 0);
  out.push(hand(hx, hy, ang, 0.42 + (b.arm / 15.5) * 0.76, pose.hand ?? 'mitt', pose.side));
  out.push(path(d, 'url(#limb)', { stroke: EDGE, strokeWidth: 1.6, strokeOpacity: 0.32 }));
  if (outfit === 'hoodie') {
    out.push(
      path(tube(pts, widths, 0, 1.5, 3), 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.6, strokeOpacity: 0.4 }),
      path(cuff(pts, widths, 1.5, 1.74, 3.8), 'url(#orangeDeep)'),
      line(crease(pts, 0.92, b.arm * 0.7), '#8E2A0C', 2.4, { opacity: 0.45 }),
    );
    return out;
  }
  if (outfit === 'raincoat') {
    out.push(
      path(tube(pts, widths, 0, 1.55, 3.2), 'url(#yellow)', { stroke: '#A16207', strokeWidth: 1.6, strokeOpacity: 0.45 }),
      path(cuff(pts, widths, 1.5, 1.76, 3.6), 'url(#yellowDeep)'),
    );
    return out;
  }
  if (outfit === 'batik' || outfit === 'hawker_tee') {
    const sleeveFill = outfit === 'batik' ? 'url(#batik)' : 'url(#cream)';
    const sleeveEdge = outfit === 'batik' ? '#10276B' : '#8A7A66';
    out.push(
      path(cuff(pts, widths, 0.05, 0.72, 3.5), sleeveFill, { stroke: sleeveEdge, strokeWidth: 1.3, strokeOpacity: 0.45 }),
    );
    return out;
  }
  if (b.stage === 'paddler') {
    // Swim floats, snug round the upper arm.
    out.push(
      path(cuff(pts, widths, 0.34, 0.92, 6.5), 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.4, strokeOpacity: 0.4 }),
      path(cuff(pts, widths, 0.56, 0.72, 6.9), 'url(#white)'),
    );
  }
  if (strong) {
    const legend = b.stage === 'legend';
    out.push(path(cuff(pts, widths, 1.46, 1.8, 2.6), legend ? 'url(#gold)' : 'url(#orange)', { stroke: legend ? '#8A4F0A' : '#8E2A0C', strokeWidth: 1.2, strokeOpacity: 0.5 }));
    if (!legend) out.push(path(cuff(pts, widths, 1.58, 1.67, 2.8), '#FFFFFF'));
  } else if (b.stage === 'athlete') {
    out.push(path(cuff(pts, widths, 1.5, 1.8, 2), 'url(#white)'), path(cuff(pts, widths, 1.61, 1.69, 2.2), '#E05224'));
  }
  return out;
}

function crease(pts: Pt[], t: number, half: number): string {
  const [x0, y0] = along(pts, t - 0.05);
  const [x1, y1] = along(pts, t + 0.05);
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
  const [x, y] = along(pts, t);
  return `M${n(x - nx * half)} ${n(y - ny * half)}Q${n(x + (x1 - x0) * 0.4)} ${n(y + (y1 - y0) * 0.4)} ${n(x + nx * half * 0.2)} ${n(y + ny * half * 0.2)}`;
}

/** Paws point along +x, with the thumb towards the body. */
function hand(x: number, y: number, ang: number, k: number, grip: Grip, side: number): Shape {
  const rim = { stroke: EDGE, strokeWidth: 1.6, strokeOpacity: 0.4 };
  const flip = side < 0 ? 1 : -1;
  const parts: Shape[] = [];
  if (grip === 'open') {
    const tip = (a: number, r: number, w: number) => {
      const t = (a * Math.PI) / 180;
      return path(tube([[4, 0], [8 + Math.cos(t) * r * 0.5, Math.sin(t) * r * 0.5], [8 + Math.cos(t) * r, Math.sin(t) * r]], [w, w, w * 0.92]), 'url(#paw)', rim);
    };
    parts.push(tip(-44 * flip, 13, 5), tip(-15 * flip, 17, 5.4), tip(15 * flip, 16.5, 5.4), tip(64 * flip, 13, 5.2));
    parts.push(circle(6, 0, 12.5, 'url(#paw)'), oval(8.5, 0, 7, 6.5, '#D79A7C', { opacity: 0.9 }));
    parts.push(...[-44, -15, 15].map((a) => { const t = (a * flip * Math.PI) / 180; return circle(8 + Math.cos(t) * 14, Math.sin(t) * 14, 2.7, '#D79A7C', { opacity: 0.9 }); }));
  } else if (grip === 'fist') {
    parts.push(
      path(curve([[-4, -11], [8, -13], [18, -9], [20, 0], [18, 9], [8, 13], [-4, 11]], true), 'url(#paw)', rim),
      line('M10 -10Q17 -9.500 18 -5M11 -3.500Q18 -3.500 19 0M11 3.500Q18 3.500 18 6', EDGE, 1.8, { opacity: 0.65 }),
      oval(5, 7.5 * flip, 8, 4.6, '#7C4D31', { ...rim, transform: `rotate(${-20 * flip} 5 ${7.5 * flip})` }),
    );
  } else {
    parts.push(
      path(curve([[-4, -11], [8, -12.5], [18, -8.5], [21, 0], [18, 8.5], [8, 12.5], [-4, 11]], true), 'url(#paw)', rim),
      line('M13.500 -5.500L20 -4.500M14.500 1L21 1.200M13 6.500L18.500 6.800', EDGE, 1.8, { opacity: 0.6 }),
    );
  }
  return place({ x, y, r: ang, s: k }, parts);
}

/** Leg: hip, knee, ankle. `foot` is the way the toes point; undefined faces us. */
export interface LegPose {
  to: readonly [Pt, Pt];
  from: Pt;
  foot?: number;
  far?: boolean;
  /** Sole towards us, for sitting and floating. */
  sole?: boolean;
  soleTurn?: number;
}

export function leg(b: Build, p: LegPose): Shape[] {
  const pts: Pt[] = [p.from, p.to[0], p.to[1]];
  const k = b.leg / 18;
  const rim = { stroke: EDGE, strokeWidth: 1.6, strokeOpacity: 0.32 };
  const [x, y] = p.to[1];
  const limb = path(tube(pts, [b.leg * 1.2, b.leg * 1.02, b.leg * 0.7]), p.far ? 'url(#limbFar)' : 'url(#limb)', rim);
  if (p.sole) {
    const foot = place({ x, y, r: p.soleTurn ?? 0, s: k }, [
      path(curve([[-14, 15], [-20, -4], [-17, -20], [0, -26], [17, -20], [20, -4], [14, 15], [0, 20]], true), 'url(#paw)', rim),
      oval(0, 4, 10.5, 10, '#D79A7C'),
      circle(-12, -13, 4.2, '#D79A7C'),
      circle(-4.3, -18, 4.4, '#D79A7C'),
      circle(4.3, -18, 4.4, '#D79A7C'),
      circle(12, -13, 4.2, '#D79A7C'),
    ]);
    return [limb, foot];
  }
  if (p.foot === undefined) {
    const s = Math.sign(p.from[0]) || 1;
    return [
      limb,
      place({ x: x + s * 3, y: y + 3, s: k }, [
        path(curve([[-23, 9], [-21, -3], [-9, -12], [9, -12], [21, -3], [23, 9], [0, 14]], true), 'url(#paw)', rim),
        line('M-8 5V12.500M0 5.500V13.500M8 5V12.500', EDGE, 2.1, { opacity: 0.6 }),
        oval(-4, -6, 9, 3.4, '#FFD9A8', { opacity: 0.2 }),
      ]),
    ];
  }
  return [
    place({ x, y, r: p.foot, s: k }, [
      path(curve([[-12, 0], [-9, -11], [8, -10], [26, -3], [35, 5], [30, 12], [8, 13], [-9, 12]], true), p.far ? 'url(#limbFar)' : 'url(#paw)', rim),
      line('M22 2.500L31 6M20 7L29 10', EDGE, 1.9, { opacity: 0.55 }),
    ]),
    limb,
  ];
}

export function tail(pts: Pt[], b: Build, thick = 1): Shape[] {
  const k = (b.hip / 50) * thick;
  const w = [21 * k, 19 * k, 14 * k, 7.5 * k];
  const widths = pts.length === 4 ? w : [21 * k, 20 * k, 17 * k, 13 * k, 7 * k];
  const end = pts.length - 1;
  const out = [
    path(tube(pts, widths), 'url(#tail)', { stroke: EDGE, strokeWidth: 1.6, strokeOpacity: 0.3 }),
    path(tube([0.6, 1.2, 1.8, 2.4].map((t) => { const [x, y] = along(pts, t); return [x - 4 * k, y - 7 * k] as Pt; }), [0.5, 4.5 * k, 4 * k, 0.5]), '#FFD9A8', { opacity: 0.2 }),
  ];
  if (b.stage === 'legend') out.push(...[1.05, 0.72].map((u) => path(cuff(pts, widths, end - u, end - u + 0.2, 2), 'url(#gold)', { stroke: '#8A4F0A', strokeWidth: 1.2, strokeOpacity: 0.5 })));
  return out;
}

// ---- Clothes ----------------------------------------------------------------

/** Behind everything: cape cloth and the hood of the hoodie. */
export function clothesBack(s: Spine, outfit: KakiOutfit | undefined, flow: Pt, spread = 1.75): Shape[] {
  const { b } = s;
  if (outfit === 'hoodie' || outfit === 'raincoat') {
    if (spread < 1.5) return [];
    const fill = outfit === 'raincoat' ? 'url(#yellowDeep)' : 'url(#orangeDeep)';
    return [path(`M${n(-b.shoulder * 1.05)} ${n(-b.tall * 0.78)}C${n(-b.shoulder * 1.7)} ${n(-b.tall - 34)} ${n(-b.shoulder)} ${n(-b.tall - 46)} 0 ${n(-b.tall - 46)}C${n(b.shoulder)} ${n(-b.tall - 46)} ${n(b.shoulder * 1.7)} ${n(-b.tall - 34)} ${n(b.shoulder * 1.05)} ${n(-b.tall * 0.78)}Z`, fill)];
  }
  if (outfit !== 'cape') return [];
  const y = -b.tall * 0.94;
  const w = b.shoulder * 0.86;
  const [fx, fy] = flow;
  const bottom = 14 + fy;
  const wide = b.hip * spread;
  const d = `M${n(-w)} ${n(y)}C${n(-w * 1.7 + fx * 0.3)} ${n(y + 34)} ${n(-wide + fx * 0.7)} ${n(bottom - 50)} ${n(-wide - 6 + fx)} ${n(bottom - 2)}C${n(-wide * 0.72 + fx)} ${n(bottom + 12)} ${n(-wide * 0.5 + fx)} ${n(bottom - 8)} ${n(-wide * 0.28 + fx)} ${n(bottom + 4)}C${n(fx - 4)} ${n(bottom + 12)} ${n(wide * 0.25 + fx)} ${n(bottom - 8)} ${n(wide * 0.45 + fx)} ${n(bottom + 3)}C${n(wide * 0.7 + fx)} ${n(bottom + 12)} ${n(wide * 0.85 + fx)} ${n(bottom)} ${n(wide + 6 + fx)} ${n(bottom - 6)}C${n(wide + fx * 0.7)} ${n(bottom - 54)} ${n(w * 1.7 + fx * 0.3)} ${n(y + 34)} ${n(w)} ${n(y)}Z`;
  return [
    path(d, 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.6, strokeOpacity: 0.5 }),
    path(`M${n(-w * 0.9)} ${n(y + 8)}C${n(-w * 1.2 + fx * 0.3)} ${n(y + 44)} ${n(-wide * 0.66 + fx * 0.7)} ${n(bottom - 44)} ${n(-wide * 0.6 + fx)} ${n(bottom)}L${n(-wide * 0.36 + fx)} ${n(bottom)}C${n(-wide * 0.4 + fx * 0.6)} ${n(bottom - 60)} ${n(-w * 0.6)} ${n(y + 40)} ${n(-w * 0.5)} ${n(y + 8)}Z`, '#8E2A0C', { opacity: 0.28 }),
    path(`M${n(w * 0.9)} ${n(y + 8)}C${n(w * 1.2 + fx * 0.3)} ${n(y + 44)} ${n(wide * 0.66 + fx * 0.7)} ${n(bottom - 44)} ${n(wide * 0.66 + fx)} ${n(bottom)}L${n(wide * 0.4 + fx)} ${n(bottom)}C${n(wide * 0.42 + fx * 0.6)} ${n(bottom - 60)} ${n(w * 0.7)} ${n(y + 40)} ${n(w * 0.5)} ${n(y + 8)}Z`, '#8E2A0C', { opacity: 0.38 }),
    line(`M${n(-wide + 1 + fx)} ${n(bottom - 8)}C${n(-wide * 0.96 + fx * 0.7)} ${n(bottom - 52)} ${n(-w * 1.55 + fx * 0.3)} ${n(y + 36)} ${n(-w * 0.94)} ${n(y + 8)}`, '#FFC59A', 3, { opacity: 0.55 }),
  ];
}

/** Over the chest, under the arms. */
export function clothesFront(s: Spine, outfit?: KakiOutfit): Shape[] {
  const { b } = s;
  const neck = -b.tall * 0.95;
  switch (outfit) {
    case 'hoodie': {
      const [px, py] = edge(s, 0.36, 0);
      const pw = b.waist * 0.62;
      return [
        path(wrapTop(s), 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.6, strokeOpacity: 0.4 }),
        path(wrap(s, 0.02, 0.13, 8, 1.07), 'url(#orangeDeep)'),
        path(`M${n(px - pw)} ${n(py + 22)}L${n(px - pw * 0.72)} ${n(py - 6)}Q${n(px)} ${n(py - 1)} ${n(px + pw * 0.72)} ${n(py - 6)}L${n(px + pw)} ${n(py + 22)}Q${n(px)} ${n(py + 30)} ${n(px - pw)} ${n(py + 22)}Z`, '#B83B14', { opacity: 0.38 }),
        line(`M${n(px - pw * 0.72)} ${n(py - 6)}Q${n(px)} ${n(py - 1)} ${n(px + pw * 0.72)} ${n(py - 6)}`, '#FFC59A', 2.4, { opacity: 0.65 }),
        oval(0, neck + 1, b.shoulder * 0.98, 19, 'url(#orangeDeep)'),
        oval(0, neck - 4, b.shoulder * 0.78, 15, '#6E1F08'),
        line(`M-13 ${n(neck + 14)}Q-16 ${n(neck + 24)} -13 ${n(neck + 34)}M13 ${n(neck + 14)}Q16 ${n(neck + 22)} 14 ${n(neck + 29)}`, '#FFF6EA', 3.6),
        line(curve([0.18, 0.4, 0.62].map((u) => edge(s, u, -0.94))), '#FFC59A', 3.6, { opacity: 0.6 }),
      ];
    }
    case 'apron': {
      const w = b.waist;
      const top = edge(s, 0.7, 0);
      const mid = edge(s, 0.4, 0);
      const low = edge(s, 0.02, 0);
      const hw = Math.min(b.shoulder * 0.62, 28);
      const d = `M${n(top[0] - hw)} ${n(top[1])}Q${n(top[0])} ${n(top[1] + 7)} ${n(top[0] + hw)} ${n(top[1])}C${n(mid[0] + hw + 2)} ${n(mid[1] - 10)} ${n(mid[0] + w * 0.7)} ${n(mid[1] - 2)} ${n(mid[0] + w * 0.93)} ${n(mid[1] + 2)}Q${n(low[0] + w * 1.02)} ${n(low[1] - 18)} ${n(low[0] + w * 0.8)} ${n(low[1] + 6)}Q${n(low[0])} ${n(low[1] + 22)} ${n(low[0] - w * 0.8)} ${n(low[1] + 6)}Q${n(low[0] - w * 1.02)} ${n(low[1] - 18)} ${n(mid[0] - w * 0.93)} ${n(mid[1] + 2)}C${n(mid[0] - w * 0.7)} ${n(mid[1] - 2)} ${n(mid[0] - hw - 2)} ${n(mid[1] - 10)} ${n(top[0] - hw)} ${n(top[1])}Z`;
      return [
        line(`M${n(top[0] - hw + 3)} ${n(top[1] + 3)}L${n(-b.shoulder * 0.62)} ${n(neck)}M${n(top[0] + hw - 3)} ${n(top[1] + 3)}L${n(b.shoulder * 0.62)} ${n(neck)}`, '#0E5C2B', 6),
        clip('body', [path(wrap(s, 0.36, 0.42, 5), '#0E5C2B')]),
        path(d, 'url(#green)', { stroke: '#0A4420', strokeWidth: 1.4, strokeOpacity: 0.5 }),
        line(`M${n(top[0] - hw + 4)} ${n(top[1] + 6)}Q${n(top[0])} ${n(top[1] + 12)} ${n(top[0] + hw - 4)} ${n(top[1] + 6)}`, '#CFEFD9', 2, { opacity: 0.75, strokeDasharray: '4 4' }),
        path(`M${n(mid[0] - 21)} ${n(mid[1] + 7)}Q${n(mid[0])} ${n(mid[1] + 12)} ${n(mid[0] + 21)} ${n(mid[1] + 7)}L${n(mid[0] + 18)} ${n(mid[1] + 29)}Q${n(mid[0])} ${n(mid[1] + 38)} ${n(mid[0] - 18)} ${n(mid[1] + 29)}Z`, '#FFF6EA'),
        ...paw(mid[0], mid[1] + 21, 0.72),
      ];
    }
    case 'towel': {
      const w = b.shoulder;
      const [lx, ly] = edge(s, 0.3, -0.66);
      const [rx, ry] = edge(s, 0.42, 0.62);
      const flap = (x: number, y: number, side: number) => [
        path(`M${n(side * w * 0.86)} ${n(neck - 3)}C${n(side * w * 0.95)} ${n(neck + 24)} ${n(x + side * 16)} ${n(y - 34)} ${n(x + side * 15)} ${n(y)}Q${n(x)} ${n(y + 5)} ${n(x - side * 13)} ${n(y)}C${n(x - side * 12)} ${n(y - 36)} ${n(side * w * 0.4)} ${n(neck + 32)} ${n(side * w * 0.2)} ${n(neck + 8)}Z`, 'url(#white)', { stroke: '#8A7A66', strokeWidth: 1.3, strokeOpacity: 0.45 }),
        path(`M${n(x + side * 15)} ${n(y - 15)}Q${n(x)} ${n(y - 10)} ${n(x - side * 13)} ${n(y - 15)}V${n(y - 8)}Q${n(x)} ${n(y - 3)} ${n(x + side * 15)} ${n(y - 8)}Z`, '#E05224'),
        line(`M${n(x + side * 8)} ${n(y + 2)}v5M${n(x + side * 2)} ${n(y + 3)}v5M${n(x - side * 4)} ${n(y + 3)}v5M${n(x - side * 9)} ${n(y + 2)}v5`, '#E9E1D6', 2.4),
      ];
      return [
        ...flap(lx, ly, -1),
        ...flap(rx, ry, 1),
        path(`M${n(-w * 0.9)} ${n(neck - 6)}Q0 ${n(neck + 40)} ${n(w * 0.9)} ${n(neck - 6)}L${n(w * 0.6)} ${n(neck - 22)}H${n(-w * 0.6)}Z`, 'url(#white)', { stroke: '#8A7A66', strokeWidth: 1.3, strokeOpacity: 0.3 }),
        line(`M${n(-w * 0.62)} ${n(neck + 2)}Q0 ${n(neck + 30)} ${n(w * 0.62)} ${n(neck + 2)}`, '#CFC3B2', 2.4, { opacity: 0.8 }),
      ];
    }
    case 'medal': {
      const [mx, my] = edge(s, b.stage === 'pup' ? 0.42 : 0.5, 0);
      const w = b.shoulder * 0.66;
      return [
        path(`M${n(-w - 6)} ${n(neck - 4)}L${n(mx - 5)} ${n(my - 10)}L${n(mx + 5)} ${n(my - 10)}L${n(-w + 8)} ${n(neck - 6)}Z`, 'url(#blue)'),
        path(`M${n(w + 6)} ${n(neck - 4)}L${n(mx + 5)} ${n(my - 10)}L${n(mx - 5)} ${n(my - 10)}L${n(w - 8)} ${n(neck - 6)}Z`, 'url(#blueDeep)'),
        line(`M${n(-w + 1)} ${n(neck - 4)}L${n(mx - 0.5)} ${n(my - 12)}`, '#FFFFFF', 2.6, { opacity: 0.9 }),
        line(`M${n(w - 1)} ${n(neck - 4)}L${n(mx + 0.5)} ${n(my - 12)}`, '#FFFFFF', 2.6, { opacity: 0.75 }),
        circle(mx, my + 4, 17, '#5B3018', { opacity: 0.28, transform: 'translate(1.5 3)' }),
        circle(mx, my + 4, 17, 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1.4 }),
        circle(mx, my + 4, 12.5, 'url(#goldFlat)', { stroke: '#FFF0B0', strokeWidth: 1.6 }),
        path(star(mx, my + 4.5, 8.5, 4), '#FFFFFF'),
      ];
    }
    case 'cape': {
      const w = b.shoulder;
      return [
        path(`M${n(-w * 0.98)} ${n(neck + 8)}C${n(-w * 0.8)} ${n(neck - 14)} ${n(w * 0.8)} ${n(neck - 14)} ${n(w * 0.98)} ${n(neck + 8)}C${n(w * 0.6)} ${n(neck + 14)} ${n(w * 0.3)} ${n(neck + 26)} 0 ${n(neck + 27)}C${n(-w * 0.3)} ${n(neck + 26)} ${n(-w * 0.6)} ${n(neck + 14)} ${n(-w * 0.98)} ${n(neck + 8)}Z`, 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.5, strokeOpacity: 0.5 }),
        circle(0, neck + 23, 10.5, 'url(#gold)', { stroke: '#8A4F0A', strokeWidth: 1.4 }),
        path(star(0, neck + 23.5, 6.2, 3), '#FFFFFF'),
      ];
    }
    case 'singlet': {
      // Classic SG olive PT singlet with crisp gold chest stripe
      const [midX, midY] = edge(s, 0.56, 0);
      return [
        clip('body', [
          path(wrap(s, -0.02, 0.82, 8, 1.08), 'url(#olive)', { stroke: '#2C3B1F', strokeWidth: 1.5, strokeOpacity: 0.5 }),
          path(wrap(s, 0.44, 0.54, 4, 1.08), '#FDE047', { opacity: 0.88 }),
          circle(midX, midY, 8, '#2C3B1F', { opacity: 0.25 }),
        ]),
        line(`M${n(-b.shoulder * 0.66)} ${n(neck + 16)}Q0 ${n(neck + 42)} ${n(b.shoulder * 0.66)} ${n(neck + 16)}`, '#FDE047', 4.5, { opacity: 0.9 }),
      ];
    }
    case 'batik': {
      // Peranakan-inspired teal & indigo batik button shirt
      const [mx, my] = edge(s, 0.48, 0);
      return [
        clip('body', [
          path(wrapTop(s), 'url(#batik)', { stroke: '#10276B', strokeWidth: 1.5, strokeOpacity: 0.5 }),
          // Floral diamond motifs
          circle(mx - 22, my - 18, 6.5, '#FDE047', { opacity: 0.78 }),
          circle(mx + 22, my - 14, 6.5, '#F58A4B', { opacity: 0.82 }),
          circle(mx - 18, my + 16, 6, '#38BDF8', { opacity: 0.75 }),
          circle(mx + 20, my + 18, 6.5, '#FDE047', { opacity: 0.78 }),
          line(`M0 ${n(neck)}V12`, '#0B4F4A', 3, { opacity: 0.65 }),
          circle(0, my - 12, 2.8, '#FFF6E6'),
          circle(0, my + 8, 2.8, '#FFF6E6'),
        ]),
        path(`M-18 ${n(neck + 2)}L0 ${n(neck + 24)}L18 ${n(neck + 2)}L10 ${n(neck - 4)}L0 ${n(neck + 8)}L-10 ${n(neck - 4)}Z`, '#0F766E', { stroke: '#0B4F4A', strokeWidth: 1.2 }),
      ];
    }
    case 'hawker_tee': {
      // Relaxed cream kopitiam tee with warm terracotta collar & kopi cup emblem
      const [mx, my] = edge(s, 0.5, 0);
      return [
        clip('body', [
          path(wrapTop(s), 'url(#cream)', { stroke: '#8A7A66', strokeWidth: 1.4, strokeOpacity: 0.45 }),
          path(wrap(s, 0.02, 0.14, 7, 1.07), '#E05224', { opacity: 0.85 }),
          // Tiny green-flower kopi emblem on chest
          path(`M${n(mx - 12)} ${n(my - 8)}H${n(mx + 12)}L${n(mx + 9)} ${n(my + 8)}Q${n(mx)} ${n(my + 12)} ${n(mx - 9)} ${n(my + 8)}Z`, '#16803C'),
          oval(mx, my - 8, 12, 3.2, '#5A2B12'),
        ]),
        line(`M${n(-b.shoulder * 0.5)} ${n(neck + 6)}Q0 ${n(neck + 26)} ${n(b.shoulder * 0.5)} ${n(neck + 6)}`, '#E05224', 6),
      ];
    }
    case 'raincoat': {
      const [mx, my] = edge(s, 0.48, 0);
      return [
        path(wrapTop(s), 'url(#yellow)', { stroke: '#A16207', strokeWidth: 1.6, strokeOpacity: 0.48 }),
        path(wrap(s, 0.02, 0.15, 8, 1.08), 'url(#yellowDeep)'),
        line(`M0 ${n(neck + 4)}V10`, '#A16207', 2.8, { opacity: 0.65 }),
        circle(mx, my - 18, 4.2, '#1D4ED8'),
        circle(mx, my + 2, 4.2, '#1D4ED8'),
        circle(mx, my + 22, 4.2, '#1D4ED8'),
        oval(0, neck + 2, b.shoulder * 0.96, 18, 'url(#yellowDeep)'),
        line(`M${n(-b.shoulder * 0.72)} ${n(neck + 22)}Q0 ${n(neck + 42)} ${n(b.shoulder * 0.72)} ${n(neck + 22)}`, '#FFFFFF', 2.6, { opacity: 0.55 }),
      ];
    }
    case 'buddy_scarf': {
      // Invite-only cosy terracotta & teal friendship scarf
      const w = b.shoulder;
      const [rx, ry] = edge(s, 0.34, 0.42);
      return [
        path(`M${n(rx - 10)} ${n(neck + 10)}L${n(rx + 14)} ${n(neck + 10)}L${n(rx + 18)} ${n(ry + 12)}Q${n(rx + 4)} ${n(ry + 18)} ${n(rx - 8)} ${n(ry + 12)}Z`, 'url(#teal)', { stroke: '#0B4F4A', strokeWidth: 1.4 }),
        line(`M${n(rx - 6)} ${n(ry + 4)}L${n(rx + 16)} ${n(ry + 4)}`, '#FFD466', 4.5),
        line(`M${n(rx - 5)} ${n(ry + 12)}v8M${n(rx + 3)} ${n(ry + 14)}v8M${n(rx + 11)} ${n(ry + 12)}v8`, '#FFF6E6', 2.6),
        path(`M${n(-w * 0.95)} ${n(neck - 4)}Q0 ${n(neck + 38)} ${n(w * 0.95)} ${n(neck - 4)}L${n(w * 0.66)} ${n(neck - 20)}H${n(-w * 0.66)}Z`, 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.5, strokeOpacity: 0.45 }),
        line(`M${n(-w * 0.66)} ${n(neck + 2)}Q0 ${n(neck + 28)} ${n(w * 0.66)} ${n(neck + 2)}`, '#2DD4BF', 5, { opacity: 0.9 }),
      ];
    }
    default:
      return [];
  }
}

/** Hoodie body: follows the torso a little further out. */
function wrapTop(s: Spine): string {
  const ls = [0.06, 0.2, 0.42, 0.64, 0.84, 0.98];
  const l = ls.map((u) => edge(s, u, -1.06));
  const r = ls.map((u) => edge(s, u, 1.06)).reverse();
  return curve([[edge(s, 0, 0)[0], 6], ...l, ...r], true, 0.9);
}

/** Swim ring: the far half goes behind the body and the near half in front. */
export function ring(s: Spine, half: 'back' | 'front'): Shape[] {
  const [x, y] = edge(s, 0.22, 0);
  const rx = s.b.hip + 19;
  const f: Frame = { x, y };
  if (half === 'back') return [place(f, [oval(0, -5, rx, 15, 'url(#orangeDeep)')])];
  const tubeD = `M${n(-rx)} -7C${n(-rx * 0.98)} 12 ${n(-rx * 0.5)} 9 0 9C${n(rx * 0.5)} 9 ${n(rx * 0.98)} 12 ${n(rx)} -7C${n(rx + 6)} 24 ${n(rx * 0.55)} 34 0 34C${n(-rx * 0.55)} 34 ${n(-rx - 6)} 24 ${n(-rx)} -7Z`;
  return [
    place(f, [
      path(tubeD, 'url(#orange)', { stroke: '#8E2A0C', strokeWidth: 1.6, strokeOpacity: 0.4 }),
      path(`M${n(-rx * 0.62)} 9.5C${n(-rx * 0.5)} 9 ${n(-rx * 0.4)} 9 ${n(-rx * 0.3)} 9L${n(-rx * 0.34)} 33C${n(-rx * 0.48)} 32 ${n(-rx * 0.6)} 31 ${n(-rx * 0.7)} 28Z`, 'url(#white)'),
      path(`M${n(rx * 0.62)} 9.5C${n(rx * 0.5)} 9 ${n(rx * 0.4)} 9 ${n(rx * 0.3)} 9L${n(rx * 0.34)} 33C${n(rx * 0.48)} 32 ${n(rx * 0.6)} 31 ${n(rx * 0.7)} 28Z`, 'url(#white)'),
      line(`M${n(-rx * 0.88)} 12C${n(-rx * 0.6)} 16 ${n(-rx * 0.3)} 15 0 15`, '#FFFFFF', 3.4, { opacity: 0.5 }),
    ]),
  ];
}
