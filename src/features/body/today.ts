/** Today against this person's own last 28 days, in one plain sentence. Never a score. */
import { MIN_USUAL_DAYS, placeIn, usualRange, between, USUAL_DAYS, type Place, type UsualRange } from './baseline';
import type { BodyHistory } from './history';
import { metricById, type MetricId } from './metrics';

/** The last-resort heart reading is only there when there's no resting heart rate, so the two never both speak. */
const SIGNALS = ['restingHr', 'sleepHr', 'hrv', 'sleep'] as const satisfies readonly MetricId[];
type SignalId = (typeof SIGNALS)[number];

export interface Signal {
  id: SignalId;
  value: number;
  range: UsualRange;
  place: Place;
  far: boolean;
}

export type BodyToday =
  | { state: 'ready'; tone: 'usual' | 'easy' | 'note'; headline: string; detail: string | null; signals: Signal[]; days: number }
  /** Numbers are coming in, but not enough to compare yet. */
  | { state: 'learning'; line: string; have: number }
  /** There is a usual range, but nothing for today yet. */
  | { state: 'waiting'; line: string }
  /** No heart or sleep data at all, for example an iPhone with no watch. */
  | { state: 'none' };

/** The side that usually goes with a harder day. */
const HARD: Record<SignalId, Place> = { restingHr: 'above', sleepHr: 'above', hrv: 'below', sleep: 'below' };
const PHRASE: Record<SignalId, Record<'above' | 'below', string>> = {
  restingHr: { above: 'your resting heart rate is higher', below: 'your resting heart rate is lower' },
  sleepHr: { above: 'your lowest heart rate asleep was higher', below: 'your lowest heart rate asleep was lower' },
  hrv: { above: 'your heart rate variability is higher', below: 'your heart rate variability is lower' },
  sleep: { above: 'you slept longer', below: 'you slept less' },
};
const SAME: Record<SignalId, string> = {
  restingHr: 'Your resting heart rate is in your usual range.',
  sleepHr: 'Your lowest heart rate asleep was in your usual range.',
  hrv: 'Your heart rate variability is in your usual range.',
  sleep: 'You slept about as long as usual.',
};

const listed = (parts: string[]) => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const phraseFor = (signal: Signal) => PHRASE[signal.id][signal.place === 'above' ? 'above' : 'below'];

export function bodyToday(history: BodyHistory, today: string): BodyToday {
  const signals: Signal[] = [];
  let hasUsual = false;
  let any = false;
  /** Finished days so far, counted the way the rows count them. */
  let have = 0;
  for (const id of SIGNALS) {
    const days = history.series[id]?.comparable ?? [];
    any ||= between(days, today, 0, USUAL_DAYS).length > 0;
    have = Math.max(have, between(days, today, 1, USUAL_DAYS).length);
    const metric = metricById(id);
    const range = usualRange(days, today, metric);
    if (!range) continue;
    hasUsual = true;
    const now = days.find((day) => day.dateKey === today);
    if (now) signals.push({ id, value: now.value, range, ...placeIn(now.value, range, metric.decimals) });
  }
  if (!any) return { state: 'none' };
  if (!hasUsual) {
    return {
      state: 'learning',
      have,
      line: `Getting to know your usual: ${have} of ${MIN_USUAL_DAYS} days so far. Wear your watch or band to sleep and this fills in by itself.`,
    };
  }
  if (signals.length === 0) {
    const garmin = SIGNALS.some((id) => history.series[id]?.source === 'Garmin Connect');
    return {
      state: 'waiting',
      line: garmin ? 'Nothing from last night yet. Open Garmin Connect to send it over.' : 'Nothing from last night yet. It appears here once your watch or band has synced.',
    };
  }

  const days = Math.max(...signals.map((signal) => signal.range.days));
  const hard = signals.filter((signal) => signal.place === HARD[signal.id]);
  const other = signals.filter((signal) => signal.place !== 'within' && signal.place !== HARD[signal.id]);
  const far = hard.some((signal) => signal.far);
  const rest = signals.length - hard.length - other.length;
  const same = rest === 0 ? null : signals.length === 1 ? null : 'Everything else is in your usual range.';

  if (hard.length === 0 && other.length === 0) {
    return { state: 'ready', tone: 'usual', headline: signals.length === 1 ? SAME[signals[0].id] : 'You’re in your usual range today.', detail: null, signals, days };
  }
  const headline = sentence(`${listed((hard.length > 0 ? hard : other).map(phraseFor))} than usual.`);
  if (hard.length >= 2 || far) {
    return {
      state: 'ready', tone: 'easy', headline, signals, days,
      detail: far ? 'That’s well outside your usual, so an easier day could suit you.' : 'An easier day could suit you.',
    };
  }
  return { state: 'ready', tone: 'note', headline, detail: hard.length > 0 && other.length > 0 ? sentence(`${listed(other.map(phraseFor))}.`) : same, signals, days };
}

/** The one line for the Today tab, only when it's worth someone's attention. */
export function todayNote(today: BodyToday): string | null {
  return today.state === 'ready' && today.tone === 'easy' ? `${today.headline} An easier day could suit you.` : null;
}
