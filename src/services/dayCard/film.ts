/** Film: a contact sheet. Strips of frames run off the page, and the edge print does the labelling. */
import { DAY_CARD, chooseForList, count, shortDish, textWidth, type Box, type DayCardInput, type DayCardMeal, type DayCardNumbers, type DayCardShape } from './model';
import { CAP, fillRows, leadWithPhoto, listHeight, threes, typeset, word, wordsEnd, type ListStyle, type Scene } from './scene';

const BLACK = '#000000';
const BASE = '#1A1613';
const EDGE_PRINT = '#F2A03D';
const WHITE = '#F5F2EC';
const GREY = '#A39D94';
/** Colour film that never saw light is orange. */
export const UNEXPOSED = '#D9803A';
const FRAME_GAP = 14;
const STRIP_GAP = 12;
const MARGIN = 40;
const LINE = 34;
/** The holes along both sides of a strip. */
const HOLES = { w: 25, h: 18, every: 45, tall: 38 };

const hole = (x: number, y: number) => `M${x + 4} ${y}h${HOLES.w - 8}q4 0 4 4v${HOLES.h - 8}q0 4 -4 4h-${HOLES.w - 8}q-4 0 -4 -4v-${HOLES.h - 8}q0 -4 4 -4Z`;

function rowsFor(meals: readonly DayCardMeal[], shape: DayCardShape): number[] {
  const n = meals.length;
  if (shape === 'post') {
    const post: Record<number, number[]> = { 1: [1], 2: [2], 3: [3], 4: [2, 2], 5: [2, 3], 6: [3, 3], 7: [3, 4], 8: [4, 4], 9: [3, 3, 3], 10: [3, 3, 4], 11: [3, 4, 4], 12: [4, 4, 4] };
    return post[n] ?? [n];
  }
  if (n <= 3) return Array(n).fill(1);
  if (n === 4) return [2, 2];
  if (n === 5) return leadWithPhoto([[1, 2, 2], [2, 1, 2], [2, 2, 1]], meals);
  if (n === 6) return [2, 2, 2];
  return threes(n);
}

export function layoutFilm({ shape, meals, numbers, total, date }: DayCardInput): Scene {
  const { width, height, safe } = DAY_CARD[shape];
  const right = safe.x + safe.w;
  const scene: Scene = { width, height, safe, ground: BLACK, fills: [], photos: [], shades: [], shapes: [], words: [] };
  const say = (line: Omit<Parameters<typeof word>[0], 'face'>) => scene.words.push(word({ weight: '400', ...line, face: 'mono' }));

  // The date, the day's number, then what has no frame.
  let base = safe.y + CAP * 26;
  say({ x: safe.x, base, text: date.toUpperCase(), size: 26, colour: EDGE_PRINT });
  say({ x: right, base, text: 'OTTERLY FIT', size: 26, colour: EDGE_PRINT, right: true });
  if (total) {
    base += 40 + CAP * 104;
    const goal = total.goal ? ` / ${count(total.goal)} kcal` : ' kcal';
    say({ x: safe.x - 6, base, text: count(total.calories), size: 104, colour: WHITE, tail: { text: goal, size: 30, weight: '400', colour: GREY } });
    base += 54;
    say({ x: safe.x, base, text: `${count(total.proteinG)}g protein  ${count(total.carbsG)}g carbs  ${count(total.fatG)}g fat`, size: 26, colour: GREY });
  }
  const top = base + 36;

  const list: ListStyle = { size: 26, row: 38, columns: 2, gap: 44, name: WHITE, number: GREY, weight: '500' };
  // Both numbers share a line where the frame is wide enough.
  const above = (n: number) => HOLES.tall + LINE * (1 + (numbers === 'none' ? 0 : numbers === 'both' && n > 2 ? 2 : 1)) + 12;
  const order = (howMany: number) => {
    const drop = chooseForList(meals, meals.length - howMany);
    return { drop, kept: meals.filter((meal) => !drop.has(meal.id)) };
  };
  let shown = Math.min(meals.length, shape === 'story' ? 15 : 12);
  let rows: number[] = [];
  let strips: Box[] = [];
  for (; shown > 0; shown -= 1) {
    const listed = meals.length - shown;
    if (listed === 1) continue;
    const from = top + (listed > 0 ? listHeight(listed, numbers, list) + 18 : 0);
    rows = listed > 0 && shape === 'story' ? threes(shown) : rowsFor(order(shown).kept, shape);
    const across = rows[rows.length - 1];
    // A frame with no photo has its name on it.
    const bare = order(shown).kept.slice(-across).some((meal) => !meal.hasPhoto);
    const lastBy = wordsEnd(shape, safe, listed > 0) - above(across) + 6 - (bare ? [0, 218, 148, 108, 108][across] : 0);
    strips = fillRows({ x: 0, y: from, w: width, h: height - from }, rows.map(() => 1), STRIP_GAP, { lastBy });
    if (Math.min(...strips.map((strip, k) => strip.h - above(rows[k]) - HOLES.tall)) >= (shape === 'story' ? 158 : 140) || shown <= 3) break;
  }
  const { drop, kept } = order(shown);
  if (drop.size > 0) scene.words.push(...typeset(meals.filter((meal) => drop.has(meal.id)), numbers, { x: safe.x, y: top - 4, w: safe.w }, list));

  let i = 0;
  let holes = '';
  rows.forEach((n, r) => {
    const { y } = strips[r];
    const frame = strips[r].h - above(n) - HOLES.tall;
    scene.fills.push({ ...strips[r], colour: BASE });
    for (const edge of [y, y + above(n) + frame]) for (let x = 10; x < width; x += HOLES.every) holes += hole(x, edge + 10);
    const w = (width - MARGIN * 2 - FRAME_GAP * (n - 1)) / n;
    for (let c = 0; c < n; c += 1) {
      const meal = kept[i];
      const cell: Box = { x: MARGIN + c * (w + FRAME_GAP), y: y + above(n), w, h: frame };
      printEdge(scene, meal, cell, y + HOLES.tall, i, numbers, n);
      if (meal.hasPhoto) scene.photos.push({ ...cell, id: meal.id });
      else scene.fills.push({ ...cell, id: meal.id, colour: UNEXPOSED });
      i += 1;
    }
  });
  scene.shapes.push({ d: holes, colour: BLACK });
  return scene;
}

function printEdge(scene: Scene, meal: DayCardMeal, cell: Box, top: number, i: number, numbers: DayCardNumbers, across: number) {
  const { safe } = scene;
  const x = Math.max(cell.x, safe.x);
  const end = Math.min(cell.x + cell.w, safe.x + safe.w);
  let base = top + 25;
  const print = (text: string, at: number, extra: Partial<Parameters<typeof word>[0]> = {}) => scene.words.push(word({ x: at, base, text, size: 26, face: 'mono', weight: '400', colour: EDGE_PRINT, ...extra }));
  const no = `${i + 1}`;
  const noW = textWidth(no, 26, 'mono');
  let numbered = false;
  if (meal.time && across === 1) print(meal.time, end, { right: true });
  if (meal.hasPhoto) {
    const room = end - x - (meal.time && across === 1 ? 110 : 0);
    const fit = (width: number) => [28, 26].map((size) => ({ size, text: shortDish(meal.title, size, width, 1, 'text')[0] })).find(({ text }) => !text.endsWith('…'));
    // A long word gets the whole line, and the frame's number moves under it.
    const beside = fit(room - noW - 12);
    const name = beside ?? fit(room) ?? { size: 26, text: shortDish(meal.title, 26, room, 1, 'text')[0] };
    numbered = !beside;
    if (beside) print(no, x);
    scene.words.push(word({ x: beside ? x + noW + 12 : x, base, text: name.text, size: name.size, colour: WHITE, meal: meal.id, part: 'name' }));
  } else {
    print(no, x);
    // Nothing on the frame but the name of what should be there.
    const inset = across === 1 ? 36 : 22;
    const most = across === 1 ? 88 : across === 2 ? 56 : 38;
    const room = Math.min(end, cell.x + cell.w - inset) - Math.max(cell.x + inset, safe.x);
    const size = [most, most * 0.8, most * 0.64, 26].map(Math.round).find((at) => at >= 26 && at * 2.6 < cell.h && !shortDish(meal.title, at, room, 2, 'text').some((text) => text.endsWith('…'))) ?? 26;
    shortDish(meal.title, size, room, 2, 'text').forEach((text, k) => {
      scene.words.push(word({ x: Math.max(cell.x + inset, safe.x), base: cell.y + inset + CAP * size + k * size * 1.16, text, size, colour: BLACK, meal: meal.id, part: 'name' }));
    });
  }
  const kcal = `${count(meal.calories)} kcal`;
  const protein = `${count(meal.proteinG)}g protein`;
  const figures = numbers === 'none' ? [] : numbers === 'calories' ? [kcal] : numbers === 'protein' ? [protein] : across > 2 ? [kcal, protein] : [`${kcal}  ${protein}`];
  figures.forEach((text, k) => {
    base += LINE;
    print(text, x, { meal: meal.id, part: 'number' });
    if (k === 0 && numbered) print(no, end, { right: true });
  });
}
