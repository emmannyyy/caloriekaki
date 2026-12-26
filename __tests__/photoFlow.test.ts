import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { AiEngineError } from '../src/ai/analyzer';
import { explainQueuedScan, explainScanError } from '../src/services/scanErrors';
import { leftoverOnClose, PhotoPicks, pickLimit, planPick, type PhotoPick } from '../src/services/photoPicks';
import { createPhotoSaver } from '../src/services/photoSaver';
import { ScanQueue, type NewScanJob, type ScanJob } from '../src/services/scanQueue';
import { oneAtATime } from '../src/services/oneAtATime';
import type { MealDraft } from '../src/types';

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const day = { dateKey: '2026-12-23', mealType: 'lunch' as const };
const draft = (title: string) => ({ title, items: [{ id: 'a' }], totalCalories: 500 }) as unknown as MealDraft;

describe('what happens to picked photos', () => {
  const plan = (count: number, place: 'add' | 'now' | 'later', live = true) => planPick({ count, place, live });

  test('see result now: one is scanned, a few get one question, many are separate', () => {
    expect(plan(1, 'now')).toBe('scan');
    expect([2, 3, 4].map((n) => plan(n, 'now'))).toEqual(['ask', 'ask', 'ask']);
    expect(plan(5, 'now')).toBe('separate');
  });

  test('keep snapping never asks', () => {
    expect([1, 2, 4, 10].map((n) => plan(n, 'later'))).toEqual(['separate', 'separate', 'separate', 'separate']);
  });

  test('a side or drink for the meal on screen never asks', () => {
    expect([1, 3].map((n) => plan(n, 'add'))).toEqual(['add', 'add']);
  });

  test('photos that arrive after the camera was left still ask when it matters', () => {
    expect(plan(1, 'now', false)).toBe('separate');
    expect(plan(2, 'now', false)).toBe('ask');
    expect(plan(3, 'add', false)).toBe('ask');
    expect(plan(6, 'now', false)).toBe('separate');
  });

  test('the album lets you pick ten, or what is left of a meal', () => {
    expect(pickLimit('now', 0)).toBe(10);
    expect(pickLimit('later', 0)).toBe(10);
    expect(pickLimit('add', 1)).toBe(3);
    expect(pickLimit('add', 4)).toBe(1);
  });
});

describe('waiting for the album', () => {
  function setup() {
    const opens: Array<{ limit: number; ok: (uris: string[] | null) => void; no: (e: unknown) => void }> = [];
    const timers: Array<{ ms: number; then: () => void }> = [];
    const delivered: Array<{ uris: string[]; pick: PhotoPick }> = [];
    const picks = new PhotoPicks({
      open: (limit) => new Promise((ok, no) => opens.push({ limit, ok, no })),
      deliver: (uris, pick) => delivered.push({ uris, pick }),
      wait: (ms, then) => timers.push({ ms, then }),
    });
    const states = () => picks.getPicks().map((pick) => pick.state);
    const start = () => picks.pick({ place: 'now', limit: 10, ...day });
    const pass = () => timers.splice(0).sort((a, b) => a.ms - b.ms).forEach((timer) => timer.then());
    return { picks, opens, timers, delivered, states, start, pass };
  }

  test('says so while photos load, then hands them over with the day they were picked for', async () => {
    const t = setup();
    t.start();
    expect(t.states()).toEqual(['opening']);
    t.timers.shift()!.then();
    expect(t.states()).toEqual(['getting']);
    t.opens[0].ok(['a', 'b']);
    await flush();
    expect(t.states()).toEqual([]);
    expect(t.delivered).toMatchObject([{ uris: ['a', 'b'], pick: { place: 'now', dateKey: '2026-12-23', mealType: 'lunch' } }]);
  });

  test('cancelling leaves nothing behind', async () => {
    const t = setup();
    t.start();
    t.opens[0].ok(null);
    await flush();
    t.pass();
    expect(t.states()).toEqual([]);
    expect(t.delivered).toEqual([]);
  });

  test('a second pick while the first loads keeps both', async () => {
    const t = setup();
    t.start();
    t.start();
    t.opens[1].ok(['b']);
    await flush();
    t.opens[0].ok(['a']);
    await flush();
    expect(t.delivered.map((entry) => entry.uris)).toEqual([['b'], ['a']]);
  });

  test('a failed pick stays until it is tried again', async () => {
    const t = setup();
    t.start();
    t.opens[0].no(new Error('iCloud'));
    await flush();
    t.pass();
    expect(t.states()).toEqual(['failed']);
    t.picks.again(t.picks.getPicks()[0].id);
    expect(t.states()).toEqual(['getting']);
    t.opens[1].ok(null);
    await flush();
    expect(t.states()).toEqual(['failed']);
    t.picks.again(t.picks.getPicks()[0].id);
    t.opens[2].ok(['a']);
    await flush();
    expect(t.states()).toEqual([]);
    expect(t.delivered[0].pick.dateKey).toBe('2026-12-23');
  });

  test('a pick with no usable photo counts as failed', async () => {
    const t = setup();
    t.start();
    t.opens[0].ok([]);
    await flush();
    expect(t.states()).toEqual(['failed']);
  });

  test('trying a slow pick again never adds the photos twice', async () => {
    const t = setup();
    t.start();
    t.pass();
    expect(t.states()).toEqual(['slow']);
    const { id } = t.picks.getPicks()[0];
    t.picks.again(id);
    t.opens[0].ok(['slow']);
    await flush();
    expect(t.delivered).toEqual([]);
    t.opens[1].ok(['again']);
    await flush();
    expect(t.delivered.map((entry) => entry.uris)).toEqual([['again']]);
    expect(t.states()).toEqual([]);
  });

  test('backing out of a second try keeps the first one going', async () => {
    const t = setup();
    t.start();
    t.pass();
    t.picks.again(t.picks.getPicks()[0].id);
    t.opens[1].ok(null);
    await flush();
    expect(t.states()).toEqual(['slow']);
    t.opens[0].ok(['a']);
    await flush();
    expect(t.delivered.map((entry) => entry.uris)).toEqual([['a']]);

    t.start();
    t.pass();
    t.picks.again(t.picks.getPicks()[0].id);
    t.opens[2].ok(['first']);
    t.opens[3].ok(null);
    await flush();
    expect(t.delivered.map((entry) => entry.uris)).toEqual([['a'], ['first']]);
  });

  test('photos for a pick that was removed are dropped', async () => {
    const t = setup();
    t.start();
    t.pass();
    t.picks.dismiss(t.picks.getPicks()[0].id);
    t.opens[0].ok(['a']);
    await flush();
    expect(t.delivered).toEqual([]);
    t.start();
    t.picks.clear();
    t.opens[1].ok(['b']);
    await flush();
    expect(t.delivered).toEqual([]);
  });
});

describe('several photos in the queue', () => {
  function setup() {
    const calls: Array<{ job: ScanJob; ok: (d: MealDraft) => void }> = [];
    let saves = 0;
    const queue = new ScanQueue({
      run: (job) => new Promise((ok) => calls.push({ job, ok })),
      explain: () => ({ problem: { title: 'x', message: 'y' }, retryInMs: null }),
      save: () => (saves += 1),
    });
    const add = (photoUris: string[], more: Partial<NewScanJob> = {}) => queue.addMany([{ photoUris, ...day, ...more }])[0];
    return { queue, calls, add, saves: () => saves };
  }

  test('nothing is counted until the question is answered', () => {
    const t = setup();
    const job = t.add(['a', 'b'], { ask: true });
    expect(t.queue.getJobs()[0].status).toBe('asking');
    t.queue.wake();
    expect(t.calls).toHaveLength(0);
    t.queue.answer(job.id, 'one');
    expect(t.calls.map((call) => call.job.photoUris)).toEqual([['a', 'b']]);
    t.queue.answer(job.id, 'separate');
    expect(t.queue.getJobs()).toHaveLength(1);
  });

  test('separate meals take its place, in order, on the same day, each a scan of its own', () => {
    const t = setup();
    t.add(['before']);
    const job = t.add(['a', 'b', 'c'], { ask: true });
    t.add(['after']);
    t.queue.answer(job.id, 'separate');
    const jobs = t.queue.getJobs();
    expect(jobs.map((entry) => entry.photoUris)).toEqual([['before'], ['a'], ['b'], ['c'], ['after']]);
    expect(jobs.every((entry) => entry.dateKey === day.dateKey && entry.mealType === 'lunch')).toBe(true);
    expect(new Set(jobs.map((entry) => entry.scanId)).size).toBe(5);
    expect(new Set(jobs.map((entry) => entry.id)).size).toBe(5);
  });

  test('an unanswered question survives closing the app', () => {
    const t = setup();
    t.add(['a', 'b'], { ask: true });
    const after = setup();
    after.queue.restore(JSON.parse(JSON.stringify(t.queue.getJobs())) as ScanJob[]);
    expect(after.queue.getJobs()[0]).toMatchObject({ status: 'asking', photoUris: ['a', 'b'] });
    expect(after.calls).toHaveLength(0);
  });

  test('ten photos are one change, not ten', () => {
    const t = setup();
    let changes = 0;
    t.queue.subscribe(() => (changes += 1));
    t.queue.addMany(Array.from({ length: 10 }, (_, i) => ({ photoUris: [`${i}`], ...day, saving: true })));
    expect(changes).toBe(1);
    expect(t.saves()).toBe(1);
  });

  test('coming back to the app changes nothing when nothing was stuck', () => {
    const t = setup();
    t.add(['a']);
    const before = t.queue.getJobs();
    t.queue.wake();
    expect(t.queue.getJobs()).toBe(before);
  });

  test('a meal closed after adding a photo keeps the photo', () => {
    const t = setup();
    const job = t.add(['a']);
    t.queue.update(job.id, { photoUris: ['a', 'side'], draft: draft('with side') });
    expect(t.queue.getJobs()[0]).toMatchObject({ photoUris: ['a', 'side'], draft: { title: 'with side' } });
  });

  describe('keeping a small copy', () => {
    function saver(t: ReturnType<typeof setup>, keep?: (uri: string, name: string) => Promise<string>) {
      const dropped: string[] = [];
      let atOnce = 0;
      let most = 0;
      const kept: string[] = [];
      const run = createPhotoSaver({
        queue: t.queue,
        keep: async (uri, name) => {
          atOnce += 1;
          most = Math.max(most, atOnce);
          await Promise.resolve();
          atOnce -= 1;
          kept.push(uri);
          return keep ? keep(uri, name) : uri.startsWith('kept/') ? uri : `kept/${uri}`;
        },
        drop: async (uri) => void dropped.push(uri),
      });
      t.queue.subscribe(run);
      return { run, dropped, kept, most: () => most };
    }

    test('one photo at a time, and each meal starts as soon as its own photo is ready', async () => {
      const t = setup();
      const s = saver(t);
      t.queue.addMany(['1', '2', '3'].map((uri) => ({ photoUris: [uri], ...day, saving: true })));
      expect(t.calls).toHaveLength(0);
      expect(t.queue.getJobs().map((job) => job.photoUris[0])).toEqual(['1', '2', '3']);
      await flush();
      await flush();
      expect(s.most()).toBe(1);
      expect(s.kept).toEqual(['1', '2', '3']);
      expect(t.calls[0].job.photoUris).toEqual(['kept/1']);
      expect(t.queue.getJobs().some((job) => job.saving)).toBe(false);
    });

    test('splitting a meal while its photos are being copied loses none', async () => {
      const t = setup();
      saver(t);
      const job = t.add(['a', 'b'], { ask: true, saving: true });
      t.queue.answer(job.id, 'separate');
      await flush();
      await flush();
      expect(t.queue.getJobs().map((entry) => entry.photoUris)).toEqual([['kept/a'], ['kept/b']]);
      expect(t.calls).toHaveLength(2);
    });

    test('a photo that can’t be copied is still counted from the original', async () => {
      const t = setup();
      saver(t, () => Promise.reject(new Error('disk full')));
      t.add(['a'], { saving: true });
      await flush();
      expect(t.calls[0].job.photoUris).toEqual(['a']);
    });

    test('a copy finished after the meal was deleted is thrown away', async () => {
      const t = setup();
      const s = saver(t);
      const job = t.add(['a'], { saving: true });
      t.queue.remove(job.id);
      await flush();
      expect(s.dropped).toEqual(['kept/a']);
      expect(t.queue.getJobs()).toEqual([]);
    });
  });
});

describe('closing with something unfinished', () => {
  const base = { settled: false, photos: 1, queuedPhotos: null, analysing: false, running: false, hasDraft: false, uncounted: false };
  test('nothing with a photo is ever dropped without being asked for', () => {
    expect(leftoverOnClose({ ...base, analysing: true, running: true })).toBe('running');
    expect(leftoverOnClose({ ...base, hasDraft: true })).toBe('draft');
    expect(leftoverOnClose({ ...base, uncounted: true })).toBe('again');
    expect(leftoverOnClose({ ...base, hasDraft: true, uncounted: true })).toBe('draft');
  });
  test('saved, discarded, typed and untouched meals leave nothing', () => {
    expect(leftoverOnClose({ ...base, settled: true, hasDraft: true })).toBe('none');
    expect(leftoverOnClose({ ...base, photos: 0, hasDraft: true })).toBe('none');
    expect(leftoverOnClose(base)).toBe('none');
  });
  test('a meal opened from Today is already there, unless it gained a photo', () => {
    expect(leftoverOnClose({ ...base, queuedPhotos: 1, hasDraft: true })).toBe('none');
    expect(leftoverOnClose({ ...base, queuedPhotos: 1, photos: 2, hasDraft: true })).toBe('update');
  });
});

describe('photo work takes turns', () => {
  test('one after another, with a breath in between, and a failure blocks nobody', async () => {
    const log: string[] = [];
    const job = (name: string, fail = false) => () =>
      new Promise<string>((ok, no) => {
        log.push(`start ${name}`);
        setTimeout(() => {
          log.push(`end ${name}`);
          if (fail) no(new Error(name));
          else ok(name);
        }, 1);
      });
    const results = Promise.allSettled([oneAtATime(job('a')), oneAtATime(job('b', true)), oneAtATime(job('c'))]);
    expect((await results).map((entry) => entry.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });
});

describe('the copy kept on the phone', () => {
  const files: string[] = [];
  let shrinks: Array<{ source: string; bounds: unknown }> = [];
  let broken = false;
  beforeEach(() => {
    jest.resetModules();
    files.length = 0;
    shrinks = [];
    broken = false;
    jest.doMock('expo-file-system/legacy', () => ({
      documentDirectory: 'file:///docs/',
      makeDirectoryAsync: async () => undefined,
      moveAsync: async ({ from, to }: { from: string; to: string }) => void files.push(`move ${from} ${to}`),
      copyAsync: async ({ from, to }: { from: string; to: string }) => void files.push(`copy ${from} ${to}`),
      deleteAsync: async () => undefined,
    }), { virtual: true });
    jest.doMock('expo-image-manipulator', () => ({
      SaveFormat: { JPEG: 'jpeg' },
      ImageManipulator: {
        manipulate: (source: string, bounds: unknown) => {
          shrinks.push({ source, bounds });
          return {
            renderAsync: async () => {
              if (broken) throw new Error('unreadable');
              return { release: () => undefined, saveAsync: async () => ({ uri: 'file:///cache/small.jpg', width: 1200, height: 1600 }) };
            },
            release: () => undefined,
          };
        },
      },
    }), { virtual: true });
  });
  afterEach(() => void jest.dontMock('expo-file-system/legacy').dontMock('expo-image-manipulator'));

  test('is a small JPEG, whatever came from the album', async () => {
    const { keepMealPhoto } = await import('../src/services/mealPhotos');
    expect(await keepMealPhoto('file:///cache/IMG.HEIC', 'job_1')).toBe('file:///docs/meal_photos/job_1.jpg');
    expect(shrinks).toEqual([{ source: 'file:///cache/IMG.HEIC', bounds: { maxWidth: 1600, maxHeight: 1600 } }]);
    expect(files).toEqual(['move file:///cache/small.jpg file:///docs/meal_photos/job_1.jpg']);
    expect(await keepMealPhoto('file:///docs/meal_photos/job_1.jpg', 'meal')).toBe('file:///docs/meal_photos/job_1.jpg');
    expect(shrinks).toHaveLength(1);
  });

  test('is the original when it can’t be made smaller', async () => {
    broken = true;
    const { keepMealPhoto } = await import('../src/services/mealPhotos');
    expect(await keepMealPhoto('file:///cache/a.jpg', 'job_2')).toBe('file:///docs/meal_photos/job_2.jpg');
    expect(files).toEqual(['copy file:///cache/a.jpg file:///docs/meal_photos/job_2.jpg']);
  });
});

test('a photo that can’t be opened says so, on both screens', () => {
  const error = new AiEngineError('Add a meal description, a photo, or a barcode before analysing.', { code: 'empty_input' });
  const context = { hasPhotos: true, paid: false, tries: 1 };
  expect(explainScanError(error, context)).toMatchObject({ title: 'Couldn’t open this photo', isRetryable: true });
  expect(explainQueuedScan(error, context)).toMatchObject({
    retryInMs: 4_000,
    problem: { title: 'Couldn’t open this photo', retryOnOpen: true },
  });
  expect(explainScanError(new AiEngineError('no food', { code: 'no_food_found' }), context).noFood).toBe(true);
});
