import { circle, line, oval, path, place, rect, star, type Shape } from './core';
import type { Part } from './motion';
import { headDefs } from './head';
import type { Scene } from './scene';
import type { NonStreakBadgeId } from '../../features/journey/badges';

const BADGE_PALETTE: Record<NonStreakBadgeId, { rim: string; face: string; edge: string }> = {
  first_snap: { rim: 'url(#orangeDeep)', face: 'url(#orange)', edge: '#7A220A' },
  ten_meals: { rim: 'url(#goldFlat)', face: 'url(#orange)', edge: '#7A220A' },
  fifty_meals: { rim: 'url(#blueDeep)', face: 'url(#blue)', edge: '#10276B' },
  hundred_meals: { rim: 'url(#gold)', face: 'url(#orangeDeep)', edge: '#5F1A06' },
  protein_day: { rim: 'url(#goldFlat)', face: 'url(#green)', edge: '#0A4420' },
  protein_week: { rim: 'url(#gold)', face: 'url(#green)', edge: '#0A4420' },
  water_week: { rim: 'url(#tealDeep)', face: 'url(#glass)', edge: '#0B4F4A' },
  full_day_trio: { rim: 'url(#goldFlat)', face: 'url(#orange)', edge: '#7A220A' },
  first_workout: { rim: 'url(#orangeDeep)', face: 'url(#orange)', edge: '#7A220A' },
  first_run: { rim: 'url(#blueDeep)', face: 'url(#blue)', edge: '#10276B' },
  first_ippt: { rim: 'url(#oliveDeep)', face: 'url(#olive)', edge: '#2C3B1F' },
  hyrox_set: { rim: 'url(#iron)', face: 'url(#orangeDeep)', edge: '#5F1A06' },
  weekend_warrior: { rim: 'url(#gold)', face: 'url(#blueDeep)', edge: '#10276B' },
  hawker_explorer: { rim: 'url(#gold)', face: 'url(#orange)', edge: '#7A220A' },
  kopi_siu_dai_week: { rim: 'url(#tealDeep)', face: 'url(#teal)', edge: '#0B4F4A' },
  kopitiam_morning: { rim: 'url(#goldFlat)', face: 'url(#paw)', edge: '#472818' },
  cai_fan_pro: { rim: 'url(#goldFlat)', face: 'url(#green)', edge: '#0A4420' },
  raft_starter: { rim: 'url(#blueDeep)', face: 'url(#glass)', edge: '#10276B' },
  good_company: { rim: 'url(#goldFlat)', face: 'url(#teal)', edge: '#0B4F4A' },
  full_raft: { rim: 'url(#gold)', face: 'url(#blue)', edge: '#10276B' },
  otter_colony: { rim: 'url(#gold)', face: 'url(#orangeDeep)', edge: '#5F1A06' },
  show_and_tell: { rim: 'url(#goldFlat)', face: 'url(#orange)', edge: '#7A220A' },
  storyteller: { rim: 'url(#gold)', face: 'url(#tealDeep)', edge: '#083B37' },
};

/** A little otter head floating in the water. */
function floater(x: number, y: number, s: number, locked: boolean): Shape {
  const fur = locked ? '#9E9589' : '#7F4E30';
  const pale = locked ? '#CFC7BA' : '#F8E6CC';
  const ink = locked ? '#857C70' : '#24150D';
  return place({ x, y, s }, [
    circle(-10, -8, 4.5, fur),
    circle(10, -8, 4.5, fur),
    oval(0, 0, 13.5, 12, fur, { stroke: pale, strokeWidth: 1.6 }),
    oval(0, 4.5, 9, 6, pale),
    circle(-5, -2, 1.9, ink),
    circle(5, -2, 1.9, ink),
    oval(0, 2, 2.8, 2, ink),
  ]);
}

const waves = (y: number, colour: string) => line(`M-34 ${y}Q-25.500 ${y - 8} -17 ${y}T0 ${y}T17 ${y}T34 ${y}`, colour, 5);

function glyph(id: NonStreakBadgeId, locked: boolean): Shape[] {
  const c = locked ? '#9E9589' : '#FFFFFF';
  const hi = locked ? '#B8B0A4' : '#FFD466';
  switch (id) {
    case 'first_snap':
      return [
        rect(-26, -16, 52, 34, 8, c),
        path('M-12 -16L-7 -25H7L12 -16Z', c),
        circle(0, 2, 11, locked ? '#E4DED3' : '#B83B14'),
        circle(0, 2, 6, hi),
      ];
    case 'ten_meals':
    case 'fifty_meals':
    case 'hundred_meals':
      return [
        path('M-26 2H26C26 18 14 26 0 26C-14 26 -26 18 -26 2Z', c),
        line('M-16 -10Q-12 -18 -16 -24M0 -12Q4 -20 0 -26M16 -10Q20 -18 16 -24', hi, 4),
        ...(id === 'hundred_meals' ? [path(star(0, 12, 8, 4), hi)] : id === 'fifty_meals' ? [circle(-8, 12, 3.5, hi), circle(8, 12, 3.5, hi)] : []),
      ];
    case 'protein_day':
    case 'protein_week':
      return [
        // Dumbbell emblem
        rect(-22, -4, 44, 8, 4, c),
        rect(-26, -16, 10, 32, 4, c),
        rect(16, -16, 10, 32, 4, c),
        ...(id === 'protein_week' ? [path(star(0, -24, 9, 4.5), hi)] : []),
      ];
    case 'water_week':
      return [
        path('M0 -28C16 -6 22 6 22 14C22 25 12 31 0 31C-12 31 -22 25 -22 14C-22 6 -16 -6 0 -28Z', c),
        path('M-8 10C-8 18 -4 22 2 22', 'none', { stroke: locked ? '#E4DED3' : '#0284C7', strokeWidth: 4, strokeLinecap: 'round' }),
      ];
    case 'full_day_trio':
      return [
        circle(-16, 8, 10, c),
        circle(16, 8, 10, c),
        circle(0, -10, 12, hi),
      ];
    case 'first_workout':
      return [
        rect(-20, -4, 40, 8, 4, c),
        rect(-24, -14, 9, 28, 3, hi),
        rect(15, -14, 9, 28, 3, hi),
      ];
    case 'first_run':
      return [
        path('M-22 12L-6 -6L8 4L24 -10', 'none', { stroke: c, strokeWidth: 7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        path('M10 -10H24V4', 'none', { stroke: hi, strokeWidth: 6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ];
    case 'first_ippt':
      return [
        path(star(0, -2, 24, 11), hi),
        circle(0, -2, 8, locked ? '#CFC7BA' : '#2C3B1F'),
      ];
    case 'hyrox_set':
      return [
        path('M0 -28L18 0L0 28L-18 0Z', c),
        path('M0 -14L9 0L0 14L-9 0Z', locked ? '#E4DED3' : '#B83B14'),
      ];
    case 'weekend_warrior':
      return [
        path(star(-14, -4, 14, 6.5), c),
        path(star(14, -4, 14, 6.5), hi),
        line('M-16 18H16', c, 5),
      ];
    case 'hawker_explorer':
      return [
        path('M-28 0H28C28 18 14 26 0 26C-14 26 -28 18 -28 0Z', c),
        line('M-14 -14L18 -4M-10 -22L22 -12', hi, 4),
      ];
    case 'kopi_siu_dai_week':
      return [
        path('M-18 -8H18L13 20H-13Z', c),
        path('M18 -4C28 -4 28 12 16 12', 'none', { stroke: c, strokeWidth: 5, strokeLinecap: 'round' }),
        line('M-6 -16V-24M6 -14V-22', hi, 3.5),
      ];
    case 'kopitiam_morning':
      return [
        oval(0, 6, 22, 16, c),
        circle(0, 6, 8, hi),
      ];
    case 'raft_starter':
      return [floater(0, -3, 1.75, locked), waves(24, c)];
    case 'good_company':
      return [floater(0, -16, 1.15, locked), floater(-20, 2, 1.15, locked), floater(20, 2, 1.15, locked), waves(26, c)];
    case 'full_raft':
      return [floater(-15, -20, 1, locked), floater(15, -20, 1, locked), floater(-30, 2, 1, locked), floater(0, 1, 1, locked), floater(30, 2, 1, locked), waves(25, c)];
    case 'otter_colony':
      return [
        path(star(0, -36, 11, 5.2), hi),
        ...[-18, 0, 18].map((x) => floater(x, -14, 0.78, locked)),
        ...[-28, -9.5, 9.5, 28].map((x) => floater(x, 6, 0.78, locked)),
        waves(26, c),
      ];
    case 'show_and_tell':
      return [
        rect(-27, -24, 54, 48, 8, c),
        rect(-20, -17, 40, 34, 4, locked ? '#CFC7BA' : '#58B4F0'),
        circle(9, -7, 5, hi),
        path('M-20 17V8L-8 -5L3 7L9 2L20 12V17Z', locked ? '#9E9589' : '#16803C'),
      ];
    case 'storyteller':
      return [
        path('M0 -16C-8 -23 -20 -24 -31 -21V19C-20 16 -8 17 0 24C8 17 20 16 31 19V-21C20 -24 8 -23 0 -16Z', c),
        line('M0 -15V22', locked ? '#CFC7BA' : '#0F766E', 3),
        line('M-23 -10Q-15 -12 -8 -8M-23 0Q-15 -2 -8 2', locked ? '#CFC7BA' : '#0F766E', 3),
        path(star(16, 0, 10, 4.8), hi),
      ];
    case 'cai_fan_pro':
      return [
        circle(0, 2, 24, c),
        circle(-8, -4, 7, locked ? '#D4CCC0' : '#16803C'),
        circle(8, -4, 7, locked ? '#D4CCC0' : '#E05224'),
        circle(0, 10, 8, hi),
      ];
  }
}

export function buildAchievementBadge(id: NonStreakBadgeId, locked = false): Scene {
  const pal = BADGE_PALETTE[id];
  const parts: Part[] = [
    {
      key: 'medallion',
      c: locked
        ? [
            circle(0, 0, 74, '#CFC7BA'),
            circle(0, 0, 60, '#E4DED3'),
            ...glyph(id, true),
          ]
        : [
            circle(0, 5, 74, '#3B2416', { opacity: 0.16 }),
            circle(0, 0, 74, pal.rim, { stroke: pal.edge, strokeWidth: 2, strokeOpacity: 0.5 }),
            circle(0, 0, 59, pal.face, { stroke: pal.edge, strokeWidth: 2.5, strokeOpacity: 0.5 }),
            line('M-42 -22C-36 -40 -20 -50 0 -52', '#FFFFFF', 4.5, { opacity: 0.38 }),
            ...glyph(id, false),
          ],
    },
  ];
  return { view: [-90, -90, 180], defs: headDefs, parts };
}
