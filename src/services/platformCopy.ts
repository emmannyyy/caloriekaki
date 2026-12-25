/**
 * Platform-aware user-facing copy for Health Connect (Android) vs Apple Health (iOS).
 * Pure helper with zero native imports so Jest and UI components can import it safely.
 */
import { Platform } from 'react-native';

export interface HealthDeviceGuide {
  name: string;
  how: string;
}

export const HEALTH_DEVICES_IOS: readonly HealthDeviceGuide[] = [
  { name: 'Apple Watch', how: 'Works straight away.' },
  {
    name: 'Garmin',
    how: 'In Garmin Connect, tap More, then Settings, and look for Apple Health under Connected Apps. Workouts, sleep, steps, heart rate, calories and weight come across. HRV, VO₂ max, stress and Body Battery stay in Garmin Connect. Open Garmin Connect to send new data over.',
  },
  {
    name: 'WHOOP',
    how: 'In the WHOOP app, look for Apple Health under integrations. Workouts, sleep and resting heart rate come across.',
  },
  {
    name: 'Fitbit',
    how: 'In the Google Health app (it replaced Fitbit), connect Apple Health. It updates when you open that app.',
  },
  { name: 'Oura, Polar, Amazfit and others', how: 'Turn on Apple Health in that brand’s app.' },
  { name: 'PineTime (open source)', how: 'Turn on Apple Health in the InfiniLink app.' },
];

export const HEALTH_DEVICES_ANDROID: readonly HealthDeviceGuide[] = [
  {
    name: 'Samsung Galaxy Watch',
    how: 'In Samsung Health, tap the menu, then Settings, then Health Connect, and turn on what you want to share.',
  },
  {
    name: 'Pixel Watch & Fitbit',
    how: 'In the Fitbit app, open your profile, tap Fitbit settings, then Health Connect, and turn on syncing.',
  },
  {
    name: 'Garmin',
    how: 'In Garmin Connect, tap More, then Settings, then Connected Apps, and connect Health Connect if available on your watch model. Open Garmin Connect to send new data over.',
  },
  {
    name: 'WHOOP',
    how: 'In the WHOOP app, open Integrations and connect Health Connect.',
  },
  {
    name: 'Oura, Polar, Amazfit, Coros and others',
    how: 'Turn on Health Connect in that brand’s companion app.',
  },
  {
    name: 'Android phone',
    how: 'Steps can come from Google Fit or Samsung Health synced to Health Connect.',
  },
];

export const isAndroidPlatform = (): boolean => Platform.OS === 'android';

export const healthPlatformName = (): string =>
  isAndroidPlatform() ? 'Health Connect' : 'Apple Health';

export const connectHealthForStepsCopy = (): string =>
  `Connect ${healthPlatformName()} to see your steps`;

export const healthSourcesCopy = (): string =>
  isAndroidPlatform() ? 'Galaxy Watch, Pixel Watch, Garmin and WHOOP' : 'Apple Watch, Garmin, WHOOP and Fitbit';

export const healthAppName = (): string =>
  isAndroidPlatform() ? 'Health Connect' : 'the Health app';

export const phoneLabel = (): string =>
  isAndroidPlatform() ? 'phone' : 'iPhone';

export const keystoreName = (): string =>
  isAndroidPlatform() ? 'Keystore' : 'Keychain';

export const openHealthAppLabel = (): string =>
  isAndroidPlatform() ? 'Open Health Connect' : 'Open the Health app';

export const healthDevices = (): readonly HealthDeviceGuide[] =>
  isAndroidPlatform() ? HEALTH_DEVICES_ANDROID : HEALTH_DEVICES_IOS;

export const biometricShortCopy = (): string =>
  isAndroidPlatform() ? 'fingerprint, face or screen lock' : 'Face ID, Touch ID or your passcode';

export const vaultLockSubCopy = (): string =>
  isAndroidPlatform()
    ? 'Locked with biometrics or your screen lock'
    : 'Locked with Face ID or your passcode';

export const vaultHeroSubtitleCopy = (): string =>
  isAndroidPlatform()
    ? 'Your fingerprint, face or screen lock keeps these photos private.'
    : 'Your face or passcode keeps these photos private.';

export const vaultOnboardingCopy = (): string =>
  isAndroidPlatform()
    ? 'Behind screen lock, never uploaded'
    : 'Behind Face ID, never uploaded';

export const healthConnectSettingsNote = (): string =>
  isAndroidPlatform()
    ? 'In Health Connect, tap App permissions, then Otterly Fit, and turn on what you want to share.'
    : 'In the Health app, tap your picture, then Privacy, then Apps, then Otterly Fit, and turn on what you want to share.';

export const healthFoodPermissionDeniedCopy = (): string =>
  isAndroidPlatform()
    ? 'In Health Connect, tap App permissions, then Otterly Fit, and turn on what it may add. Then try this again.'
    : 'In the Health app, tap your picture, then Apps, then Otterly Fit, and turn on what it may add. Then try this again.';

export const healthConnectHintCopy = (): string =>
  isAndroidPlatform()
    ? 'Tap “Allow all” on the next page to see everything.'
    : 'Tap “Turn On All” on the next page to see everything.';

export const healthCardSubtitleCopy = (compact: boolean): string => {
  if (isAndroidPlatform()) {
    return compact
      ? 'Steps, workouts and sleep, with or without a watch'
      : 'Workouts, heart, sleep and steps from Health Connect watches and bands.';
  }
  return compact
    ? 'Steps, workouts and sleep, with or without a watch'
    : 'Workouts, heart, sleep and steps from Apple Watch, Garmin, WHOOP, Fitbit and more.';
};

export const noPasscodeMessage = (): string =>
  isAndroidPlatform()
    ? 'This phone has no screen lock, so the vault can’t be locked and stays closed. Set a PIN, pattern or password in Settings under Security & privacy (or Lock screen), then come back.'
    : 'This iPhone has no passcode, so the vault can’t be locked and stays closed. Set one in the Settings app under Face ID & Passcode (or Touch ID & Passcode), then come back.';

export const subscriptionPendingCopy = (): string =>
  isAndroidPlatform()
    ? 'Google Play is still confirming this. Pro turns on by itself once it goes through.'
    : 'Apple is still confirming this. Pro turns on by itself once it goes through.';

export const restoreNotFoundCopy = (): string =>
  isAndroidPlatform()
    ? 'Check you’re signed in with the Google account you paid with, then try again.'
    : 'Check you’re signed in with the Apple Account you paid with, then try again.';

export const billingTermsCopy = (choice?: { price: string; period: 'year' | 'month' }): string => {
  if (isAndroidPlatform()) {
    const lead = choice
      ? `${choice.price} is charged to your Google Play account now, then every ${choice.period}, until you cancel. `
      : '';
    return `${lead}Cancel any time in Google Play. Daily fair-use limits apply.`;
  }
  const lead = choice
    ? `${choice.price} is charged to your Apple Account now, then every ${choice.period}, until you cancel. `
    : '';
  return `${lead}Cancel any time in Settings, at least a day before it renews. Daily fair-use limits apply.`;
};

export const storeTermsUrl = (): string =>
  isAndroidPlatform()
    ? 'https://play.google.com/about/play-terms/'
    : 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
