/// <reference types="jest" />
import { rememberStart, startedEarlier, workoutDay } from '../src/services/startDay';
import { ScanQueue } from '../src/services/scanQueue';

const at = (time: string) => Date.parse(`${time}:00+08:00`);
const LATE = at('2026-12-24T23:50');
const AFTER = at('2026-12-25T00:10');

describe('a scan open across midnight', () => {
  it('stays on the day it was opened', () => {
    const opened = rememberStart(null, '2026-12-24', LATE);
    const started = rememberStart(opened, '2026-12-25', AFTER);
    expect(started.dateKey).toBe('2026-12-24');
    expect(startedEarlier(started, AFTER)).toBe(new Date(LATE).toISOString());
  });
  it('uses the new day when the sheet was left open overnight', () => {
    const morning = at('2026-12-25T07:30');
    expect(rememberStart(rememberStart(null, '2026-12-24', LATE), '2026-12-25', morning)).toEqual({ dateKey: '2026-12-25', at: morning });
  });
  it('uses the time of saving on the same day', () => {
    expect(startedEarlier({ dateKey: '2026-12-20', at: LATE }, LATE + 60_000)).toBeUndefined();
  });
  it('keeps its start when handed to the queue', () => {
    const queue = new ScanQueue({ run: () => new Promise(() => {}), explain: () => ({ problem: { title: '', message: '' }, retryInMs: null }), save: () => {}, now: () => AFTER });
    const input = { photoUris: [], text: 'laksa', dateKey: '2026-12-24', mealType: 'snack' as const };
    expect(queue.add({ ...input, createdAt: new Date(LATE).toISOString() })).toMatchObject({ dateKey: '2026-12-24', createdAt: new Date(LATE).toISOString() });
    expect(queue.add(input).createdAt).toBe(new Date(AFTER).toISOString());
  });
});

describe('a workout open across midnight', () => {
  it('counts for the day it began', () => {
    expect(workoutDay(LATE, '2026-12-25', '2026-12-25', AFTER)).toBe('2026-12-24');
  });
  it('leaves a day picked by hand, one with no start, and one left open for hours', () => {
    expect(workoutDay(LATE, '2026-12-20', '2026-12-25', AFTER)).toBe('2026-12-20');
    expect(workoutDay(null, '2026-12-25', '2026-12-25', AFTER)).toBe('2026-12-25');
    expect(workoutDay(LATE, '2026-12-25', '2026-12-25', at('2026-12-25T09:00'))).toBe('2026-12-25');
  });
});
