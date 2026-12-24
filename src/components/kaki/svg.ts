import type { Attrs, Def, Defs, Shape } from './core';
import { isPart, valueAt, type Motion, type Part } from './motion';
import { paints } from './paint';
import type { Scene } from './scene';

/** Colour of a locked Kaki. */
export const SHADOW_FILL = '#4A4039';
const WORN_FILL = '#77695E';

const DECOR = ['sheen', 'shade', 'bandShade', 'blush'];

/** Names used by `url(#name)` inside a drawing. */
export function usedDefs(shapes: readonly (Part | Shape)[], found = new Set<string>()): Set<string> {
  for (const s of shapes) {
    if (!isPart(s)) {
      for (const v of [s.a.fill, s.a.stroke, s.a.clipPath]) {
        const m = typeof v === 'string' && /^url\(#(\w+)\)$/.exec(v);
        if (m) found.add(m[1]);
      }
    }
    if (s.c) usedDefs(s.c, found);
  }
  return found;
}

export const defFor = (defs: Defs, name: string): Def | undefined => defs[name] ?? paints[name];

/** The same drawing as one dark shape: no light, no see-through marks, no effects. */
export function flatten(items: readonly (Part | Shape)[], colour = SHADOW_FILL): (Part | Shape)[] {
  return items.flatMap((s): (Part | Shape)[] => {
    if (isPart(s)) return s.fx ? [] : [{ ...s, c: flatten(s.c, colour) }];
    const { fill, stroke, opacity, clipPath } = s.a;
    if (typeof opacity === 'number' && opacity < 0.9) return [];
    if (clipPath && clipPath !== 'url(#headWide)') return [];
    if (typeof fill === 'string' && DECOR.some((d) => fill === `url(#${d})`)) return [];
    const a: Attrs = { ...s.a };
    if (fill && fill !== 'none') a.fill = colour;
    if (stroke) a.stroke = colour;
    delete a.strokeOpacity;
    return [{ ...s, a, c: s.c && (flatten(s.c, s.worn && colour === SHADOW_FILL ? WORN_FILL : colour) as Shape[]) }];
  });
}

const kebab = (k: string) => (/^(gradientUnits|gradientTransform|clipPathUnits)$/.test(k) ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
const attrs = (a: Attrs, id: string) =>
  Object.entries(a)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${kebab(k)}="${String(v).replace(/^url\(#/, `url(#${id}-`)}"`)
    .join('');

function motionText(m: Motion, ms: number): string {
  const t = ms / m.ms;
  const [ox, oy] = m.origin;
  const v = (list: number[] | undefined, rest: number) => valueAt(list, t, rest);
  return ` transform="translate(${v(m.x, 0) + ox} ${v(m.y, 0) + oy}) rotate(${v(m.rotate, 0)}) scale(${v(m.scaleX, 1)} ${v(m.scaleY, 1)}) translate(${-ox} ${-oy})" opacity="${v(m.opacity, 1)}"`;
}

function write(items: readonly (Part | Shape)[], id: string, ms?: number): string {
  return items
    .map((s) => {
      if (isPart(s)) return `<g${s.motion && ms !== undefined ? motionText(s.motion, ms) : ''}>${write(s.c, id, ms)}</g>`;
      const tag = s.t.toLowerCase();
      return s.c ? `<${tag}${attrs(s.a, id)}>${write(s.c, id, ms)}</${tag}>` : `<${tag}${attrs(s.a, id)}/>`;
    })
    .join('');
}

/** Plain SVG text, for looking at drawings outside the app. `at` freezes the motion at that millisecond. */
export function toSvg(scene: Scene, { id, flat, at }: { id: string; flat?: boolean | string; at?: number }): string {
  const parts = flat ? flatten(scene.parts) : scene.parts;
  const defs = [...usedDefs(parts)]
    .map((name) => {
      const d = defFor(scene.defs, name);
      if (!d) throw new Error(`Kaki drawing uses unknown paint "${name}"`);
      if (d.t === 'clip') return `<clipPath id="${id}-${name}"><path d="${d.d}"/></clipPath>`;
      const tag = d.t === 'linear' ? 'linearGradient' : 'radialGradient';
      return `<${tag} id="${id}-${name}"${attrs(d.a, id)}>${d.stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`).join('')}</${tag}>`;
    })
    .join('');
  return `<defs>${defs}</defs>${write(parts, id, at)}`;
}
