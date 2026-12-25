import { circle, group, line, oval, path, place, rect, star, type Shape } from './core';
import { EDGE, INK } from './paint';
import type { KakiAccessory } from './types';

/**
 * Hand-held / wearable shop accessories. Drawn around (0, 0) so `scene.ts`
 * can anchor each one right beside Kaki across poses.
 */
export function accessoryShapes(accessory: KakiAccessory): Shape[] {
  switch (accessory) {
    case 'kopi_cup':
      return [
        // Classic kopitiam ceramic cup + saucer + steam
        oval(0, 26, 26, 7, '#E9E1D6', { stroke: '#8A7A66', strokeWidth: 1.4 }),
        path('M17 3C30 0 31 19 15 19', 'none', { stroke: '#E9E1D6', strokeWidth: 5, strokeLinecap: 'round' }),
        path('M-19 -2C-19 6 19 6 19 -2C19 13 13 22 8 24H-8C-13 22 -19 13 -19 -2Z', 'url(#china)', { stroke: '#8A7A66', strokeWidth: 1.3 }),
        oval(0, -2, 19, 5.5, '#FFFFFF', { stroke: '#8A7A66', strokeWidth: 1.1 }),
        oval(0, -1, 15.5, 4, '#4A2413'),
        oval(-4, -2, 6, 1.4, '#9A5A32', { opacity: 0.85 }),
        circle(-7, 13, 3.2, '#16803C'),
        circle(7, 13, 3.2, '#16803C'),
        circle(-7, 13, 1.3, '#F4B63A'),
        circle(7, 13, 1.3, '#F4B63A'),
        line('M-6 -12c-5 -6 5 -11 0 -17M6 -14c-4 -5 4 -10 0 -15', '#C9B9A6', 3, { opacity: 0.8 }),
      ];

    case 'water_bottle':
      return [
        rect(-10, -34, 20, 9, 4, '#10276B'),
        line('M-10 -30H10', '#58B4F0', 2),
        rect(-14, -26, 28, 52, 8, 'url(#glass)', { stroke: '#163A9E', strokeWidth: 1.6, strokeOpacity: 0.65 }),
        rect(-14, 0, 28, 22, 6, 'url(#teal)', { opacity: 0.85 }),
        line('M-8 -18V16', '#FFFFFF', 3.4, { opacity: 0.65 }),
        line('M4 -14H9M4 -6H9M4 2H9M4 10H9', '#FFFFFF', 1.8, { opacity: 0.7 }),
        path('M-10 -34C-16 -44 4 -48 10 -34', 'none', { stroke: '#163A9E', strokeWidth: 3.2, strokeLinecap: 'round' }),
      ];

    case 'kettlebell':
      return [
        path('M-15 -14C-15 -34 15 -34 15 -14', 'none', { stroke: '#363944', strokeWidth: 9, strokeLinecap: 'round' }),
        path('M-12 -14C-12 -30 12 -30 12 -14', 'none', { stroke: '#7B8292', strokeWidth: 3, strokeLinecap: 'round', opacity: 0.6 }),
        circle(0, 6, 22, 'url(#iron)', { stroke: '#14151B', strokeWidth: 1.8 }),
        path('M-16 24H16L13 28H-13Z', '#1F2129'),
        path('M-11 -3C-8 -9 -2 -12 4 -11', 'none', { stroke: '#9AA2B4', strokeWidth: 4, strokeLinecap: 'round', opacity: 0.5 }),
        circle(0, 8, 8, 'url(#orange)', { opacity: 0.9 }),
        path(star(0, 8, 4.5, 2.2), '#FFF6E6'),
      ];

    case 'ezlink':
      return [
        place({ x: 0, y: 0, r: -10 }, [
          rect(-26, -16, 52, 32, 6, 'url(#teal)', { stroke: '#0B4F4A', strokeWidth: 1.6 }),
          rect(-26, -4, 52, 8, 0, '#FFFFFF', { opacity: 0.85 }),
          circle(-14, -10, 4, '#F4B63A'),
          circle(-4, -10, 3.2, '#E05224'),
          line('M-16 10H10', '#FFFFFF', 2.4, { opacity: 0.75 }),
          line('M12 -11q5 4 0 8M16 -13q7 6 0 12', '#FFFFFF', 1.8, { opacity: 0.9 }),
        ]),
      ];

    case 'boba':
      return [
        line('M4 -12L12 -40', '#16803C', 6),
        path('M-17 -14H17L12 24Q0 28 -12 24Z', '#FBF2E4', { stroke: '#A88C68', strokeWidth: 1.6 }),
        path('M-14 0H14L11 23Q0 27 -11 23Z', '#C78A52'),
        oval(0, -14, 18.5, 4.5, '#E9E1D6', { stroke: '#A88C68', strokeWidth: 1.2 }),
        path('M-18 -14C-18 -26 18 -26 18 -14Z', '#FFFFFF', { opacity: 0.55, stroke: '#C8B9A6', strokeWidth: 1.2 }),
        // Pearls
        circle(-6, 19, 3.6, INK),
        circle(0, 21, 3.6, INK),
        circle(6, 18, 3.6, INK),
        circle(-3, 14, 3.2, INK),
        circle(4, 13, 3.2, INK),
        line('M-11 -6L-8 14', '#FFFFFF', 2.8, { opacity: 0.45 }),
      ];

    case 'smartwatch':
      return [
        place({ x: 0, y: 0, r: 8 }, [
          rect(-9, -30, 18, 60, 6, '#363944', { stroke: '#14151B', strokeWidth: 1.4 }),
          rect(-14, -17, 28, 34, 8, 'url(#steel)', { stroke: '#4B5260', strokeWidth: 1.4 }),
          rect(-11, -13, 22, 26, 6, '#14151B'),
          circle(0, 0, 7.5, 'none', { stroke: '#E05224', strokeWidth: 2.4, strokeDasharray: '34 14' }),
          circle(0, 0, 4.4, 'none', { stroke: '#22C55E', strokeWidth: 2 }),
          rect(14, -5, 3, 10, 1.5, '#6C7482'),
        ]),
      ];
  }
}

export function accessoryBadgeIcon(accessory: KakiAccessory): Shape[] {
  return [place({ x: 0, y: 0, s: 1 }, accessoryShapes(accessory)), circle(0, 0, 0, EDGE, { opacity: 0 })];
}

export function accessoryGroup(accessory: KakiAccessory, x: number, y: number, s = 0.85): Shape {
  return group([place({ x, y, s }, accessoryShapes(accessory))]);
}
