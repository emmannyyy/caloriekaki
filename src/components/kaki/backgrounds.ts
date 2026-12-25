import { circle, line, oval, path, rect, type Shape } from './core';
import type { Part } from './motion';
import { paints } from './paint';
import { defFor, usedDefs } from './svg';
import type { KakiBackground } from './types';

/**
 * Six iconic Singapore backdrops, 100% vector SVG on the 400×400 Kaki canvas.
 * Marked `fx: true` inside `scene.ts` so locked silhouettes stay clean.
 */
export function backgroundShapes(bg: KakiBackground): Shape[] {
  switch (bg) {
    case 'void_deck':
      return [
        rect(0, 0, 400, 400, 0, 'url(#hdbWall)'),
        // Distant HDB block silhouette
        rect(0, 26, 400, 224, 0, '#EFE6D8'),
        rect(28, 44, 52, 40, 4, '#CBD5E1'),
        rect(108, 44, 52, 40, 4, '#CBD5E1'),
        rect(240, 44, 52, 40, 4, '#CBD5E1'),
        rect(320, 44, 52, 40, 4, '#CBD5E1'),
        // Breezy opening to trees
        rect(96, 130, 208, 174, 6, '#D9F0E2'),
        circle(122, 232, 34, '#79B783'),
        circle(278, 224, 42, '#6BA876'),
        circle(202, 244, 30, '#8CC495'),
        // Void deck pillars
        rect(48, 114, 38, 236, 4, '#E0D5C5'),
        rect(314, 114, 38, 236, 4, '#E0D5C5'),
        rect(48, 114, 38, 28, 0, '#E05224', { opacity: 0.78 }),
        rect(314, 114, 38, 28, 0, '#E05224', { opacity: 0.78 }),
        // Checkered floor
        rect(0, 304, 400, 96, 0, '#DED4C4'),
        line('M0 336H400M0 368H400M80 304V400M160 304V400M240 304V400M320 304V400', '#CFC3B2', 2, { opacity: 0.55 }),
        // Classic round stone chess table & stools
        rect(36, 284, 72, 10, 4, '#CFC3B2'),
        rect(62, 294, 20, 34, 2, '#B9AE9F'),
        circle(34, 326, 12, '#C7BBA9'),
        circle(110, 326, 12, '#C7BBA9'),
        // Letterbox hint
        rect(318, 202, 30, 44, 3, '#A8A29E'),
        line('M324 214H342M324 224H342M324 234H342', '#78716C', 2),
      ];

    case 'hawker':
      return [
        rect(0, 0, 400, 400, 0, '#FFF1DF'),
        // Warm overhead ceiling & rafters
        rect(0, 0, 400, 74, 0, '#6B4226'),
        line('M0 74H400M0 44H400', '#8C5A34', 4),
        // Hanging warm lamps
        line('M90 74V112M200 74V104M310 74V112', '#43261A', 3),
        circle(90, 120, 16, '#FFD466', { opacity: 0.55 }),
        circle(200, 112, 18, '#FFD466', { opacity: 0.6 }),
        circle(310, 120, 16, '#FFD466', { opacity: 0.55 }),
        path('M74 118Q90 96 106 118Z', '#E05224'),
        path('M182 110Q200 86 218 110Z', '#16803C'),
        path('M294 118Q310 96 326 118Z', '#E05224'),
        // Back hawker stalls
        rect(16, 168, 116, 134, 8, '#FFFFFF', { stroke: '#E0C9AE', strokeWidth: 2 }),
        rect(16, 168, 116, 36, 8, '#E05224'),
        rect(30, 180, 88, 12, 4, '#FFE7C2'),
        rect(144, 168, 112, 134, 8, '#FFFFFF', { stroke: '#E0C9AE', strokeWidth: 2 }),
        rect(144, 168, 112, 36, 8, '#16803C'),
        rect(158, 180, 84, 12, 4, '#DCFCE7'),
        rect(268, 168, 116, 134, 8, '#FFFFFF', { stroke: '#E0C9AE', strokeWidth: 2 }),
        rect(268, 168, 116, 36, 8, '#1D4ED8'),
        rect(282, 180, 88, 12, 4, '#DBEAFE'),
        // Counter shelves
        rect(16, 250, 368, 10, 2, '#D9C3A8'),
        // Classic round hawker tables & floor
        rect(0, 302, 400, 98, 0, '#EFE2D0'),
        oval(64, 344, 48, 16, '#84CC16', { opacity: 0.4 }),
        oval(338, 346, 48, 16, '#F59E0B', { opacity: 0.35 }),
      ];

    case 'ecp':
      return [
        rect(0, 0, 400, 400, 0, 'url(#sunsetSky)'),
        // Setting sun
        circle(294, 152, 46, '#FFF1B8', { opacity: 0.85 }),
        circle(294, 152, 32, '#FFD45E'),
        // Distant ships on Singapore Strait
        path('M58 214H92L88 222H62Z', '#4A5568', { opacity: 0.65 }),
        rect(70, 206, 12, 8, 1, '#4A5568', { opacity: 0.65 }),
        // Sea
        rect(0, 220, 400, 88, 0, 'url(#sea)'),
        line('M250 232H340M268 246H326M42 256H104M140 272H214', '#FFE9A8', 3.5, { opacity: 0.6 }),
        // Warm sandy beach
        path('M0 292Q120 278 240 294T400 288V400H0Z', '#F5D6A8'),
        path('M0 322Q140 310 260 326T400 320V400H0Z', '#E8C28E', { opacity: 0.5 }),
        // Coconut palms framing left edge
        path('M18 330Q32 230 56 124', 'none', { stroke: '#7C4D31', strokeWidth: 12, strokeLinecap: 'round' }),
        path('M56 124Q16 104 -10 132M56 124Q24 80 72 68M56 124Q104 96 126 128M56 124Q96 130 112 162', 'none', { stroke: '#16803C', strokeWidth: 10, strokeLinecap: 'round' }),
        // Right palm edge
        path('M388 338Q376 244 358 158', 'none', { stroke: '#7C4D31', strokeWidth: 10, strokeLinecap: 'round' }),
        path('M358 158Q398 140 412 166M358 158Q316 134 300 162M358 158Q332 108 378 104', 'none', { stroke: '#16803C', strokeWidth: 9, strokeLinecap: 'round' }),
      ];

    case 'mrt':
      return [
        rect(0, 0, 400, 400, 0, '#F1F5F9'),
        // Bright station ceiling & strips
        rect(0, 0, 400, 74, 0, '#E2E8F0'),
        rect(28, 22, 130, 14, 7, '#FFFFFF'),
        rect(242, 22, 130, 14, 7, '#FFFFFF'),
        // Classic green/blue SG line signboard
        rect(88, 72, 224, 42, 8, '#16803C'),
        circle(118, 93, 12, '#FFFFFF'),
        rect(142, 87, 130, 12, 4, '#DCFCE7', { opacity: 0.9 }),
        // Platform screen doors
        rect(18, 134, 364, 178, 8, '#CBD5E1', { stroke: '#94A3B8', strokeWidth: 2 }),
        rect(30, 146, 78, 152, 4, '#E0F2FE'),
        rect(120, 146, 76, 152, 4, '#BAE6FD'),
        rect(204, 146, 76, 152, 4, '#BAE6FD'),
        rect(292, 146, 78, 152, 4, '#E0F2FE'),
        // Train stripe seen through glass
        rect(30, 218, 340, 24, 0, '#0284C7', { opacity: 0.55 }),
        rect(30, 242, 340, 10, 0, '#E05224', { opacity: 0.75 }),
        // Station pillars
        rect(0, 74, 24, 250, 0, '#CBD5E1'),
        rect(376, 74, 24, 250, 0, '#CBD5E1'),
        // Platform floor + tactile yellow safety strip
        rect(0, 306, 400, 94, 0, '#E2E8F0'),
        rect(0, 306, 400, 18, 0, '#FACC15'),
        line('M0 324H400', '#A16207', 2, { opacity: 0.45 }),
        // Queue arrows
        path('M112 350L128 334L144 350', 'none', { stroke: '#16803C', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.65 }),
        path('M256 350L272 334L288 350', 'none', { stroke: '#16803C', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.65 }),
      ];

    case 'bukit_timah':
      return [
        rect(0, 0, 400, 400, 0, '#D7F3E3'),
        // Sun rays filtering through canopy
        path('M80 0L180 0L270 300L110 300Z', '#FFF8DC', { opacity: 0.35 }),
        path('M230 0L310 0L360 300L220 300Z', '#FFF8DC', { opacity: 0.22 }),
        // Layered misty rainforest hills
        path('M0 248Q92 178 200 220T400 202V400H0Z', '#8FC99E'),
        path('M0 278Q110 218 220 258T400 236V400H0Z', '#5BA171'),
        // Tall rainforest trunks
        rect(24, 0, 26, 330, 6, '#5C3620'),
        rect(348, 0, 28, 334, 6, '#4E2D1C'),
        rect(96, 0, 14, 290, 4, '#6E4128', { opacity: 0.6 }),
        rect(294, 0, 14, 292, 4, '#6E4128', { opacity: 0.6 }),
        // Canopy blobs
        circle(44, 34, 68, '#1E7A44'),
        circle(144, 18, 58, '#2C9556'),
        circle(256, 20, 62, '#24874C'),
        circle(358, 38, 74, '#166534'),
        // Earthy jungle trail + wooden handrail
        path('M0 318Q120 302 220 312T400 304V400H0Z', '#C7A97C'),
        path('M0 342Q140 328 260 346T400 338V400H0Z', '#A8895C', { opacity: 0.45 }),
        // Little trail ferns
        path('M24 312Q46 286 72 308Q48 312 24 312Z', '#16803C'),
        path('M378 310Q352 282 324 306Q352 312 378 310Z', '#16803C'),
      ];

    case 'marina_bay':
      return [
        rect(0, 0, 400, 400, 0, 'url(#nightSky)'),
        // Stars
        circle(42, 44, 2.2, '#FFF6D8', { opacity: 0.85 }),
        circle(114, 28, 1.8, '#FFF6D8', { opacity: 0.7 }),
        circle(196, 52, 2.4, '#FFF6D8', { opacity: 0.85 }),
        circle(292, 34, 2, '#FFF6D8', { opacity: 0.75 }),
        circle(356, 62, 2.2, '#FFF6D8', { opacity: 0.8 }),
        circle(244, 78, 1.5, '#FFF6D8', { opacity: 0.6 }),
        // Distant CBD skyline
        rect(14, 174, 34, 120, 2, '#1E293B'),
        rect(54, 148, 38, 146, 2, '#23324A'),
        rect(98, 190, 28, 104, 2, '#1A263A'),
        // Marina Bay Sands 3 towers + SkyPark boat
        rect(176, 152, 28, 142, 2, '#334155'),
        rect(218, 152, 28, 142, 2, '#3E4C63'),
        rect(260, 152, 28, 142, 2, '#334155'),
        path('M152 148Q234 128 318 144Q320 154 304 156H168Q152 156 152 148Z', '#F8FAFC', { opacity: 0.92 }),
        // Glowing ArtScience lotus silhouette
        path('M326 286Q312 246 334 236Q346 254 344 286Z', '#E2E8F0', { opacity: 0.85 }),
        path('M342 286Q348 232 364 234Q370 258 358 286Z', '#F8FAFC', { opacity: 0.92 }),
        path('M356 286Q368 248 386 244Q384 268 370 286Z', '#CBD5E1', { opacity: 0.8 }),
        // Warm window lights
        line('M66 164H80M66 180H80M184 174H196M184 198H196M226 174H238M226 198H238M268 174H280M268 198H280', '#FDE68A', 4, { opacity: 0.8 }),
        // Bay water & shimmering reflections
        rect(0, 290, 400, 110, 0, '#0F172A'),
        rect(0, 290, 400, 32, 0, '#1E3A8A', { opacity: 0.35 }),
        line('M60 308H92M176 312H208M218 320H252M260 310H290M330 314H368M190 338H238M270 344H310', '#FDE68A', 3.5, { opacity: 0.45 }),
        line('M20 358H72M140 364H180M310 360H360', '#38BDF8', 3, { opacity: 0.38 }),
        // Waterfront boardwalk edge
        rect(0, 356, 400, 44, 0, '#1E293B'),
        line('M0 356H400', '#94A3B8', 2.5, { opacity: 0.55 }),
      ];
  }
}

export function backgroundPart(bg: KakiBackground): Part {
  return {
    key: `bg-${bg}`,
    fx: true,
    c: backgroundShapes(bg),
  };
}
