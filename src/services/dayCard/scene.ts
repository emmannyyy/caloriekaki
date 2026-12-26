/**
 * What the four flat templates hand over to be drawn, bottom to top: colour, photos, darkening,
 * shapes, words. The app and scripts/day_card_sheet.mjs both draw exactly this.
 */
import { count, shortDish, textWidth, type Box, type DayCardMeal, type DayCardNumbers, type DayCardShape, type DayCardTotal, type Face } from './model';

/** One line of words. `x` is the left edge, or the right edge when `right` is set. `w` is its reserved width. */
export interface Word {
  x: number;
  y: number;
  w: number;
  text: string;
  size: number;
  face: Face;
  weight: '400' | '500' | '600' | '700' | '900';
  colour: string;
  right?: boolean;
  /** Between letters, in pixels. Big type is set tighter. */
  spacing?: number;
  /** Smaller words that follow on the same line. */
  tail?: { text: string; size: number; weight: Word['weight']; colour: string };
  /** Which meal it belongs to, and whether it is the dish or its number. */
  meal?: string;
  part?: 'name' | 'number';
}

/** Darkens a photo behind words: strongest along `edge`, nothing at the other side. */
export interface Shade extends Box { edge: 'top' | 'bottom'; dark: number }

export interface Scene {
  width: number;
  height: number;
  /** Words and numbers stay inside this. */
  safe: Box;
  ground: string;
  /** Flat colour. One with an id stands in for that meal's photo. */
  fills: Array<Box & { colour: string; id?: string }>;
  photos: Array<Box & { id: string }>;
  shades: Shade[];
  shapes: Array<{ d: string; colour: string }>;
  words: Word[];
}

/** How dark a shade is from its clear side (0) to its edge (1). */
export const SHADE_STOPS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.12, 0.08], [0.24, 0.36], [0.38, 0.74], [0.6, 0.92], [1, 1]];
/** A shade is this much taller than the words on it, so they all sit where it is dark. */
export const SHADE_REACH = 1.62;

/** From the top of a line's box down to the feet of its letters, as a share of the size. */
const FEET = 0.978;
/** Height of a digit or a capital. */
export const CAP = 0.715;

type Put = Omit<Word, 'y' | 'w' | 'face' | 'weight'> & { base: number; face?: Face; weight?: Word['weight'] };

/** Places a line by its feet, the way type is set. */
export function word({ base, face = 'text', weight = '600', ...rest }: Put): Word {
  const w = textWidth(rest.text, rest.size, face) + (rest.tail ? textWidth(rest.tail.text, rest.tail.size, face) : 0) + Math.round((rest.spacing ?? 0) * rest.text.length);
  return { ...rest, face, weight, w, y: Math.round(base - FEET * rest.size) };
}

/** Where the ink of a line really is. */
export const inkOf = (line: Word): Box => ({
  x: line.right ? line.x - line.w : line.x,
  y: line.y + (FEET - 0.76) * line.size,
  w: line.w,
  h: (0.76 + 0.2) * line.size,
});

/** The number under a dish: one line when it fits, else one each. */
export function numbersFor(meal: DayCardMeal, numbers: DayCardNumbers, size: number, max: number, face: Face = 'text'): string[] {
  const kcal = `${count(meal.calories)} kcal`;
  const protein = `${count(meal.proteinG)}g protein`;
  if (numbers === 'none') return [];
  if (numbers === 'calories') return [kcal];
  if (numbers === 'protein') return [protein];
  const both = `${kcal}   ${protein}`;
  return textWidth(both, size, face) <= max ? [both] : [kcal, protein];
}

export const macroLine = (total: DayCardTotal, gap = '   ') =>
  [`${count(total.proteinG)}g protein`, `${count(total.carbsG)}g carbs`, `${count(total.fatG)}g fat`].join(gap);

export interface ListStyle {
  size: number;
  row: number;
  columns: number;
  gap: number;
  name: string;
  number: string;
  face?: Face;
  weight?: Word['weight'];
}

export const listRows = (n: number, { columns }: ListStyle) => Math.ceil(n / columns);
export const listHeight = (n: number, numbers: DayCardNumbers, style: ListStyle) => (listRows(n, style) + (numbers === 'both' && style.columns > 1 ? 1 : 0)) * style.row;

/** Names on the left, numbers lined up on the right. */
export function typeset(meals: readonly DayCardMeal[], numbers: DayCardNumbers, area: { x: number; y: number; w: number }, style: ListStyle): Word[] {
  const { size, row, columns, gap, face = 'text', weight = '500' } = style;
  const words: Word[] = [];
  const perColumn = listRows(meals.length, style);
  const width = (area.w - gap * (columns - 1)) / columns;
  const heads = numbers === 'both' && columns > 1;
  const proteinW = textWidth(heads ? 'protein' : '888g protein', size, face);
  for (let c = 0; c < columns; c += 1) {
    const x = area.x + c * (width + gap);
    const end = x + width;
    const kcalEnd = numbers === 'both' ? end - proteinW - size * 0.7 : end;
    let base = area.y + row * 0.74;
    const here = meals.slice(c * perColumn, (c + 1) * perColumn);
    if (heads && here.length > 0) {
      words.push(word({ x: kcalEnd, base, text: 'kcal', size, colour: style.number, right: true, face, weight: '400' }));
      words.push(word({ x: end, base, text: 'protein', size, colour: style.number, right: true, face, weight: '400' }));
      base += row;
    }
    for (const meal of here) {
      const cells: Array<[number, string]> = [];
      if (numbers === 'calories' || numbers === 'both') cells.push([kcalEnd, heads ? count(meal.calories) : `${count(meal.calories)} kcal`]);
      if (numbers === 'protein' || numbers === 'both') cells.push([end, heads || (columns > 1 && numbers === 'protein') ? `${count(meal.proteinG)}g` : `${count(meal.proteinG)}g protein`]);
      let room = width;
      for (const [at, text] of cells) {
        const line = word({ x: at, base, text, size, colour: style.number, right: true, face, weight: '400', meal: meal.id, part: 'number' });
        room = Math.min(room, at - line.w - size * 0.6 - x);
        words.push(line);
      }
      const [text] = shortDish(meal.title, size, room, 1, face);
      words.push(word({ x, base, text, size, colour: style.name, face, weight, meal: meal.id, part: 'name' }));
      base += row;
    }
  }
  return words;
}

/**
 * Rows of cells that fill a space exactly, a hairline apart. The last row starts by `lastBy`, so its
 * words stay above the apps' buttons: the rows over it get shorter and it runs further down.
 */
export function fillRows(area: Box, rows: readonly number[], gap: number, { lastBy = Infinity, weight = () => 1 }: { lastBy?: number; weight?: (n: number) => number } = {}): Box[] {
  const heights = (list: readonly number[], tall: number) => {
    const total = list.reduce((sum, n) => sum + weight(n), 0);
    return list.map((n) => ((tall - gap * (list.length - 1)) * weight(n)) / total);
  };
  let hs = heights(rows, area.h);
  const last = area.y + area.h - hs[hs.length - 1];
  if (rows.length > 1 && last > lastBy) hs = [...heights(rows.slice(0, -1), lastBy - gap - area.y), area.y + area.h - lastBy];
  const boxes: Box[] = [];
  let y = area.y;
  rows.forEach((n, i) => {
    const w = (area.w - gap * (n - 1)) / n;
    for (let c = 0; c < n; c += 1) boxes.push({ x: area.x + c * (w + gap), y, w, h: hs[i] });
    y += hs[i] + gap;
  });
  return boxes;
}

/** Threes, with what's left over in pairs: on top of a short grid, and under a tall one, whose last row is the tallest. */
export function threes(n: number): number[] {
  const pairs = [0, 2, 1][n % 3];
  const rows: number[] = Array((n - pairs * 2) / 3).fill(3);
  const twos: number[] = Array(pairs).fill(2);
  return rows.length + pairs > 3 ? [...rows, ...twos] : [...twos, ...rows];
}

/** A post keeps its words in the inner square of the profile grid, unless a list needs the room. */
export const wordsEnd = (shape: DayCardShape, safe: Box, list: boolean) => (shape === 'post' && list ? 1285 : safe.y + safe.h);

/** The first of these whose one wide spot goes to a meal with a photo. */
export function leadWithPhoto(choices: number[][], meals: readonly DayCardMeal[]): number[] {
  return (
    choices.find((rows) => {
      let at = 0;
      for (const n of rows) {
        if (n === 1) return meals[at].hasPhoto;
        at += n;
      }
      return true;
    }) ?? choices[0]
  );
}

/** The meal a whole picture can rest on: the biggest one with a photo. */
export const leadMeal = (meals: readonly DayCardMeal[]): DayCardMeal | null =>
  meals.reduce<DayCardMeal | null>((best, meal) => (meal.hasPhoto && (!best || meal.calories > best.calories) ? meal : best), null);

