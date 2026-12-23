// Makes a tester code: node scripts/tester_code.mjs "Name" [--staging]
// The code is shown once. The server keeps only its hash.
import { createHash, randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const name = process.argv[2]?.trim();
if (!name || name.startsWith('--')) throw new Error('Usage: node scripts/tester_code.mjs "Name" [--staging]');
// No letters or digits that look alike.
const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const pick = (n) => Array.from({ length: n }, () => alphabet[randomInt(alphabet.length)]).join('');
const code = `KAKI-${pick(5)}-${pick(5)}`;
const codeHash = createHash('sha256').update(code.replaceAll('-', '')).digest('hex');
const target = process.argv.includes('--staging') ? [] : ['--prod'];
execFileSync('npx', ['convex', 'run', ...target, 'testers:create', JSON.stringify({ name, codeHash })], { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`${name}\t${code}`);
