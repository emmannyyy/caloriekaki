import type {
  DailyGoals,
  MealLog,
  MealReminderConfig,
  MealType,
} from '../types';
import { getSgtClock } from '../db/repository';
import type { JourneyReminder } from '../features/journey/reminders';

export type NudgeMealType = 'breakfast' | 'lunch' | 'dinner';

export interface MealNudgeWindow {
  startMinutes: number;
  endMinutes: number;
  startLabel: string;
  endLabel: string;
}

export const MEAL_NUDGE_WINDOWS: Record<NudgeMealType, MealNudgeWindow> = {
  breakfast: {
    startMinutes: 6 * 60,
    endMinutes: 10 * 60 + 30,
    startLabel: '06:00',
    endLabel: '10:30',
  },
  lunch: {
    startMinutes: 12 * 60,
    endMinutes: 14 * 60 + 30,
    startLabel: '12:00',
    endLabel: '14:30',
  },
  dinner: {
    startMinutes: 18 * 60,
    endMinutes: 21 * 60,
    startLabel: '18:00',
    endLabel: '21:00',
  },
};

export const MEAL_NUDGE_COPY: Record<
  NudgeMealType,
  { title: string; message: string; manualMessage: string }
> = {
  breakfast: {
    title: 'Breakfast time!',
    message: 'Morning! Snap your kaya toast or kopi-o in 5s ☕',
    manualMessage: 'Morning! Log your breakfast when you’re ready.',
  },
  lunch: {
    title: 'Lunchtime!',
    message: 'Lunchtime! Snap your cai fan or chicken rice in 5s 🍗',
    manualMessage: 'Lunchtime! Log your lunch when you’re ready.',
  },
  dinner: {
    title: 'Dinner time!',
    message: 'Dinner time! Snap your zi char or hawker feast in 5s 🍲',
    manualMessage: 'Dinner time! Log your dinner when you’re ready.',
  },
};

export const MEAL_NUDGE_CHANNEL_ID = 'meal-reminders';

export function getMealNudgeMessage(mealType: NudgeMealType, options: { byHand?: boolean } = {}): string {
  return options.byHand ? MEAL_NUDGE_COPY[mealType].manualMessage : MEAL_NUDGE_COPY[mealType].message;
}

export interface MealNudge {
  id: string;
  mealType: NudgeMealType;
  title: string;
  message: string;
  dateKey: string;
  window: { start: string; end: string };
}

/**
 * Returns the contextual in-app nudge banner for the current Singapore time,
 * or null when outside a meal window or the meal is already logged.
 */
export function getCurrentMealNudge(
  now: Date = new Date(),
  mealsToday: MealLog[] = [],
): MealNudge | null {
  const clock = getSgtClock(now);
  const order: NudgeMealType[] = ['breakfast', 'lunch', 'dinner'];

  for (const mealType of order) {
    const window = MEAL_NUDGE_WINDOWS[mealType];
    if (
      clock.minutesOfDay < window.startMinutes ||
      clock.minutesOfDay > window.endMinutes
    ) {
      continue;
    }
    const alreadyLogged = (mealsToday ?? []).some(
      (meal) =>
        meal.mealType === (mealType as MealType) &&
        (!meal.dateKey || meal.dateKey === clock.dateKey),
    );
    if (alreadyLogged) {
      return null;
    }
    const copy = MEAL_NUDGE_COPY[mealType];
    return {
      id: `meal-nudge-${mealType}-${clock.dateKey}`,
      mealType,
      title: copy.title,
      message: copy.message,
      dateKey: clock.dateKey,
      window: { start: window.startLabel, end: window.endLabel },
    };
  }
  return null;
}

/* ------------------------ expo-notifications bridge ----------------------- */

type NotificationsModule = typeof import('expo-notifications');

let handlerConfigured = false;

async function loadNotifications(): Promise<NotificationsModule | null> {
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

export async function configureNotificationHandler(): Promise<void> {
  if (handlerConfigured) {
    return;
  }
  const Notifications = await loadNotifications();
  if (!Notifications) {
    return;
  }
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  handlerConfigured = true;
}

async function cancelMealNudgesWith(Notifications: NotificationsModule): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const ours = scheduled.filter(
      (request) => request.content?.data?.kind === 'meal_nudge',
    );
    await Promise.all(
      ours.map((request) =>
        Notifications.cancelScheduledNotificationAsync(request.identifier),
      ),
    );
  } catch {
    // No scheduled notifications available in this runtime.
  }
}

/** Cancels only Otterly Fit meal nudges, leaving any other notifications alone. */
export async function cancelMealReminders(): Promise<void> {
  const Notifications = await loadNotifications();
  if (!Notifications) {
    return;
  }
  await cancelMealNudgesWith(Notifications);
}

/**
 * Requests permission (if needed), cancels any previous meal nudges, then
 * schedules daily breakfast/lunch/dinner nudges from the given goals/reminders.
 * Returns the newly scheduled notification identifiers.
 */
export async function scheduleMealReminders(
  input: DailyGoals | MealReminderConfig,
  options: { byHand?: boolean } = {},
): Promise<string[]> {
  const reminders: MealReminderConfig =
    'reminders' in input ? input.reminders : input;

  const Notifications = await loadNotifications();
  if (!Notifications) {
    return [];
  }

  try {
    await configureNotificationHandler();

    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) {
      return [];
    }

    try {
      await Notifications.setNotificationChannelAsync(MEAL_NUDGE_CHANNEL_ID, {
        name: 'Meal reminders',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    } catch {
      // Channel API is Android-only; safe to ignore elsewhere.
    }

    await cancelMealNudgesWith(Notifications);

    const scheduledIds: string[] = [];
    const mealTypes: NudgeMealType[] = ['breakfast', 'lunch', 'dinner'];
    for (const mealType of mealTypes) {
      const config = reminders[mealType];
      if (!config?.enabled) {
        continue;
      }
      const hour = Math.min(23, Math.max(0, Math.floor(config.hour)));
      const minute = Math.min(59, Math.max(0, Math.floor(config.minute)));
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: MEAL_NUDGE_COPY[mealType].title,
          body: getMealNudgeMessage(mealType, options),
          sound: 'default',
          data: { kind: 'meal_nudge', mealType },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour,
          minute,
          channelId: MEAL_NUDGE_CHANNEL_ID,
        },
      });
      scheduledIds.push(id);
    }
    return scheduledIds;
  } catch {
    return [];
  }
}

/** Cancels and reschedules meal nudges after goals or reminders change. */
export async function rescheduleMealReminders(
  input: DailyGoals | MealReminderConfig,
): Promise<string[]> {
  return scheduleMealReminders(input);
}

/* ------------------------------- rest timer ------------------------------- */

const REST_ALERT_ID = 'rest-timer';
export const REST_TIMER_CHANNEL_ID = 'rest-timer';
export const SCANS_READY_CHANNEL_ID = 'scans-ready';

/** Rings when rest ends with the app in the background. Never asks for permission mid-workout. */
export async function scheduleRestAlert(endsAt: number): Promise<void> {
  const seconds = Math.round((endsAt - Date.now()) / 1000);
  const Notifications = await loadNotifications();
  if (!Notifications || seconds < 1) return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    try {
      await Notifications.setNotificationChannelAsync(REST_TIMER_CHANNEL_ID, {
        name: 'Rest timer',
        importance: Notifications.AndroidImportance.HIGH,
      });
    } catch {
      // Android only.
    }
    await Notifications.scheduleNotificationAsync({
      identifier: REST_ALERT_ID,
      content: { title: 'Rest’s up', body: 'Time for your next set.', sound: 'default', data: { kind: 'rest_timer' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: REST_TIMER_CHANNEL_ID },
    });
  } catch {
    // The in-app timer still works.
  }
}

export async function cancelRestAlert(): Promise<void> {
  try {
    await (await loadNotifications())?.cancelScheduledNotificationAsync(REST_ALERT_ID);
  } catch {
    // Nothing scheduled.
  }
}

/** Tells someone who left the app that their meals are counted. Never asks for permission. */
export async function notifyScansReady(count: number): Promise<void> {
  const Notifications = await loadNotifications();
  if (!Notifications) return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    try {
      await Notifications.setNotificationChannelAsync(SCANS_READY_CHANNEL_ID, {
        name: 'Meal scans ready',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    } catch {
      // Android only.
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: count === 1 ? 'Your meal is counted' : `${count} meals are counted`,
        body: 'Have a quick look and add them to your day.',
        data: { kind: 'scans_ready' },
      },
      trigger: { channelId: SCANS_READY_CHANNEL_ID },
    });
  } catch {
    // The results are waiting on Today either way.
  }
}

/* ---------------------------- journey reminders ---------------------------- */

const JOURNEY_CHANNEL_ID = 'journey';

/** Whether reminders can show, and whether iOS would still ask. Never prompts. */
export async function getReminderPermission(): Promise<{ granted: boolean; canAsk: boolean }> {
  try {
    const permission = await (await loadNotifications())?.getPermissionsAsync();
    return { granted: permission?.granted ?? false, canAsk: permission?.canAskAgain ?? false };
  } catch {
    return { granted: false, canAsk: false };
  }
}

/** Shows the system prompt. Only call this right after someone said yes. */
export async function askReminderPermission(): Promise<boolean> {
  try {
    return (await (await loadNotifications())?.requestPermissionsAsync())?.granted ?? false;
  } catch {
    return false;
  }
}

let journeySync = 0;
let journeyWork: Promise<void> = Promise.resolve();

/**
 * Replaces the scheduled streak and hello reminders with this plan; an empty
 * plan clears them. Runs one at a time, and only the newest plan is used.
 */
export function syncJourneyReminders(plan: readonly JourneyReminder[]): Promise<void> {
  journeySync += 1;
  const turn = journeySync;
  journeyWork = journeyWork.then(async () => {
    if (turn !== journeySync) return;
    const Notifications = await loadNotifications();
    if (!Notifications) return;
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const request of scheduled) {
        if (request.content?.data?.kind === 'journey') {
          await Notifications.cancelScheduledNotificationAsync(request.identifier);
        }
      }
      if (plan.length === 0 || !(await Notifications.getPermissionsAsync()).granted) return;
      await configureNotificationHandler();
      try {
        await Notifications.setNotificationChannelAsync(JOURNEY_CHANNEL_ID, {
          name: 'Evening check-in',
          importance: Notifications.AndroidImportance.DEFAULT,
        });
      } catch {
        // Android only.
      }
      for (const { dateKey, at, title, body } of plan) {
        await Notifications.scheduleNotificationAsync({
          identifier: `journey-${dateKey}`,
          content: { title, body, sound: 'default', data: { kind: 'journey' } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: JOURNEY_CHANNEL_ID },
        });
      }
    } catch {
      // Reminders are a bonus; the streak itself doesn't depend on them.
    }
  });
  return journeyWork;
}
