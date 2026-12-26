/** Clean: photos from edge to edge a hairline apart, small white type on each, and the day in one quiet line. */
import { DAY_CARD, chooseForList, count, shortDish, type Box, type DayCardInput, type DayCardMeal, type DayCardNumbers, type DayCardShape, type DayCardTheme } from './model';
import { CAP, SHADE_REACH, fillRows, leadWithPhoto, listHeight, macroLine, numbersFor, threes, typeset, wordsEnd, word, type ListStyle, type Scene } from './scene';

const HAIRLINE = 4;
const WHITE = '#FFFFFF';
export const CLEAN_LOOKS: Record<DayCardTheme, { ground: string; ink: string; soft: string }> = {
  dark: { ground: '#0B0B0B', ink: '#FFFFFF', soft: '#A3A09B' },
  light: { ground: '#FFFFFF', ink: '#111111', soft: '#6B6863' },
};
/** Meals without a photo: one colour, a step apart so neighbours stay separate. */
export const TILE_COLOURS = ['#B8431D', '#9E3717', '#C44A22', '#872E13'];

function rowsFor(meals: readonly DayCardMeal[], shape: DayCardShape): number[] {
  const n = meals.length;
  if (shape === 'post') {
    const post: Record<number, number[]> = { 1: [1], 2: [2], 4: [2, 2], 5: [2, 3], 6: [3, 3], 7: [3, 4], 8: [4, 4], 9: [3, 3, 3], 10: [3, 3, 4], 11: [3, 4, 4], 12: [4, 4, 4] };
    return post[n] ?? [n];
  }
  switch (n) {
    case 1: return [1];
    case 2: return [1, 1];
    case 3: return leadWithPhoto([[1, 2], [2, 1]], meals);
    case 4: return [2, 2];
    case 5: return leadWithPhoto([[1, 2, 2], [2, 1, 2], [2, 2, 1]], meals);
    case 6: return [2, 2, 2];
    case 7: return leadWithPhoto([[1, 3, 3], [3, 1, 3], [3, 3, 1]], meals);
    default: return threes(n);
  }
}

function cellsFor(area: Box, meals: readonly DayCardMeal[], shape: DayCardShape, numbers: DayCardNumbers, end: number): Box[] {
  if (shape === 'post' && meals.length === 3) {
    const big = Math.round(area.w * 0.6);
    const half = (area.h - HAIRLINE) / 2;
    const leadLeft = meals[0].hasPhoto || !meals[2].hasPhoto;
    const small = area.w - HAIRLINE - big;
    const stack = [0, 1].map((i) => ({ x: leadLeft ? big + HAIRLINE : 0, y: area.y + i * (half + HAIRLINE), w: small, h: half }));
    const lead = { x: leadLeft ? 0 : small + HAIRLINE, y: area.y, w: big, h: area.h };
    return leadLeft ? [lead, ...stack] : [...stack, lead];
  }
  const rows = rowsFor(meals, shape);
  // Two lines of name and the numbers, at the size the last row has.
  const across = rows[rows.length - 1];
  const under = numbers === 'none' ? 0 : numbers === 'both' && across > 2 ? 2 : 1;
  // A name without a photo is set bigger.
  const bare = meals.slice(-across).some((meal) => !meal.hasPhoto);
  const label = across > 2 ? 90 + under * 33 + (bare ? 24 : 0) : 112 + under * 42 + (bare ? 48 : 0);
  return fillRows(area, rows, HAIRLINE, { lastBy: end - label, weight: (n) => (n === 1 && meals.length > 2 ? 1.35 : 1) });
}

export function layoutClean(input: DayCardInput, theme: DayCardTheme): Scene {
  const { shape, meals, numbers, total, date } = input;
  const { width, height, safe } = DAY_CARD[shape];
  const look = CLEAN_LOOKS[theme];
  const right = safe.x + safe.w;
  const scene: Scene = { width, height, safe, ground: look.ground, fills: [], photos: [], shades: [], shapes: [], words: [] };

  // One meal fills the picture, words and all.
  const full = meals.length === 1;
  const ink = full ? WHITE : look.ink;
  const soft = full ? WHITE : look.soft;

  // The day's number, the small line under it, then whatever has no room for its photo.
  const big = total ? (shape === 'story' ? 176 : 140) : 76;
  let base = safe.y + CAP * big + 4;
  if (total) {
    const goal = total.goal && total.goal > 0 ? `  / ${count(total.goal)} kcal` : '  kcal';
    scene.words.push(word({ x: safe.x - Math.round(big * 0.05), base, text: count(total.calories), size: big, spacing: -big * 0.035, colour: ink, weight: '500', tail: { text: goal, size: 36, weight: '500', colour: soft } }));
    base += 58;
    scene.words.push(word({ x: safe.x, base, text: `${date}   ${macroLine(total)}`, size: 28, colour: soft, weight: '500' }));
  } else {
    scene.words.push(word({ x: safe.x, base, text: date, size: big, spacing: -big * 0.02, colour: ink, weight: '500' }));
  }
  scene.words.push(word({ x: right, base, text: 'Otterly Fit', size: 28, colour: soft, right: true }));
  const top = base + 40;

  const list: ListStyle = { size: 26, row: 38, columns: shape === 'post' && numbers !== 'both' ? 3 : 2, gap: 40, name: look.ink, number: look.soft };
  const least = (numbers === 'both' ? 256 : 224) - (shape === 'post' ? 16 : 0);
  let shown = Math.min(meals.length, shape === 'story' ? 15 : 12);
  let from = top;
  for (; shown > 1; shown -= 1) {
    const listed = meals.length - shown;
    if (listed === 1) continue;
    from = top + (listed > 0 ? listHeight(listed, numbers, list) + 14 : 0);
    const cells = cellsFor({ x: 0, y: from, w: width, h: height - from }, meals.slice(0, shown), shape, numbers, wordsEnd(shape, safe, listed > 0));
    if (Math.min(...cells.map((cell) => cell.h)) >= least || shown <= 4) break;
  }
  const drop = chooseForList(meals, meals.length - shown);
  const kept = meals.filter((meal) => !drop.has(meal.id));
  if (drop.size > 0) scene.words.push(...typeset(meals.filter((meal) => drop.has(meal.id)), numbers, { x: safe.x, y: top - 6, w: safe.w }, list));

  const cells = full ? [{ x: 0, y: 0, w: width, h: height }] : cellsFor({ x: 0, y: from, w: width, h: height - from }, kept, shape, numbers, wordsEnd(shape, safe, drop.size > 0));
  kept.forEach((meal, i) => fillCell(scene, meal, cells[i], i, full && total && numbers === 'calories' ? 'none' : numbers, full));
  if (full && meals[0].hasPhoto) scene.shades.push({ x: 0, y: 0, w: width, h: (base + 10) * SHADE_REACH, edge: 'top', dark: 0.66 });
  return scene;
}

function fillCell(scene: Scene, meal: DayCardMeal, cell: Box, i: number, numbers: DayCardNumbers, full: boolean) {
  const { safe } = scene;
  const wide = cell.w >= 900;
  const left = Math.max(cell.x + (cell.w >= 500 ? 32 : 24), safe.x);
  const room = Math.min(cell.x + cell.w - 20, safe.x + safe.w) - left;
  const label = (size: number, numberSize: number) => ({ size, numberSize, name: shortDish(meal.title, size, room, 2, 'text'), under: numbersFor(meal, numbers, numberSize, room) });
  let set: ReturnType<typeof label>;
  if (meal.hasPhoto) {
    set = full ? label(60, 36) : wide ? label(42, 34) : cell.w >= 500 ? label(34, 30) : cell.w >= 330 ? label(28, 26) : label(26, 26);
    if (set.name.some((text) => text.endsWith('…'))) set = label(26, 26);
  } else {
    // The name is the picture.
    const most = full ? 104 : wide ? 88 : cell.w >= 500 ? 56 : 38;
    const size = [most, most * 0.8, most * 0.64, 26].map(Math.round).find((at) => at >= 26 && !shortDish(meal.title, at, room, 2, 'text').some((text) => text.endsWith('…'))) ?? 26;
    set = label(size, full || wide ? 36 : cell.w >= 500 ? 30 : 26);
  }
  const lines = [...set.name.map((text) => ({ text, size: set.size, part: 'name' as const })), ...set.under.map((text) => ({ text, size: set.numberSize, part: 'number' as const }))];
  const steps = lines.map((line, k) => (k === 0 ? 0 : Math.round(line.part === lines[k - 1].part ? line.size * 1.16 : lines[k - 1].size * 0.26 + line.size * 1.04)));
  const tall = steps.reduce((sum, step) => sum + step, 0);
  const under = set.under.length > 0;
  let base = full ? safe.y + safe.h - Math.max(14, Math.round((under ? set.numberSize : set.size) * 0.21)) - tall : cell.y + (cell.w >= 500 ? 30 : 22) + CAP * set.size;
  const first = base;
  lines.forEach((line, k) => {
    base += steps[k];
    scene.words.push(word({ x: left, base, text: line.text, size: line.size, colour: WHITE, weight: line.part === 'name' ? '600' : '400', meal: meal.id, part: line.part }));
  });
  if (!meal.hasPhoto) {
    scene.fills.push({ ...cell, id: meal.id, colour: TILE_COLOURS[i % TILE_COLOURS.length] });
    return;
  }
  scene.photos.push({ ...cell, id: meal.id });
  if (full) {
    const h = (cell.h - first + CAP * set.size + 14) * SHADE_REACH;
    scene.shades.push({ x: cell.x, y: cell.h - h, w: cell.w, h, edge: 'bottom', dark: 0.66 });
  } else {
    scene.shades.push({ x: cell.x, y: cell.y, w: cell.w, h: Math.min(cell.h, (base + 12 - cell.y) * SHADE_REACH), edge: 'top', dark: 0.66 });
  }
}
