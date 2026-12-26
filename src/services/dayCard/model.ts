/** What every day card is made from: the day, its words and its measurements. Pixels, 1080 wide. */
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
  /** "12:40", when the day's times mean something. */
  time?: string;
}


/**
 * Story and TikTok lay their own buttons over the top, the bottom and the right.
 * On a post, the inner square of the profile grid keeps every word too.
 */
export const DAY_CARD: Record<DayCardShape, { width: number; height: number; safe: Box }> = {
  story: { width: 1080, height: 1920, safe: { x: 65, y: 250, w: 864, h: 1330 } },
  post: { width: 1080, height: 1350, safe: { x: 65, y: 135, w: 950, h: 1080 } },
};

export const MIN_TEXT = 26;
export const lineHeight = (size: number) => Math.round(size * 1.2);

// ---------------------------------------------------------------- words

/**
 * `text` is the system font up to semibold, `bold` anything heavier, `mono` the phone's typewriter
 * font, `poster` its condensed black one.
 */
export type Face = 'text' | 'bold' | 'mono' | 'poster';

// Hundredths of the size, from space to "~", at whichever of the iPhone's and Android's fonts is wider.
const WIDTHS: Record<Exclude<Face, 'mono'>, number[]> = {
  bold: widths(
    '21,35,50,66,67,93,73,30,42,42,50,67,26,46,26,32,69,51,63,66,67,65,68,59,68,68,26,26,67,67,67,56,90,72,66,73,72,59,57,75,75,29,59,68,56,88,73,77,64,77,67,66,62,72,71,99,72,70,65,42,32,42,69,59,51,58,62,57,62,58,39,62,61,27,27,57,27,90,61,60,62,62,40,54,39,61,56,83,56,58,53,42,26,42,67',
  ),
  text: widths(
    '25,32,46,64,65,89,71,29,38,38,46,65,25,45,29,31,65,58,61,63,65,63,66,58,65,66,28,26,65,65,65,53,90,69,65,72,71,58,56,74,74,29,56,65,55,88,73,76,65,76,64,64,63,72,68,97,69,66,64,38,42,38,66,56,51,55,60,55,60,56,36,60,59,26,26,54,26,87,58,58,60,60,37,52,36,58,54,78,53,54,51,38,26,38,66',
  ),
  poster: widths(
    '26,32,49,52,52,78,62,26,33,33,47,60,27,43,31,34,52,52,52,52,52,52,52,52,52,52,30,28,60,60,60,50,80,61,58,58,58,50,49,60,61,29,50,56,48,76,61,61,58,61,58,56,57,58,59,78,57,57,54,32,39,32,60,50,34,50,52,49,52,49,34,52,52,27,26,50,27,78,52,50,52,52,36,47,32,52,47,74,49,47,46,34,26,34,60',
  ),
};
function widths(list: string): number[] {
  return list.split(',').map(Number);
}

/** A slightly generous width, so words never outgrow the box drawn for them. iPhones space small text about 2% wider than the font says. */
export function textWidth(text: string, size: number, face: Face = 'bold'): number {
  let sum = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    sum += (face === 'mono' ? (code < 0x2e80 ? 61 : 104) : WIDTHS[face][code - 32]) ?? (code < 0x250 ? 66 : code >= 0x2010 && code <= 0x2027 ? 50 : 104);
  }
  return Math.ceil((sum / 100) * size * (face === 'mono' ? 1.01 : size > 34 ? 1.03 : 1.045));
}

const JOINERS = /^(with|and|on|in|of|&|\+|for|from|w\/|the|a|an|at|no|or|plus|topped|served|style)$/i;
/** Where a long name can end and still sound whole, best cut last. */
export const CLAUSE = /\s+(?=(?:with|and|on|in|from|topped|served|plus|w\/|&|\+)\s)|\s*[,;:|/–—]\s+|\s+-\s+/i;

/** Words that describe rather than name, so they go before the dish does. */
const DESCRIBES = /^(home-?made|fresh(ly)?|classic|signature|traditional|authentic|premium|special|hot|large|small|regular|mini|big|double|triple|crispy|creamy|spicy|tasty|mixed|assorted|plain|simple|grilled|steamed|roast(ed)?|baked|fried|braised|.+[’']s|.+-(fried|boiled|braised|baked|grilled|roasted|steamed|cooked|made|seared|style|scoop))$/i;

/** Words that add little at the end of a name. */
const TAIL = /^(set|meal|combo|platter|serving|portion|takeaway|upsized?)$/i;
/** Dishes here often say what they are first. */
const NAMED_FIRST = /^(nasi|mee|mie|bee|beehoon|kway|char|kopi|teh|ayam|ikan|roti|bak|mao|hor|ban|yong|tau|lor|chai|chwee|ang|sup|soto|gado|rojak|laksa|kueh|kuih|bubur|pad|pho|bun|tom|dim|xiao|pasta|spaghetti|pizza)$/i;

function balance(words: string[], size: number, max: number, lines: number, face: Face): string[] | null {
  const all = words.join(' ');
  if (textWidth(all, size, face) <= max) return [all];
  if (lines < 2) return null;
  let best: string[] | null = null;
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const wide = Math.max(textWidth(pair[0], size, face), textWidth(pair[1], size, face));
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
export function shortDish(title: string, size: number, max: number, lines: number, face: Face = 'bold'): string[] {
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
    const fit = balance(phrase.split(' '), size, max, lines, face);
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
      const fit = balance(words, size, max, lines, face);
      if (fit) return fit;
    }
  }
  let letters = [...words[0]];
  while (letters.length > 1 && textWidth(`${letters.join('')}…`, size, face) > max) letters = letters.slice(0, -1);
  return [`${letters.join('')}…`];
}

export const count = (value: number) => Math.max(0, Math.round(value)).toLocaleString('en-SG');
export const kcalText = (meal: DayCardMeal) => `${count(meal.calories)} kcal`;
export const proteinText = (meal: DayCardMeal) => `${count(meal.proteinG)}g protein`;
// ---------------------------------------------------------------- the day

/** Main meals keep their photos. What moves to the list is meals without one, then the smallest. */
export function chooseForList(meals: readonly DayCardMeal[], howMany: number): Set<string> {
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

/**
 * "12:40" for each meal, or nothing for all of them when the times only say when the day was
 * caught up on: most people log several meals together in the evening.
 */
export function mealTimes(loggedAt: readonly string[]): Array<string | undefined> {
  const at = loggedAt.map((iso) => Date.parse(iso));
  const together = at.filter((ms, i) => i > 0 && Math.abs(ms - at[i - 1]) < 15 * 60_000).length;
  if (at.some(Number.isNaN) || together * 2 >= at.length) return at.map(() => undefined);
  return at.map((ms) => new Date(ms + 8 * 3_600_000).toISOString().slice(11, 16));
}

export interface DayCardTotal {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  goal: number | null;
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
  total: DayCardTotal | null;
}
