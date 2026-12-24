/** Which journey reminders to put on the phone. Pure, so the timing rules can be tested. */
import type { MealReminderConfig } from '../../types';
import { toDateKey, toDay, type Journey } from './engine';

export interface JourneyReminder {
  dateKey: string;
  at: Date;
  title: string;
  body: string;
}

const USUAL_MINUTES = 20 * 60 + 30;
const LATEST_MINUTES = 21 * 60 + 30;

/** 8:30pm, or later when the dinner reminder is close to that. */
export function eveningMinutes(reminders: MealReminderConfig): number {
  const { enabled, hour, minute } = reminders.dinner;
  return enabled ? Math.min(LATEST_MINUTES, Math.max(USUAL_MINUTES, hour * 60 + minute + 60)) : USUAL_MINUTES;
}

export const followsMealReminders = (reminders: MealReminderConfig): boolean =>
  reminders.breakfast.enabled || reminders.lunch.enabled || reminders.dinner.enabled;

/**
 * Assumes nothing more gets logged; every log plans again. That gives one
 * reminder on each evening the streak is still alive, then a hello after 3 and
 * 7 days away, then silence. Never two on one day.
 */
export function planReminders(input: {
  journey: Journey;
  /** Includes dates ahead of today, which need no reminder. */
  dateKeys: Iterable<string>;
  now: Date;
  minutes: number;
}): JourneyReminder[] {
  const { journey, now, minutes } = input;
  if (journey.lastDay === null) return [];
  const logged = new Set([...input.dateKeys].map(toDay));
  const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const plan = new Map<number, JourneyReminder>();
  const add = (day: number, title: string, body: string) => {
    const dateKey = toDateKey(day);
    const at = new Date(`${dateKey}T${time}:00+08:00`);
    if (!plan.has(day) && !logged.has(day) && at > now) plan.set(day, { dateKey, at, title, body });
  };

  if (journey.streak >= 2) {
    const from = journey.todayDone ? journey.today + 1 : journey.today;
    for (let used = 0; used <= journey.passes; used += 1) {
      add(
        from + used,
        `Your ${journey.streak} day streak`,
        used < journey.passes
          ? 'Got a meal or workout to log? If not, a rest day pass covers today.'
          : 'Got a meal or workout to log? Anything counts, big or small.',
      );
    }
  }
  const days = journey.total === 1 ? 'Your first day still counts.' : `All ${journey.total} of your active days still count.`;
  add(journey.lastDay + 3, 'Kaki says hi', `${days} Log anything to carry on.`);
  add(journey.lastDay + 7, 'Whenever you’re ready', `Kaki’s still here. ${days}`);
  return [...plan.values()].sort((a, b) => +a.at - +b.at);
}
