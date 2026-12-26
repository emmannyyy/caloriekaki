import { describe, expect, it } from '@jest/globals';
import {
  DAY_CARD,
  MIN_TEXT,
  dayCardHeading,
  layoutDayCard,
  shortDish,
  textWidth,
  tilted,
  type Box,
  type DayCardLayout,
  type DayCardMeal,
  type DayCardNumbers,
  type DayCardShape,
} from '../src/services/dayCardLayout';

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
function wordsOf(card: DayCardLayout) {
  const box = (t: { x: number; y: number; w: number; size: number; right?: boolean }): Box => ({ x: t.right ? t.x - t.w : t.x, y: t.y, w: t.w, h: t.size * 1.2 });
  return [
    ...[...card.header, ...(card.list?.texts ?? [])].map((t) => ({ ...t, box: box(t) })),
    ...card.tiles.flatMap((tile) => tile.lines.map((t) => ({ ...t, box: tilted(box(t), tile) }))),
  ];
}

describe.each(SHAPES)('the day card as a %s', (shape) => {
  const { width, height, safe } = DAY_CARD[shape];
  const page = { x: 0, y: 0, w: width, h: height };

  for (const [photos, hasPhoto] of Object.entries(PHOTOS)) {
    for (const numbers of NUMBERS) {
      for (const total of [TOTAL, null]) {
        it(`holds 1 to 30 meals (photos: ${photos}, numbers: ${numbers}, total: ${total ? 'on' : 'off'})`, () => {
          const wrong: string[] = [];
          for (let n = 1; n <= 30; n += 1) {
            const meals = day(n, hasPhoto);
            const card = layoutDayCard({ shape, meals, numbers, total, title: 'What I ate on Wednesday', date: 'Wed 23 Dec' });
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
      wordsOf(layoutDayCard({ shape, meals: day(16, PHOTOS.all), numbers, total, title: 'What I ate today', date: 'Sat 26 Dec' })).map((word) => word.text).join('|');
    expect(texts('none', null).replace('Sat 26 Dec', '')).not.toMatch(/\d/);
    expect(texts('calories', null)).not.toMatch(/protein/);
    expect(texts('protein', null)).not.toMatch(/kcal/);
    expect(texts('both', null)).toMatch(/kcal.*protein/);
    expect(texts('none', TOTAL)).toMatch(/12,345/);
  });

  it('keeps the photos of the biggest meals when there are too many', () => {
    const meals = day(20, (i) => i !== 5);
    const card = layoutDayCard({ shape, meals, numbers: 'calories', total: null, title: 'What I ate today', date: 'Sat 26 Dec' });
    const shown = new Set(card.tiles.map((tile) => tile.id));
    expect(shown.has('m5')).toBe(false);
    const least = Math.min(...meals.filter((meal) => shown.has(meal.id)).map((meal) => meal.calories));
    for (const meal of meals.filter((m) => !shown.has(m.id) && m.hasPhoto)) expect(meal.calories).toBeLessThanOrEqual(least);
  });

  it('gives the one big spot to a meal with a photo', () => {
    const canLead = shape === 'story' ? [[3, 0], [3, 2], [5, 0], [5, 2], [5, 4]] : [[3, 0], [3, 2]];
    for (const [n, withPhoto] of canLead) {
      const card = layoutDayCard({ shape, meals: day(n, (i) => i === withPhoto), numbers: 'both', total: null, title: 'What I ate today', date: 'Sat 26 Dec' });
      const biggest = [...card.tiles].sort((a, b) => b.w * b.h - a.w * a.h)[0];
      expect([n, biggest.id]).toEqual([n, `m${withPhoto}`]);
    }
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
