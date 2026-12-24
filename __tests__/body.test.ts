import { describe, expect, it } from '@jest/globals';
import { addDaysToDateKey } from '../src/db/repository';
import { byWeek, placeIn, trendChange, usualRange, weekAverage, type DayValue } from '../src/features/body/baseline';
import { oneDeviceSleep, pickSource, withLoggedWeights, type BodyHistory, type SourceDay } from '../src/features/body/history';
import { asHours, metricById, METRICS, withUnit } from '../src/features/body/metrics';
import { dayOfBucket, sgtTime } from '../src/features/body/reader';
import { lowestAsleep, nightsFrom, nightsPerDevice, SLEEP_VALUE, type SleepSample } from '../src/features/body/sleep';
import { groupRows, rowFor } from '../src/features/body/summary';
import { bodyToday, todayNote } from '../src/features/body/today';
import { weekLines, type WeekInput } from '../src/features/body/week';

const TODAY = '2026-12-24';
const ago = (n: number) => addDaysToDateKey(TODAY, -n);
/** values[0] is `from` days ago, then one a day. */
const run = (from: number, values: number[]): DayValue[] => values.map((value, i) => ({ dateKey: ago(from - i), value }));
const rhr = metricById('restingHr');
const hrv = metricById('hrv');
const series = (days: DayValue[], source = 'Watch') => ({ days, comparable: days, source });
const history = (parts: BodyHistory['series']): BodyHistory => ({ series: parts, nights: [], nightsFrom: ago(37), full: true });
/** 28 ordinary days before today, wobbling by one either side. */
const steady = (mid: number, wobble = 1) => run(28, Array.from({ length: 28 }, (_, i) => mid + ((i % 3) - 1) * wobble));

describe('usual range', () => {
  it('is the median of the 28 days before today, and one odd day barely moves it', () => {
    const calm = usualRange(steady(55), TODAY, rhr)!;
    expect(calm).toMatchObject({ mid: 55, low: 53, high: 57, days: 28 });
    const spiked = steady(55).map((day, i) => (i === 10 ? { ...day, value: 95 } : day));
    expect(usualRange(spiked, TODAY, rhr)).toMatchObject({ mid: 55, low: 53, high: 57 });
  });
  it('leaves today out, and days older than 28', () => {
    const days = [...run(60, Array(30).fill(80)), ...steady(55), { dateKey: TODAY, value: 90 }];
    expect(usualRange(days, TODAY, rhr)).toMatchObject({ mid: 55, days: 28 });
  });
  it('needs 14 days', () => {
    expect(usualRange(steady(55).slice(-13), TODAY, rhr)).toBeNull();
    expect(usualRange(steady(55).slice(-14), TODAY, rhr)?.days).toBe(14);
  });
  it('stretches further up than down for heart rate variability', () => {
    const range = usualRange(run(28, Array.from({ length: 28 }, (_, i) => [30, 40, 50, 65, 85][i % 5])), TODAY, hrv)!;
    expect(range.high - range.mid).toBeGreaterThan(range.mid - range.low);
    expect(range.low).toBeGreaterThan(0);
  });
  it('never goes past 100%', () => {
    const range = usualRange(steady(98, 2), TODAY, metricById('oxygen'))!;
    expect(range.high).toBe(100);
    expect(range.farHigh).toBe(100);
  });
  it('compares the number people see, not the hidden decimals', () => {
    const range = usualRange(steady(55), TODAY, rhr)!;
    expect(placeIn(57.4, range, 0)).toEqual({ place: 'within', far: false });
    expect(placeIn(58, range, 0)).toEqual({ place: 'above', far: false });
    expect(placeIn(60, range, 0)).toEqual({ place: 'above', far: false });
    expect(placeIn(63, range, 0)).toEqual({ place: 'above', far: true });
  });
});

describe('averages and trends', () => {
  it('stops at yesterday for totals, since today is not over', () => {
    const days = run(7, [10, 10, 10, 10, 10, 10, 10, 1]);
    expect(weekAverage(days, TODAY, true)).toBe(10);
    expect(weekAverage(days, TODAY)).toBeCloseTo((10 * 6 + 1) / 7);
    expect(weekAverage(days.slice(-2), TODAY)).toBeNull();
  });
  it('says nothing from a few points, and calls a small wobble the same', () => {
    const vo2 = metricById('vo2');
    const before = [{ dateKey: ago(100), value: 40 }, { dateKey: ago(90), value: 40.2 }, { dateKey: ago(80), value: 39.8 }];
    const now = [{ dateKey: ago(20), value: 42 }, { dateKey: ago(10), value: 42.2 }, { dateKey: ago(2), value: 42.4 }];
    expect(trendChange([...before, ...now], TODAY, vo2)?.change).toBe(2.2);
    expect(trendChange([...before, ...now.slice(1)], TODAY, vo2)).toBeNull();
    expect(trendChange([...before, ...now.map((day) => ({ ...day, value: 40.3 }))], TODAY, vo2)?.change).toBe(0);
  });
  it('groups a year into weeks', () => {
    expect(byWeek(run(13, [1, 1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3, 3, 3]), ago(13))).toEqual([{ dateKey: ago(13), value: 1 }, { dateKey: ago(6), value: 3 }]);
  });
});

/* ---------------------------------- sleep --------------------------------- */

const sleep = (from: string, to: string, value: number = SLEEP_VALUE.asleep, sourceId = 'watch'): SleepSample => ({
  start: new Date(`${from}:00+08:00`), end: new Date(`${to}:00+08:00`), value, sourceId, source: sourceId,
});

describe('nights', () => {
  it('belongs to the Singapore day the person woke up, across midnight', () => {
    const [night, ...rest] = nightsFrom([
      sleep('2026-12-23T23:10', '2026-12-24T01:00', SLEEP_VALUE.core),
      sleep('2026-12-24T01:00', '2026-12-24T02:00', SLEEP_VALUE.deep),
      sleep('2026-12-24T02:00', '2026-12-24T02:20', SLEEP_VALUE.awake),
      sleep('2026-12-24T02:20', '2026-12-24T06:30', SLEEP_VALUE.rem),
      sleep('2026-12-24T06:30', '2026-12-24T07:00', SLEEP_VALUE.awake),
    ]);
    expect(rest).toEqual([]);
    expect(night).toMatchObject({ dateKey: TODAY, asleepMin: 420, awakeMin: 20, stages: { core: 110, deep: 60, rem: 250 } });
    expect(night.end.toISOString()).toBe('2026-12-23T22:30:00.000Z');
  });
  it('never counts "in bed" as sleep', () => {
    expect(nightsFrom([sleep('2026-12-23T22:00', '2026-12-24T07:00', SLEEP_VALUE.inBed)])).toEqual([]);
  });
  it('uses one device when two tracked the night', () => {
    const watch = [sleep('2026-12-23T23:00', '2026-12-24T03:00', SLEEP_VALUE.core), sleep('2026-12-24T03:00', '2026-12-24T06:00', SLEEP_VALUE.rem)];
    const ring = [sleep('2026-12-23T22:50', '2026-12-24T06:20', SLEEP_VALUE.asleep, 'ring')];
    const [night, ...rest] = nightsFrom([...ring, ...watch]);
    expect(rest).toEqual([]);
    expect(night).toMatchObject({ asleepMin: 420, source: 'watch' });
    // The watch ran flat at 1am, so the ring knows more.
    expect(nightsFrom([sleep('2026-12-23T23:00', '2026-12-24T01:00', SLEEP_VALUE.core), ...ring])[0]).toMatchObject({ asleepMin: 450, source: 'ring', stages: null });
  });
  it('counts overlapping records from one device once, and trusts its stages over a whole-night block', () => {
    const [night] = nightsFrom([
      sleep('2026-12-24T00:00', '2026-12-24T06:00'),
      sleep('2026-12-24T00:00', '2026-12-24T04:00', SLEEP_VALUE.core),
      sleep('2026-12-24T03:00', '2026-12-24T05:00', SLEEP_VALUE.core),
      sleep('2026-12-24T05:00', '2026-12-24T05:30', SLEEP_VALUE.awake),
      sleep('2026-12-24T05:30', '2026-12-24T06:00', SLEEP_VALUE.rem),
    ]);
    expect(night).toMatchObject({ asleepMin: 330, awakeMin: 30, stages: { core: 300, rem: 30 } });
  });
  it('keeps naps out of the night', () => {
    const night = sleep('2026-12-23T23:30', '2026-12-24T06:30');
    expect(nightsFrom([night, sleep('2026-12-24T14:00', '2026-12-24T15:30')]).map((n) => n.asleepMin)).toEqual([420]);
    expect(nightsFrom([sleep('2026-12-24T14:00', '2026-12-24T15:30')])).toEqual([]);
  });
  it('still counts a short bad night, and a day sleep after a night shift', () => {
    expect(nightsFrom([sleep('2026-12-24T03:30', '2026-12-24T05:45')])[0].asleepMin).toBe(135);
    expect(nightsFrom([sleep('2026-12-24T09:00', '2026-12-24T15:00')])[0]).toMatchObject({ dateKey: TODAY, asleepMin: 360 });
  });
  it('finds the lowest half hour asleep only when most of the night was measured', () => {
    const nights = nightsFrom([sleep('2026-12-23T23:00', '2026-12-24T06:00')]);
    const bucket = (time: string, value: number) => ({ start: new Date(`${time}:00+08:00`), value, sourceId: 'garmin', source: 'Garmin Connect' });
    const all = Array.from({ length: 14 }, (_, i) => ({ ...bucket('2026-12-23T23:00', i === 8 ? 47 : 55), start: new Date(+new Date('2026-12-23T23:00:00+08:00') + i * 1_800_000) }));
    // Awake and lower than that would be wrong to use.
    expect(lowestAsleep(nights, [bucket('2026-12-23T21:00', 40), ...all])).toEqual([{ dateKey: TODAY, value: 47, sourceId: 'garmin', source: 'Garmin Connect' }]);
    expect(lowestAsleep(nights, all.slice(0, 5))).toEqual([]);
  });
});

/* --------------------------------- devices -------------------------------- */

const from = (sourceId: string, days: DayValue[]): SourceDay[] => days.map((day) => ({ ...day, sourceId, source: sourceId }));

describe('one device at a time', () => {
  it('never averages a watch with a ring', () => {
    const picked = pickSource([...from('watch', steady(55)), ...from('ring', steady(48).slice(-10))], TODAY)!;
    expect(picked.source).toBe('watch');
    expect(picked.days.every((day) => day.value >= 54)).toBe(true);
  });
  it('shows an old device only before the new one, and leaves it out of the usual range', () => {
    const picked = pickSource([...from('old', run(60, Array(45).fill(70))), ...from('new', run(20, Array(21).fill(55)))], TODAY)!;
    expect(picked.source).toBe('new');
    expect(picked.days.filter((day) => day.value === 70)).toHaveLength(40);
    expect(usualRange(picked.comparable, TODAY, rhr)?.mid).toBe(55);
  });
  it('compares overnight HRV with overnight HRV', () => {
    const rows = steady(50).flatMap((day) => [{ ...day, sourceId: 'w', source: 'w', night: true }, { ...day, value: 20, sourceId: 'w', source: 'w', night: false }]);
    expect(pickSource(rows, TODAY)!.days.every((day) => day.value >= 49)).toBe(true);
    // Never worn to bed: daytime is all there is.
    expect(pickSource(rows.filter((row) => !row.night), TODAY)!.days.every((day) => day.value === 20)).toBe(true);
  });
  it('keeps sleep to one device too, and leaves out a night it only half saw', () => {
    const night = (n: number, hours: number, id: string) => {
      const start = new Date(`${ago(n)}T00:00:00+08:00`);
      return { start, end: new Date(+start + hours * 3_600_000), value: SLEEP_VALUE.asleep, sourceId: id, source: id };
    };
    const watch = Array.from({ length: 28 }, (_, i) => night(i, i === 3 ? 2 : 7, 'watch'));
    const ring = Array.from({ length: 20 }, (_, i) => night(i, 7.75, 'ring'));
    const { nights, series: sleepDays } = oneDeviceSleep(nightsPerDevice([...ring, ...watch]), TODAY);
    expect(new Set(nights.map((n) => n.source))).toEqual(new Set(['watch']));
    expect(sleepDays?.days.every((d) => d.value === 420)).toBe(true);
    expect(nights.map((n) => n.dateKey)).not.toContain(ago(3));
    expect(nights).toHaveLength(27);
  });
  it('drops zeros and nonsense', () => {
    expect(pickSource(from('w', [{ dateKey: TODAY, value: 0 }, { dateKey: ago(1), value: NaN }]), TODAY)).toBeNull();
  });
  it('lets a typed weight win over the scale, and fills days Health lacks', () => {
    const merged = withLoggedWeights(series([{ dateKey: ago(1), value: 70.4 }]), [
      { dateKey: ago(1), weightKg: 70 }, { dateKey: ago(3), weightKg: 71, source: 'health' },
    ], TODAY)!;
    expect(merged.days).toEqual([{ dateKey: ago(3), value: 71 }, { dateKey: ago(1), value: 70 }]);
  });
});

describe('days in Singapore', () => {
  it('puts buckets on the right day whatever the phone thinks', () => {
    expect(sgtTime(TODAY).toISOString()).toBe('2026-12-23T16:00:00.000Z');
    expect(dayOfBucket(sgtTime(TODAY), undefined)).toEqual({ dateKey: TODAY });
    expect(dayOfBucket(sgtTime(TODAY, -12), 'night')).toEqual({ dateKey: TODAY });
    expect(dayOfBucket(sgtTime(TODAY, -2), 'halves')).toEqual({ dateKey: TODAY, night: true });
    expect(dayOfBucket(sgtTime(TODAY, 10), 'halves')).toEqual({ dateKey: TODAY, night: false });
  });
});

/* ---------------------------------- today --------------------------------- */

describe('today', () => {
  const withToday = (days: DayValue[], value: number) => series([...days, { dateKey: TODAY, value }]);
  const nights = steady(440, 15);

  it('is calm on an ordinary day', () => {
    const today = bodyToday(history({ restingHr: withToday(steady(55), 56), hrv: withToday(steady(50), 51), sleep: withToday(nights, 450) }), TODAY);
    expect(today).toMatchObject({ state: 'ready', tone: 'usual', headline: 'You’re in your usual range today.', days: 28 });
    expect(todayNote(today)).toBeNull();
  });
  it('suggests an easier day when two point the same way', () => {
    const today = bodyToday(history({ restingHr: withToday(steady(55), 59), sleep: withToday(nights, 370) }), TODAY);
    expect(today).toMatchObject({ tone: 'easy', headline: 'Your resting heart rate is higher and you slept less than usual.', detail: 'An easier day could suit you.' });
    expect(todayNote(today)).toBe('Your resting heart rate is higher and you slept less than usual. An easier day could suit you.');
  });
  it('mentions one short night without making anything of it', () => {
    const today = bodyToday(history({ restingHr: withToday(steady(55), 55), sleep: withToday(nights, 395) }), TODAY);
    expect(today).toMatchObject({ tone: 'note', headline: 'You slept less than usual.', detail: 'Everything else is in your usual range.' });
    expect(todayNote(today)).toBeNull();
  });
  it('says so calmly when something is far off', () => {
    const today = bodyToday(history({ restingHr: withToday(steady(55), 70) }), TODAY);
    expect(today).toMatchObject({ tone: 'easy', detail: 'That’s well outside your usual, so an easier day could suit you.' });
  });
  it('works for a Garmin with no HRV and no resting heart rate', () => {
    const today = bodyToday(history({ sleepHr: withToday(steady(50), 56), sleep: withToday(nights, 440) }), TODAY);
    expect(today).toMatchObject({ headline: 'Your lowest heart rate asleep was higher than usual.' });
  });
  it('says what is missing instead of guessing', () => {
    expect(bodyToday(history({}), TODAY)).toEqual({ state: 'none' });
    expect(bodyToday(history({ steps: series(steady(8000)) }), TODAY)).toEqual({ state: 'none' });
    expect(bodyToday(history({ restingHr: series(steady(55).slice(-4)) }), TODAY)).toMatchObject({ state: 'learning', have: 4 });
    expect(bodyToday(history({ restingHr: series(steady(55)) }), TODAY)).toMatchObject({ state: 'waiting' });
    expect(bodyToday(history({ sleep: series(steady(440), 'Garmin Connect') }), TODAY)).toMatchObject({ line: expect.stringContaining('Open Garmin Connect') });
  });
});

describe('rows', () => {
  it('shows only what has data, and hides extras behind "more"', () => {
    const groups = groupRows(history({ steps: series(steady(8000)), restingHr: series(steady(55)), walkingHr: series(steady(100)), hrRecovery: series(steady(30)), waist: series([{ dateKey: ago(200), value: 80 }]) }), TODAY);
    expect(groups.map((group) => [group.group, group.main.length, group.more.length])).toEqual([['Heart', 1, 2], ['Movement', 1, 0]]);
  });
  it('never calls a half-finished day low', () => {
    const row = rowFor(metricById('steps'), series([...steady(8000, 500), { dateKey: TODAY, value: 900 }]), TODAY);
    expect(row.compare).toBeNull();
    expect(row.when).toBe('Today so far');
    expect(row.lines[0]).toBe('7-day average 7,929');
  });
  it('writes units people know', () => {
    expect(withUnit(metricById('oxygen'), 97.2)).toBe('97%');
    expect(withUnit(metricById('sleep'), 441)).toBe('7h 21m');
    expect(asHours(59.6)).toBe('1h 0m');
  });
});

/* ---------------------------------- week ---------------------------------- */

describe('this week', () => {
  const food = (n: number, protein = 120, calories = 1900) => Array.from({ length: n }, (_, i) => ({ dateKey: ago(i + 1), calories, proteinG: protein + (i % 2 ? -30 : 0) }));
  const base: WeekInput = { today: TODAY, history: null, food: [], goals: { caloriesKcal: 1900, proteinG: 110 }, weights: [], sessions: [] };
  const lines = (part: Partial<WeekInput>) => weekLines({ ...base, ...part }).map((line) => line.text);

  it('says nothing without enough days', () => {
    expect(lines({})).toEqual([]);
    expect(lines({ food: food(3) })).toEqual([]);
    expect(lines({ weights: run(9, [70, 70, 70, 70, 70]) })).toEqual([]);
    expect(lines({ history: history({ sleep: series(run(3, [400, 400, 400, 400])), vo2: series(run(20, [40, 41])) }) })).toEqual([]);
  });
  it('counts protein days, today left out', () => {
    expect(lines({ food: [...food(6), { dateKey: TODAY, calories: 10, proteinG: 1 }] })).toEqual(['You reached your protein goal on 3 of the 6 days you logged food, averaging 105g a day.']);
  });
  it('puts weight beside food without saying one caused the other', () => {
    const weights = Array.from({ length: 10 }, (_, i) => ({ dateKey: ago(27 - i * 3), value: 72 - i * 0.18 }));
    expect(lines({ weights, food: food(20, 0), goals: { caloriesKcal: 1900, proteinG: 0 } })).toEqual(['Your weight is going down about 0.4 kg a week. On days with most of your food logged, you ate about 1,900 kcal.']);
    expect(lines({ weights: weights.map((day) => ({ ...day, value: 70 })) })).toEqual(['Your weight is holding steady, over 10 weigh-ins in the last 4 weeks.']);
  });
  it('compares sleep with the four weeks before, not with itself', () => {
    const slept = [...run(34, Array(28).fill(440)), ...run(6, Array(7).fill(400))];
    expect(lines({ history: history({ sleep: series(slept) }) })).toEqual(['You slept 6h 40m a night on average, 40m less than the four weeks before.']);
    expect(lines({ history: history({ sleep: series(slept.slice(-7)) }) })).toEqual(['You slept 6h 40m a night on average, over 7 nights.']);
  });
  it('adds up training, and only compares after four weeks of it', () => {
    const session = (n: number) => ({ dateKey: ago(n), durationMin: 45 });
    expect(lines({ sessions: [1, 3, 5].map(session) })).toEqual(['You trained 3 times, 2h 15m in total.']);
    expect(lines({ sessions: [1, 3, 9, 12, 16, 19, 23, 26, 30, 35].map(session) })).toEqual(['You trained twice, 1h 30m in total. The four weeks before averaged 2 a week.']);
    // Thirty days in, there aren't four whole weeks to average yet.
    expect(lines({ sessions: [1, 3, 9, 12, 16, 19, 23, 26, 30].map(session) })).toEqual(['You trained twice, 1h 30m in total.']);
  });
  it('mentions a real change in cardio fitness', () => {
    const vo2 = [...run(100, [40, 40, 40]), ...run(20, [42, 42, 42])];
    expect(lines({ history: history({ vo2: series(vo2) }) })).toEqual(['Your cardio fitness estimate is 2.0 higher than three months ago.']);
  });
  it('stops at four', () => {
    const slept = series([...run(34, Array(28).fill(440)), ...run(6, Array(7).fill(400))]);
    const weights = Array.from({ length: 10 }, (_, i) => ({ dateKey: ago(27 - i * 3), value: 72 }));
    const full = history({ sleep: slept, restingHr: series([...run(34, Array(28).fill(60)), ...run(6, Array(7).fill(55))]), vo2: series([...run(100, [40, 40, 40]), ...run(20, [42, 42, 42])]) });
    expect(lines({ history: full, food: food(20), weights, sessions: [{ dateKey: ago(1), durationMin: 30 }] })).toHaveLength(4);
  });
});

describe('the words', () => {
  it('never judge health or sound like a doctor', () => {
    const copy = METRICS.map((metric) => `${metric.name} ${metric.what} ${metric.moves}`).join(' ');
    expect(copy).not.toMatch(/healthy|abnormal|\bnormal|readiness|recovery score|diagnos|dangerous|—/i);
  });
});
