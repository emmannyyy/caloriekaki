import { AiEngineError } from '../ai/analyzer';
import type { ScanFailure } from './scanQueue';

/** Photo scanning was asked for before the free trial was started. */
export class NeedsTrialError extends Error {}
/** No connection to the scan service. */
export class OfflineError extends Error {}

export interface ScanProblem {
  title: string;
  message: string;
  isRetryable: boolean;
  /** Offer a paid plan, when one is on sale. */
  upgrade?: boolean;
  /** The photo was read and has no food in it, so counting it again is pointless. */
  noFood?: boolean;
}

const RAW_ERROR_PATTERN =
  /(openrouter|gemini|deepseek|stream|sse|network|fetch|http|status\s+\d+|5\d\d|4\d\d|timeout|timed out|abort|json|parse|token|syntax|typeerror|referenceerror|stack|exception|proxy|rate limit|quota|overload|busy|unexpected|failed to)/i;

export function friendlyScanError(raw: string): ScanProblem {
  const cleaned = raw.trim();
  const isValidation =
    cleaned.startsWith('Enter a valid') ||
    cleaned.startsWith('Type a meal description') ||
    cleaned.includes('was not found in Open Food Facts');
  if (isValidation) return { title: 'Heads up', message: cleaned, isRetryable: false };
  if (!cleaned || RAW_ERROR_PATTERN.test(cleaned) || cleaned.length > 140) {
    return {
      title: 'Couldn’t finish scanning',
      message: 'That took too long. Try again, or search for the dish instead.',
      isRetryable: true,
    };
  }
  return { title: 'Couldn’t finish scanning', message: cleaned, isRetryable: true };
}

type Limit = 'none' | 'day' | 'trial' | 'fast';

function limitOf(error: unknown): Limit {
  if (!(error instanceof AiEngineError) || !error.quotaExceeded) return 'none';
  const text = error.message + (error.code ?? '');
  if (/daily_limit|busy_today/i.test(text)) return 'day';
  if (/trial|spend|cap|expired/i.test(text)) return 'trial';
  return 'fast';
}

/** Turns any scan failure into words a person can act on. */
export function explainScanError(error: unknown, { hasPhotos, paid }: { hasPhotos: boolean; paid: boolean }): ScanProblem {
  if (error instanceof AiEngineError && error.code?.startsWith('plan_')) {
    return { title: 'Your AI plan needs a look', message: error.message, isRetryable: true };
  }
  if (hasPhotos && error instanceof AiEngineError && error.code === 'empty_input') {
    return {
      title: 'Couldn’t open this photo',
      message: 'Try again. If it still won’t open, pick it from your photos again.',
      isRetryable: true,
    };
  }
  if (error instanceof AiEngineError && error.code === 'no_food_found') {
    return { ...friendlyScanError(error.message), noFood: true };
  }
  const limit = limitOf(error);
  if (limit === 'trial' && error instanceof Error && /trial|expired/i.test(error.message + ((error as AiEngineError).code ?? ''))) {
    return {
      title: 'Your free photo scans have ended',
      message: 'Searching, barcodes and logging by hand are still free.',
      isRetryable: false,
      upgrade: true,
    };
  }
  if (limit === 'day' && !paid && hasPhotos && error instanceof Error && /daily_limit/i.test(error.message)) {
    return {
      title: 'That’s your 3 photo scans for today',
      message: 'You get 3 more tomorrow while your trial lasts. Typing, searching and barcodes still work.',
      isRetryable: false,
      upgrade: true,
    };
  }
  if (limit === 'day') {
    return friendlyScanError(
      'That’s all the photo scans for today. They reset within a day. Searching and barcodes still work.',
    );
  }
  if (limit === 'trial') {
    return friendlyScanError('Your free photo scans have ended. Searching and logging by hand still work, no limits.');
  }
  if (limit === 'fast') {
    return friendlyScanError('You’re scanning faster than Kaki can count! Give it a minute, then try again.');
  }
  return friendlyScanError(error instanceof Error ? error.message : '');
}

/** The same failure, for a scan running in the background. */
export function explainQueuedScan(
  error: unknown,
  context: { hasPhotos: boolean; paid: boolean; tries: number },
): ScanFailure {
  if (error instanceof NeedsTrialError) {
    return {
      problem: {
        title: 'Ready when you are',
        message: 'Get 3 photo scans a day, free for 3 days. No card needed.',
        needsTrial: true,
      },
      retryInMs: null,
    };
  }
  if (error instanceof OfflineError) {
    return {
      problem: { title: 'Waiting for internet', message: 'We’ll count this when you’re back online.', retryOnOpen: true },
      retryInMs: 8_000,
    };
  }
  if (error instanceof AiEngineError && error.code === 'no_food_found') {
    return {
      problem: { title: 'No food spotted', message: 'Nothing was logged. Try a closer, brighter photo, or type what you ate.' },
      retryInMs: null,
    };
  }
  const { title, message, upgrade } = explainScanError(error, context);
  const limit = limitOf(error);
  if (limit === 'day') {
    return {
      problem: {
        title: 'No photo scans left today',
        message: upgrade
          ? 'Your photo is saved. We’ll count it when you get 3 more tomorrow, or sooner with Pro.'
          : 'Your photo is saved. We’ll count it once you have scans again.',
        upgrade,
        retryOnOpen: true,
      },
      retryInMs: null,
    };
  }
  if (limit === 'trial') return { problem: { title, message, upgrade }, retryInMs: null };
  if (limit === 'fast') {
    const seconds = error instanceof AiEngineError ? error.retryAfterSeconds : undefined;
    return { problem: { title, message, retryOnOpen: true }, retryInMs: Math.min(90, Math.max(5, seconds ?? 30)) * 1000 };
  }
  if (error instanceof AiEngineError && error.code?.startsWith('plan_')) {
    return { problem: { title, message }, retryInMs: null };
  }
  // iOS cuts connections when the app is left, so try again when it is reopened.
  return { problem: { title, message, retryOnOpen: true }, retryInMs: context.tries * 4_000 };
}
