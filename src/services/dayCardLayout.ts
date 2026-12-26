/**
 * Where everything goes on the day card. Pure arithmetic in picture pixels
 * (1080 wide): the app and scripts/day_card_sheet.mjs both draw what this returns.
 */
import { colors } from '../theme/tokens';

export type DayCardShape = 'story' | 'post';
export type DayCardNumbers = 'calories' | 'protein' | 'both' | 'none';
export type DayCardTheme = 'light' | 'dark';

export interface Box { x: number; y: number; w: number; h: number }

export interface DayCardMeal {
  id: string;
  title: string;
  calories: number;
  proteinG: number;
  hasPhoto: boolean;
}

/** `soft` is quieter than `ink`; the rest are the app's calorie and macro colours. */
export type Tone = 'ink' | 'soft' | 'kcal' | 'protein' | 'carbs' | 'fat';

/** One line of words. `x` is the left edge, or the right edge when `right` is set. `w` is its reserved width. */
export interface CardText { x: number; y: number; w: number; text: string; size: number; tone: Tone; right?: boolean }

export interface CardTile extends Box {
  id: string;
  /** Degrees, about the middle of the tile. */
  tilt: number;
  hasPhoto: boolean;
  /** Which warm colour, for a meal without a photo. */
  tint: number;
  drink: boolean;
  /** The paper sticker (photo) or the words' own area (no photo). */
  label: Box;
  lines: CardText[];
  /** The drawing on a meal without a photo. */
  doodle: Box | null;
}

export interface DayCardLayout {
  width: number;
  height: number;
  /** Words and numbers stay inside this. */
  safe: Box;
  note: Box;
  kaki: Box;
  mark: Box;
  header: CardText[];
  dots: Array<{ x: number; y: number; r: number; tone: Tone }>;
  tiles: CardTile[];
  list: (Box & { texts: CardText[] }) | null;
}

/**
 * Story and TikTok lay their own buttons over the top, the bottom and the right.
 * On a post, the inner square of the profile grid keeps every word too.
 */
export const DAY_CARD: Record<DayCardShape, { width: number; height: number; safe: Box }> = {
  story: { width: 1080, height: 1920, safe: { x: 65, y: 250, w: 864, h: 1330 } },
  post: { width: 1080, height: 1350, safe: { x: 65, y: 135, w: 950, h: 1080 } },
};
/** Prints run past the words' area, down to here. Their stickers sit at the top, so nothing readable goes with them. */
const PRINTS_END: Record<DayCardShape, number> = { story: 1862, post: 1308 };
/** A post with a list needs the room, so its last words come within 65 px of the edge. */
const FULL_POST_BOTTOM = 1285;

export const MIN_TEXT = 26;
export const PRINT_BORDER = 10;
export const LABEL_PAD = { x: 14, y: 8 };
export const lineHeight = (size: number) => Math.round(size * 1.2);
const EDGE = 40;
const GAP = 20;
/** How far a tilted corner may wander. Under half the gap, so prints never touch. */
const WANDER = 7;
const MOST_PHOTOS = 12;
const LIST_GAP = 24;

// ---------------------------------------------------------------- words

// Widths of the system font's heaviest weight, in hundredths of its size, from space to "~".
const WIDTHS =
  '21,35,50,66,67,93,73,30,42,42,50,67,26,46,26,32,69,51,63,66,67,65,68,59,68,68,26,26,67,67,67,56,90,72,66,73,72,59,57,75,75,29,59,68,56,88,73,77,64,77,67,66,62,72,71,99,72,70,65,42,32,42,69,59,51,58,62,57,62,58,39,62,61,27,27,57,27,90,61,60,62,62,40,54,39,61,56,83,56,58,53,42,26,42,67'
    .split(',')
    .map(Number);

/** A slightly generous width, so words never outgrow the box drawn for them. iPhones space small text about 2% wider than the font says. */
export function textWidth(text: string, size: number): number {
  let sum = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    sum += WIDTHS[code - 32] ?? (code < 0x250 ? 66 : code >= 0x2010 && code <= 0x2027 ? 50 : 104);
  }
  return Math.ceil((sum / 100) * size * (size > 34 ? 1.03 : 1.045));
}

const JOINERS = /^(with|and|on|in|of|&|\+|for|from|w\/|the|a|an|at|no|or|plus|topped|served|style)$/i;
/** Where a long name can end and still sound whole, best cut last. */
const CLAUSE = /\s+(?=(?:with|and|on|in|from|topped|served|plus|w\/|&|\+)\s)|\s*[,;:|/–—]\s+|\s+-\s+/i;

/** Words that describe rather than name, so they go before the dish does. */
const DESCRIBES = /^(home-?made|fresh(ly)?|classic|signature|traditional|authentic|premium|special|hot|large|small|regular|mini|big|double|triple|crispy|creamy|spicy|tasty|mixed|assorted|plain|simple|grilled|steamed|roast(ed)?|baked|fried|braised|.+[’']s|.+-(fried|boiled|braised|baked|grilled|roasted|steamed|cooked|made|seared|style|scoop))$/i;

/** Words that add little at the end of a name. */
const TAIL = /^(set|meal|combo|platter|serving|portion|takeaway|upsized?)$/i;
/** Dishes here often say what they are first. */
const NAMED_FIRST = /^(nasi|mee|mie|bee|beehoon|kway|char|kopi|teh|ayam|ikan|roti|bak|mao|hor|ban|yong|tau|lor|chai|chwee|ang|sup|soto|gado|rojak|laksa|kueh|kuih|bubur|pad|pho|bun|tom|dim|xiao|pasta|spaghetti|pizza)$/i;

function balance(words: string[], size: number, max: number, lines: number): string[] | null {
  const all = words.join(' ');
  if (textWidth(all, size) <= max) return [all];
  if (lines < 2) return null;
  let best: string[] | null = null;
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const wide = Math.max(textWidth(pair[0], size), textWidth(pair[1], size));
    // A line that ends in "with" reads badly.
    const score = wide + (JOINERS.test(words[i - 1]) ? size * 3 : 0);
    if (wide <= max && score < bestScore) {
      best = pair;
      bestScore = score;
    }
  }
  return best;
}

/** Fits a dish name into one or two lines by dropping whole phrases, then words, and only then letters. */
export function shortDish(title: string, size: number, max: number, lines: number): string[] {
  const clean = title.replace(/\s*[([{][^)\]}]*[)\]}]?/g, ' ').replace(/\s+/g, ' ').trim() || title.trim() || 'Meal';
  const phrases: string[] = [clean];
  let rest = clean;
  for (;;) {
    let cut = -1;
    const finder = new RegExp(CLAUSE.source, 'gi');
    for (let m = finder.exec(rest); m; m = finder.exec(rest)) {
      if (m.index > 0) cut = m.index;
      finder.lastIndex = m.index + Math.max(1, m[0].length);
    }
    if (cut < 0) break;
    rest = rest.slice(0, cut).trim();
    phrases.push(rest);
  }
  for (const phrase of phrases) {
    const fit = balance(phrase.split(' '), size, max, lines);
    if (fit) return fit;
  }
  const words = rest.split(' ');
  // "Hainanese chicken rice" is chicken rice, but "Nasi lemak ayam goreng" is nasi lemak.
  const front = () => {
    words.shift();
    words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);
  };
  const steps = [
    () => words.length > 2 && TAIL.test(words[words.length - 1]) && words.pop(),
    () => words.length > 1 && DESCRIBES.test(words[0]) && (front(), true),
    () => words.length > 1 && (NAMED_FIRST.test(words[0]) ? words.pop() : (front(), true)),
  ];
  for (const step of steps) {
    while (step()) {
      const fit = balance(words, size, max, lines);
      if (fit) return fit;
    }
  }
  let letters = [...words[0]];
  while (letters.length > 1 && textWidth(`${letters.join('')}…`, size) > max) letters = letters.slice(0, -1);
  return [`${letters.join('')}…`];
}

const count = (value: number) => Math.max(0, Math.round(value)).toLocaleString('en-SG');
const kcalText = (meal: DayCardMeal) => `${count(meal.calories)} kcal`;
const proteinText = (meal: DayCardMeal) => `${count(meal.proteinG)}g protein`;
const DRINK = /\b(kopi|teh|coffee|latte|cappuccino|espresso|americano|flat white|mocha|matcha|tea|milo|juice|water|boba|smoothie|shake|beer|wine|coke|cola|soda|soy ?milk|milk|drink|bandung|yakult)\b/i;

// ---------------------------------------------------------------- arrangement

/** How many tiles sit in each row. Chosen so every count fills the space with nothing left over. */
function rowsFor(photos: readonly boolean[], shape: DayCardShape): number[] {
  // The one big spot goes to a meal with a photo, without changing the order.
  const lead = (choices: number[][]) =>
    choices.find((rows) => {
      let at = 0;
      for (const n of rows) {
        if (n === 1) return photos[at];
        at += n;
      }
      return true;
    }) ?? choices[0];
  switch (photos.length) {
    case 0: return [];
    case 1: return [1];
    case 2: return shape === 'story' ? [1, 1] : [2];
    case 3: return lead([[1, 2], [2, 1]]);
    case 4: return [2, 2];
    case 5: return shape === 'story' ? lead([[1, 2, 2], [2, 1, 2], [2, 2, 1]]) : [2, 3];
    case 6: return shape === 'story' ? [2, 2, 2] : [3, 3];
    case 7: return shape === 'story' ? [2, 2, 3] : [2, 3, 2];
    case 8: return [2, 3, 3];
    case 9: return [3, 3, 3];
    case 10: return [2, 3, 3, 2];
    case 11: return [2, 3, 3, 3];
    default: return [3, 3, 3, 3];
  }
}

/** Uneven on purpose, like prints laid out by hand. On a story the right print is wider because its words stop early. */
function splits(n: number, row: number, shape: DayCardShape): number[] {
  if (n === 1) return [1];
  if (n === 2) return row % 2 === 0 ? [0.54, 0.46] : [0.46, 0.54];
  if (shape === 'story') return [0.3, 0.3, 0.4];
  return [[0.36, 0.32, 0.32], [0.32, 0.32, 0.36], [0.32, 0.36, 0.32]][row % 3];
}
const rowWeight = (n: number) => (n === 1 ? 1.35 : n === 2 ? 1.08 : 1);

function arrange(area: Box, photos: readonly boolean[], shape: DayCardShape): Box[] {
  if (shape === 'post' && photos.length === 3) {
    // One tall lead beside two stacked, on whichever side keeps the order.
    const big = Math.round((area.w - GAP) * 0.56);
    const small = area.w - GAP - big;
    const half = (area.h - GAP) / 2;
    const leadLeft = photos[0] || !photos[2];
    const stackX = leadLeft ? area.x + big + GAP : area.x;
    const stack = [0, 1].map((i) => ({ x: stackX, y: area.y + i * (half + GAP), w: small, h: half }));
    const lead = { x: leadLeft ? area.x : area.x + small + GAP, y: area.y, w: big, h: area.h };
    return leadLeft ? [lead, ...stack] : [...stack, lead];
  }
  const rows = rowsFor(photos, shape);
  const weights = rows.reduce((sum, n) => sum + rowWeight(n), 0);
  const tall = area.h - GAP * (rows.length - 1);
  const boxes: Box[] = [];
  let y = area.y;
  rows.forEach((n, row) => {
    const h = (tall * rowWeight(n)) / weights;
    const wide = area.w - GAP * (n - 1);
    let x = area.x;
    for (const part of splits(n, row, shape)) {
      boxes.push({ x, y, w: wide * part, h });
      x += wide * part + GAP;
    }
    y += h + GAP;
  });
  return boxes;
}

const tiltFor = (box: Box, i: number) => {
  const most = (Math.asin(WANDER / (Math.max(box.w, box.h) / 2)) * 180) / Math.PI;
  return (i % 2 === 0 ? -1 : 1) * Math.min(1.5, most) * [1, 0.7, 0.9][i % 3];
};

/** The upright box around a tilted one. */
export function tilted(box: Box, tile: Box & { tilt: number }): Box {
  const a = (tile.tilt * Math.PI) / 180;
  const cx = tile.x + tile.w / 2;
  const cy = tile.y + tile.h / 2;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const px of [box.x, box.x + box.w]) {
    for (const py of [box.y, box.y + box.h]) {
      xs.push(cx + (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a));
      ys.push(cy + (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a));
    }
  }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// ---------------------------------------------------------------- pieces

type Bit = { text: string; tone: Tone };

/** The number under a name: one line when it fits, else one each. */
function numberLines(meal: DayCardMeal, numbers: DayCardNumbers, size: number, max: number): Bit[][] {
  const kcal: Bit = { text: kcalText(meal), tone: 'kcal' };
  const protein: Bit = { text: proteinText(meal), tone: 'protein' };
  if (numbers === 'none') return [];
  if (numbers === 'calories') return [[kcal]];
  if (numbers === 'protein') return [[protein]];
  const together = textWidth(kcal.text, size) + size * 0.6 + textWidth(protein.text, size) <= max;
  return together ? [[kcal, protein]] : [[kcal], [protein]];
}

function placeLines(x: number, top: number, name: string[], nameSize: number, numbers: Bit[][], numberSize: number) {
  const lines: CardText[] = [];
  let y = top;
  let wide = 0;
  for (const text of name) {
    const w = textWidth(text, nameSize);
    lines.push({ x, y, w, text, size: nameSize, tone: 'ink' });
    wide = Math.max(wide, w);
    y += lineHeight(nameSize);
  }
  for (const row of numbers) {
    let at = x;
    for (const bit of row) {
      const w = textWidth(bit.text, numberSize);
      lines.push({ x: at, y, w, text: bit.text, size: numberSize, tone: bit.tone });
      at += w + numberSize * 0.6;
    }
    wide = Math.max(wide, at - numberSize * 0.6 - x);
    y += lineHeight(numberSize);
  }
  return { lines, w: wide, h: y - top };
}

function makeTile(meal: DayCardMeal, box: Box, i: number, numbers: DayCardNumbers, limit: { right: number; bottom: number }): CardTile {
  const inset = PRINT_BORDER + 12;
  const left = Math.max(box.x + inset, DAY_CARD.story.safe.x + WANDER);
  const right = Math.min(box.x + box.w - inset, limit.right - WANDER - 1);
  const room = right - left - LABEL_PAD.x * 2;
  const tile = { ...box, id: meal.id, tilt: tiltFor(box, i), hasPhoto: meal.hasPhoto, tint: i, drink: DRINK.test(meal.title) };

  if (meal.hasPhoto) {
    const most = box.w >= 900 ? 42 : box.w >= 520 ? 36 : box.w >= 420 ? 32 : box.w >= 340 ? 28 : MIN_TEXT;
    const build = (size: number, nameLines: number) => {
      const numberSize = Math.max(MIN_TEXT, size - 4);
      return placeLines(left + LABEL_PAD.x, 0, shortDish(meal.title, size, room, nameLines), size, numberLines(meal, numbers, numberSize, room), numberSize);
    };
    const inner = box.h - PRINT_BORDER * 2;
    const space = limit.bottom - WANDER - 1 - (box.y + inset);
    const covers = (placed: { h: number }) => {
      const h = placed.h + LABEL_PAD.y * 2;
      return h > space ? 1 : h / inner;
    };
    let placed = build(most, 2);
    // Smaller words before fewer words, and a second line only where the food still shows.
    if (covers(placed) > 0.44) placed = build(MIN_TEXT, 2);
    if (covers(placed) > 0.52) placed = build(MIN_TEXT, 1);
    const h = placed.h + LABEL_PAD.y * 2;
    const label = { x: left, y: box.y + inset, w: placed.w + LABEL_PAD.x * 2, h };
    return { ...tile, label, lines: placed.lines.map((line) => ({ ...line, y: line.y + label.y + LABEL_PAD.y })), doodle: null };
  }

  // No photo: the name is the picture. Big and clear beats small and complete.
  const inner = box.h - inset * 2;
  const build = (size: number, nameLines: number) => {
    const numberSize = Math.max(MIN_TEXT, Math.round(size * 0.72));
    return placeLines(left + LABEL_PAD.x, 0, shortDish(meal.title, size, room, nameLines), size, numberLines(meal, numbers, numberSize, room), numberSize);
  };
  const kept = (placed: { lines: CardText[] }) => placed.lines.filter((line) => line.tone === 'ink').map((line) => line.text).join(' ');
  const whole = shortDish(meal.title, 1, Infinity, 1)[0];
  const dish = whole.split(CLAUSE)[0];
  const fits = [104, 84, 68, 60, 52, 46, 40, 36, 32, 28, MIN_TEXT].map((size) => ({ size, placed: build(size, 2) })).filter(({ size, placed }) => placed.w <= room && placed.h <= inner * (size > 68 ? 0.3 : 0.66) && box.y + inset + placed.h + WANDER + 5 <= limit.bottom);
  const placed =
    fits.find(({ size, placed: p }) => size >= 40 && kept(p) === whole)?.placed ??
    fits.find(({ size, placed: p }) => size >= 32 && kept(p).startsWith(dish))?.placed ??
    fits.find(({ size, placed: p }) => size <= 46 && !kept(p).endsWith('…'))?.placed ??
    fits.at(-1)?.placed ??
    build(MIN_TEXT, 1);
  const label = { x: left, y: box.y + inset, w: placed.w + LABEL_PAD.x * 2, h: placed.h + 4 };
  const free = box.y + box.h - inset - (label.y + label.h);
  const size = Math.min(free - 8, (right - left) * 0.62, 560);
  const doodle = size >= 56 ? { x: box.x + box.w - inset - size, y: box.y + box.h - inset - size, w: size, h: size } : null;
  return { ...tile, label, lines: placed.lines.map((line) => ({ ...line, y: line.y + label.y + 4 })), doodle };
}

const LIST = { row: 38, head: 36, top: 16, bottom: 22 };
const listColumns = (n: number, shape: DayCardShape, numbers: DayCardNumbers) => (shape === 'post' && n > 6 && numbers !== 'both' ? 3 : 2);
const listHeight = (n: number, shape: DayCardShape, numbers: DayCardNumbers) =>
  LIST.top + LIST.head + Math.ceil(n / listColumns(n, shape, numbers)) * LIST.row + LIST.bottom;

function makeList(meals: DayCardMeal[], y: number, shape: DayCardShape, numbers: DayCardNumbers): Box & { texts: CardText[] } {
  const { safe } = DAY_CARD[shape];
  const box = { x: EDGE, y, w: safe.x + safe.w + (safe.x - EDGE) - EDGE, h: listHeight(meals.length, shape, numbers) };
  const cols = listColumns(meals.length, shape, numbers);
  const perCol = Math.ceil(meals.length / cols);
  const gap = 44;
  const colW = (safe.w - 16 - gap * (cols - 1)) / cols;
  const texts: CardText[] = [];
  const right = (x: number, top: number, text: string, tone: Tone) => texts.push({ x, y: top, w: textWidth(text, MIN_TEXT), text, size: MIN_TEXT, tone, right: true });
  const proteinW = textWidth('protein', MIN_TEXT);
  const top = y + LIST.top;
  texts.push({ x: safe.x + 8, y: top, w: textWidth('And also', MIN_TEXT), text: 'And also', size: MIN_TEXT, tone: 'soft' });
  for (let c = 0; c < cols; c += 1) {
    const x = safe.x + 8 + c * (colW + gap);
    const end = x + colW;
    const kcalEnd = numbers === 'both' ? end - proteinW - 20 : end;
    const here = meals.slice(c * perCol, (c + 1) * perCol);
    if (here.length > 0 && (numbers === 'calories' || numbers === 'both')) right(kcalEnd, top, 'kcal', 'soft');
    if (here.length > 0 && (numbers === 'protein' || numbers === 'both')) right(end, top, 'protein', 'soft');
    here.forEach((meal, r) => {
      const rowY = top + LIST.head + r * LIST.row;
      let room = colW;
      if (numbers === 'calories' || numbers === 'both') {
        right(kcalEnd, rowY, count(meal.calories), 'kcal');
        room = kcalEnd - x - textWidth(count(meal.calories), MIN_TEXT) - 14;
      }
      if (numbers === 'protein' || numbers === 'both') right(end, rowY, `${count(meal.proteinG)}g`, 'protein');
      if (numbers === 'protein') room = colW - textWidth(`${count(meal.proteinG)}g`, MIN_TEXT) - 14;
      const [text] = shortDish(meal.title, MIN_TEXT, room, 1);
      texts.push({ x, y: rowY, w: textWidth(text, MIN_TEXT), text, size: MIN_TEXT, tone: 'ink' });
    });
  }
  return { ...box, texts };
}

/** Main meals keep their photos. What moves to the list is meals without one, then the smallest. */
function chooseForList(meals: readonly DayCardMeal[], howMany: number): Set<string> {
  const order = meals
    .map((meal, i) => ({ meal, i }))
    .sort((a, b) => Number(a.meal.hasPhoto) - Number(b.meal.hasPhoto) || a.meal.calories - b.meal.calories || b.i - a.i);
  return new Set(order.slice(0, howMany).map(({ meal }) => meal.id));
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The words at the top, for a day written YYYY-MM-DD. */
export function dayCardHeading(dateKey: string, todayDateKey: string): { title: string; date: string } {
  const [year, month, day] = dateKey.split('-').map(Number);
  const weekday = DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? '';
  return {
    title: dateKey === todayDateKey ? 'What I ate today' : `What I ate on ${weekday}`,
    date: `${weekday.slice(0, 3)} ${day} ${MONTHS[month - 1] ?? ''}`,
  };
}

export interface DayCardInput {
  shape: DayCardShape;
  /** In the order eaten. */
  meals: readonly DayCardMeal[];
  numbers: DayCardNumbers;
  /** e.g. "What I ate today" */
  title: string;
  /** e.g. "Sat 26 Dec" */
  date: string;
  /** Left out when the person doesn't want to show it. */
  total: { calories: number; proteinG: number; carbsG: number; fatG: number; goal: number | null } | null;
}

export function layoutDayCard({ shape, meals, numbers, title, date, total }: DayCardInput): DayCardLayout {
  const { width, height, safe } = DAY_CARD[shape];
  const left = safe.x + 8;
  const right = safe.x + safe.w - 1;
  const header: CardText[] = [];
  const dots: DayCardLayout['dots'] = [];
  const say = (x: number, y: number, text: string, size: number, tone: Tone) => {
    const w = textWidth(text, size);
    header.push({ x, y, w, text, size, tone });
    return x + w;
  };

  // The note: title, date and name, then the day's total.
  const noteTop = safe.y - 24;
  const kakiSize = shape === 'story' ? 256 : 226;
  const kakiX = width - EDGE - kakiSize - 6;
  const titleSize = [64, 60, 56, 52, 48, 44].find((size) => textWidth(title, size) <= kakiX - left - 10) ?? 40;
  let y = safe.y;
  say(left, y, title, titleSize, 'ink');
  y += lineHeight(64) + 2;
  const dateEnd = say(left, y, date, 30, 'soft');
  const mark = { x: dateEnd + 22, y: y + 1, w: 34, h: 34 };
  say(mark.x + mark.w + 10, y, 'Otterly Fit', 30, 'soft');
  y += lineHeight(30);
  const kaki = { x: kakiX, y: y + 12 - kakiSize, w: kakiSize, h: kakiSize };
  if (total) {
    y += 16;
    const small = MIN_TEXT;
    const macros = [
      [`${count(total.proteinG)}g protein`, 'protein'],
      [`${count(total.carbsG)}g carbs`, 'carbs'],
      [`${count(total.fatG)}g fat`, 'fat'],
    ] as const;
    const macrosW = macros.reduce((sum, [text]) => sum + textWidth(text, small) + 18, 0) + 2 * 20;
    const goal = total.goal && total.goal > 0 ? ` / ${count(total.goal)} kcal` : ' kcal';
    const kcal = count(total.calories);
    const fits = textWidth(kcal, 40) + textWidth(goal, small) + 28 + macrosW <= right - left;
    const kcalEnd = say(left, y, kcal, 40, 'kcal');
    let at = say(kcalEnd, y + 12, fits ? goal : ' kcal', small, 'soft') + 28;
    for (const [text, tone] of macros) {
      dots.push({ x: at + 5, y: y + 28, r: 5, tone });
      at = say(at + 18, y + 12, text, small, 'soft') + 20;
    }
    y += lineHeight(40);
  }
  const note = { x: EDGE, y: noteTop, w: width - EDGE * 2, h: y + 20 - noteTop };

  // The photos, and a list for what doesn't fit well.
  const top = note.y + note.h + GAP;
  /** Where the last row has to start for its stickers to stay among the readable things. */
  const lastRowBy = (across: number) => {
    const lines = numbers === 'none' ? 0 : numbers === 'both' && across > 2 ? 2 : 1;
    const label = 2 * lineHeight(across > 2 ? MIN_TEXT : 36) + lines * lineHeight(across > 2 ? MIN_TEXT : 32) + LABEL_PAD.y * 2;
    return safe.y + safe.h - label - PRINT_BORDER - 12 - WANDER - 2;
  };
  const least = (numbers === 'both' ? 226 : 190) - (shape === 'post' ? 8 : 0);
  const pick = (photos: number) => {
    const listed = meals.length - photos;
    const drop = chooseForList(meals, listed);
    const kept = meals.filter((meal) => !drop.has(meal.id));
    const has = kept.map((meal) => meal.hasPhoto);
    const listH = listed > 0 ? listHeight(listed, shape, numbers) + LIST_GAP : 0;
    const area = { x: EDGE, y: top, w: width - EDGE * 2, h: PRINTS_END[shape] - top - listH };
    if (listed > 0 && shape === 'post') {
      const end = FULL_POST_BOTTOM + LIST.bottom - 14;
      return { drop, kept, listY: end - listH + LIST_GAP, boxes: arrange({ ...area, h: end - listH - top }, has, shape) };
    }
    // Apps cover the lowest part, so a list is tucked in above the last row of prints.
    let boxes = arrange(area, has, shape);
    const last = boxes[boxes.length - 1]?.y ?? 0;
    const late = last + listH - lastRowBy(boxes.filter((box) => box.y === last).length);
    if (late > 0 && last > top) {
      // Shorten the rows above so the last one starts in time, and let it run lower.
      const squeeze = (last - top - late) / (last - top);
      const lastTop = last - late;
      const rowH = (box: Box) => (box.h + GAP) * squeeze - GAP;
      const lastH = Math.min(PRINTS_END[shape] - lastTop - listH, 1.4 * rowH(boxes[0]));
      boxes = boxes.map((box) => (box.y === last ? { ...box, y: lastTop, h: lastH } : { ...box, y: top + (box.y - top) * squeeze, h: rowH(box) }));
    }
    const lastTop = boxes[boxes.length - 1]?.y ?? 0;
    return { drop, kept, listY: lastTop, boxes: listH > 0 ? boxes.map((box) => (box.y === lastTop ? { ...box, y: box.y + listH } : box)) : boxes };
  };
  let chosen = pick(Math.min(meals.length, MOST_PHOTOS));
  for (let photos = Math.min(meals.length, MOST_PHOTOS); photos >= 4; photos -= 1) {
    // One lonely line under the photos looks like a mistake.
    if (meals.length - photos === 1) continue;
    chosen = pick(photos);
    if (Math.min(...chosen.boxes.map((box) => box.h)) >= least) break;
  }
  const { drop, kept, listY, boxes } = chosen;
  const limit = { right: safe.x + safe.w, bottom: drop.size > 0 && shape === 'post' ? FULL_POST_BOTTOM : safe.y + safe.h };
  return {
    width,
    height,
    safe,
    note,
    kaki,
    mark,
    header,
    dots,
    tiles: kept.map((meal, i) => makeTile(meal, boxes[i], i, numbers, limit)),
    list: drop.size > 0 ? makeList(meals.filter((meal) => drop.has(meal.id)), listY, shape, numbers) : null,
  };
}

// ---------------------------------------------------------------- looks

export interface DayCardLook {
  cloth: string;
  /** Laid in stripes both ways, so it doubles where they cross. */
  check: string;
  paper: string;
  /** The border of a photo. */
  print: string;
  /** The hard little shadow under paper. A real one doesn't survive the export on Android. */
  shade: string;
  sticker: string;
  tones: Record<Tone, string>;
  tints: string[];
  tintInk: string;
}

export const DAY_CARD_LOOKS: Record<DayCardTheme, DayCardLook> = {
  light: {
    cloth: '#FFF4E6',
    check: 'rgba(224, 82, 36, 0.1)',
    paper: '#FFFFFF',
    print: '#FFFFFF',
    shade: 'rgba(92, 40, 16, 0.16)',
    sticker: '#FFFFFF',
    tones: { ink: colors.ink, soft: colors.inkSecondary, kcal: colors.primaryDark, protein: colors.protein, carbs: colors.carbs, fat: colors.fat },
    tints: ['#F9C89B', '#F4B49C', '#F1D58A', '#CBD9A9'],
    tintInk: '#3A1F10',
  },
  dark: {
    cloth: '#1B120D',
    check: 'rgba(224, 82, 36, 0.11)',
    paper: '#35261C',
    print: '#F7EBDD',
    shade: 'rgba(0, 0, 0, 0.35)',
    sticker: '#2C1F17',
    tones: { ink: '#FFF6EA', soft: '#D9C7B5', kcal: '#FFB38F', protein: '#8FE0A6', carbs: '#F5B95F', fat: '#9DBBFF' },
    tints: ['#8A4B22', '#8C3A22', '#7A5A17', '#4E5F2B'],
    tintInk: '#FFF6EA',
  },
};

/** Width of one square of the tablecloth. */
export const CHECK = 60;

/** Drawn on a 36-unit square, in the tint's ink. */
export const DOODLES = {
  steam: 'M12.5 13C12.5 11.2 14 10.4 14 8.4M18 13C18 11.2 19.5 10.4 19.5 8.4M23.5 13C23.5 11.2 25 10.4 25 8.4',
  bowl: 'M5 17H31C30.6 24.2 25.8 29.4 18 29.4C10.2 29.4 5.4 24.2 5 17Z',
  cup: 'M8 16H25V22.4C25 26.6 22 29.4 16.5 29.4C11 29.4 8 26.6 8 22.4Z',
  handle: 'M25 18.2H27.2C29.4 18.2 30.6 19.6 30.6 21.4C30.6 23.4 28.8 24.8 25 24.8',
} as const;
