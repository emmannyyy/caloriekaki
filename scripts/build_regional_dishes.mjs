#!/usr/bin/env node
/**
 * Builds src/data/regionalDishes.json: Southeast and East Asian dishes that no
 * openly licensed source publishes, calculated from typical ingredient weights.
 *
 *   node scripts/build_regional_dishes.mjs
 *
 * Inputs in scripts/food-data/:
 *   dishes.txt       ingredient grams per serving, as eaten
 *   ingredients.json nutrition per 100 g from USDA FNDDS (public domain) or HPB SG FoodID
 *   aliases.txt      extra local spellings for published HPB dishes
 *   method-check.txt dishes HPB also publishes, to show how far off this method is
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(ROOT, 'scripts/food-data');
const ingredients = JSON.parse(fs.readFileSync(path.join(dir, 'ingredients.json'), 'utf8'));
const published = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/sgFoodIndex.json'), 'utf8')).items;
const rows = (file) =>
  fs.readFileSync(path.join(dir, file), 'utf8').split('\n').filter((line) => line.trim() && !line.startsWith('#')).map((line) => line.split('|').map((cell) => cell.trim()));
const round1 = (value) => Math.round(value * 10) / 10;
const list = (cell) => cell.split(';').map((entry) => entry.trim()).filter(Boolean);

function calculate(recipe, name) {
  const total = { grams: 0, kcal: 0, protein: 0, carbs: 0, fat: 0, sodium: 0 };
  for (const part of recipe.split(/\s+/)) {
    const [key, amount] = part.split(':');
    const food = ingredients[key];
    const grams = Number(amount);
    if (!food || !(grams > 0)) throw new Error(`${name}: bad ingredient "${part}"`);
    total.grams += grams;
    for (const field of ['kcal', 'protein', 'carbs', 'fat', 'sodium']) total[field] += (food[field] * grams) / 100;
  }
  return total;
}

const dishes = rows('dishes.txt').map(([name, cuisine, serving, aliases, recipe]) => {
  const total = calculate(recipe, name);
  return {
    id: `recipe_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
    name,
    aliases: list(aliases),
    category: `Regional dishes / ${cuisine}`,
    servingDesc: serving,
    servingGrams: Math.round(total.grams),
    calories: Math.round(total.kcal),
    proteinG: round1(total.protein),
    carbsG: round1(total.carbs),
    fatG: round1(total.fat),
    sodiumMg: Math.round(total.sodium),
    source: 'recipe_estimate',
  };
});
if (new Set(dishes.map((dish) => dish.id)).size !== dishes.length) throw new Error('Duplicate dish id');

const names = new Set(published.map((item) => item.name));
const aliases = {};
for (const [name, spellings] of rows('aliases.txt')) {
  if (!names.has(name)) throw new Error(`aliases.txt: no published dish called "${name}"`);
  aliases[name] = list(spellings);
}

const errors = rows('method-check.txt').map(([name, reference, , , recipe]) => {
  const total = calculate(recipe, name);
  const hpb = published.filter((item) => item.source === 'hpb_sg_foodid');
  const wanted = reference.toLowerCase();
  const match = hpb.find((item) => item.name.toLowerCase() === wanted) ?? hpb.find((item) => item.name.toLowerCase().includes(wanted));
  const ratio = total.kcal / total.grams / (match.calories / match.servingGrams);
  console.log(`${name.padEnd(20)} ${((ratio - 1) * 100).toFixed(0).padStart(4)}%  vs ${match.name}`);
  return (ratio - 1) * 100;
});
console.log(`\nMethod check: ${(errors.reduce((a, b) => a + Math.abs(b), 0) / errors.length).toFixed(0)}% average error per gram (${(errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(0)}% bias) on ${errors.length} published dishes`);

fs.writeFileSync(path.join(ROOT, 'src/data/regionalDishes.json'), JSON.stringify({ dishes, aliases }));
console.log(`Wrote ${dishes.length} dishes and spellings for ${Object.keys(aliases).length} published dishes`);
