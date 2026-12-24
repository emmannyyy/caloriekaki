import { Linking, Platform } from 'react-native';
import type { LatLng, RawGpsPoint } from '../types';
import {
  emitLiveSamples,
  RUN_TRACKING_TASK,
  subscribeLiveSamples,
  toRawGpsPoints,
} from './backgroundTask';

export type LocationPermissionStatus = 'undetermined' | 'granted' | 'denied';
export type LocationAccuracyLevel = 'full' | 'reduced' | 'unknown';

export interface LocationPermissionState {
  status: LocationPermissionStatus;
  accuracy: LocationAccuracyLevel;
  canAskAgain: boolean;
  /** False when Location Services is switched off for the whole phone. */
  servicesEnabled: boolean;
}

let foregroundSubscription: { remove: () => void } | null = null;
let unsubscribeTaskListener: (() => void) | null = null;

async function loadLocation() {
  return import('expo-location');
}

function mapPermissionResponse(resp: {
  status: string;
  canAskAgain: boolean;
  ios?: { accuracy?: string };
  android?: { accuracy?: string };
}): LocationPermissionState {
  const status: LocationPermissionStatus =
    resp.status === 'granted'
      ? 'granted'
      : resp.status === 'denied'
        ? 'denied'
        : 'undetermined';

  let accuracy: LocationAccuracyLevel = 'unknown';
  if (resp.ios?.accuracy === 'full' || resp.android?.accuracy === 'fine') accuracy = 'full';
  else if (resp.ios?.accuracy === 'reduced' || resp.android?.accuracy === 'coarse') accuracy = 'reduced';

  return {
    status,
    accuracy,
    canAskAgain: Boolean(resp.canAskAgain),
    servicesEnabled: true,
  };
}

/** Reads current while-in-use permission without prompting the user. */
export async function getLocationPermissionState(): Promise<LocationPermissionState> {
  try {
    const Location = await loadLocation();
    const [resp, servicesEnabled] = await Promise.all([
      Location.getForegroundPermissionsAsync(),
      Location.hasServicesEnabledAsync().catch(() => true),
    ]);
    return { ...mapPermissionResponse(resp), servicesEnabled };
  } catch {
    return { status: 'denied', accuracy: 'unknown', canAskAgain: false, servicesEnabled: true };
  }
}

/**
 * Requests ONLY while-in-use permission (never Always/background).
 * Call from a button that says why, never on its own.
 */
export async function requestWhileInUseLocation(): Promise<LocationPermissionState> {
  try {
    const Location = await loadLocation();
    const resp = await Location.requestForegroundPermissionsAsync();
    return mapPermissionResponse(resp);
  } catch {
    return { status: 'denied', accuracy: 'unknown', canAskAgain: false, servicesEnabled: true };
  }
}

/** Gets a single rough coordinate on-device to sort routes by distance from you. */
export async function getOneShotLocation(): Promise<LatLng | null> {
  try {
    const Location = await loadLocation();
    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      lat: current.coords.latitude,
      lng: current.coords.longitude,
    };
  } catch {
    try {
      const Location = await loadLocation();
      const last = await Location.getLastKnownPositionAsync({ maxAge: 600_000 });
      if (!last) return null;
      return { lat: last.coords.latitude, lng: last.coords.longitude };
    } catch {
      return null;
    }
  }
}

/** Watches position before a run starts, for the map, GPS strength and distance to the start. Nothing is stored. */
export async function watchReadyLocation(
  onFix: (fix: LatLng & { accuracyM: number | null }) => void,
): Promise<() => void> {
  try {
    const Location = await loadLocation();
    const sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1500 },
      (loc) =>
        onFix({
          lat: loc.coords.latitude,
          lng: loc.coords.longitude,
          accuracyM: loc.coords.accuracy ?? null,
        }),
    );
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

/**
 * Starts live GPS recording. On iOS, `startLocationUpdatesAsync` with
 * `UIBackgroundModes: ['location']` keeps updating while the screen is locked
 * using While-In-Use permission only (shows the blue system indicator).
 * Falls back to `watchPositionAsync` if background tasks aren't available.
 */
export async function startLiveRunLocation(
  onPoints: (points: RawGpsPoint[]) => void,
): Promise<{ backgroundSupported: boolean }> {
  await stopLiveRunLocation();
  unsubscribeTaskListener = subscribeLiveSamples(onPoints);

  const Location = await loadLocation();
  if (Platform.OS === 'android') {
    // Android 13+ hides the foreground run notification unless POST_NOTIFICATIONS is granted.
    // Request non-blockingly; run recording still continues even if declined.
    try {
      const Notifications = await import('expo-notifications');
      const perm = await Notifications.getPermissionsAsync();
      if (!perm.granted && perm.canAskAgain) {
        await Notifications.requestPermissionsAsync();
      }
    } catch {
      // Non-fatal: GPS tracking proceeds either way.
    }
  }
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(RUN_TRACKING_TASK);
    if (!started) {
      await Location.startLocationUpdatesAsync(RUN_TRACKING_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        activityType: Location.ActivityType.Fitness,
        distanceInterval: 5,
        timeInterval: 1500,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'Recording your run',
          notificationBody: 'Tracking distance and pace on your phone.',
          notificationColor: '#E05224',
          killServiceOnDestroy: false,
        },
      });
    }
    return { backgroundSupported: true };
  } catch {
    // Fallback for Expo Go or simulator without background location capability.
    try {
      foregroundSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 5,
          timeInterval: 1500,
        },
        (loc) => {
          const pts = toRawGpsPoints([loc]);
          emitLiveSamples(pts);
        },
      );
    } catch {
      // Caller handles lack of GPS fixes calmly.
    }
    return { backgroundSupported: false };
  }
}

export async function stopLiveRunLocation(): Promise<void> {
  if (unsubscribeTaskListener) {
    unsubscribeTaskListener();
    unsubscribeTaskListener = null;
  }
  if (foregroundSubscription) {
    try {
      foregroundSubscription.remove();
    } catch {
      // Ignore cleanup errors.
    }
    foregroundSubscription = null;
  }
  try {
    const Location = await loadLocation();
    const started = await Location.hasStartedLocationUpdatesAsync(RUN_TRACKING_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(RUN_TRACKING_TASK);
    }
  } catch {
    // Not started or native module unavailable.
  }
}

export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Ignore unsupported platform.
  }
}

export async function openDirectionsInAppleMaps(
  lat: number,
  lng: number,
  label: string,
): Promise<void> {
  const encodedLabel = encodeURIComponent(label);
  const url =
    Platform.OS === 'ios'
      ? `http://maps.apple.com/?daddr=${lat},${lng}&dirflg=w&q=${encodedLabel}`
      : `geo:${lat},${lng}?q=${lat},${lng}(${encodedLabel})`;
  try {
    await Linking.openURL(url);
  } catch {
    if (Platform.OS === 'android') {
      try {
        await Linking.openURL(
          `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`,
        );
      } catch {
        // Ignore if neither geo: nor browser can open.
      }
    }
  }
}
