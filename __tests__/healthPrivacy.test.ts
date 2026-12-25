import { describe, expect, it } from '@jest/globals';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { workoutsForCoach } from '../src/ai/coachWorkouts';
import { workoutForExport } from '../src/db/exportWorkouts';
import type { WorkoutLogStub, WorkoutSession } from '../src/types';

/* Apple Health data stays on the phone. These follow the imports, so a new path out is caught too. */

const ROOT = resolve(__dirname, '..');
const files = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? (entry.name === '_generated' ? [] : files(join(dir, entry.name))) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
  );
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');

/** Files this one loads. Types vanish when the app is built, so they don't count. */
function importsOf(file: string): string[] {
  const text = read(file).replace(/import type [^;]+;/g, '').replace(/export type \{[^;]+;/g, '');
  return [...text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)['"](\.[^'"]+)['"]/g)].flatMap(([, path]) => {
    const base = resolve(ROOT, dirname(file), path);
    const hit = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((item) => /\.tsx?$/.test(item) && existsSync(item));
    return hit ? [relative(ROOT, hit)] : [];
  });
}

function reachable(root: string): Set<string> {
  const seen = new Set<string>();
  const queue = [root];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...importsOf(file));
  }
  return seen;
}

const READS_HEALTH = /^src\/(features\/body\/|services\/health(?!Food|Source|Merge)|context\/useHealth)/;

describe('Apple Health stays on the phone', () => {
  const sources = files('src');
  const talkers = [
    ...files('src/ai'),
    ...files('convex'),
    ...sources.filter((file) => /\bfetch(Impl)?\s*\(/.test(read(file)) && !/^src\/(context|screens)\//.test(file)),
    ...['connector', 'exportData', 'coachMemory', 'aiTrace', 'cloudSession'].map((name) => `src/services/${name}.ts`),
  ];

  it('looks at the files that matter', () => {
    expect(talkers).toEqual(expect.arrayContaining(['src/ai/coachChat.ts', 'src/ai/visionScan.ts', 'src/services/connector.ts']));
    expect(reachable('src/features/body/BodyView.tsx').has('src/features/body/store.ts')).toBe(true);
  });

  it.each([...new Set(talkers)])('%s cannot reach what was read from Health', (file) => {
    expect([...reachable(file)].filter((item) => READS_HEALTH.test(item))).toEqual([]);
  });

  it('the one screen that calls a server itself sends nothing but a key', () => {
    const calls = files('src/screens').flatMap((file) => [...read(file).matchAll(/\bfetch\((.{0,200})/gs)].map(([, call]) => call));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('https://api.deepseek.com/models');
    expect(calls[0]).not.toMatch(/body/);
  });

  it('the Coach screen takes no body data from the app', () => {
    const text = read('src/screens/CoachChatScreen.tsx');
    const taken = /const \{([^}]+)\} = useApp\(\)/.exec(text)![1];
    expect(taken).not.toMatch(/\bhealth\b|weightLogs|adaptiveTdee/);
    expect(text).not.toMatch(/features\/body|services\/health|useBodyStore/);
    expect(text).toContain('workouts: workoutsForCoach(recentWorkouts, day)');
  });

  it('leaves out any workout a watch measured', () => {
    const session = (id: string, health?: WorkoutSession['health']) =>
      ({ id, title: 'Run', dateKey: '2026-12-24', durationMin: 30, caloriesBurned: 300, runMetrics: { avgHr: 151 }, ...(health ? { health } : {}) }) as unknown as WorkoutSession;
    const sent = workoutsForCoach([session('typed'), session('watch', { uuid: 'u', source: 'WHOOP', imported: true }), session('linked', { uuid: 'v', source: 'Apple Watch', imported: false })], '2026-12-24');
    expect(sent).toEqual([{ id: 'typed', title: 'Run', durationMin: 30, caloriesBurned: 300 }]);
    expect(JSON.stringify(sent)).not.toMatch(/151|WHOOP/);
  });

  it('leaves the export without anything a watch measured', () => {
    const row = (health?: WorkoutSession['health']): WorkoutLogStub => ({
      id: 'w', loggedAt: '', dateKey: '2026-12-24', title: 'Run', activityType: 'run', durationMin: 30, caloriesBurned: 341,
      exercisesJson: JSON.stringify({ v: 2, session: { id: 'w', category: 'running', durationMin: 30, caloriesBurned: 341, exercises: [], runMetrics: { distanceKm: 5, avgHr: 151 }, health } }),
    });
    expect(workoutForExport(row())).toEqual([row()]);
    expect(workoutForExport(row({ uuid: 'u', source: 'WHOOP', imported: true }))).toEqual([]);
    const [linked] = workoutForExport(row({ uuid: 'u', source: 'WHOOP', imported: false }));
    expect(linked.exercisesJson).toContain('"distanceKm":5');
    expect(JSON.stringify(linked)).not.toMatch(/WHOOP|151|341/);
  });

  it('is never logged or kept on disk by the Body view', () => {
    for (const file of files('src/features/body').filter((item) => !item.includes('/dev/'))) {
      expect([file, read(file)]).toEqual([file, expect.not.stringMatching(/console\.|expo-file-system|SecureStore|updateTrainStore|expo-sqlite/)]);
    }
  });

  it('no made-up people in the app', () => {
    const app = reachable('index.ts');
    expect(app.has('App.tsx')).toBe(true);
    expect(app.has('src/features/body/store.ts')).toBe(true);
    expect([...app].filter((file) => file.includes('/dev/'))).toEqual([]);
  });

  it('steps stay on the phone and out of energy math, AI and connector', () => {
    expect(READS_HEALTH.test('src/features/body/steps.ts')).toBe(true);
    expect([...reachable('src/services/energy.ts')].filter((item) => READS_HEALTH.test(item))).toEqual([]);
    expect([...reachable('src/components/EnergySheet.tsx')].filter((item) => READS_HEALTH.test(item))).toEqual([]);
    expect([...reachable('src/services/connector.ts')].filter((item) => READS_HEALTH.test(item))).toEqual([]);
    expect(read('src/services/energy.ts')).not.toMatch(/steps/i);
    expect(read('src/services/connector.ts')).not.toMatch(/steps|useBodyStore|features\/body/i);
    const today = read('src/screens/TodayScreen.tsx');
    expect(today).not.toMatch(/sendTo|coachChat|connector.*steps/i);
  });
});
