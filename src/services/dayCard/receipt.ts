/** Receipt: the day as a till receipt, coming out of the top of the picture over the day's biggest meal. */
import { DAY_CARD, count, shortDish, textWidth, type DayCardInput } from './model';
import { leadMeal, word, type Scene, type Word } from './scene';

const PAPER = '#F4F1EA';
const INK = '#1A1917';
const FAINT = '#5F5B54';
const FLAT = '#B8431D';

export function layoutReceipt({ shape, meals, numbers, total, date }: DayCardInput): Scene {
  const { width, height, safe } = DAY_CARD[shape];
  const lead = leadMeal(meals);
  const scene: Scene = { width, height, safe, ground: FLAT, fills: [], photos: [], shades: [], shapes: [], words: [] };
  if (lead) scene.photos.push({ x: 0, y: 0, w: width, h: height, id: lead.id });

  const paper = { left: 118, right: 962 };
  const left = paper.left + 50;
  const right = Math.min(paper.right - 50, safe.x + safe.w);
  const room = right - left;
  const n = meals.length;
  const say = (line: Omit<Parameters<typeof word>[0], 'face' | 'weight' | 'colour'> & { colour?: string; weight?: Word['weight'] }) => scene.words.push(word({ colour: INK, weight: '400', ...line, face: 'mono' }));
  const rules: string[] = [];
  const dashes = (y: number) => {
    let d = '';
    const every = (room - 10) / Math.round((room - 10) / 18);
    for (let x = left; x < right; x += every) d += `M${x.toFixed(1)} ${y}h10v3h-10Z`;
    rules.push(d);
  };

  // Bigger type for a short day, so the paper is never lost on the picture.
  const story = shape === 'story';
  const [size, row] = n <= 4 ? [36, 62] : n <= 8 ? [32, 52] : n <= 13 ? [28, story ? 44 : 40] : n <= 20 ? [26, story ? 40 : 34] : n <= 25 ? [26, story ? 36 : 32] : [26, story ? 35 : 30.5];
  const gap = n <= 13 ? 36 : n <= 25 ? 26 : 22;
  let base = safe.y + (story ? 30 : 22);
  say({ x: left, base, text: 'OTTERLY FIT', size: 28 });
  say({ x: right, base, text: [date.toUpperCase(), meals[n - 1]?.time].filter(Boolean).join(' '), size: 28, right: true });
  base += gap;
  dashes(base);
  base += 8;

  const onlyProtein = numbers === 'protein';
  const protein = numbers === 'protein' || numbers === 'both';
  const kcal = numbers === 'calories' || numbers === 'both';
  const proteinW = textWidth('888g', size, 'mono') + size * 0.6;
  if (numbers === 'both' || (!total && numbers !== 'none')) {
    base += row * 0.9;
    if (kcal) say({ x: numbers === 'both' ? right - proteinW : right, base, text: 'KCAL', size: 26, right: true, colour: FAINT });
    if (protein) say({ x: right, base, text: onlyProtein ? 'PROTEIN' : 'PROT', size: 26, right: true, colour: FAINT });
  }
  for (const meal of meals) {
    base += row;
    let free = room;
    if (kcal) {
      say({ x: numbers === 'both' ? right - proteinW : right, base, text: count(meal.calories), size, right: true, meal: meal.id, part: 'number' });
      free = (numbers === 'both' ? room - proteinW : room) - textWidth(count(meal.calories), size, 'mono') - size;
    }
    if (protein) {
      say({ x: right, base, text: `${count(meal.proteinG)}g`, size, right: true, meal: meal.id, part: 'number' });
      if (!kcal) free = room - proteinW - size * 0.4;
    }
    say({ x: left, base, text: shortDish(meal.title, size, free, 1, 'mono')[0].toUpperCase(), size, meal: meal.id, part: 'name' });
  }
  base += gap;
  dashes(base);

  if (total) {
    const big = n <= 8 ? 72 : 56;
    base += big * 0.72 + gap;
    say({ x: left, base, text: 'TOTAL', size: big, weight: '700', tail: { text: onlyProtein ? ' PROTEIN' : ' KCAL', size: 26, weight: '400', colour: FAINT } });
    say({ x: right, base, text: onlyProtein ? `${count(total.proteinG)}g` : count(total.calories), size: big, weight: '700', right: true });
    base += 12;
    const small = n <= 8 ? 28 : 26;
    const line = (name: string, value: string) => {
      base += small * 1.42;
      say({ x: left, base, text: name, size: small });
      say({ x: right, base, text: value, size: small, right: true });
    };
    if (n <= 13) {
      if (total.goal && !onlyProtein) line('GOAL', count(total.goal));
      if (onlyProtein) line('KCAL', count(total.calories));
      else line('PROTEIN', `${count(total.proteinG)}g`);
      line('CARBS', `${count(total.carbsG)}g`);
      line('FAT', `${count(total.fatG)}g`);
    } else {
      base += small * 1.5;
      say({ x: left, base, text: `${onlyProtein ? `${count(total.calories)} KCAL` : `P ${count(total.proteinG)}g`}  C ${count(total.carbsG)}g  F ${count(total.fatG)}g`, size: small });
    }
    base += gap;
    dashes(base);
  }

  // A barcode made of the day: each letter of each dish is a bar.
  const bars = n <= 8 ? 96 : n <= 13 ? 70 : 0;
  if (bars > 0) {
    base += gap;
    let x = left;
    let d = '';
    const letters = [...meals.map((meal) => meal.title).join('')].map((ch) => ch.codePointAt(0)!);
    for (let i = 0; x < right; i += 1) {
      const code = letters[i % letters.length] + i;
      const bar = [3, 3, 6, 9][code % 4];
      if (x + bar > right) break;
      d += `M${x} ${base}h${bar}v${bars}h-${bar}Z`;
      x += bar + [3, 6, 3, 9][(code >> 2) % 4];
    }
    rules.push(d);
    base += bars;
  }

  // Torn along the bottom.
  const end = base + 44;
  const teeth = 28;
  const step = (paper.right - paper.left) / teeth;
  let d = `M${paper.left} 0H${paper.right}V${end}`;
  for (let i = teeth; i > 0; i -= 1) d += `L${(paper.left + (i - 0.5) * step).toFixed(1)} ${end + 15}L${(paper.left + (i - 1) * step).toFixed(1)} ${end}`;
  scene.shapes.push({ d: `${d}Z`, colour: PAPER }, { d: rules.join(''), colour: INK });
  return scene;
}
