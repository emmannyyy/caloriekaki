/**
 * Helpers for the "Track food by hand" preference: entry-point mode choice
 * and tab ordering inside ScanScreen.
 */
import type { ScanInitialMode } from '../screens/TodayScreen';

export const DEFAULT_TRACK_BY_HAND = false;

/** The default food logging tab when someone taps Add food, +, Today's three or a reminder. */
export function defaultFoodEntryMode(trackByHand: boolean): ScanInitialMode {
  return trackByHand ? 'search' : 'snap';
}

/** Resolves an optional requested mode (e.g. from a deep link) respecting the setting. */
export function resolveFoodEntryMode(
  requested: ScanInitialMode | undefined,
  trackByHand: boolean,
): ScanInitialMode {
  if (requested) return requested;
  return defaultFoodEntryMode(trackByHand);
}

/** Tab order and labels inside the logging modal. */
export function scanModeTabs(trackByHand: boolean): Array<{ id: ScanInitialMode; label: string }> {
  if (trackByHand) {
    return [
      { id: 'search', label: 'By hand' },
      { id: 'snap', label: 'Photo' },
      { id: 'type', label: 'Type' },
    ];
  }
  return [
    { id: 'snap', label: 'Photo' },
    { id: 'type', label: 'Type' },
    { id: 'search', label: 'By hand' },
  ];
}
