#!/usr/bin/env node
/**
 * Copies finished exercise clips into the app and lists them for Metro, which
 * needs every file named in a require().
 *
 *   node scripts/build_exercise_clips.mjs [folder with webp/ and stills/]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(ROOT, 'assets/exercises');
const source = process.argv[2];
fs.mkdirSync(TARGET, { recursive: true });

if (source) {
  for (const file of fs.readdirSync(path.join(source, 'webp')).filter((name) => /^[a-z0-9-]+-(man|woman)\.webp$/.test(name))) {
    fs.copyFileSync(path.join(source, 'webp', file), path.join(TARGET, file));
    const still = path.join(source, 'stills', file);
    if (fs.existsSync(still)) fs.copyFileSync(still, path.join(TARGET, file.replace('.webp', '.still.webp')));
  }
}

// The written steps for each clip, kept next to the clips so the two always match.
const guideDir = source && path.join(source, 'guides');
if (guideDir && fs.existsSync(guideDir)) {
  const guides = {};
  for (const file of fs.readdirSync(guideDir).filter((name) => /^[a-z0-9-]+\.json$/.test(name)).sort()) {
    const { muscles, breathing, cues, mistake } = JSON.parse(fs.readFileSync(path.join(guideDir, file), 'utf8'));
    if (!muscles || !breathing || cues?.length !== 3 || !mistake) throw new Error(`Incomplete guide: ${file}`);
    guides[file.replace('.json', '')] = { muscles, breathing, cues, mistake };
  }
  fs.writeFileSync(path.join(ROOT, 'src/data/clipGuides.json'), `${JSON.stringify(guides, null, 1)}\n`);
}

const files = new Set(fs.readdirSync(TARGET));
const ids = [...files].flatMap((name) => /^(.+)-man\.webp$/.exec(name)?.[1] ?? []).sort();
const lines = [];
for (const id of ids) {
  const missing = ['man', 'woman'].flatMap((body) => [`${id}-${body}.webp`, `${id}-${body}.still.webp`]).filter((name) => !files.has(name));
  if (missing.length > 0) {
    console.warn(`Skipped ${id}: missing ${missing.join(', ')}`);
    continue;
  }
  const entry = (body) =>
    `{ clip: require('../../assets/exercises/${id}-${body}.webp'), still: require('../../assets/exercises/${id}-${body}.still.webp') }`;
  lines.push(`  '${id}': {\n    man: ${entry('man')},\n    woman: ${entry('woman')},\n  },`);
}
fs.writeFileSync(
  path.join(ROOT, 'src/data/exerciseClipAssets.ts'),
  `// Written by scripts/build_exercise_clips.mjs. Don't edit by hand.
export interface ClipFiles {
  clip: number;
  still: number;
}

export const exerciseClipAssets: Record<string, { man: ClipFiles; woman: ClipFiles } | undefined> = {
${lines.join('\n')}
};
`,
);
const bytes = [...files].reduce((sum, name) => sum + fs.statSync(path.join(TARGET, name)).size, 0);
console.log(`${lines.length} exercises, ${(bytes / 1048576).toFixed(1)} MB`);
