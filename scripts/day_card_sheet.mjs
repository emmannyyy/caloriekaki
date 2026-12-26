#!/usr/bin/env node
/**
 * Draws every day card template on a computer, no phone needed, from the same boxes the app uses.
 *   node scripts/day_card_sheet.mjs --photos <folder of .jpg> --out <folder> [--only film] [--android <folder>]
 * --only draws the pictures whose name has that in it. --android draws with Roboto.ttf (the variable
 * one, with widths) and DroidSansMono.ttf from that folder instead of the iPhone's fonts.
 * Never shipped in the app.
 * Needs a headless Chromium from Playwright (~/Library/Caches/ms-playwright), or CHROME=<path>.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const photosDir = path.resolve(arg('photos', '.'));
const out = path.resolve(arg('out', 'day-card'));
const only = arg('only');
const android = arg('android');
fs.mkdirSync(out, { recursive: true });

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  for (const dir of fs.readdirSync(cache).filter((name) => name.startsWith('chromium_headless_shell')).sort()) {
    for (const sub of fs.readdirSync(path.join(cache, dir))) {
      const file = path.join(cache, dir, sub, 'chrome-headless-shell');
      if (fs.existsSync(file)) return file;
    }
  }
  throw new Error('No headless Chromium found. Set CHROME.');
}
const chrome = findChrome();
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'day-card-'));

const bundle = path.join(work, 'card.mjs');
await build({
  stdin: {
    contents:
      "export * from './src/services/dayCard';" +
      "export { PICNIC_LOOKS, DOODLES, CHECK, PRINT_BORDER } from './src/services/dayCard/picnic';" +
      "export { buildScene } from './src/components/kaki/scene';" +
      "export { toSvg } from './src/components/kaki/svg';",
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error',
});
const { DAY_CARD, DAY_CARD_TEMPLATES, SHADE_STOPS, drawDayCard, PICNIC_LOOKS, DOODLES, CHECK, PRINT_BORDER, lineHeight, buildScene, toSvg } = await import(pathToFileURL(bundle).href);

// ---------------------------------------------------------------- the cards, as HTML

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const at = (b) => `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;`;
let uid = 0;

const STACK = android
  ? { text: 'RobotoV', bold: 'RobotoV', mono: 'DroidMono', poster: 'RobotoV' }
  : { text: '-apple-system, BlinkMacSystemFont, system-ui', bold: '-apple-system, BlinkMacSystemFont, system-ui', mono: 'Menlo', poster: "'Helvetica Neue'" };
const FONT_FACES = android
  ? `@font-face{font-family:RobotoV;src:url(${pathToFileURL(path.resolve(android, 'Roboto.ttf')).href});font-weight:100 900;font-stretch:75% 100%}@font-face{font-family:DroidMono;src:url(${pathToFileURL(path.resolve(android, 'DroidSansMono.ttf')).href})}`
  : '';

function flatWord(t) {
  const tail = t.tail ? `<span style="letter-spacing:0;font-size:${t.tail.size}px;font-weight:${t.tail.weight};color:${t.tail.colour}">${esc(t.tail.text)}</span>` : '';
  const place = t.right ? `left:${t.x - t.w * 1.15}px;width:${t.w * 1.15}px;text-align:right` : `left:${t.x}px`;
  return `<div class="t" style="top:${t.y}px;${place};font-family:${STACK[t.face]};font-size:${t.size}px;line-height:${lineHeight(t.size)}px;font-weight:${t.weight};${t.spacing ? `letter-spacing:${t.spacing}px;` : ''}${t.face === 'poster' ? 'font-stretch:75%;' : ''}color:${t.colour}">${esc(t.text)}${tail}</div>`;
}

/** Clean, Big number, Receipt and Film are all drawn the same way. */
function drawFlat(template, input, theme, { safe = false } = {}) {
  const { scene } = drawDayCard(template, input, theme);
  const byId = new Map(input.meals.map((meal) => [meal.id, meal]));
  const shade = (s) => `<div class="a" style="${at(s)}background:linear-gradient(to ${s.edge},${SHADE_STOPS.map(([t, a]) => `rgba(0,0,0,${a * s.dark}) ${t * 100}%`).join(',')})"></div>`;
  return `<div class="card" style="width:${scene.width}px;height:${scene.height}px;background:${scene.ground}">
    ${scene.fills.map((f) => `<div class="a" style="${at(f)}background:${f.colour}"></div>`).join('')}
    ${scene.photos.map((p) => `<img class="a" src="${pathToFileURL(byId.get(p.id).photo).href}" style="${at(p)}object-fit:cover">`).join('')}
    ${scene.shades.map(shade).join('')}
    <svg class="a" width="${scene.width}" height="${scene.height}">${scene.shapes.map((p) => `<path d="${p.d}" fill="${p.colour}"/>`).join('')}</svg>
    ${scene.words.map(flatWord).join('')}
    ${safe ? buttons(input.shape, scene.safe) : ''}
  </div>`;
}

// Picnic

const words = (t, colour, dx = 0, dy = 0) =>
  `<div class="t" style="top:${t.y - dy}px;${t.right ? `left:${t.x - dx - t.w * 1.1}px;width:${t.w * 1.1}px;text-align:right` : `left:${t.x - dx}px`};font-size:${t.size}px;line-height:${lineHeight(t.size)}px;color:${colour}">${esc(t.text)}</div>`;

function cloth(card, look) {
  let rects = '';
  for (let x = 0; x < card.width; x += CHECK * 2) rects += `<rect x="${x}" width="${CHECK}" height="${card.height}" fill="${look.check}"/>`;
  for (let y = 0; y < card.height; y += CHECK * 2) rects += `<rect y="${y}" width="${card.width}" height="${CHECK}" fill="${look.check}"/>`;
  return `<svg class="a" width="${card.width}" height="${card.height}">${rects}</svg>`;
}

function tile(t, meal, look) {
  const doodle = t.doodle
    ? `<svg class="a" style="left:${t.doodle.x - t.x}px;top:${t.doodle.y - t.y}px" width="${t.doodle.w}" height="${t.doodle.h}" viewBox="0 0 36 36" fill="none" stroke="${look.tintInk}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".5"><path d="${DOODLES.steam}"/>${t.drink ? `<path d="${DOODLES.cup}"/><path d="${DOODLES.handle}"/>` : `<path d="${DOODLES.bowl}"/>`}</svg>`
    : '';
  const face = t.hasPhoto
    ? `<img class="a" src="${pathToFileURL(meal.photo).href}" style="left:${PRINT_BORDER}px;top:${PRINT_BORDER}px;width:${t.w - PRINT_BORDER * 2}px;height:${t.h - PRINT_BORDER * 2}px;object-fit:cover;border-radius:12px">
       <div class="a" style="left:${t.label.x - t.x}px;top:${t.label.y - t.y}px;width:${t.label.w}px;height:${t.label.h}px;background:${look.sticker};border-radius:14px"></div>`
    : `<div class="a" style="left:${PRINT_BORDER}px;top:${PRINT_BORDER}px;width:${t.w - PRINT_BORDER * 2}px;height:${t.h - PRINT_BORDER * 2}px;background:${look.tints[t.tint % look.tints.length]};border-radius:12px"></div>${doodle}`;
  return `<div class="a" style="${at(t)}transform:rotate(${t.tilt}deg)"><div class="a" style="inset:0;top:6px;bottom:-6px;background:${look.shade};border-radius:20px"></div><div class="a" style="inset:0;background:${look.print};border-radius:20px"></div>${face}${t.lines.map((l) => words(l, t.hasPhoto ? look.tones[l.tone] : look.tintInk, t.x, t.y)).join('')}</div>`;
}

const otter = () => {
  const src = fs.readFileSync(path.join(ROOT, 'assets/icon.png')).toString('base64');
  return `data:image/png;base64,${src}`;
};
const OTTER = otter();

function drawPicnic(input, theme, { safe = false } = {}) {
  const card = drawDayCard('picnic', input, theme).layout;
  const look = PICNIC_LOOKS[theme];
  const byId = new Map(input.meals.map((meal) => [meal.id, meal]));
  const scene = buildScene({ pose: 'eat', stage: 'athlete' });
  const paper = (b, r) => `<div class="a" style="${at({ ...b, y: b.y + 6 })}background:${look.shade};border-radius:${r}px"></div><div class="a" style="${at(b)}background:${look.paper};border-radius:${r}px"></div>`;
  return `<div class="card" style="width:${card.width}px;height:${card.height}px;background:${look.cloth}">
    ${cloth(card, look)}
    ${paper(card.note, 24)}
    <svg class="a" style="${at(card.kaki)}" viewBox="${scene.view[0]} ${scene.view[1]} ${scene.view[2]} ${scene.view[2]}">${toSvg(scene, { id: `k${(uid += 1)}` })}</svg>
    <img class="a" src="${OTTER}" style="${at(card.mark)}border-radius:8px">
    ${card.header.map((t) => words(t, look.tones[t.tone])).join('')}
    ${card.dots.map((d) => `<div class="a" style="left:${d.x - d.r}px;top:${d.y - d.r}px;width:${d.r * 2}px;height:${d.r * 2}px;border-radius:50%;background:${look.tones[d.tone]}"></div>`).join('')}
    ${card.tiles.map((t) => tile(t, byId.get(t.id), look)).join('')}
    ${card.list ? paper(card.list, 20) + card.list.texts.map((t) => words(t, look.tones[t.tone])).join('') : ''}
    ${safe ? buttons(input.shape, card.safe) : ''}
  </div>`;
}

const drawCard = (template, input, theme, options) => (template === 'picnic' ? drawPicnic(input, theme, options) : drawFlat(template, input, theme, options));

/** Roughly what Instagram and TikTok lay over a story, and the profile grid's crops of a post. */
function buttons(shape, safe) {
  const box = `<div class="a" style="${at(safe)}outline:4px dashed #00A3FF"></div>`;
  if (shape === 'post') {
    return `${box}<div class="a" style="left:34px;top:0;width:1012px;height:1350px;outline:4px solid #7C3AED"></div><div class="a" style="left:0;top:135px;width:1080px;height:1080px;outline:4px solid #DB2777"></div>`;
  }
  const shade = 'background:rgba(0,0,0,.42);color:#fff;font-size:34px;';
  const icon = (y, s) => `<div class="a" style="left:954px;top:${y}px;width:96px;height:96px;border-radius:50%;${shade}line-height:96px;text-align:center">${s}</div>`;
  return `${box}<div class="a" style="left:0;top:0;width:1080px;height:240px;${shade}"><div class="t" style="left:40px;top:60px;width:1000px;height:6px;background:#fff"></div><div class="t" style="left:40px;top:110px">◉ your.name  2h</div><div class="t" style="left:980px;top:110px">✕</div></div>
    <div class="a" style="left:0;top:1590px;width:1080px;height:330px;${shade}"><div class="t" style="left:40px;top:40px">@your.name</div><div class="t" style="left:40px;top:92px">caption caption caption #whatieatinaday</div><div class="t" style="left:40px;top:220px;width:760px;height:76px;border:3px solid #fff;border-radius:40px;line-height:70px;text-indent:36px">Send message</div></div>
    ${icon(850, '◉')}${icon(1000, '♥')}${icon(1150, '…')}${icon(1300, '⚑')}${icon(1450, '➤')}`;
}

function shoot(name, html, width, height) {
  const file = path.join(work, 'page.html');
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${FONT_FACES}*{box-sizing:border-box}body{margin:0;background:#77736D;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}.a,.t{position:absolute}.t{white-space:pre;font-weight:800}.card{position:relative;overflow:hidden}.cell{display:inline-block;vertical-align:top;position:relative;overflow:hidden}.cap{font:600 15px system-ui;color:#fff;padding:4px 2px}</style>${html}`);
  const png = path.join(out, `${name}.png`);
  execFileSync(chrome, ['--headless', '--mute-audio', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1', '--virtual-time-budget=8000', `--window-size=${width},${height}`, `--screenshot=${png}`, pathToFileURL(file).href], { stdio: 'ignore' });
  console.log(png);
}

/** Cards side by side, each shrunk to `w` wide. */
function sheet(name, cells, w, cols) {
  const tallest = Math.max(...cells.map((c) => DAY_CARD[c.input.shape].height)) * (w / 1080);
  const html = cells
    .map((c) => `<div style="display:inline-block;vertical-align:top;margin:6px;width:${w}px"><div class="cap">${esc(c.label)}</div><div class="cell" style="width:${w}px;height:${DAY_CARD[c.input.shape].height * (w / 1080)}px"><div style="transform:scale(${w / 1080});transform-origin:0 0">${drawCard(c.template, c.input, c.theme ?? START_THEME[c.template], c)}</div></div></div>`)
    .join('');
  shoot(name, `<div style="font-size:0">${html}</div>`, cols * (w + 12), Math.ceil(cells.length / cols) * (tallest + 40));
}

// ---------------------------------------------------------------- days to draw

const NAMES = {
  'kaya-toast-1': ['Kaya toast set with soft-boiled eggs', 482, 17],
  'kopi-0': ['Kopi C', 98, 3],
  'laksa-0': ['Laksa', 589, 24],
  'latte-0': ['Latte at cafe', 154, 8],
  'avocado-toast-1': ['Bacon scramble on toast with avocado', 452, 23],
  'ramen-1': ['Tonkotsu ramen with extra chashu and egg', 1012, 46],
  'chilli-crab-1': ['Chilli crab (shared)', 520, 38],
  'burger-0': ['Bacon cheeseburger and fries', 980, 41],
  'satay-1': ['Chicken satay, 10 sticks', 370, 32],
  'pizza-1': ['Margherita pizza', 810, 32],
  'sushi-0': ['Salmon mayo inari', 340, 14],
  'fruit-1': ['Yoghurt bowl with berries and banana', 296, 15],
  'porridge-0': ['Pork floss porridge', 310, 14],
  'durian-1': ['Mao Shan Wang durian', 357, 4],
  'salad-0': ['Caesar salad', 280, 12],
  'chicken-rice-1': ['Soy-braised chicken', 420, 35],
  'ice-cream-0': ['Three-scoop ice cream', 390, 6],
  'laksa-1': ['Mee siam', 520, 18],
  'burger-1': ['Double cheeseburger with pickles', 860, 44],
  'kopi-1': ['Hainanese milk tea', 120, 4],
  'pizza-0': ['Buffalo mozzarella pizza', 870, 36],
  'satay-0': ['Satay and char kway teow', 740, 33],
  'ramen-0': ['Shoyu ramen', 690, 30],
  'latte-1': ['Flat white', 120, 7],
};
const files = Object.keys(NAMES).filter((name) => fs.existsSync(path.join(photosDir, `${name}.jpg`)));
if (files.length === 0) throw new Error(`No known photos in ${photosDir}`);
const LONG = ['Bacon scramble on toast with avocado', 'Stir-fried sambal kangkong with belacan and cuttlefish', 'Grandma’s homemade black vinegar pork trotters with egg', 'Sourdough grilled cheese and roasted tomato soup', 'Hokkaido milk soft serve in charcoal cone', 'Double-boiled chicken soup with goji berries, red dates'];

const TIMES = ['07:50', '08:15', '10:30', '12:40', '13:05', '15:20', '16:10', '18:45', '19:30', '20:15', '21:00', '22:40'];
function day(n, { bare = 0, long = false, from = 0 } = {}) {
  return Array.from({ length: n }, (_, i) => {
    const file = files[(i * 5 + from) % files.length];
    const [title, calories, proteinG] = NAMES[file];
    // Spread the ones with no photo through the day.
    const hasPhoto = bare === 0 || i % bare !== bare - 1;
    return { id: `m${i}`, title: long ? LONG[i % LONG.length] : title, calories, proteinG, hasPhoto, time: TIMES[Math.floor((i * TIMES.length) / n)], photo: path.join(photosDir, `${file}.jpg`) };
  });
}
function card(n, shape, options = {}) {
  const meals = options.meals ?? day(n, options);
  const sum = (key, times = 1) => Math.round(meals.reduce((s, meal) => s + meal[key] * times, 0));
  const total = options.total === false ? null : { calories: sum('calories'), proteinG: sum('proteinG'), carbsG: sum('calories', 0.11), fatG: sum('calories', 0.04), goal: options.goal === false ? null : 2290 };
  return { shape, meals, numbers: options.numbers ?? 'calories', title: options.title ?? 'What I ate today', date: 'Sat 26 Dec', total };
}

const START_THEME = { clean: 'light', number: 'light', receipt: 'light', film: 'light', picnic: 'light' };
const want = (name) => !only || only.split(',').every((part) => name.includes(part));
const TEMPLATES = DAY_CARD_TEMPLATES.map((template) => template.id);
for (const shape of ['story', 'post']) {
  for (const template of TEMPLATES) {
    const name = `${template}-${shape}`;
    const cells = (list) => list.map(([n, label, options = {}]) => ({ template, input: card(n, shape, options), theme: options.theme, safe: options.safe, label: `${n} · ${label}` }));
    if (want(`${name}-counts`)) sheet(`${name}-counts`, cells([1, 2, 3, 5, 8, 12, 22].map((n) => [n, name])), 360, 7);
    if (want(`${name}-between`)) sheet(`${name}-between`, cells([4, 6, 7, 9, 10, 11, 13, 14, 15, 16, 18, 20, 24, 30].map((n) => [n, name])), 360, 7);
    if (want(`${name}-cases`)) {
      sheet(`${name}-cases`, cells([
        [2, 'long names, both', { long: true, numbers: 'both' }],
        [5, 'long names, both', { long: true, numbers: 'both', theme: 'dark' }],
        [9, 'long names, both', { long: true, numbers: 'both' }],
        [12, 'long names, protein', { long: true, numbers: 'protein', theme: 'dark' }],
        [22, 'long names, both', { long: true, numbers: 'both' }],
        [3, 'no numbers', { numbers: 'none' }],
        [8, 'no numbers, no total', { numbers: 'none', total: false }],
        [1, 'no photo', { bare: 1 }],
        [3, 'one without a photo, both', { bare: 2, numbers: 'both' }],
        [6, 'two without photos', { bare: 3, theme: 'dark' }],
        [8, 'none have photos, no total', { bare: 1, total: false }],
        [11, 'some without photos', { bare: 4 }],
        [1, 'no total', { total: false, from: 3 }],
        [4, 'protein, no total', { numbers: 'protein', total: false, theme: 'dark' }],
      ]), 360, 7);
    }
    if (want(`${name}-safe`)) sheet(`${name}-safe`, cells([1, 3, 8, 22].map((n) => [n, 'with the apps’ buttons on top', { numbers: 'both', safe: true }])), 480, 4);
    for (const n of [3, 8]) if (want(`${name}-${n}-full`)) shoot(`${name}-${n}-full`, drawCard(template, card(n, shape), START_THEME[template]), 1080, DAY_CARD[shape].height);
  }
  // How they look next to each other in someone's hand.
  for (const n of [1, 3, 5, 8, 12]) if (want(`all-${shape}-${n}.`)) sheet(`all-${shape}-${n}`, TEMPLATES.map((template) => ({ template, input: card(n, shape), label: `${template} · ${n}` })), 390, 5);
}
// The row people choose from, at the size it has on a phone (three pixels to a point).
if (want('picker')) sheet('picker', ['story', 'post'].flatMap((shape) => TEMPLATES.map((template) => ({ template, input: card(6, shape), label: template }))), 192, 5);
fs.rmSync(work, { recursive: true, force: true });
