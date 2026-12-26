import { circle, clip, curve, group, line, oval, path, star, worn, type Defs, type Pt, type Shape } from './core';
import { DARK, EDGE, INK, ORANGE } from './paint';
import type { KakiMood, KakiOutfit, KakiStage } from './types';

// Same proportions as the app icon, measured from the middle of the face.
export const HEAD = 'M0 -73C49 -73 88 -50 88 3C88 50 49 73 0 73C-49 73 -88 50 -88 3C-88 -50 -49 -73 0 -73Z';
const HEAD_WIDE = 'M0 -74.500C50 -74.500 89.500 -51 89.500 3C89.500 51 50 74.500 0 74.500C-50 74.500 -89.500 51 -89.500 3C-89.500 -51 -50 -74.500 0 -74.500Z';

/** `curious` is only for thinking: one brow up, lips to the side. */
export type Face = KakiMood | 'curious';

export interface HeadLook {
  mood: Face;
  stage: KakiStage;
  outfit?: KakiOutfit;
  /** Which way the face points, -1 to 1 each way. */
  look: Pt;
  /** Avatars: fewer, bolder marks. */
  small?: boolean;
}

export const headDefs: Defs = {
  head: { t: 'clip', d: HEAD },
  headWide: { t: 'clip', d: HEAD_WIDE },
};

type Gear = 'tuft' | 'goggles' | 'band' | 'champ' | 'legend' | 'cap' | 'crown' | 'bucket_hat' | 'captain_cap';
const HATS: readonly (KakiOutfit | undefined)[] = ['cap', 'crown', 'bucket_hat', 'captain_cap'];
function gearFor(stage: KakiStage, outfit?: KakiOutfit): Gear {
  if (outfit === 'headband') return 'band';
  if (HATS.includes(outfit)) return outfit as Gear;
  return { pup: 'tuft', paddler: 'goggles', athlete: 'band', champion: 'champ', legend: 'legend' }[stage] as Gear;
}

/** Loose ends of the headband. They hang behind the arms as well as the skull. */
export function headTies({ stage, outfit, look: [tx] }: HeadLook): Shape[] {
  const out: Shape[] = [];
  const gear = gearFor(stage, outfit);
  if (gear === 'champ' || gear === 'legend') {
    const gold = gear === 'legend';
    const x = 82 - tx * 4;
    out.push(
      path(`M${x - 6} -42C${x + 22} -52 ${x + 34} -40 ${x + 52} -46C${x + 46} -34 ${x + 48} -30 ${x + 50} -24C${x + 30} -20 ${x + 18} -28 ${x - 6} -28Z`, gold ? 'url(#goldDeep)' : 'url(#orangeDeep)'),
      path(`M${x - 6} -38C${x + 14} -38 ${x + 22} -22 ${x + 38} -18C${x + 30} -12 ${x + 28} -6 ${x + 28} 0C${x + 12} -4 ${x + 4} -18 ${x - 8} -24Z`, gold ? 'url(#gold)' : 'url(#orange)'),
      circle(x, -34, 8, gold ? 'url(#gold)' : 'url(#orange)'),
    );
  }
  return out;
}

/** Ears and anything else seen behind the skull. */
export function headBack({ look: [tx, ty] }: HeadLook): Shape[] {
  const out: Shape[] = [];
  for (const side of [-1, 1]) {
    const x = side * 76 - tx * 5;
    const y = -34 - ty * 4;
    out.push(
      circle(x, y, 17, 'url(#fur)', { stroke: EDGE, strokeWidth: 1.2, strokeOpacity: 0.3 }),
      circle(x + side * -1, y + 1.5, 9.5, 'url(#ear)'),
    );
  }
  return out;
}

export function headBase({ stage, outfit, look: [tx, ty], small }: HeadLook): Shape[] {
  const mx = tx * 9;
  const my = ty * 6;
  const muzzle = `M${mx} ${6 + my}C${mx + 12} ${-8 + my} ${mx + 40} ${-9 + my} ${58 + mx * 0.7} ${7 + my}C${72 + mx * 0.4} ${20 + my} 88 ${16 + my} 100 ${4 + my}V90H-100V${4 + my}C-88 ${16 + my} ${-72 + mx * 0.4} ${20 + my} ${-58 + mx * 0.7} ${7 + my}C${mx - 40} ${-9 + my} ${mx - 12} ${-8 + my} ${mx} ${6 + my}Z`;
  const out: Shape[] = [path(HEAD, 'url(#fur)')];
  const inner: Shape[] = [
    oval(-26, -46, 52, 26, 'url(#sheen)'),
    path(muzzle, 'url(#cream)'),
    // Soft fold under the cheeks, then light bouncing back up the jaw.
    path('M-92 30C-60 74 60 74 92 30V90H-92Z', '#C98F5C', { opacity: 0.22 }),
    path('M-92 44C-56 84 56 84 92 44V90H-92Z', '#8C5530', { opacity: 0.2 }),
    path('M88 3C88 50 49 73 0 73C40 66 76 44 79 2C80 -24 70 -44 56 -56C78 -42 88 -20 88 3Z', '#2E170C', { opacity: 0.1 }),
  ];
  if (!small) {
    inner.push(
      path('M-85.500 12C-88 -46 -46 -71 8 -71C-34 -64 -76 -42 -78 -6C-79 2 -82 8 -85.500 12Z', '#FFDDB0', { opacity: 0.24 }),
      line('M-66 27l-9 4M-68 34l-8 5M66 27l9 4M68 34l8 5', DARK, 2, { opacity: 0.18 }),
    );
  }
  out.push(clip('head', inner));
  if (stage === 'pup' && gearFor(stage, outfit) === 'tuft') {
    out.push(
      path('M-24 -66C-30 -84 -22 -96 -10 -98C-14 -92 -12 -88 -8 -86C-6 -98 4 -108 18 -106C11 -101 10 -95 12 -90C18 -96 26 -96 32 -91C24 -88 25 -78 22 -67C8 -74 -10 -74 -24 -66Z', 'url(#fur)', { stroke: EDGE, strokeWidth: 1.2, strokeOpacity: 0.25 }),
      line('M-12 -76C-15 -83 -13 -88 -10 -92M3 -78C2 -88 5 -95 10 -100M16 -76C16 -83 19 -88 24 -90', '#C98F60', 2.4, { opacity: 0.7 }),
    );
  }
  return out;
}

/** Closed or open eyes. Open ones are the only part that blinks. */
export function headEyes({ mood, look: [tx, ty], outfit, small }: HeadLook): Shape[] {
  if (outfit === 'shades') return [];
  const out: Shape[] = [];
  for (const side of [-1, 1]) {
    const x = side * 41 + tx * 8;
    const y = -3 + ty * 6;
    const squeeze = 1 - Math.max(0, side * tx) * 0.12;
    if (mood === 'proud') {
      out.push(line(`M${x - 16} ${y + 6}Q${x} ${y - 20} ${x + 16} ${y + 6}`, INK, small ? 9 : 7));
      continue;
    }
    if (mood === 'sleepy') {
      out.push(line(`M${x - 15} ${y}Q${x} ${y + 15} ${x + 15} ${y}`, INK, small ? 8 : 6));
      if (!small) out.push(line(`M${x + side * 15} ${y + 1}l${side * 5} 3`, INK, 4));
      continue;
    }
    const k = mood === 'wow' ? 1.16 : mood === 'worried' ? 0.95 : 1;
    const rx = 15.5 * k * squeeze;
    const ry = 18 * k;
    out.push(
      oval(x, y, rx + 3.6, ry + 3.6, mood === 'wow' ? '#FFFFFF' : '#FFF4E2'),
      oval(x, y, rx, ry, 'url(#eye)'),
    );
    // A lid across the top, sloping in towards the nose or away from it.
    if (mood === 'focused') out.push(path(lid(x, y, rx + 4.4, ry + 4.4, side * -0.34, -8), '#74462B'));
    if (mood === 'worried') out.push(path(lid(x, y, rx + 4.4, ry + 4.4, side * 0.3, -13), '#74462B'));
    const top = mood === 'focused' || mood === 'worried' ? y - 1 : y - 7;
    if (mood === 'wow') out.push(path(star(x - 3, y - 5, 9, 4.4), '#FFFFFF'));
    else out.push(circle(x - 4.5 + tx * 2, top, small ? 6.4 : 5.8, '#FFFFFF'));
    out.push(circle(x + 5.5, y + 8, 2.8, '#FFFFFF', { opacity: 0.85 }));
  }
  return out;
}

/** The part of an oval above a sloping line. */
function lid(cx: number, cy: number, rx: number, ry: number, slope: number, level: number): string {
  const pts: string[] = [];
  for (let i = 0; i <= 48; i += 1) {
    const a = (i / 48) * 2 * Math.PI + Math.PI / 2;
    const px = Math.cos(a) * rx;
    const py = Math.sin(a) * ry;
    if (py <= level + slope * px) pts.push(`${(cx + px).toFixed(1)} ${(cy + py).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function brows(mood: Face, tx: number, ty: number, small?: boolean): Shape[] {
  const w = small ? 6.5 : 5.5;
  const make = (inner: number, outer: number, lift: number) =>
    [-1, 1].map((side) => {
      const x = side * 41 + tx * 8;
      const y = -31 + ty * 6 + lift;
      return line(`M${x - side * 13} ${y + inner}Q${x} ${y + (inner + outer) / 2 - 5} ${x + side * 14} ${y + outer}`, EDGE, w);
    });
  switch (mood) {
    case 'focused':
      return make(9, -2, 3);
    case 'worried':
      return make(-3, 9, 0);
    case 'curious':
      return [make(4, 1, 1)[0], make(1, -2, -7)[1]];
    case 'proud':
      return make(0, 2, -1);
    case 'wow':
      return make(-3, 1, -4);
    case 'sleepy':
      return small ? [] : make(2, 5, 4);
    default:
      return small ? [] : make(0, 3, 0);
  }
}

function mouth(mood: Face, x: number, y: number, small?: boolean): Shape[] {
  const w = small ? 6 : 4.6;
  const lip = `M${x} ${y - 7}V${y}`;
  const smile = `M${x - 28} ${y + 4}C${x - 20} ${y + 14} ${x - 4} ${y + 12} ${x} ${y}C${x + 4} ${y + 12} ${x + 20} ${y + 14} ${x + 28} ${y + 4}`;
  const open = (half: number, deep: number): Shape[] => [
    path(`M${x - half} ${y + 5}C${x - half * 0.7} ${y + 11} ${x - 5} ${y + 11} ${x} ${y + 2}C${x + 5} ${y + 11} ${x + half * 0.7} ${y + 11} ${x + half} ${y + 5}C${x + half * 0.9} ${y + deep} ${x - half * 0.9} ${y + deep} ${x - half} ${y + 5}Z`, 'url(#mouth)', { stroke: INK, strokeWidth: w * 0.8, strokeLinejoin: 'round' }),
    oval(x, y + deep * 0.66, half * 0.44, deep * 0.15, 'url(#tongue)'),
  ];
  switch (mood) {
    case 'happy':
      return [...open(21, 27), line(lip, INK, w), line(smile, INK, w)];
    case 'proud':
      return [...open(26, 34), line(lip, INK, w), line(smile, INK, w)];
    case 'wow':
      return [
        oval(x, y + 11, 12, 13, 'url(#mouth)', { stroke: INK, strokeWidth: w * 0.8 }),
        oval(x, y + 18, 7, 4.5, 'url(#tongue)'),
        line(`M${x} ${y - 7}V${y - 3}`, INK, w),
      ];
    case 'focused':
      return [line(lip, INK, w), line(`M${x - 19} ${y + 8}C${x - 12} ${y + 3} ${x - 4} ${y + 3} ${x} ${y}C${x + 6} ${y + 6} ${x + 16} ${y + 5} ${x + 23} ${y - 1}`, INK, w)];
    case 'curious':
      return [line(lip, INK, w), line(`M${x - 13} ${y + 4}C${x - 8} ${y + 7} ${x - 2} ${y + 6} ${x} ${y}C${x + 5} ${y + 9} ${x + 17} ${y + 8} ${x + 24} ${y - 2}`, INK, w)];
    case 'worried':
      return [line(lip, INK, w), line(`M${x - 19} ${y + 11}Q${x - 12} ${y + 2} ${x - 5} ${y + 7}T${x + 8} ${y + 6}T${x + 20} ${y + 10}`, INK, w)];
    case 'sleepy':
      return [line(lip, INK, w), line(`M${x - 16} ${y + 3}C${x - 11} ${y + 9} ${x - 3} ${y + 8} ${x} ${y}C${x + 3} ${y + 8} ${x + 11} ${y + 9} ${x + 16} ${y + 3}`, INK, w), oval(x + 2, y + 12, 4.5, 4, 'url(#mouth)')];
  }
}

export function headFront(o: HeadLook): Shape[] {
  const { mood, stage, outfit, look: [tx, ty], small } = o;
  const nx = tx * 14;
  const ny = 21 + ty * 9;
  const out: Shape[] = [];
  if (!small) {
    out.push(oval(-59 + tx * 5, 22 + ty * 5, 17, 12, 'url(#blush)'), oval(59 + tx * 5, 22 + ty * 5, 17, 12, 'url(#blush)'));
  }
  out.push(...mouth(mood, nx * 0.9, 44 + ty * 8, small));
  const w = small ? 29 : 25.5;
  out.push(
    path(`M${nx} ${ny - 15}C${nx + w * 0.68} ${ny - 15} ${nx + w} ${ny - 11} ${nx + w} ${ny - 2}C${nx + w} ${ny + 8} ${nx + 11} ${ny + 17} ${nx} ${ny + 17}C${nx - 11} ${ny + 17} ${nx - w} ${ny + 8} ${nx - w} ${ny - 2}C${nx - w} ${ny - 11} ${nx - w * 0.68} ${ny - 15} ${nx} ${ny - 15}Z`, 'url(#nose)'),
    path(`M${nx - 15} ${ny - 8}C${nx - 9} ${ny - 12} ${nx + 4} ${ny - 12} ${nx + 8} ${ny - 9}C${nx + 3} ${ny - 6} ${nx - 9} ${ny - 6} ${nx - 15} ${ny - 8}Z`, '#FFFFFF', { opacity: 0.5 }),
  );
  if (!small) {
    out.push(
      line(`M${-42 + tx * 6} 31C-58 27 -76 27 -96 31M${-41 + tx * 6} 39C-57 39 -73 43 -90 51M${42 + tx * 6} 31C58 27 76 27 96 31M${41 + tx * 6} 39C57 39 73 43 90 51`, DARK, 2.3, { opacity: 0.62 }),
      ...[-1, 1].flatMap((s) => [circle(nx + s * 31, ny + 13, 1.5, DARK, { opacity: 0.5 }), circle(nx + s * 36, ny + 19, 1.5, DARK, { opacity: 0.5 })]),
    );
  }
  if (outfit !== 'shades') out.push(...brows(mood, tx, ty, small));
  if (mood === 'worried' && !small) {
    out.push(path('M71 -30C79 -18 81 -12 76 -7C71 -3 64 -6 64 -13C64 -18 68 -23 71 -30Z', 'url(#glass)'), circle(69, -12, 2, '#FFFFFF', { opacity: 0.8 }));
  }
  out.push(...(outfit === 'headband' || HATS.includes(outfit) ? [worn(gear(o))] : gear(o)));
  if (outfit === 'shades') out.push(worn(shades(tx, ty)), ...(mood === 'worried' || mood === 'focused' ? brows(mood, tx, ty - 1, small) : []));
  return out;
}

const strip = (top: number, bottom: number) =>
  `M-100 ${bottom + 21}C-62 ${bottom} 62 ${bottom} 100 ${bottom + 21}V${top + 21}C62 ${top} -62 ${top} -100 ${top + 21}Z`;

function gear({ stage, outfit, look: [tx, ty], small }: HeadLook): Shape[] {
  const g = gearFor(stage, outfit);
  const dy = ty * 4 + 2;
  switch (g) {
    case 'tuft':
      return [];
    case 'band':
      return [
        clip('head', [path(strip(-54 + dy, -46 + dy), '#2E170C', { opacity: 0.25, transform: 'translate(0 8)' })]),
        clip('headWide', [
          path(strip(-73 + dy, -46 + dy), 'url(#white)', { stroke: '#8A7A66', strokeWidth: 1.4, strokeOpacity: 0.4 }),
          path(strip(-64 + dy, -55 + dy), ORANGE),
          path(strip(-73 + dy, -46 + dy), 'url(#bandShade)'),
        ]),
      ];
    case 'champ':
      return [
        clip('head', [path(strip(-54 + dy, -46 + dy), '#2E170C', { opacity: 0.25, transform: 'translate(0 8)' })]),
        clip('headWide', [
          path(strip(-74 + dy, -46 + dy), 'url(#orange)'),
          path(strip(-71 + dy, -68 + dy), '#FFFFFF', { opacity: 0.95 }),
          path(strip(-52 + dy, -49 + dy), '#FFFFFF', { opacity: 0.95 }),
          path(strip(-74 + dy, -46 + dy), 'url(#bandShade)'),
        ]),
        circle(tx * 9, -44 + dy, small ? 14 : 12.5, 'url(#gold)', { stroke: '#FFFFFF', strokeWidth: 2.4 }),
        path(star(tx * 9, -44 + dy, 7.6, 3.6), '#FFFFFF'),
      ];
    case 'legend': {
      const leaves: Shape[] = [];
      for (const s of [-1, 1]) {
        for (let i = 0; i < 5; i += 1) {
          const a = ((s < 0 ? 200 : -20) + s * i * -13) * (Math.PI / 180);
          const x = Math.cos(a) * (89 + i * 0.4);
          const y = -2 + Math.sin(a) * (74 + i * 1.5);
          leaves.push(
            path('M0 0C4 -8 12 -10 21 -6C17 3 9 6 0 0Z', 'url(#gold)', {
              transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${s < 0 ? 248 + i * 13 : -68 - i * 13}) scale(${s < 0 ? 1.15 : 1.15} ${s < 0 ? -1.15 : 1.15})`,
              stroke: '#A8650F',
              strokeWidth: 0.9,
              strokeOpacity: 0.7,
            }),
          );
        }
      }
      return [
        ...leaves,
        clip('head', [path(strip(-54 + dy, -46 + dy), '#2E170C', { opacity: 0.25, transform: 'translate(0 8)' })]),
        clip('headWide', [
          path(strip(-74 + dy, -46 + dy), 'url(#goldFlat)'),
          path(strip(-71 + dy, -67.5 + dy), '#FFF6D8'),
          path(strip(-52.5 + dy, -49 + dy), '#B86E12', { opacity: 0.7 }),
          path(strip(-74 + dy, -46 + dy), 'url(#bandShade)'),
        ]),
        path(star(tx * 9, -45 + dy, small ? 19 : 17, 8), 'url(#orange)', { stroke: '#FFF6D8', strokeWidth: 2.6, strokeLinejoin: 'round' }),
        circle(tx * 9 - 3, -48 + dy, 2.6, '#FFFFFF', { opacity: 0.8 }),
      ];
    }
    case 'goggles': {
      const eye = (x: number) => [
        oval(x, -52 + dy * 0.6, 24, 16.5, 'url(#orange)', { transform: `rotate(${x < 0 ? -9 : 9} ${x} -52)` }),
        oval(x, -52 + dy * 0.6, 18, 11, 'url(#glass)', { transform: `rotate(${x < 0 ? -9 : 9} ${x} -52)` }),
        line(`M${x - 9} ${-53 + dy * 0.6}q3 -5 9 -5.5`, '#FFFFFF', 3, { opacity: 0.9 }),
      ];
      return [
        clip('headWide', [path(strip(-63 + dy, -50 + dy), 'url(#blueDeep)'), path(strip(-62 + dy, -60 + dy), '#FFFFFF', { opacity: 0.35 })]),
        line(`M${-6 + tx * 6} ${-54 + dy * 0.6}q6 -5 12 0`, ORANGE, 6),
        ...eye(-26 + tx * 6),
        ...eye(26 + tx * 6),
      ];
    }
    case 'cap': {
      const x = tx * 12;
      return [
        path('M-83 -26C-86 -70 -48 -99 2 -99C52 -99 86 -70 83 -26C50 -47 -50 -47 -83 -26Z', 'url(#blue)'),
        path(`M${x - 40} -40C${x - 38} -74 ${x - 22} -94 ${x} -99C${x + 24} -94 ${x + 38} -74 ${x + 40} -40C${x + 14} -44 ${x - 14} -44 ${x - 40} -40Z`, 'url(#white)'),
        line('M-74 -48C-66 -76 -42 -91 -14 -94', '#FFFFFF', 3.4, { opacity: 0.35 }),
        circle(x * 0.7 + 1, -99, 5, 'url(#blueDeep)'),
        ...paw(x, -67, 0.9),
        path(`M-84 -24C-52 -48 52 -48 84 -24C78 -17 ${70 + x} -14 ${60 + x} -15C${30 + x} -34 ${x - 30} -34 ${x - 60} -15C${x - 70} -14 -78 -17 -84 -24Z`, 'url(#blueDeep)', { transform: 'translate(0 -8)' }),
        path('M-76 -31C-44 -50 44 -50 76 -31C48 -44 -48 -44 -76 -31Z', '#8FB0FF', { opacity: 0.65 }),
      ];
    }
    case 'crown':
      return [
        group(
          [
            oval(0, -4, 41, 9, 'url(#goldDeep)'),
            path('M-41 -4L-48 -44L-24 -24L0 -54L24 -24L48 -44L41 -4C24 7 -24 7 -41 -4Z', 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1.4, strokeLinejoin: 'round' }),
            path('M-41 -4C-24 7 24 7 41 -4L42.500 -13C24 -2 -24 -2 -42.500 -13Z', '#FFF0B0', { opacity: 0.7 }),
            circle(-48, -46, 5.5, 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1 }),
            circle(0, -57, 6.5, 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1 }),
            circle(48, -46, 5.5, 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1 }),
            path('M0 -29L7.500 -20L0 -11L-7.500 -20Z', 'url(#orange)', { stroke: '#FFFFFF', strokeWidth: 1.4, strokeLinejoin: 'round' }),
            circle(-24, -15, 3.8, 'url(#blue)'),
            circle(24, -15, 3.8, 'url(#blue)'),
            line('M-38 -11L-43 -34', '#FFFFFF', 3, { opacity: 0.7 }),
          ],
          { transform: `translate(${5 + tx * 4} -62) rotate(5)` },
        ),
      ];
    case 'captain_cap': {
      // Only from bringing friends: a gold ship's cap with a navy band and an anchor
      const x = tx * 10;
      return [
        path('M-78 -48C-90 -60 -104 -72 -101 -84C-96 -103 -48 -120 0 -120C48 -120 96 -103 101 -84C104 -72 90 -60 78 -48C44 -66 -44 -66 -78 -48Z', 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        path('M-101 -84C-88 -70 -46 -80 0 -80C46 -80 88 -70 101 -84C104 -72 90 -60 78 -48C44 -66 -44 -66 -78 -48C-90 -60 -104 -72 -101 -84Z', '#B86E12', { opacity: 0.28 }),
        line('M-84 -90C-68 -104 -40 -111 -14 -113', '#FFFFFF', 4, { opacity: 0.6 }),
        path('M-79 -50C-44 -70 44 -70 79 -50L83 -27C48 -46 -48 -46 -83 -27Z', 'url(#blueDeep)', { stroke: '#0B1B4D', strokeWidth: 1.2, strokeOpacity: 0.6 }),
        line('M-80 -33C-46 -51 46 -51 80 -33', '#FFD466', 3.6),
        path(`M-80 -29C-48 -47 48 -47 80 -29C76 -21 ${66 + x} -17 ${58 + x} -18C${30 + x} -34 ${x - 30} -34 ${x - 58} -18C${x - 66} -17 -76 -21 -80 -29Z`, INK),
        line(`M${x - 48} -28C${x - 22} -38 ${x + 22} -38 ${x + 48} -28`, '#FFFFFF', 2.6, { opacity: 0.3 }),
        circle(x, -73, small ? 19 : 17.5, 'url(#blueDeep)', { stroke: '#FFE9A8', strokeWidth: 3 }),
        circle(x, -82.5, 2.8, 'none', { stroke: '#FFE9A8', strokeWidth: 2.4 }),
        line(`M${x} -79V-63M${x - 5} -75.5H${x + 5}M${x - 9} -70C${x - 8} -64 ${x - 4} -62.500 ${x} -62.500C${x + 4} -62.500 ${x + 8} -64 ${x + 9} -70`, '#FFE9A8', 2.8),
      ];
    }
    case 'bucket_hat': {
      const x = tx * 8;
      return [
        // Wide floppy safari bucket hat in olive green with cream band
        path('M-96 -28C-78 -48 78 -48 96 -28C88 -12 52 -16 0 -16C-52 -16 -88 -12 -96 -28Z', 'url(#oliveDeep)', { stroke: '#2C3B1F', strokeWidth: 1.5 }),
        path('M-68 -36C-64 -76 -38 -94 0 -94C38 -94 64 -76 68 -36Z', 'url(#olive)', { stroke: '#2C3B1F', strokeWidth: 1.5 }),
        path('M-67 -46Q0 -38 67 -46L66 -35Q0 -28 -66 -35Z', '#F6E3C8'),
        circle(x, -40, 4.5, '#E05224'),
        line('M-52 -54C-46 -76 -26 -88 -8 -90', '#FFFFFF', 3, { opacity: 0.25 }),
      ];
    }
  }
}

export function paw(x: number, y: number, k: number, fill = ORANGE): Shape[] {
  return [
    oval(x, y + 5 * k, 9 * k, 7.5 * k, fill),
    circle(x - 11 * k, y - 3 * k, 3.7 * k, fill),
    circle(x - 4 * k, y - 9 * k, 4 * k, fill),
    circle(x + 4.5 * k, y - 9 * k, 4 * k, fill),
    circle(x + 11.5 * k, y - 3 * k, 3.7 * k, fill),
  ];
}

function shades(tx: number, ty: number): Shape[] {
  const x = tx * 8;
  const y = -6 + ty * 6;
  const lens = (s: number) => {
    const cx = x + s * 40;
    const d = curve([[cx - s * 31, y - 15], [cx, y - 19], [cx + s * 33, y - 17], [cx + s * 29, y + 9], [cx + s * 2, y + 21], [cx - s * 26, y + 9]], true, 0.8);
    return [
      path(d, 'url(#lens)', { stroke: INK, strokeWidth: 6, strokeLinejoin: 'round' }),
      path(`M${cx - 20} ${y - 11}L${cx - 9} ${y - 13}L${cx - 19} ${y + 9}L${cx - 24} ${y + 2}Z`, '#FFFFFF', { opacity: 0.5 }),
      path(`M${cx - 4} ${y - 13.5}L${cx} ${y - 14}L${cx - 10} ${y + 13}L${cx - 13} ${y + 12}Z`, '#FFFFFF', { opacity: 0.35 }),
    ];
  };
  return [
    line(`M-86 -12L${x - 70} ${y - 13}M86 -12L${x + 70} ${y - 13}`, INK, 7),
    ...lens(-1),
    ...lens(1),
    line(`M${x - 10} ${y - 13}Q${x} ${y - 19} ${x + 10} ${y - 13}`, INK, 7),
  ];
}


