import { describe, expect, it } from '@jest/globals';
import {
  DAY_CARD,
  MIN_TEXT,
  DAY_CARD_TEMPLATES,
  SHADE_STOPS,
  dayCardHeading,
  drawDayCard,
  mealTimes,
  shortDish,
  templateFrom,
  textWidth,
  type Box,
  type DayCardMeal,
  type DayCardNumbers,
  type DayCardShape,
  type DayCardTemplate,
  type DayCardTheme,
  type Scene,
} from '../src/services/dayCard';
import { layoutPicnic, tilted, type PicnicLayout } from '../src/services/dayCard/picnic';
import { inkOf } from '../src/services/dayCard/scene';

const NAMES = [
  'Laksa', 'Bacon scramble on toast with avocado', 'Kopi C', 'Hainanese chicken rice', 'Stir-fried sambal kangkong with belacan and cuttlefish',
  'Latte at cafe', 'Grandma’s homemade black vinegar pork trotters with egg', '海南鸡饭', 'Margherita pizza', 'Nasi lemak ayam goreng berempah', 'Yoghurt',
];
const PHOTOS: Record<string, (i: number) => boolean> = { all: () => true, none: () => false, some: (i) => i % 3 !== 0 };
const SHAPES: DayCardShape[] = ['story', 'post'];
const NUMBERS: DayCardNumbers[] = ['calories', 'protein', 'both', 'none'];

const day = (n: number, hasPhoto: (i: number) => boolean): DayCardMeal[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, title: NAMES[i % NAMES.length], calories: 90 + ((i * 377) % 1400), proteinG: (i * 13) % 60, hasPhoto: hasPhoto(i) }));

const TOTAL = { calories: 12345, proteinG: 412, carbsG: 1310, fatG: 402, goal: 2290 };

const overlap = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;
const inside = (a: Box, b: Box) => a.x >= b.x - 0.01 && a.y >= b.y - 0.01 && a.x + a.w <= b.x + b.w + 0.01 && a.y + a.h <= b.y + b.h + 0.01;

/** Everything readable, where it really ends up after the tilt. */
function wordsOf(card: PicnicLayout) {
  const box = (t: { x: number; y: number; w: number; size: number; right?: boolean }): Box => ({ x: t.right ? t.x - t.w : t.x, y: t.y, w: t.w, h: t.size * 1.2 });
  return [
    ...[...card.header, ...(card.list?.texts ?? [])].map((t) => ({ ...t, box: box(t) })),
    ...card.tiles.flatMap((tile) => tile.lines.map((t) => ({ ...t, box: tilted(box(t), tile) }))),
  ];
}

describe.each(SHAPES)('Picnic as a %s', (shape) => {
  const { width, height, safe } = DAY_CARD[shape];
  const page = { x: 0, y: 0, w: width, h: height };

  for (const [photos, hasPhoto] of Object.entries(PHOTOS)) {
    for (const numbers of NUMBERS) {
      for (const total of [TOTAL, null]) {
        it(`holds 1 to 30 meals (photos: ${photos}, numbers: ${numbers}, total: ${total ? 'on' : 'off'})`, () => {
          const wrong: string[] = [];
          for (let n = 1; n <= 30; n += 1) {
            const meals = day(n, hasPhoto);
            const card = layoutPicnic({ shape, meals, numbers, total, title: 'What I ate on Wednesday', date: 'Wed 23 Dec' });
            const must = (ok: boolean, what: string) => {
              if (!ok) wrong.push(`${n} meals: ${what}`);
            };

            // Every meal is there once, in the order eaten.
            const shown = card.tiles.map((tile) => tile.id);
            const listed = card.list?.texts.filter((t) => t.tone === 'ink').length ?? 0;
            must(shown.join() === meals.map((meal) => meal.id).filter((id) => shown.includes(id)).join(), 'order');
            must(shown.length + listed === n, `${shown.length} prints and ${listed} listed`);
            must(listed === 0 || (n > 9 && listed > 1), `a list of ${listed}`);

            // Prints stay on the page and never touch each other, the note or the list.
            const solid = [card.note, ...(card.list ? [card.list] : []), ...card.tiles.map((tile) => tilted(tile, tile))];
            solid.forEach((a, i) => {
              must(inside(a, page), `box ${i} leaves the page`);
              solid.slice(i + 1).forEach((b, j) => must(!overlap(a, b), `boxes ${i} and ${i + 1 + j} touch`));
            });

            // No holes: the prints and their gaps add up to the whole space.
            const GAP = 20;
            const top = Math.min(...card.tiles.map((tile) => tile.y));
            const bottom = Math.max(...card.tiles.map((tile) => tile.y + tile.h));
            const between = card.list && card.list.y < bottom ? card.list.h + 24 : 0;
            const filled = card.tiles.reduce((sum, tile) => sum + (tile.w + GAP) * (tile.h + GAP), 0);
            must(Math.abs(filled / ((1000 + GAP) * (bottom - top + GAP - between)) - 1) < 0.0001, 'a hole');

            // Words are big enough, inside their own box, and clear of the apps' buttons.
            const end = shape === 'post' && card.list ? 1285 : safe.y + safe.h;
            for (const word of wordsOf(card)) {
              must(word.size >= MIN_TEXT, `"${word.text}" is small`);
              must(inside(word.box, { ...safe, h: end - safe.y }), `"${word.text}" leaves the safe area`);
            }
            for (const tile of card.tiles) {
              must(inside(tile.label, tile), `label of ${tile.id} leaves its print`);
              must(tile.lines.filter((line) => line.tone === 'ink').length <= 2, `${tile.id} has a long name`);
              must(tile.lines.every((line) => line.x + line.w <= tile.label.x + tile.label.w + 0.01), `${tile.id} spills out of its label`);
              must(!tile.hasPhoto || tile.label.h < tile.h * 0.62, `label of ${tile.id} hides the food`);
              must(!tile.doodle || (inside(tile.doodle, tile) && !overlap(tile.doodle, tile.label)), `doodle of ${tile.id}`);
            }
            must(card.header.every((line) => !overlap({ x: line.x, y: line.y, w: line.w, h: line.size }, card.kaki)), 'Kaki covers the words');
          }
          expect(wrong).toEqual([]);
        });
      }
    }
  }

  it('shows the numbers asked for and nothing else', () => {
    const texts = (numbers: DayCardNumbers, total: typeof TOTAL | null) =>
      wordsOf(layoutPicnic({ shape, meals: day(16, PHOTOS.all), numbers, total, title: 'What I ate today', date: 'Sat 26 Dec' })).map((word) => word.text).join('|');
    expect(texts('none', null).replace('Sat 26 Dec', '')).not.toMatch(/\d/);
    expect(texts('calories', null)).not.toMatch(/protein/);
    expect(texts('protein', null)).not.toMatch(/kcal/);
    expect(texts('both', null)).toMatch(/kcal.*protein/);
    expect(texts('none', TOTAL)).toMatch(/12,345/);
  });

  it('keeps the photos of the biggest meals when there are too many', () => {
    const meals = day(20, (i) => i !== 5);
    const card = layoutPicnic({ shape, meals, numbers: 'calories', total: null, title: 'What I ate today', date: 'Sat 26 Dec' });
    const shown = new Set(card.tiles.map((tile) => tile.id));
    expect(shown.has('m5')).toBe(false);
    const least = Math.min(...meals.filter((meal) => shown.has(meal.id)).map((meal) => meal.calories));
    for (const meal of meals.filter((m) => !shown.has(m.id) && m.hasPhoto)) expect(meal.calories).toBeLessThanOrEqual(least);
  });

  it('gives the one big spot to a meal with a photo', () => {
    const canLead = shape === 'story' ? [[3, 0], [3, 2], [5, 0], [5, 2], [5, 4]] : [[3, 0], [3, 2]];
    for (const [n, withPhoto] of canLead) {
      const card = layoutPicnic({ shape, meals: day(n, (i) => i === withPhoto), numbers: 'both', total: null, title: 'What I ate today', date: 'Sat 26 Dec' });
      const biggest = [...card.tiles].sort((a, b) => b.w * b.h - a.w * a.h)[0];
      expect([n, biggest.id]).toEqual([n, `m${withPhoto}`]);
    }
  });
});

// ---------------------------------------------------------------- the four flat templates

const FLAT = DAY_CARD_TEMPLATES.map((template) => template.id).filter((id): id is Exclude<DayCardTemplate, 'picnic'> => id !== 'picnic');
const flat = (template: Exclude<DayCardTemplate, 'picnic'>, input: Parameters<typeof drawDayCard>[1], theme: DayCardTheme = 'light'): Scene => {
  const drawing = drawDayCard(template, input, theme);
  if (drawing.template === 'picnic') throw new Error('not flat');
  return drawing.scene;
};
const HEADING = { title: 'What I ate on Wednesday', date: 'Wed 23 Dec' };
const TIMES = ['07:50', '12:40', '16:05', '19:30', '22:10'];

/** 0 to 1, for "#RRGGBB" or "rgba(r,g,b,a)" over `under`. */
function paint(colour: string, under: number[] = [0, 0, 0]): number[] {
  if (colour.startsWith('#')) return [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255);
  const [r, g, b, a] = colour.match(/[\d.]+/g)!.map(Number);
  return [r, g, b].map((v, i) => (v / 255) * a + under[i] * (1 - a));
}
function contrast(a: number[], b: number[]): number {
  const light = (rgb: number[]) => rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** What is behind a point when every photo is pure white, the hardest case for white words. */
function behind(scene: Scene, x: number, y: number): number[] {
  const holds = (box: Box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  const paper = scene.shapes.find((shape) => shape.colour === '#F4F1EA');
  if (paper) return paint(paper.colour);
  let colour = paint(scene.ground);
  for (const fill of scene.fills) if (holds(fill)) colour = paint(fill.colour);
  if (scene.photos.some(holds)) colour = [1, 1, 1];
  for (const shade of scene.shades.filter(holds)) {
    const t = shade.edge === 'bottom' ? (y - shade.y) / shade.h : 1 - (y - shade.y) / shade.h;
    const k = SHADE_STOPS.findIndex(([at]) => at >= t);
    const [[t0, a0], [t1, a1]] = [SHADE_STOPS[Math.max(0, k - 1)], SHADE_STOPS[Math.max(0, k)]];
    const dark = shade.dark * (t1 === t0 ? a1 : a0 + ((a1 - a0) * (t - t0)) / (t1 - t0));
    colour = colour.map((v) => v * (1 - dark));
  }
  return colour;
}

describe.each(FLAT)('the %s template', (template) => {
  describe.each(SHAPES)('as a %s', (shape) => {
    const { width, height, safe } = DAY_CARD[shape];
    const page = { x: 0, y: 0, w: width, h: height };

    for (const [photos, hasPhoto] of Object.entries(PHOTOS)) {
      for (const numbers of NUMBERS) {
        for (const total of [TOTAL, null]) {
          it(`holds 1 to 30 meals (photos: ${photos}, numbers: ${numbers}, total: ${total ? 'on' : 'off'})`, () => {
            const wrong: string[] = [];
            for (let n = 1; n <= 30; n += 1) {
              const meals = day(n, hasPhoto).map((meal, i) => ({ ...meal, time: TIMES[Math.floor((i * TIMES.length) / n)] }));
              const scene = flat(template, { shape, meals, numbers, total, ...HEADING }, n % 2 ? 'light' : 'dark');
              const must = (ok: boolean, what: string) => {
                if (!ok) wrong.push(`${n} meals: ${what}`);
              };
              must(scene.width === width && scene.height === height, 'the wrong size');

              // Every meal is named, with the numbers asked for and no others.
              for (const meal of meals) {
                const mine = scene.words.filter((line) => line.meal === meal.id);
                const names = mine.filter((line) => line.part === 'name');
                must(names.length >= 1 && names.length <= 2, `${meal.id} is named ${names.length} times`);
                const said = mine.filter((line) => line.part === 'number').map((line) => line.text).join(' ');
                const kcal = Math.round(meal.calories).toLocaleString('en-SG');
                if (n > 1) must(said.split(/\s+/).join(' ').includes(kcal) === (numbers === 'calories' || numbers === 'both'), `${meal.id} has "${said}"`);
                if (n > 1 && numbers === 'none') must(said === '', `${meal.id} has "${said}"`);
                if (n > 1 && (numbers === 'protein' || numbers === 'both')) must(said.includes(`${meal.proteinG}g`), `${meal.id} has "${said}"`);
              }

              // Pictures stay on the page, never touch each other, and are never shown twice.
              const cells = [...scene.photos, ...scene.fills.filter((fill) => fill.id)];
              must(new Set(cells.map((cell) => cell.id)).size === cells.length, 'a photo twice');
              cells.forEach((a, i) => {
                must(inside(a, page) && a.w > 30 && a.h > 100, `picture ${i} is ${Math.round(a.w)} by ${Math.round(a.h)}`);
                cells.slice(i + 1).forEach((b, j) => must(!overlap(a, b), `pictures ${i} and ${i + 1 + j} touch`));
              });
              if ((template === 'clean' || template === 'film') && n !== 3) {
                // Read like a page, pictures are in the order eaten.
                const read = [...cells].sort((a, b) => a.y - b.y || a.x - b.x).map((cell) => cell.id);
                must(read.join() === meals.map((meal) => meal.id).filter((id) => read.includes(id)).join(), 'out of order');
              }
              if (template === 'clean' || template === 'number') {
                // No holes: with their hairlines, the pictures fill everything from the first one down.
                const top = Math.min(...cells.map((cell) => cell.y));
                const filled = cells.reduce((sum, cell) => sum + (cell.w + 4) * (cell.h + 4), 0);
                must(cells.length === 0 || Math.abs(filled / ((width + 4) * (height + 4 - top)) - 1) < 0.0001, 'a hole');
              }

              // Words are big enough, clear of the apps' buttons and of each other.
              const end = shape === 'post' && n > 12 ? 1285 : safe.y + safe.h;
              const ink = scene.words.map((line) => ({ line, box: inkOf(line) }));
              ink.forEach(({ line, box }, i) => {
                must(line.size >= MIN_TEXT && (line.tail?.size ?? MIN_TEXT) >= MIN_TEXT, `"${line.text}" is small`);
                must(inside(box, { x: safe.x - 20, y: safe.y - 6, w: safe.w + 21, h: end - safe.y + 7 }), `"${line.text}" leaves the safe area (${JSON.stringify(box)})`);
                ink.slice(i + 1).forEach((other) => {
                  // Only what hangs under the letters may come near the next line.
                  const feet = { ...box, h: 0.76 * line.size };
                  must(!overlap(feet, { ...other.box, h: 0.76 * other.line.size }), `"${line.text}" and "${other.line.text}" touch`);
                });
              });

              // Readable even on a white photo.
              for (const { line, box } of ink) {
                for (const y of [line.y + 0.27 * line.size, line.y + 0.978 * line.size]) {
                  const under = behind(scene, box.x + box.w / 2, y);
                  const need = line.size >= 100 ? 2.4 : 3.5;
                  const got = contrast(paint(line.colour, under), under);
                  must(got >= need, `"${line.text}" has a contrast of ${got.toFixed(1)}`);
                }
              }
            }
            expect(wrong.slice(0, 12)).toEqual([]);
          });
        }
      }
    }

    it('says the brand once, and hides the total when asked', () => {
      for (const n of [1, 3, 8, 22]) {
        const meals = day(n, PHOTOS.all);
        const all = (total: typeof TOTAL | null) => flat(template, { shape, meals, numbers: 'none', total, ...HEADING }).words.flatMap((line) => [line.text, line.tail?.text ?? '']).join(' ');
        expect(all(null).match(/otterly fit/gi)).toHaveLength(1);
        expect(all(TOTAL)).toMatch(/12,345/);
        expect(all(null)).not.toMatch(/12,345|2,290|kcal|protein/i);
      }
    });
  });
});

describe('templates', () => {
  it('start with Clean, end with Picnic, and people with older choices get Clean', () => {
    expect(DAY_CARD_TEMPLATES.map((template) => template.id)).toEqual(['clean', 'number', 'receipt', 'film', 'picnic']);
    expect(templateFrom(undefined).id).toBe('clean');
    expect(templateFrom('gone').id).toBe('clean');
    expect(templateFrom('film').id).toBe('film');
  });
  it('rests the big number on the biggest meal with a photo', () => {
    const meals = day(9, (i) => i !== 3);
    const scene = flat('number', { shape: 'story', meals, numbers: 'calories', total: null, ...HEADING });
    const lead = [...scene.photos].sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const biggest = meals.filter((meal) => meal.hasPhoto).sort((a, b) => b.calories - a.calories)[0];
    expect(lead.id).toBe(biggest.id);
  });
  it('makes a longer receipt for a longer day', () => {
    const last = (n: number) => Math.max(...flat('receipt', { shape: 'story', meals: day(n, PHOTOS.all), numbers: 'calories', total: TOTAL, ...HEADING }).words.map((line) => line.y));
    expect(last(3)).toBeLessThan(last(8));
    expect(last(8)).toBeLessThan(last(20));
  });
  it('shows times only when they say when people ate', () => {
    expect(mealTimes(['2026-12-26T00:10:00Z', '2026-12-26T04:40:00Z', '2026-12-26T11:30:00Z'])).toEqual(['08:10', '12:40', '19:30']);
    // Four meals added in one go after dinner.
    expect(mealTimes(['2026-12-26T13:00:00Z', '2026-12-26T13:01:00Z', '2026-12-26T13:02:00Z', '2026-12-26T13:04:00Z'])).toEqual([undefined, undefined, undefined, undefined]);
    expect(mealTimes(['not a time'])).toEqual([undefined]);
  });
});

describe('short dish names', () => {
  const fit = (title: string, chars: number, lines = 1) => shortDish(title, 26, textWidth('n'.repeat(chars), 26), lines).join(' / ');
  it('drops whole phrases first', () => {
    expect(fit('Bacon scramble on toast with avocado', 40)).toBe('Bacon scramble on toast with avocado');
    expect(fit('Bacon scramble on toast with avocado', 24)).toBe('Bacon scramble on toast');
    expect(fit('Bacon scramble on toast with avocado', 15)).toBe('Bacon scramble');
    expect(fit('Bacon scramble on toast with avocado', 14, 2)).toBe('Bacon scramble / on toast');
  });
  it('keeps the dish, not what describes it', () => {
    expect(fit('Hainanese chicken rice', 13)).toBe('Chicken rice');
    expect(fit('Homemade chicken soup', 13)).toBe('Chicken soup');
    expect(fit('Nasi lemak ayam goreng berempah', 12)).toBe('Nasi lemak');
    expect(fit('Chicken rice set meal', 12)).toBe('Chicken rice');
  });
  it('leaves out brackets, and only cuts letters when one word is too long', () => {
    expect(fit('Chilli crab (shared by four)', 14)).toBe('Chilli crab');
    expect(fit('Donaudampfschifffahrt', 10)).toMatch(/^Donau.*…$/);
    expect(fit('', 10)).toBe('Meal');
    expect(fit('(half)', 10)).toBe('(half)');
  });
});

it('names the day', () => {
  expect(dayCardHeading('2026-12-26', '2026-12-26')).toEqual({ title: 'What I ate today', date: 'Sat 26 Dec' });
  expect(dayCardHeading('2026-12-23', '2026-12-26')).toEqual({ title: 'What I ate on Wednesday', date: 'Wed 23 Dec' });
});
