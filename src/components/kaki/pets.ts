import { circle, line, oval, path, place, star, type Shape } from './core';
import { pulse, swing, type Part } from './motion';
import { EDGE, INK } from './paint';
import type { KakiPet } from './types';

/**
 * Companion pets drawn in pure vector SVG, sitting beside Kaki near the bottom-right.
 * Every pet keeps Kaki's warm outline & shading palette.
 */
export function petShapes(pet: KakiPet): Shape[] {
  switch (pet) {
    case 'kingfisher':
      return [
        // White-throated kingfisher (classic Singapore river bird)
        path('M-16 8L-34 22L-24 24L-10 14Z', 'url(#kingfisherBlue)', { stroke: '#10276B', strokeWidth: 1.2 }),
        oval(0, 6, 17, 15, 'url(#kingfisherBlue)', { stroke: '#10276B', strokeWidth: 1.3 }),
        path('M-8 -4C-2 -8 12 -4 14 10C8 18 -4 18 -10 12C-10 6 -12 0 -8 -4Z', '#FFF6E6'),
        circle(6, -12, 13, '#8E3818', { stroke: EDGE, strokeWidth: 1.2 }),
        path('M16 -14L38 -9L16 -5Z', '#D9432B', { stroke: '#7A220A', strokeWidth: 1.1, strokeLinejoin: 'round' }),
        circle(10, -14, 3, INK),
        circle(11, -15, 1.1, '#FFFFFF'),
        path('M-12 0C-2 -2 4 8 -2 15C-10 14 -16 8 -12 0Z', '#0EA5E9', { stroke: '#0B4F4A', strokeWidth: 1 }),
        line('M-3 21V28M5 21V28M-6 28H0M2 28H9', '#D9432B', 2.8),
      ];

    case 'baby_otter':
      return [
        path('M-14 12C-28 16 -36 10 -38 0C-32 6 -22 6 -14 4Z', 'url(#tail)', { stroke: EDGE, strokeWidth: 1.1 }),
        oval(0, 10, 19, 17, 'url(#fur)', { stroke: EDGE, strokeWidth: 1.2 }),
        oval(2, 12, 11, 12, 'url(#cream)'),
        circle(-14, -18, 6.5, 'url(#fur)', { stroke: EDGE, strokeWidth: 1.1 }),
        circle(14, -18, 6.5, 'url(#fur)', { stroke: EDGE, strokeWidth: 1.1 }),
        oval(0, -10, 20, 16, 'url(#fur)', { stroke: EDGE, strokeWidth: 1.2 }),
        oval(0, -5, 14, 9, 'url(#cream)'),
        circle(-7, -12, 3.1, INK),
        circle(7, -12, 3.1, INK),
        circle(-6, -13, 1.1, '#FFFFFF'),
        circle(8, -13, 1.1, '#FFFFFF'),
        oval(0, -7, 4.5, 3, '#2C180E'),
        line('M-3 -3Q0 0 3 -3', INK, 1.8),
        oval(-12, -5, 3.6, 2.2, 'url(#blush)'),
        oval(12, -5, 3.6, 2.2, 'url(#blush)'),
        oval(-8, 25, 6, 4, 'url(#paw)'),
        oval(9, 25, 6, 4, 'url(#paw)'),
      ];

    case 'raft_pup':
      return [
        // Floats on its back holding a star, paler and fluffier than the baby otter
        oval(2, 19, 47, 11, 'url(#waterBack)'),
        path('M22 6C32 6 38 -2 37 -13C45 -6 47 10 35 17C29 20 22 18 18 14Z', 'url(#pupFur)', { stroke: EDGE, strokeWidth: 1.1 }),
        oval(7, 9, 26, 15, 'url(#pupFur)', { stroke: EDGE, strokeWidth: 1.2 }),
        oval(8, 5, 18, 9.5, 'url(#cream)'),
        oval(25, -3, 5, 7.5, 'url(#paw)', { transform: 'rotate(14 25 -3)' }),
        oval(17, -5, 5, 7.5, 'url(#paw)', { transform: 'rotate(-6 17 -5)' }),
        path(star(3, -3, 9, 4.6), 'url(#gold)', { stroke: '#A8650F', strokeWidth: 1.2, strokeLinejoin: 'round' }),
        oval(-4, 3, 5, 3.8, 'url(#paw)', { transform: 'rotate(-24 -4 3)' }),
        oval(10, 3, 5, 3.8, 'url(#paw)', { transform: 'rotate(24 10 3)' }),
        circle(-36, -15, 5.5, 'url(#pupFur)', { stroke: EDGE, strokeWidth: 1.1 }),
        circle(-9, -17, 5.5, 'url(#pupFur)', { stroke: EDGE, strokeWidth: 1.1 }),
        path('M-30 -21C-31 -28 -27 -31 -23 -31C-24 -29 -23 -27 -22 -26C-20 -30 -16 -31 -13 -29C-16 -28 -16 -25 -16 -21Z', 'url(#pupFur)', { stroke: EDGE, strokeWidth: 1 }),
        oval(-22, -7, 19, 16.5, 'url(#pupFur)', { stroke: EDGE, strokeWidth: 1.2 }),
        oval(-22, -2, 13.5, 9.5, 'url(#cream)'),
        line('M-33 -9Q-29.500 -14 -26 -9M-18 -9Q-14.500 -14 -11 -9', INK, 2.4),
        oval(-22, -4.5, 4.2, 2.9, '#2C180E'),
        line('M-26 0Q-24 2.500 -22 0Q-20 2.500 -18 0', INK, 1.7),
        oval(-33, -3, 3.6, 2.4, 'url(#blush)'),
        oval(-11, -3, 3.6, 2.4, 'url(#blush)'),
        path('M-45 17C-39 12 -33 12 -27 16C-20 20 -13 20 -6 16C1 12 8 12 15 16C22 20 29 20 36 16C41 13 46 14 49 17C48 27 27 31 2 31C-23 31 -44 27 -45 17Z', '#58B4F0', { opacity: 0.92 }),
        line('M-36 22Q-30 18.500 -24 22M-4 24Q2 20.500 8 24M24 22.500Q30 19 36 22.500', '#FFFFFF', 2, { opacity: 0.8 }),
      ];

    case 'mynah':
      return [
        path('M-15 6L-32 18L-22 22L-8 14Z', '#2A2521'),
        oval(0, 6, 17, 15, '#3E332C', { stroke: '#1F1A17', strokeWidth: 1.3 }),
        path('M-10 4C-2 -2 8 6 2 14C-6 15 -14 10 -10 4Z', '#241E1A'),
        path('M-11 7L-4 9L-6 12Z', '#FFFFFF', { opacity: 0.9 }),
        circle(7, -11, 12.5, '#1F1A17'),
        oval(11, -13, 5.2, 3.4, '#F4B63A'),
        circle(10, -13, 2.4, INK),
        circle(11, -14, 0.9, '#FFFFFF'),
        path('M17 -13L30 -9L17 -6Z', '#F4B63A', { stroke: '#A8650F', strokeWidth: 1 }),
        line('M-2 20V28M6 20V28M-6 28H1M3 28H11', '#F4B63A', 2.8),
      ];

    case 'hornbill':
      return [
        // Oriental pied hornbill
        path('M-18 6L-36 22L-26 26L-12 16Z', '#1F1A17'),
        oval(-2, 8, 17, 16, '#1F1A17', { stroke: '#0F0D0C', strokeWidth: 1.2 }),
        oval(3, 12, 10, 10, '#FFFFFF'),
        circle(6, -12, 12.5, '#1F1A17'),
        // Casque + cream beak
        path('M14 -20C24 -27 36 -20 34 -12L14 -12Z', '#FFF3D1', { stroke: '#A88C68', strokeWidth: 1.1 }),
        path('M14 -13C26 -14 38 -8 40 -2C28 0 18 -3 14 -6Z', '#FFF6E6', { stroke: '#A88C68', strokeWidth: 1.1 }),
        path('M15 -14L23 -15L22 -12L15 -12Z', '#1F1A17'),
        circle(10, -12, 2.8, '#FFFFFF'),
        circle(10.5, -12, 1.5, INK),
        line('M-2 22V28M6 22V28M-6 28H1M3 28H10', '#4B5260', 2.8),
      ];

    case 'community_cat':
      return [
        path('M-16 14C-30 14 -34 2 -28 -8', 'none', { stroke: '#E8924C', strokeWidth: 6.5, strokeLinecap: 'round' }),
        oval(0, 11, 19, 15, 'url(#ginger)', { stroke: '#8E3818', strokeWidth: 1.2 }),
        oval(2, 15, 11, 9, '#FFF6E6'),
        // Stripes
        line('M-10 4L-4 9M-14 10L-8 14', '#A8541E', 2.4, { opacity: 0.75 }),
        path('M-14 -14L-18 -29L-4 -20Z', 'url(#ginger)', { stroke: '#8E3818', strokeWidth: 1.1, strokeLinejoin: 'round' }),
        path('M14 -14L18 -29L4 -20Z', 'url(#ginger)', { stroke: '#8E3818', strokeWidth: 1.1, strokeLinejoin: 'round' }),
        path('M-12 -16L-14 -24L-6 -19Z', '#F5B59B'),
        path('M12 -16L14 -24L6 -19Z', '#F5B59B'),
        oval(0, -10, 18, 14, 'url(#ginger)', { stroke: '#8E3818', strokeWidth: 1.2 }),
        line('M-4 -22V-17M0 -23V-16M4 -22V-17', '#A8541E', 2, { opacity: 0.7 }),
        oval(0, -5, 9, 6, '#FFF6E6'),
        circle(-7, -11, 2.9, INK),
        circle(7, -11, 2.9, INK),
        circle(-6, -12, 1, '#FFFFFF'),
        circle(8, -12, 1, '#FFFFFF'),
        path('M-2.5 -7H2.5L0 -4Z', '#E8736A'),
        line('M-2 -3.5Q0 -1.5 2 -3.5', INK, 1.4),
        line('M-14 -6L-24 -8M-14 -3L-24 -2M14 -6L24 -8M14 -3L24 -2', '#5C3620', 1.4, { opacity: 0.6 }),
      ];
  }
}

export function petPart(pet: KakiPet, x = 326, y = 342, s = 1.18): Part {
  const isBird = pet === 'kingfisher' || pet === 'mynah' || pet === 'hornbill';
  return {
    key: `pet-${pet}`,
    motion: isBird
      ? { ms: 2200, origin: [x, y], y: swing(4), rotate: swing(2.2) }
      : { ms: 2800, origin: [x, y + 20], scaleY: pulse(0.03, 1) },
    c: [place({ x, y, s }, petShapes(pet))],
  };
}
