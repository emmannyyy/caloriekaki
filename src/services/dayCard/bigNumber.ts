/** Big number: the day's biggest meal fills the picture, one huge number on it, and every meal in a short list. */
import { DAY_CARD, count, shortDish, textWidth, type DayCardInput } from './model';
import { CAP, SHADE_REACH, leadMeal, listHeight, macroLine, typeset, word, type ListStyle, type Scene } from './scene';

const WHITE = '#FFFFFF';
const SOFT = 'rgba(255,255,255,0.88)';
const HAIRLINE = 4;
/** Behind the words when no meal has a photo. */
export const FLAT = '#B8431D';

export function layoutBigNumber({ shape, meals, numbers, total, date }: DayCardInput): Scene {
  const { width, height, safe } = DAY_CARD[shape];
  const lead = leadMeal(meals);
  const scene: Scene = { width, height, safe, ground: FLAT, fills: [], photos: [], shades: [], shapes: [], words: [] };
  const right = safe.x + safe.w;

  // The other photos, side by side along the bottom where the apps put their buttons.
  const rest = meals.filter((meal) => meal.hasPhoto && meal !== lead);
  const stripTop = shape === 'story' ? 1612 : 1212;
  const photoEnd = rest.length > 0 ? stripTop - HAIRLINE : height;
  if (lead) scene.photos.push({ x: 0, y: 0, w: width, h: photoEnd, id: lead.id });
  if (rest.length > 0) scene.fills.push({ x: 0, y: photoEnd, w: width, h: height - photoEnd, colour: '#000000' });
  const slice = (width - HAIRLINE * (rest.length - 1)) / rest.length;
  rest.forEach((meal, i) => scene.photos.push({ x: i * (slice + HAIRLINE), y: stripTop, w: slice, h: height - stripTop, id: meal.id }));

  // The number, as wide as the words' area.
  let base = safe.y + 26;
  scene.words.push(word({ x: safe.x, base, text: date, size: 30, colour: WHITE }));
  scene.words.push(word({ x: right, base, text: 'Otterly Fit', size: 30, colour: WHITE, right: true }));
  const protein = numbers === 'protein';
  const hero = total ? (protein ? count(total.proteinG) : count(total.calories)) : numbers === 'none' || !lead ? date.split(' ')[1] ?? date : protein ? count(lead.proteinG) : count(lead.calories);
  const grams = protein && hero !== date.split(' ')[1];
  const size = Math.min(shape === 'story' ? 520 : 400, Math.floor((safe.w / textWidth(hero, 1000, 'poster')) * 1000 * (grams ? 0.85 : 1)));
  base += 34 + CAP * size;
  scene.words.push(word({ x: safe.x - Math.round(size * 0.02), base, text: hero, size, face: 'poster', weight: '900', colour: WHITE, tail: grams ? { text: 'g', size: Math.round(size * 0.42), weight: '900', colour: WHITE } : undefined }));
  // The unit and the macros sit either side of the comma's tail, or under it when they'd meet.
  const unit = protein ? 'protein' : 'kcal';
  const under = total ? (protein ? `${count(total.calories)} kcal   ${count(total.carbsG)}g carbs   ${count(total.fatG)}g fat` : macroLine(total)) : lead && numbers !== 'none' && meals.length > 1 ? shortDish(lead.title, 30, 560, 1, 'text')[0] : '';
  const comma = hero.indexOf(',');
  const k = size / 1000;
  const tail = comma < 0 ? null : [textWidth(hero.slice(0, comma), 1000, 'poster') * k, textWidth(hero.slice(0, comma + 1), 1000, 'poster') * k];
  const clear = !tail || (textWidth(unit, 30, 'text') + 12 < tail[0] && safe.w - textWidth(under, 30, 'text') - 12 > tail[1]);
  base += grams ? Math.round(size * 0.09) + 52 : clear ? 54 : Math.round(size * 0.17) + 44;
  if (total || (lead && numbers !== 'none')) {
    scene.words.push(word({ x: safe.x + 4, base, text: unit, size: 30, colour: WHITE }));
    scene.words.push(word({ x: right, base, text: under, size: 30, colour: WHITE, right: true }));
  }
  const topWords = base + 10;

  // Every meal, in the order eaten.
  const n = meals.length;
  // One meal's number is already the huge one, unless its protein isn't on the picture yet.
  const listed = n === 1 && (total || (lead && numbers !== 'both')) ? 'none' : numbers;
  const style: ListStyle =
    n === 1 && listed === 'none' ? { size: 50, row: 70, columns: 1, gap: 0, name: WHITE, number: WHITE, weight: '600' }
    : n <= 5 ? { size: 38, row: 58, columns: 1, gap: 0, name: WHITE, number: WHITE, weight: '600' }
    : n <= (shape === 'story' ? 10 : 8) ? { size: 31, row: 46, columns: 1, gap: 0, name: WHITE, number: WHITE, weight: '600' }
    : { size: 26, row: shape === 'post' ? 35 : 38, columns: 2, gap: 44, name: WHITE, number: SOFT, weight: '600' };
  const listEnd = Math.min(safe.y + safe.h, photoEnd - 22);
  const listTop = listEnd - listHeight(n, listed, style);
  scene.words.push(...typeset(meals, listed, { x: safe.x, y: listTop, w: safe.w }, style));

  if (lead) {
    scene.shades.push({ x: 0, y: 0, w: width, h: Math.min(photoEnd, topWords * SHADE_REACH), edge: 'top', dark: 0.66 });
    const h = Math.min(photoEnd, (photoEnd - listTop + 6) * SHADE_REACH);
    scene.shades.push({ x: 0, y: photoEnd - h, w: width, h, edge: 'bottom', dark: 0.72 });
  }
  return scene;
}
