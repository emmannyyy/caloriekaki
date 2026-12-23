/**
 * A tiny drawing kit. Kaki is described as plain data so the same drawing feeds
 * react-native-svg in the app and scripts/kaki_sheet.cjs on a computer.
 */
export type Pt = readonly [number, number];
export type Attrs = Record<string, string | number | undefined>;

export interface Shape {
  t: 'Path' | 'Circle' | 'Ellipse' | 'Rect' | 'G';
  a: Attrs;
  c?: Shape[];
  /** Something worn: stays a shade lighter in the locked dark shape. */
  worn?: boolean;
}

/** Gradients and clips, keyed by the short name used in `url(#name)`. */
export type Def =
  | { t: 'linear'; a: Attrs; stops: Stop[] }
  | { t: 'radial'; a: Attrs; stops: Stop[] }
  | { t: 'clip'; d: string };
export type Stop = readonly [offset: number, color: string, opacity?: number];
export type Defs = Record<string, Def>;

/** Where a piece sits: scale, then turn, then move. */
export interface Frame {
  x: number;
  y: number;
  r?: number;
  s?: number;
}

export const n = (v: number) => Math.round(v * 100) / 100;

export const path = (d: string, fill: string, a: Attrs = {}): Shape => ({ t: 'Path', a: { d, fill, ...a } });
export const line = (d: string, stroke: string, strokeWidth: number, a: Attrs = {}): Shape => ({
  t: 'Path',
  a: { d, fill: 'none', stroke, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', ...a },
});
export const circle = (cx: number, cy: number, r: number, fill: string, a: Attrs = {}): Shape => ({
  t: 'Circle',
  a: { cx: n(cx), cy: n(cy), r: n(r), fill, ...a },
});
export const oval = (cx: number, cy: number, rx: number, ry: number, fill: string, a: Attrs = {}): Shape => ({
  t: 'Ellipse',
  a: { cx: n(cx), cy: n(cy), rx: n(rx), ry: n(ry), fill, ...a },
});
export const rect = (x: number, y: number, width: number, height: number, rx: number, fill: string, a: Attrs = {}): Shape => ({
  t: 'Rect',
  a: { x: n(x), y: n(y), width: n(width), height: n(height), rx, fill, ...a },
});
export const group = (c: Shape[], a: Attrs = {}): Shape => ({ t: 'G', a, c });
export const worn = (c: Shape[]): Shape => ({ t: 'G', a: {}, c, worn: true });
export const clip = (name: string, c: Shape[]): Shape => group(c, { clipPath: `url(#${name})` });
export const place = (f: Frame, c: Shape[]): Shape => group(c, { transform: frameText(f) });

export const frameText = ({ x, y, r = 0, s = 1 }: Frame) =>
  `translate(${n(x)} ${n(y)}) rotate(${n(r)}) scale(${Math.round(s * 1000) / 1000})`;

export function at(f: Frame, [px, py]: Pt): Pt {
  const s = f.s ?? 1;
  const t = ((f.r ?? 0) * Math.PI) / 180;
  const c = Math.cos(t);
  const k = Math.sin(t);
  return [f.x + s * (px * c - py * k), f.y + s * (px * k + py * c)];
}

/** `inner` is measured inside `outer`. */
export function nest(outer: Frame, inner: Frame): Frame {
  const [x, y] = at(outer, [inner.x, inner.y]);
  return { x, y, r: (outer.r ?? 0) + (inner.r ?? 0), s: (outer.s ?? 1) * (inner.s ?? 1) };
}

/** A smooth curve through every point. */
export function curve(pts: readonly Pt[], closed = false, tension = 1): string {
  const N = pts.length;
  const get = (i: number) => (closed ? pts[(i + N) % N] : pts[Math.max(0, Math.min(N - 1, i))]);
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < (closed ? N : N - 1); i += 1) {
    const [a, b, c, e] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    const k = tension / 6;
    d += `C${n(b[0] + (c[0] - a[0]) * k)} ${n(b[1] + (c[1] - a[1]) * k)} ${n(c[0] - (e[0] - b[0]) * k)} ${n(c[1] - (e[1] - b[1]) * k)} ${n(c[0])} ${n(c[1])}`;
  }
  return closed ? `${d}Z` : d;
}

function sample(pts: readonly Pt[], t: number): Pt {
  const f = Math.min(pts.length - 1.0001, Math.max(0, t));
  const i = Math.floor(f);
  const u = f - i;
  const g = (j: number) => pts[Math.max(0, Math.min(pts.length - 1, j))];
  const [a, b, c, e] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
  const q = (k: 0 | 1) =>
    0.5 *
    (2 * b[k] +
      (c[k] - a[k]) * u +
      (2 * a[k] - 5 * b[k] + 4 * c[k] - e[k]) * u * u +
      (3 * b[k] - a[k] - 3 * c[k] + e[k]) * u * u * u);
  return [q(0), q(1)];
}

/** A rounded tube along the points, `widths` being half-widths at each one. */
export function tube(pts: readonly Pt[], widths: readonly number[], from = 0, to = pts.length - 1, extra = 0): string {
  const steps = Math.max(4, Math.round((to - from) * 8));
  const spine: [number, number, number][] = [];
  const left: Pt[] = [];
  const right: Pt[] = [];
  let first: Pt[] = [];
  let last: Pt[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = from + ((to - from) * i) / steps;
    const [x, y] = sample(pts, t);
    const [x0, y0] = sample(pts, t - 0.03);
    const [x1, y1] = sample(pts, t + 0.03);
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const dx = (x1 - x0) / len;
    const dy = (y1 - y0) / len;
    const j = Math.min(widths.length - 2, Math.floor(t));
    const w = widths[j] + (widths[j + 1] - widths[j]) * (t - j) + extra;
    spine.push([x, y, w]);
    left.push([x - dy * w, y + dx * w]);
    right.push([x + dy * w, y - dx * w]);
    // Half circles at both ends.
    const cap = (dir: number) =>
      [-45, 0, 45].map((deg): Pt => {
        const c = Math.cos((deg * Math.PI) / 180) * w * dir;
        const q = Math.sin((deg * Math.PI) / 180) * w * dir;
        return [x + dx * c - dy * q, y + dy * c + dx * q];
      });
    if (i === 0) first = cap(-1).reverse();
    if (i === steps) last = cap(1).reverse();
  }
  // On the inside of a sharp bend the edge would cross itself; drop those points.
  const clean = (pts2: Pt[]) => pts2.filter(([x, y]) => spine.every(([sx, sy, w]) => Math.hypot(x - sx, y - sy) > w * 0.9));
  return curve([...first, ...clean(left), ...last, ...clean(right).reverse()], true);
}

/** A band of cloth round a limb: square ends that curve with the form. */
export function cuff(pts: readonly Pt[], widths: readonly number[], from: number, to: number, extra: number, bulge = 3): string {
  const rim = (t: number) => {
    const [x, y] = sample(pts, t);
    const [x0, y0] = sample(pts, t - 0.04);
    const [x1, y1] = sample(pts, t + 0.04);
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [dx, dy] = [(x1 - x0) / len, (y1 - y0) / len];
    const j = Math.min(widths.length - 2, Math.floor(t));
    const w = widths[j] + (widths[j + 1] - widths[j]) * (t - j) + extra;
    return { a: [x - dy * w, y + dx * w] as Pt, b: [x + dy * w, y - dx * w] as Pt, m: [x + dx * bulge * 2, y + dy * bulge * 2] as Pt };
  };
  const p = rim(from);
  const c = rim((from + to) / 2);
  const q = rim(to);
  const via = (u: Pt, v: Pt, w: Pt) => `${n(2 * v[0] - (u[0] + w[0]) / 2)} ${n(2 * v[1] - (u[1] + w[1]) / 2)} ${n(w[0])} ${n(w[1])}`;
  return `M${n(p.a[0])} ${n(p.a[1])}Q${via(p.a, c.a, q.a)}Q${n(q.m[0])} ${n(q.m[1])} ${n(q.b[0])} ${n(q.b[1])}Q${via(q.b, c.b, p.b)}Q${n(p.m[0])} ${n(p.m[1])} ${n(p.a[0])} ${n(p.a[1])}Z`;
}

export const along = sample;

/** Unit direction of travel at the end of a limb, in degrees. */
export function endAngle(pts: readonly Pt[]): number {
  const a = sample(pts, pts.length - 1.25);
  const b = pts[pts.length - 1];
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}

export function star(cx: number, cy: number, R: number, r = R * 0.5, points = 5, turn = -90): string {
  let d = '';
  for (let i = 0; i < points * 2; i += 1) {
    const a = ((turn + (i * 180) / points) * Math.PI) / 180;
    const q = i % 2 ? r : R;
    d += `${i ? 'L' : 'M'}${n(cx + Math.cos(a) * q)} ${n(cy + Math.sin(a) * q)}`;
  }
  return `${d}Z`;
}

/** A four-point twinkle with curved-in sides. */
export function twinkle(cx: number, cy: number, r: number): string {
  const q = r * 0.16;
  return `M${n(cx)} ${n(cy - r)}Q${n(cx + q)} ${n(cy - q)} ${n(cx + r)} ${n(cy)}Q${n(cx + q)} ${n(cy + q)} ${n(cx)} ${n(cy + r)}Q${n(cx - q)} ${n(cy + q)} ${n(cx - r)} ${n(cy)}Q${n(cx - q)} ${n(cy - q)} ${n(cx)} ${n(cy - r)}Z`;
}
