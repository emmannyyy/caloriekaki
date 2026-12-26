import { accessoryGroup } from './accessories';
import { backgroundPart } from './backgrounds';
import { arm, bodyDefs, builds, clothesBack, clothesFront, leg, ring, shoulderOf, tail, torso, type ArmPose, type Build, type LegPose, type Spine } from './body';
import { at, circle, group, line, nest, oval, path, place, worn, type Defs, type Frame, type Pt, type Shape } from './core';
import { headBack, headBase, headTies, headDefs, headEyes, headFront, type Face, type HeadLook } from './head';
import { pulse, swing, wave, type Motion, type Part } from './motion';
import { petPart } from './pets';
import { barbell, bowlBack, bowlFront, chopsticks, kopi, noodles, pillow, sparkle, steam, thought, water, zed } from './props';
import type { KakiAccessory, KakiBackground, KakiMood, KakiOutfit, KakiPet, KakiPose, KakiStage, WeeklyVibe } from './types';

export const VIEW = 400;
const GROUND = 374;

export interface Scene {
  /** x, y, side of the square we look at. */
  view: readonly [number, number, number];
  defs: Defs;
  parts: Part[];
}

export interface SceneOptions {
  pose: KakiPose;
  mood?: KakiMood;
  stage: KakiStage;
  outfit?: KakiOutfit;
  accessory?: KakiAccessory;
  pet?: KakiPet;
  background?: KakiBackground;
  vibe?: WeeklyVibe;
}

const poseMood: Record<KakiPose, Face> = {
  idle: 'happy',
  wave: 'happy',
  cheer: 'proud',
  lift: 'focused',
  run: 'happy',
  eat: 'happy',
  think: 'curious',
  sleep: 'sleepy',
  float: 'proud',
};

interface Piece extends ArmPose {
  /** Behind the body, over the body, or over the face. */
  z: 'back' | 'mid' | 'front';
  motion?: Omit<Motion, 'origin'> & { origin?: Pt };
  before?: Shape[];
  after?: Shape[];
}

interface Stance {
  hip: Pt;
  scale: number;
  lean?: number;
  bend?: number;
  look?: Pt;
  /** Head turn on screen, whatever the body is doing. */
  tilt?: number;
  /** Extra head shift from the neck, on screen. */
  neck?: Pt;
  legs: (LegPose & { z?: 'front'; motion?: Omit<Motion, 'origin'> })[];
  arms: Piece[];
  tail: Pt[];
  tailFront?: boolean;
  capeFlow?: Pt;
  shadow?: { x: number; w: number; o?: number; motion?: Motion };
  root?: Motion;
  behind?: Part[];
  /** Over everything, moving with the body. */
  over?: Part[];
  /** Over everything, standing still. */
  above?: Part[];
  noRing?: boolean;
}

const BREATH = 3200;

function stance(pose: KakiPose, b: Build): Stance {
  const H = b.tall;
  const sh = b.shoulder;
  const k = b.arm / 15.5;
  const headY = -H - 50 * b.head;
  const chin = headY + 72 * b.head;
  const wide = 88 * b.head;
  const stand = GROUND - 34 * b.scale;
  const legX = b.hip * 0.52;
  const feet: LegPose[] = [-1, 1].map((s) => ({ from: [s * legX, -8], to: [[s * (legX + 4), 8], [s * (legX + 3), 21]] }));
  const shadow = { x: 200, w: 92 * b.scale };

  switch (pose) {
    case 'idle':
      return {
        hip: [192, stand],
        scale: b.scale,
        tilt: 3,
        look: [0.12, 0],
        legs: feet,
        arms: [
          { side: -1, z: 'mid', to: [[-sh - 27 * k, -H * 0.55], [-b.hip * 0.82, -H * 0.24]], turn: -14, hand: 'fist' },
          { side: 1, z: 'mid', to: [[sh + 15 * k, -H * 0.52], [sh + 19 * k, -H * 0.24]], hand: 'mitt' },
        ],
        tail: [[b.hip * 0.4, -2], [b.hip + 22, 18], [b.hip + 54, 10], [b.hip + 66, -26]],
        shadow,
      };
    case 'wave':
      return {
        hip: [190, stand],
        scale: b.scale,
        lean: -3,
        tilt: -7,
        look: [0.2, -0.1],
        legs: feet,
        arms: [
          { side: -1, z: 'mid', to: [[-sh - 27 * k, -H * 0.55], [-b.hip * 0.82, -H * 0.24]], turn: -14, hand: 'fist' },
          {
            side: 1, z: 'mid', hand: 'open',
            to: [[Math.max(sh + 34, wide * 0.92), -H * 0.72], [wide + 24 + (k - 1) * 40, -H - 34]],
            motion: { ms: 900, rotate: swing(9, 1, 5), origin: [Math.max(sh + 34, wide * 0.92), -H * 0.72] },
          },
        ],
        tail: [[-b.hip * 0.3, -2], [-b.hip - 24, 18], [-b.hip - 54, 8], [-b.hip - 64, -30]],
        shadow,
      };
    case 'cheer': {
      const jump = { ms: 900, origin: [200, GROUND] as Pt };
      return {
        hip: [200, stand - 40],
        scale: b.scale * 0.93,
        look: [0, -0.35],
        tilt: -4,
        legs: [-1, 1].map((s) => ({ from: [s * legX, -6], to: [[s * (b.hip + 6), 8], [s * (legX + 2), 30]], foot: s < 0 ? 148 : 32 })),
        arms: [-1, 1].map((s) => ({
          side: s as -1 | 1, z: 'mid' as const, hand: 'open' as const,
          to: [[s * (wide + 3), -H * 0.86], [s * (wide + 26), -H - 52 * b.head]] as const,
          motion: { ms: 900, rotate: wave((t) => s * -5 * Math.sin(t * 2 * Math.PI)) },
        })),
        tail: [[b.hip * 0.3, -2], [b.hip + 26, 16], [b.hip + 50, -12], [b.hip + 84, -22]],
        root: { ...jump, y: wave((t) => 18 - 30 * Math.abs(Math.sin((t + 0.205) * Math.PI))).map((v) => v), scaleY: wave((t) => 1 - 0.05 * Math.max(0, Math.cos((t + 0.205) * 2 * Math.PI) - 0.3)) },
        shadow: { x: 200, w: 70 * b.scale, o: 0.75, motion: { ...jump, scaleX: wave((t) => 1.12 - 0.3 * Math.abs(Math.sin((t + 0.205) * Math.PI))) } },
        above: [
          {
            key: 'pop', fx: true, motion: { ms: 900, origin: [200, 170], scaleX: pulse(0.08, 1), scaleY: pulse(0.08, 1), opacity: pulse(-0.5, 1) },
            c: [
              sparkle(40, 196, 12), sparkle(362, 214, 10, '#E05224'), sparkle(58, 62, 9, '#2A5BE0'), sparkle(346, 54, 13),
              line('M26 118l-14 -6M372 118l14 -6', '#F58A4B', 6),
            ],
          },
        ],
        capeFlow: [0, -14],
        noRing: true,
      };
    }
    case 'lift': {
      const barY = headY - 73 * b.head - 26;
      const gripX = wide * 0.86;
      const s = b.scale * 0.88;
      const press = { ms: 2400 };
      const drop = 26;
      const shY = shoulderOf({ b, bend: 0 }, 1)[1];
      const ratio = drop / (shY - barY);
      return {
        hip: [200, GROUND - 32 * s],
        scale: s,
        look: [0, -0.15],
        neck: [0, 6],
        legs: [-1, 1].map((d) => ({ from: [d * legX, -8], to: [[d * (b.hip + 10), 4], [d * (b.hip + 8), 21]] })),
        arms: [-1, 1].map((d) => ({
          side: d as -1 | 1, z: 'mid' as const, hand: 'fist' as const,
          to: [[d * (wide + 16 * k), shY - (shY - barY) * 0.46], [d * gripX, barY + 9]] as const,
          motion: { ...press, scaleY: pulse(-ratio, 1), origin: [d * sh, shY] as Pt },
        })),
        tail: [[b.hip * 0.3, -2], [b.hip + 20, 20], [b.hip + 50, 16], [b.hip + 66, -14]],
        shadow: { x: 200, w: 104 * s },
        behind: [],
        over: [{ key: 'bar', motion: { ...press, y: pulse(drop * s), origin: [200, 200] }, c: [] }],
      };
    }
    case 'run': {
      const step = { ms: 640 };
      return {
        hip: [186, stand - 16],
        scale: b.scale * 0.98,
        lean: 13,
        tilt: 6,
        look: [0.85, 0.05],
        bend: -3,
        neck: [6, 2],
        legs: [
          { from: [10, -10], to: [[50, -10], [72, 20]], foot: -24, far: true, motion: { ...step, rotate: pulse(42), y: pulse(-15) } },
          { from: [-10, -8], to: [[-26, 22], [-68, 14]], foot: 146, motion: { ...step, rotate: pulse(-46), y: pulse(-15) } },
        ],
        arms: [
          { side: 1, z: 'back', to: [[sh + 24, -H * 0.5], [sh + 46, -H * 0.78]], hand: 'fist', motion: { ...step, rotate: pulse(34) } },
          { side: -1, z: 'mid', to: [[-sh - 18, -H * 0.42], [-sh + 24, -H * 0.24]], hand: 'fist', motion: { ...step, rotate: pulse(-30) } },
        ],
        tail: [[-b.hip * 0.3, -14], [-b.hip - 22, -22], [-b.hip - 44, -54], [-b.hip - 80, -62]],
        capeFlow: [-74, -34],
        root: { ms: 320, origin: [200, GROUND], y: pulse(-9) },
        shadow: { x: 196, w: 84 * b.scale, o: 0.85 },
        above: [
          { key: 'wind', fx: true, motion: { ms: 640, origin: [0, 0], x: wave((t) => 12 - 34 * t), opacity: wave((t) => Math.sin(Math.PI * Math.min(1, t * 1.02))) }, c: [line('M22 176H58M10 214H40M28 330H66', '#F2B48F', 6)] },
        ],
      };
    }
    case 'eat': {
      const s = b.scale * 1.06;
      const rim = -H * 0.12 - 24;
      const tip: Pt = [16, chin + 4];
      return {
        hip: [196, GROUND - 24 * s],
        scale: s,
        look: [0.08, 0.22],
        tilt: 4,
        neck: [0, 3],
        legs: [-1, 1].map((d) => ({ from: [d * (b.hip * 0.55), -2], to: [[d * (b.hip + 6), -10], [d * (b.hip + 24), 0]], sole: true, soleTurn: d * 18 })),
        arms: [
          { side: -1, z: 'front', from: [-sh * 0.8, -H * 0.62], to: [[-sh - 22, rim - 2], [-42, rim + 20]], hand: 'mitt', turn: 10 },
          {
            side: 1, z: 'front', from: [sh * 0.8, -H * 0.6], to: [[sh + 28 * k, -H * 0.4], [sh + 14 * k, -H * 0.8]], hand: 'fist', turn: -40,
            motion: { ms: 1600, rotate: pulse(6) },
            before: [...noodles([12, rim + 5], tip), ...chopsticks([tip[0] - 14, tip[1] + 2], [sh + 40 * k, -H * 0.98])],
          },
        ],
        tail: [[b.hip * 0.4, 0], [b.hip + 34, 4], [b.hip + 62, -10], [b.hip + 66, -46]],
        shadow: { x: 198, w: 118 * s },
        over: [{ key: 'bowl', c: [] }],
        above: [],
        noRing: true,
      };
    }
    case 'think':
      return {
        hip: [186, stand],
        scale: b.scale,
        lean: 2,
        tilt: 7,
        look: [0.55, -0.6],
        legs: feet,
        arms: [
          { side: -1, z: 'mid', to: [[-sh - 12 * k, -H * 0.42], [16, -H * 0.36]], hand: 'mitt' },
          { side: 1, z: 'front', to: [[sh + 12 * k, -H * 0.38], [26, chin + 12]], hand: 'fist', turn: -6 },
        ],
        tail: [[-b.hip * 0.3, -2], [-b.hip - 26, 18], [-b.hip - 56, 12], [-b.hip - 70, -20]],
        shadow,
        above: [
          { key: 'dotA', fx: true, motion: { ms: 2400, origin: [292, 116], y: swing(2) }, c: [circle(287, 116, 5, '#FFFFFF', { stroke: '#DBD4C8', strokeWidth: 2.2 }), circle(300, 98, 8, '#FFFFFF', { stroke: '#DBD4C8', strokeWidth: 2.2 })] },
          {
            key: 'cloud', fx: true, motion: { ms: 2400, origin: [334, 56], y: swing(3), scaleX: pulse(0.03, 1), scaleY: pulse(0.03, 1) },
            c: [place({ x: 336, y: 62, s: 1.12 }, [...thought(), circle(-20, -8, 5.6, '#F58A4B'), circle(-1, -8, 5.6, '#E05224'), circle(18, -8, 5.6, '#B83B14')])],
          },
        ],
      };
    case 'sleep': {
      const s = b.scale * 1.0;
      return {
        hip: [296, GROUND - b.hip * s * 0.96],
        scale: s,
        lean: -86,
        bend: 6,
        tilt: -9,
        neck: [-34 * b.head, 4],
        look: [0.1, 0.3],
        legs: [
          { from: [6, -8], to: [[-12, 26], [-50, b.hip * 0.5]], sole: true, soleTurn: -78, z: 'front' },
        ],
        arms: [
          { side: -1, z: 'front', from: [-sh * 0.4, -H * 0.8], to: [[-sh * 0.62, -H * 0.5], [-sh * 0.7, -H * 0.86]], hand: 'mitt' },
        ],
        tail: [[2, 8], [30, 16], [26, b.hip * 0.7], [-20, b.hip * 0.76], [-66, b.hip * 0.74]],
        tailFront: true,
        capeFlow: [8, -10],
        shadow: { x: 206, w: 176 },
        behind: [],
        above: [0, 1, 2].map((i) => ({
          key: `z${i}`, fx: true,
          motion: { ms: 3600, origin: [240 + i * 26, 150] as Pt, y: wave((t) => 10 - 20 * ((t + i / 3) % 1)), opacity: wave((t) => { const u = (t + i / 3) % 1; return Math.min(1, 4 * Math.min(u, 1 - u)); }) },
          c: [zed(238 + i * 34, 176 - i * 42, 0.85 + i * 0.4)],
        })),
        noRing: true,
      };
    }
    case 'float': {
      const s = b.scale * 0.98;
      return {
        hip: [270, 288],
        scale: s,
        lean: -80,
        tilt: -8,
        look: [0.25, -0.05],
        neck: [-22, -8],
        legs: [
          { from: [6, 18], to: [[44, 6], [66, -14]], sole: true, soleTurn: 14 },
          { from: [6, -14], to: [[36, -26], [48, -44]], sole: true, soleTurn: 6, far: true },
        ],
        arms: [
          { side: 1, z: 'mid', from: [sh * 0.6, -H * 0.74], to: [[sh * 1.18, -H * 0.52], [sh * 0.92, -H * 0.2]], hand: 'mitt', turn: -20 },
          { side: -1, z: 'front', from: [-sh * 0.3, -H * 0.7], to: [[-sh * 0.1, -H * 0.42], [sh * 0.44, -H * 0.32]], hand: 'fist' },
        ],
        tail: [[20, 14], [60, 24], [92, 6], [108, -26]],
        capeFlow: [6, -24],
        root: { ms: 3600, origin: [200, 300], y: swing(4), rotate: swing(1.2) },
        behind: [{ key: 'lake', fx: true, c: water(false) }],
        above: [{ key: 'waves', fx: true, motion: { ms: 3600, origin: [200, 300], x: swing(-5), y: swing(1.5) }, c: water(true) }],
        noRing: true,
      };
    }
  }
}

function aura(stage: KakiStage, cy: number, k: number): Part[] {
  if (stage === 'champion') {
    return [{ key: 'glow', fx: true, motion: { ms: BREATH, origin: [200, cy], opacity: pulse(-0.35, 1), scaleX: pulse(0.05, 1), scaleY: pulse(0.05, 1) }, c: [circle(200, cy, 188 * k, 'url(#glow)')] }];
  }
  if (stage !== 'legend') return [];
  const rays: Shape[] = [];
  for (let i = 0; i < 12; i += 1) {
    rays.push(path('M0 0L-26 -194Q0 -200 26 -194Z', 'url(#burst)', { opacity: i % 2 ? 0.5 : 0.85, transform: `translate(200 ${cy}) rotate(${i * 30}) scale(${(i % 2 ? 0.84 : 1) * k})` }));
  }
  return [
    { key: 'rays', fx: true, motion: { ms: 24000, origin: [200, cy], rotate: [0, 360] }, c: rays },
    { key: 'glow', fx: true, motion: { ms: BREATH, origin: [200, cy], opacity: pulse(-0.25, 1), scaleX: pulse(0.05, 1), scaleY: pulse(0.05, 1) }, c: [circle(200, cy, 176 * k, 'url(#aura)')] },
  ];
}

function legendSparkles(): Part {
  return {
    key: 'glints', fx: true, motion: { ms: 2400, origin: [200, 200], opacity: pulse(-0.7, 1) },
    c: [sparkle(44, 108, 11, '#FFCF57'), sparkle(366, 150, 13, '#FFCF57'), sparkle(30, 262, 8, '#F58A4B'), sparkle(374, 292, 9, '#FFCF57'), sparkle(84, 30, 8, '#F58A4B')],
  };
}

const over = (m: (Omit<Motion, 'origin'> & { origin?: Pt }) | undefined, origin: Pt, f?: Frame): Motion | undefined =>
  m && { ...m, origin: m.origin && f ? at(f, m.origin) : origin };

function vibeAura(vibe: WeeklyVibe | undefined, cy: number): Part[] {
  if (!vibe) return [];
  const fillMap: Record<WeeklyVibe, string> = {
    radiant: 'url(#vibeRadiant)',
    steady: 'url(#vibeSteady)',
    cozy: 'url(#vibeCozy)',
    rested: 'url(#vibeRested)',
  };
  const out: Part[] = [
    {
      key: `vibe-${vibe}`,
      fx: true,
      motion: { ms: BREATH, origin: [200, cy], opacity: pulse(-0.2, 1), scaleX: pulse(0.03, 1), scaleY: pulse(0.03, 1) },
      c: [circle(200, cy, 178, fillMap[vibe])],
    },
  ];
  if (vibe === 'radiant') {
    out.push({
      key: 'vibe-glints',
      fx: true,
      motion: { ms: 2600, origin: [200, 200], opacity: pulse(-0.55, 1) },
      c: [sparkle(56, 128, 10, '#FFCF57'), sparkle(344, 118, 11, '#FFCF57'), sparkle(44, 240, 8, '#F58A4B')],
    });
  }
  return out;
}

export function buildScene({ pose, mood: asked, stage, outfit, accessory, pet, background, vibe }: SceneOptions): Scene {
  const mood: Face = asked ?? poseMood[pose];
  const b = builds[stage];
  const p = stance(pose, b);
  const spine: Spine = { b, bend: p.bend ?? 0 };
  const F: Frame = { x: p.hip[0], y: p.hip[1], s: p.scale };
  const T: Frame = { ...F, r: p.lean ?? 0 };
  const neck = at(T, [0, -b.tall]);
  const upright = pose !== 'sleep' && pose !== 'float';
  const crown = upright ? at(T, [0, -b.tall - 50 * b.head]) : ([neck[0], neck[1] - 50 * b.head * p.scale] as Pt);
  const headFrame: Frame = {
    x: crown[0] + (p.neck?.[0] ?? 0) * p.scale,
    y: crown[1] + (p.neck?.[1] ?? 0) * p.scale,
    r: p.tilt ?? 0,
    s: b.head * p.scale,
  };
  const lookAt: HeadLook = { mood, stage, outfit, look: p.look ?? [0, 0] };
  const hip = at(F, [0, 0]);
  const breath: Motion | undefined = pose === 'run' || pose === 'cheer' ? undefined : { ms: BREATH, origin: hip, scaleX: pulse(-0.006, 1), scaleY: pulse(upright ? 0.018 : 0.03, 1) };

  const armParts = (z: Piece['z']): Part[] =>
    p.arms.flatMap((a, i): Part[] => a.z !== z ? [] : [{
      key: `arm${i}`,
      motion: over(a.motion, at(T, shoulderOf(spine, a.side)), T),
      c: [place(T, [...(a.before ?? []), ...arm(spine, a, outfit), ...(a.after ?? [])])],
    }]);
  const legParts = (front: boolean): Part[] =>
    p.legs.flatMap((l, i): Part[] => (l.z === 'front') !== front ? [] : [{ key: `leg${i}`, motion: over(l.motion, at(F, l.from)), c: [place(F, leg(b, l))] }]);

  const tailPart: Part = {
    key: 'tail',
    motion: p.tailFront ? undefined : { ms: pose === 'run' ? 640 : 2600, origin: at(F, p.tail[0]), rotate: swing(pose === 'run' ? 7 : 5) },
    c: [place(F, tail(p.tail, b, p.tailFront ? 0.72 : 1))],
  };

  const eyeMid: Pt = [headFrame.x, headFrame.y - 4 * (headFrame.s ?? 1)];
  const blinks = mood !== 'proud' && mood !== 'sleepy' && outfit !== 'shades';
  const nod: Motion = { ms: BREATH, origin: at(T, [0, -b.tall]), rotate: swing(upright ? 1.1 : 0.5) };
  const ties = headTies(lookAt);
  const head: Part = {
    key: 'head',
    motion: nod,
    c: [
      place(headFrame, [...headBack(lookAt), ...headBase(lookAt)]),
      {
        key: 'eyes',
        motion: blinks ? { ms: 4200, origin: eyeMid, scaleY: [...Array(20).fill(1), 0.08, 1, 1, 0.08, 1, 1, 1] } : undefined,
        c: [place(headFrame, headEyes(lookAt))],
      },
      place(headFrame, headFront(lookAt)),
    ],
  };

  const dress =
    outfit === 'hoodie' ||
    outfit === 'apron' ||
    outfit === 'cape' ||
    outfit === 'towel' ||
    outfit === 'singlet' ||
    outfit === 'batik' ||
    outfit === 'hawker_tee' ||
    outfit === 'raincoat' ||
    outfit === 'buddy_scarf';
  const wearRing = stage === 'paddler' && !p.noRing && !dress;
  const legend = stage === 'legend';

  const extras: Part[] = (p.over ?? []).map((o) => {
    if (o.key === 'bowl') return { ...o, c: [place(T, [group([...bowlBack()], { transform: `translate(0 ${-b.tall * 0.12 - 22})` })])] };
    return o;
  });
  const armsMid = armParts('mid');
  const armsFront = armParts('front');
  if (pose === 'lift') {
    // The bar sits behind the fists but in front of the headband.
    const bar = extras.find((o) => o.key === 'bar');
    if (bar) bar.c = [place(T, [group(barbell(legend || stage === 'champion'), { transform: `translate(0 ${-b.tall - 123 * b.head - 26})` })])];
  }
  const bowlFrame = nest(T, { x: 0, y: -b.tall * 0.12 - 22 });

  const upper: Part = {
    key: 'upper',
    motion: breath,
    c: [
      ...(ties.length ? [{ key: 'ties', motion: nod, c: [place(headFrame, ties)] }] : []),
      ...armParts('back'),
      ...(wearRing ? [place(T, ring(spine, 'back'))] : []),
      place(T, [...torso(spine, p.look?.[0] ?? 0), worn(clothesFront(spine, outfit))]),
      ...(wearRing ? [place(T, ring(spine, 'front'))] : []),
      ...(pose === 'lift' ? extras : []),
      ...armsMid,
      ...(pose === 'eat' ? extras : []),
      head,
      ...(pose === 'eat'
        ? [armsFront[1], { key: 'bowlNear', c: [place(bowlFrame, bowlFront())] }, armsFront[0]]
        : pose === 'float'
          ? [{ key: 'cup', c: [place({ ...nest(T, { x: b.shoulder * 0.72, y: -b.tall * 0.3 }), r: 4, s: p.scale }, [group([steam(-6, -10), steam(7, -12, 0.9)]), group(kopi(), { transform: 'translate(0 -14)' })])] }, ...armsFront]
          : armsFront),
    ],
  };

  const body: Part = {
    key: 'body',
    motion: p.root,
    c: [
      ...(p.tailFront ? [] : [tailPart]),
      ...(outfit === 'cape' || outfit === 'hoodie' || outfit === 'raincoat'
        ? [{ key: 'drape', motion: { ms: pose === 'run' ? 640 : 2600, origin: neck, rotate: swing(outfit === 'cape' ? (pose === 'run' ? 4 : 1.6) : 0) }, c: [place(T, [worn(clothesBack(spine, outfit, p.capeFlow ?? [0, 0], upright ? 1.75 : 1.02))])] }]
        : []),
      ...legParts(false),
      upper,
      ...legParts(true),
      ...(p.tailFront ? [tailPart] : []),
    ],
  };

  const cy = upright ? 196 : pose === 'float' ? 178 : 222;
  const accessoryItem: Part[] = accessory
    ? [
        {
          key: `acc-${accessory}`,
          fx: true,
          motion: { ms: 2600, origin: [74, 294], y: swing(3) },
          c: [accessoryGroup(accessory, pose === 'sleep' ? 84 : 74, pose === 'sleep' ? 326 : 302, 1.05)],
        },
      ]
    : [];
  const petItem: Part[] = pet ? [petPart(pet, 330, 340, 1.12)] : [];
  const parts: Part[] = [
    ...(background ? [backgroundPart(background)] : []),
    ...vibeAura(vibe, cy),
    ...aura(stage, cy, upright ? 1 : 0.84),
    ...(p.behind ?? []),
    ...(p.shadow ? [{ key: 'shadow', fx: true, motion: p.shadow.motion, c: [oval(p.shadow.x, GROUND + 2, p.shadow.w, 11, 'url(#ground)', { opacity: p.shadow.o ?? 1 })] }] : []),
    ...(pose === 'sleep' ? [{ key: 'pillow', c: [place({ x: headFrame.x + 4, y: GROUND - 22 * p.scale, s: 1.05 * p.scale }, pillow())] }] : []),
    body,
    ...accessoryItem,
    ...petItem,
    ...(p.above ?? []),
    ...(legend ? [legendSparkles()] : []),
  ];
  return { view: [0, 0, VIEW], defs: { ...headDefs, ...bodyDefs(spine) }, parts };
}

/** Just the head, filling the square, drawn bolder when it will be tiny. */
export function buildFace({ pose = 'idle', mood: asked, stage, outfit, small }: Omit<SceneOptions, 'pose'> & { pose?: KakiPose; small?: boolean }): Scene {
  const mood: Face = asked ?? poseMood[pose];
  const o: HeadLook = { mood, stage, outfit, look: pose === 'think' ? [0.45, -0.5] : [0, 0], small };
  const blinks = mood !== 'proud' && mood !== 'sleepy' && outfit !== 'shades';
  const tall = outfit === 'crown' || outfit === 'captain_cap' ? 26 : outfit === 'cap' || outfit === 'bucket_hat' ? 14 : stage === 'pup' && !outfit ? 14 : 0;
  const side = 208 + tall;
  return {
    view: [-side / 2, -side / 2 - tall / 2, side],
    defs: headDefs,
    parts: [
      { key: 'back', c: [...headBack(o), ...headBase(o)] },
      { key: 'eyes', motion: blinks ? { ms: 4200, origin: [0, -4], scaleY: [...Array(20).fill(1), 0.08, 1, 1, 0.08, 1, 1, 1] } : undefined, c: headEyes(o) },
      { key: 'front', c: headFront(o) },
    ],
  };
}
