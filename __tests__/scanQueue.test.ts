import { describe, expect, jest, test } from '@jest/globals';
import { AiEngineError } from '../src/ai/analyzer';
import { explainQueuedScan, explainScanError, NeedsTrialError, OfflineError } from '../src/services/scanErrors';
import { MAX_AT_ONCE, ScanQueue, type ScanFailure, type ScanJob } from '../src/services/scanQueue';
import { draftToMeal } from '../src/services/mealDraft';
import type { MealDraft } from '../src/types';

const draft = (title: string) => ({ title, items: [{ id: 'a' }], totalCalories: 500 }) as unknown as MealDraft;
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};
const input = (uri: string) => ({ photoUris: [uri], dateKey: '2026-12-23', mealType: 'lunch' as const });

function setup(explain: (error: unknown, job: ScanJob) => ScanFailure = () => ({ problem: { title: 'x', message: 'y' }, retryInMs: null })) {
  const calls: Array<{ job: ScanJob; ok: (d: MealDraft) => void; no: (e: unknown) => void }> = [];
  const timers: Array<{ ms: number; then: () => void }> = [];
  let now = 1_000;
  let saved: ScanJob[] = [];
  const queue = new ScanQueue({
    run: (job) => new Promise((ok, no) => calls.push({ job, ok, no })),
    explain,
    save: (jobs) => (saved = jobs),
    now: () => now,
    wait: (ms, then) => timers.push({ ms, then }),
  });
  const status = () => queue.getJobs().map((job) => job.status);
  return { queue, calls, timers, status, saved: () => saved, tick: (ms: number) => (now += ms) };
}

describe('background scan queue', () => {
  test('counts two at a time and keeps the order they were snapped', async () => {
    const t = setup();
    for (const uri of ['1', '2', '3']) t.queue.add(input(uri));
    expect(t.calls).toHaveLength(MAX_AT_ONCE);
    expect(t.status()).toEqual(['working', 'working', 'waiting']);
    t.calls[1].ok(draft('second'));
    await flush();
    expect(t.calls[2].job.photoUris).toEqual(['3']);
    expect(t.status()).toEqual(['working', 'ready', 'working']);
    expect(t.saved()).toEqual(t.queue.getJobs());
  });

  test('takes over a scan already on screen instead of paying for it twice', async () => {
    const t = setup();
    t.queue.add({ ...input('1'), scanId: 'scan_a' }, Promise.resolve(draft('laksa')));
    await flush();
    expect(t.calls).toHaveLength(0);
    expect(t.queue.getJobs()[0]).toMatchObject({ status: 'ready', scanId: 'scan_a', draft: { title: 'laksa' } });
  });

  test('closing the app mid-scan starts it again with the same scan id', async () => {
    const before = setup();
    before.queue.add(input('1'));
    const saved = JSON.parse(JSON.stringify(before.saved())) as ScanJob[];
    const after = setup();
    after.queue.restore(saved);
    after.queue.restore(saved);
    expect(after.calls).toHaveLength(1);
    expect(after.calls[0].job.scanId).toBe(saved[0].scanId);
  });

  test('retries by itself, holds everyone back during a limit, then gives up', async () => {
    const t = setup(() => ({ problem: { title: 'slow', message: '', retryOnOpen: true }, retryInMs: 5_000 }));
    t.queue.add(input('1'));
    t.calls[0].no(new Error('busy'));
    await flush();
    expect(t.status()).toEqual(['waiting']);
    t.queue.add(input('2'));
    expect(t.calls).toHaveLength(1);
    for (let round = 0; round < 6 && t.timers.length > 0; round += 1) {
      const timer = t.timers.shift()!;
      t.tick(timer.ms);
      timer.then();
      for (const call of t.calls.splice(0)) call.no(new Error('busy'));
      await flush();
    }
    expect(t.status()).toEqual(['failed', 'failed']);
    t.queue.wake();
    expect(t.status()).toEqual(['working', 'working']);
  });

  test('a removed meal does not come back when its scan finishes', async () => {
    const t = setup();
    const job = t.queue.add(input('1'));
    t.queue.remove(job.id);
    t.calls[0].ok(draft('late'));
    await flush();
    expect(t.queue.getJobs()).toEqual([]);
  });

  test('undoing a delete puts the meal back in its place', async () => {
    const t = setup();
    const [a, b, c] = ['1', '2', '3'].map((uri) => t.queue.add(input(uri)));
    t.calls[1].ok(draft('second'));
    await flush();
    const deleted = t.queue.getJobs()[1];
    t.queue.remove(b.id);
    t.queue.putBack(deleted, 1);
    t.queue.putBack(deleted, 1);
    expect(t.queue.getJobs().map((job) => job.id)).toEqual([a.id, b.id, c.id]);
    expect(t.queue.getJobs()[1]).toMatchObject({ status: 'ready', draft: { title: 'second' } });
    expect(t.saved()).toEqual(t.queue.getJobs());
  });

  test('a meal deleted while being counted starts again when put back', () => {
    const t = setup();
    const job = t.queue.add(input('1'));
    const deleted = t.queue.getJobs()[0];
    t.queue.remove(job.id);
    t.queue.putBack(deleted, 0);
    expect(t.status()).toEqual(['working']);
    expect(t.calls[1].job.scanId).toBe(job.scanId);
  });

  test('jobs that need a decision wait for one', async () => {
    const t = setup((error) => explainQueuedScan(error, { hasPhotos: true, paid: false, tries: 1 }));
    t.queue.add(input('1'));
    t.calls[0].no(new NeedsTrialError());
    await flush();
    t.queue.wake();
    expect(t.queue.getJobs()[0]).toMatchObject({ status: 'failed', problem: { needsTrial: true } });
    t.queue.retry(t.queue.getJobs()[0].id);
    expect(t.status()).toEqual(['working']);
  });
});

describe('what a failed scan says', () => {
  const quota = (code: string, retryAfterSeconds?: number) => new AiEngineError(code, { code, quotaExceeded: true, retryAfterSeconds });
  const context = { hasPhotos: true, paid: false, tries: 1 };

  test('limits stop, speed limits wait, lost connections try again', () => {
    expect(explainQueuedScan(quota('daily_limit'), context)).toMatchObject({
      retryInMs: null,
      problem: { upgrade: true, retryOnOpen: true },
    });
    expect(explainQueuedScan(quota('trial_expired'), context)).toMatchObject({ retryInMs: null, problem: { upgrade: true } });
    expect(explainQueuedScan(quota('rate_limited', 12), context).retryInMs).toBe(12_000);
    expect(explainQueuedScan(new AiEngineError('none', { code: 'no_food_found' }), context)).toMatchObject({
      retryInMs: null,
      problem: { title: 'No food spotted' },
    });
    expect(explainQueuedScan(new OfflineError('offline'), context).problem.retryOnOpen).toBe(true);
    expect(explainQueuedScan(new Error('Network request failed'), context)).toMatchObject({ problem: { retryOnOpen: true } });
  });

  test('never shows raw technical errors', () => {
    expect(explainScanError(new Error('fetch failed: status 502'), context).message).toBe(
      'That took too long. Try again, or search for the dish instead.',
    );
  });
});

test('a queued meal is logged at the time and on the day it was snapped', () => {
  const meal = draftToMeal(
    { ...draft('Laksa'), mealType: 'lunch', items: [{ id: 'a', name: 'Laksa', calories: 500 }] } as unknown as MealDraft,
    { photoUris: ['file:///p.jpg'], dateKey: '2026-12-22', loggedAt: '2026-12-22T04:30:00.000Z' },
  );
  expect(meal).toMatchObject({ dateKey: '2026-12-22', loggedAt: '2026-12-22T04:30:00.000Z', photoUri: 'file:///p.jpg', title: 'Laksa' });
  jest.restoreAllMocks();
});
