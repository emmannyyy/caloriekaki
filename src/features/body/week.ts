/**
 * "This week": a few true sentences joining food, training and body data.
 * Each rule has a minimum number of days and says nothing below it. They
 * describe what happened and never say one thing caused another.
 *
 * The week is the last 7 finished days, so today's half-logged meals don't count.
 */
import { addDaysToDateKey } from '../../db/repository';
import type { WorkoutSession } from '../../types';
import { between, mean, trendChange, usualRange, type DayValue } from './baseline';
import type { BodyHistory } from './history';
import { asHours, metricById } from './metrics';

export interface WeekInput {
  today: string;
  history: BodyHistory | null;
  /** One entry per day with food logged. */
  food: ReadonlyArray<{ dateKey: string; calories: number; proteinG: number }>;
  goals: { caloriesKcal: number; proteinG: number };
  weights: readonly DayValue[];
  sessions: ReadonlyArray<Pick<WorkoutSession, 'dateKey' | 'durationMin'>>;
}

export interface WeekLine {
  id: 'sleep' | 'restingHr' | 'protein' | 'weight' | 'training' | 'fitness';
  text: string;
}

export const MAX_LINES = 4;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const inWeek = <T extends { dateKey: string }>(rows: readonly T[], today: string, to = 1, from = 7) =>
  between(rows as unknown as DayValue[], today, to, from) as unknown as T[];

function proteinLine({ food, goals, today }: WeekInput): string | null {
  const days = inWeek(food, today);
  if (days.length < 4 || goals.proteinG <= 0) return null;
  const hit = days.filter((day) => day.proteinG >= goals.proteinG).length;
  const average = Math.round(mean(days.map((day) => day.proteinG)));
  return `You reached your protein goal on ${hit} of the ${days.length} days you logged food, averaging ${average}g a day.`;
}

/** Kilos a week through the weigh-ins, by least squares. */
export function weeklySlope(weights: readonly DayValue[]): number {
  const x = weights.map((day) => Date.parse(`${day.dateKey}T00:00:00Z`) / 86_400_000);
  const meanX = mean(x);
  const meanY = mean(weights.map((day) => day.value));
  const top = weights.reduce((sum, day, i) => sum + (x[i] - meanX) * (day.value - meanY), 0);
  const bottom = x.reduce((sum, value) => sum + (value - meanX) ** 2, 0);
  return bottom === 0 ? 0 : (top / bottom) * 7;
}

function weightLine({ weights, food, goals, today }: WeekInput): string | null {
  const recent = inWeek(weights, today, 0, 27);
  if (recent.length < 5) return null;
  const span = (Date.parse(recent[recent.length - 1].dateKey) - Date.parse(recent[0].dateKey)) / 86_400_000;
  if (span < 13) return null;
  const rate = weeklySlope(recent);
  // Half-logged days would make the average look lower than what was eaten.
  const eaten = inWeek(food, today, 1, 28).filter((day) => day.dateKey >= recent[0].dateKey && day.calories >= goals.caloriesKcal * 0.5);
  const direction = Math.abs(rate) < 0.1 ? 'Your weight is holding steady' : `Your weight is going ${rate < 0 ? 'down' : 'up'} about ${Math.abs(rate).toFixed(1)} kg a week`;
  if (eaten.length < 10) return `${direction}, over ${count(recent.length, 'weigh-in')} in the last 4 weeks.`;
  const kcal = Math.round(mean(eaten.map((day) => day.calories)) / 10) * 10;
  return `${direction}. On days with most of your food logged, you ate about ${kcal.toLocaleString('en-SG')} kcal.`;
}

function sleepLine({ history, today }: WeekInput): string | null {
  const days = history?.series.sleep?.comparable ?? [];
  const week = inWeek(days, today, 0, 6);
  if (week.length < 5) return null;
  const average = mean(week.map((day) => day.value));
  const usual = usualRange(days, today, metricById('sleep'), 7);
  const start = `You slept ${asHours(average)} a night on average`;
  if (!usual) return `${start}, over ${week.length} nights.`;
  const gap = Math.round(average - usual.mid);
  if (Math.abs(gap) < 20) return `${start}, about the same as the four weeks before.`;
  return `${start}, ${asHours(Math.abs(gap))} ${gap < 0 ? 'less' : 'more'} than the four weeks before.`;
}

function restingHrLine({ history, today }: WeekInput): string | null {
  const days = history?.series.restingHr?.comparable ?? [];
  const week = inWeek(days, today, 0, 6);
  const usual = usualRange(days, today, metricById('restingHr'), 7);
  if (week.length < 5 || !usual) return null;
  const average = Math.round(mean(week.map((day) => day.value)));
  const gap = average - Math.round(usual.mid);
  if (Math.abs(gap) < 2) return null;
  return `Your resting heart rate averaged ${average} bpm, ${Math.abs(gap)} ${gap < 0 ? 'lower' : 'higher'} than the four weeks before.`;
}

function trainingLine({ sessions, today }: WeekInput): string | null {
  const week = inWeek(sessions, today);
  const before = inWeek(sessions, today, 8, 35);
  if (week.length === 0 && before.length < 4) return null;
  const minutes = week.reduce((sum, session) => sum + Math.max(0, session.durationMin || 0), 0);
  const did = week.length === 0 ? 'You had no workouts' : `You trained ${week.length === 1 ? 'once' : week.length === 2 ? 'twice' : `${week.length} times`}, ${asHours(minutes)} in total`;
  // Someone who started two weeks ago has no four-week average yet.
  const started = sessions.reduce((first, session) => (session.dateKey < first ? session.dateKey : first), today);
  if (before.length < 4 || started > addDaysToDateKey(today, -35)) return `${did}.`;
  const usual = Math.round((before.length / 4) * 2) / 2;
  return `${did}. The four weeks before averaged ${usual} a week.`;
}

function fitnessLine({ history, today }: WeekInput): string | null {
  const days = history?.series.vo2?.comparable ?? [];
  const trend = trendChange(days, today, metricById('vo2'));
  if (!trend || trend.change === 0) return null;
  return `Your cardio fitness estimate is ${Math.abs(trend.change).toFixed(1)} ${trend.change > 0 ? 'higher' : 'lower'} than ${trend.ago}.`;
}

export function weekLines(input: WeekInput): WeekLine[] {
  // A mix comes first: one body, one food, one weight, one training. The rest fill what's left.
  const rules: Array<[WeekLine['id'], (input: WeekInput) => string | null]> = [
    ['sleep', sleepLine],
    ['protein', proteinLine],
    ['weight', weightLine],
    ['training', trainingLine],
    ['fitness', fitnessLine],
    ['restingHr', restingHrLine],
  ];
  return rules
    .flatMap(([id, rule]) => {
      const text = rule(input);
      return text ? [{ id, text }] : [];
    })
    .slice(0, MAX_LINES);
}
