/**
 * Draws Kaki to PNG on a computer, no phone needed.
 *   node scripts/kaki_sheet.cjs <out folder> [poses|stages|outfits|moods|faces|silhouettes|badges|motion|celebration|one ...]
 * `one` takes pose,stage,outfit,mood (use - for none), e.g. `one run,legend,cape,-`.
 * Needs `rsvg-convert` (brew install librsvg).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022' } });
  module._compile(js.outputText, file);
};
const kaki = path.join(__dirname, '../src/components/kaki');
const { buildScene, buildFace } = require(`${kaki}/scene.ts`);
const { toSvg } = require(`${kaki}/svg.ts`);
const load = (name) => (fs.existsSync(`${kaki}/${name}.ts`) ? require(`${kaki}/${name}.ts`) : {});

const POSES = ['idle', 'wave', 'cheer', 'lift', 'run', 'eat', 'think', 'sleep', 'float'];
const MOODS = ['happy', 'proud', 'focused', 'sleepy', 'worried', 'wow'];
const STAGES = ['pup', 'paddler', 'athlete', 'champion', 'legend'];
const OUTFITS = ['headband', 'cap', 'shades', 'towel', 'apron', 'medal', 'hoodie', 'cape', 'crown'];

const [out = '.', ...want] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
let uid = 0;
const cell = (scene, x, y, size, label, extra = {}) =>
  `<g transform="translate(${x} ${y})"><svg width="${size}" height="${size}" viewBox="${scene.view[0]} ${scene.view[1]} ${scene.view[2]} ${scene.view[2]}">${toSvg(scene, { id: `k${(uid += 1)}`, ...extra })}</svg>${label ? `<text x="${size / 2}" y="${size + 13}" text-anchor="middle" font-family="Helvetica" font-size="12" fill="#57534E">${label}</text>` : ''}</g>`;

function save(name, w, h, inner) {
  const svg = path.join(out, `${name}.svg`);
  const png = path.join(out, `${name}.png`);
  fs.writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#FCFAF7"/>${inner}</svg>`);
  execFileSync('rsvg-convert', ['-u', svg, '-o', png]);
  fs.unlinkSync(svg);
  console.log(png);
}

function grid(name, size, cols, items) {
  const rows = Math.ceil(items.length / cols);
  save(name, cols * (size + 8) + 8, rows * (size + 22) + 8, items.map(([scene, label, extra], i) => cell(scene, 8 + (i % cols) * (size + 8), 8 + Math.floor(i / cols) * (size + 22), size, label, extra)).join(''));
}

const sheets = {
  poses: () => grid('poses', 400, 3, POSES.map((pose) => [buildScene({ pose, stage: 'athlete' }), pose])),
  stages: () => {
    grid('stages', 340, 5, STAGES.map((stage) => [buildScene({ pose: 'idle', stage }), stage]));
    grid('stages_x_poses', 200, 9, STAGES.flatMap((stage) => POSES.map((pose) => [buildScene({ pose, stage }), `${stage} ${pose}`])));
  },
  outfits: () => {
    grid('outfits', 340, 5, OUTFITS.map((outfit) => [buildScene({ pose: 'idle', stage: 'athlete', outfit }), outfit]));
    for (const stage of ['pup', 'athlete', 'champion']) grid(`outfits_x_poses_${stage}`, 210, 9, OUTFITS.flatMap((outfit) => POSES.map((pose) => [buildScene({ pose, stage, outfit }), `${outfit} ${pose}`])));
  },
  moods: () => grid('moods', 300, 6, [...MOODS.map((mood) => [buildScene({ pose: 'idle', stage: 'athlete', mood }), mood]), ...MOODS.map((mood) => [buildFace({ mood, stage: 'athlete' }), `${mood} face`])]),
  faces: () => {
    const list = [...MOODS.map((mood) => ({ mood, stage: 'athlete' })), ...STAGES.map((stage) => ({ stage })), ...OUTFITS.filter((o) => ['headband', 'cap', 'shades', 'crown'].includes(o)).map((outfit) => ({ stage: 'athlete', outfit }))];
    let inner = '';
    [24, 28, 32, 44, 96].forEach((size, r) => {
      const y = [10, 46, 86, 130, 190][r];
      list.forEach((o, i) => { inner += cell(buildFace({ ...o, small: size <= 48 }), 10 + i * 104, y, size); });
    });
    fs.mkdirSync(out, { recursive: true });
    save('faces', 104 * list.length + 10, 300, inner);
    // True 28 and 44 px pixels at phone density, blown up to look at closely.
    for (const px of [28, 44]) grid(`faces_${px}px_x3`, px * 3, list.length, list.map((o) => [buildFace({ ...o, small: true }), '']));
  },
  silhouettes: () => grid('silhouettes', 180, 9, [...POSES.map((pose) => [buildScene({ pose, stage: 'athlete' }), pose, { flat: true }]), ...OUTFITS.map((outfit) => [buildScene({ pose: 'idle', stage: 'athlete', outfit }), outfit, { flat: true }]), ...STAGES.map((stage) => [buildScene({ pose: 'idle', stage }), stage, { flat: true }]), [buildFace({ stage: 'athlete' }), 'face', { flat: true }]]),
  motion: () => grid('motion', 190, 8, POSES.flatMap((pose) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [buildScene({ pose, stage: 'athlete' }), `${pose} ${i}/8`, { at: (i / 8) * (['cheer', 'wave'].includes(pose) ? 900 : pose === 'run' ? 640 : 2400) }]))),
  celebration: () => {
    const { confetti } = load('confetti');
    const { valueAt } = load('motion');
    const S = 300;
    const frames = [0.03, 0.12, 0.25, 0.42, 0.7, 0.9];
    save('celebration', frames.length * S, S, frames.map((t, f) => {
      const bits = confetti().map((p) => { const w = p.w * S; const h = p.kind === 'strip' ? w / 2 : w; return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${p.kind === 'dot' ? w / 2 : 1}" fill="${p.colour}" opacity="${valueAt(p.opacity, t, 1)}" transform="translate(${S / 2 + valueAt(p.x, t, 0) * S} ${S / 2 + valueAt(p.y, t, 0) * S}) rotate(${valueAt(p.rotate, t, 0)}) scale(${valueAt(p.scale, t, 1)})"/>`; }).join('');
      return `<g transform="translate(${f * S} 0)">${bits}${cell(buildScene({ pose: 'cheer', stage: 'athlete' }), S * 0.12, S * 0.12, S * 0.76, '', { at: t * 2200 })}</g>`;
    }).join(''));
  },
  badges: () => {
    const { buildBadge } = load('badge');
    const days = [3, 7, 14, 30, 50, 100, 200, 365];
    grid('badges', 210, 8, [...days.map((d) => [buildBadge(d), `${d}`]), ...days.map((d) => [buildBadge(d, true), `${d} locked`])]);
    save('badges_small', 8 * 70 + 10, 140, [40, 64].map((size, r) => days.map((d, i) => cell(buildBadge(d), 10 + i * 70, 10 + r * 50, size)).join('')).join(''));
  },
};

for (let i = 0; i < want.length || (i === 0 && !want.length); i += 1) {
  if (want[i] === 'one') {
    const items = want.slice(i + 1).map((v) => { const [pose, stage, outfit, mood] = v.split(',').map((q) => (q === '-' ? undefined : q)); return [buildScene({ pose, stage, outfit, mood }), v]; });
    grid('one', 700, Math.min(2, items.length), items);
    break;
  }
  for (const key of want.length ? [want[i]] : Object.keys(sheets)) sheets[key]();
}
