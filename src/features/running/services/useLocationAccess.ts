import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import {
  getLocationPermissionState,
  openAppSettings,
  requestWhileInUseLocation,
  type LocationAccuracyLevel,
  type LocationPermissionState,
} from './locationService';

/**
 * ask: iOS can still show its prompt. blocked: only Settings can turn it on.
 * off: Location Services is off for the whole phone.
 */
export type LocationAccess = 'checking' | 'granted' | 'ask' | 'blocked' | 'off';

export function toLocationAccess(state: LocationPermissionState): Exclude<LocationAccess, 'checking'> {
  if (!state.servicesEnabled) return 'off';
  if (state.status === 'granted') return 'granted';
  return state.canAskAgain ? 'ask' : 'blocked';
}

export interface LocationAccessControl {
  access: LocationAccess;
  accuracy: LocationAccuracyLevel;
  /**
   * Gets location working from a tap: shows the iOS prompt, or offers Settings
   * when iOS no longer lets us ask. Resolves true once location can be used.
   */
  turnOn: () => Promise<boolean>;
}

/** One source of truth for location access. Re-checks when the person returns from Settings. */
export function useLocationAccess(): LocationAccessControl {
  const [access, setAccess] = useState<LocationAccess>('checking');
  const [accuracy, setAccuracy] = useState<LocationAccuracyLevel>('unknown');

  const apply = useCallback((state: LocationPermissionState) => {
    const next = toLocationAccess(state);
    setAccess(next);
    setAccuracy(state.accuracy);
    return next;
  }, []);

  useEffect(() => {
    const refresh = () => void getLocationPermissionState().then(apply);
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [apply]);

  const turnOn = useCallback(async () => {
    let now = apply(await getLocationPermissionState());
    if (now === 'ask') {
      now = apply(await requestWhileInUseLocation());
      // Saying no to the system prompt is an answer. Don't follow it with another box.
      return now === 'granted';
    }
    if (now === 'granted') return true;
    Alert.alert(
      'Location is off',
      now === 'off'
        ? Platform.OS === 'android'
          ? 'Turn on Location in Settings, then come back.'
          : 'Turn on Location Services in Settings, under Privacy & Security, then come back.'
        : Platform.OS === 'android'
          ? 'In Settings, open Permissions, tap Location and choose Allow only while using the app. Then come back.'
          : 'In Settings, tap Location and choose While Using the App. Then come back.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void openAppSettings() },
      ],
    );
    return false;
  }, [apply]);

  return { access, accuracy, turnOn };
}
