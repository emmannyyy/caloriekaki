# Otterly Fit on Android

Otterly Fit ships from one React Native / Expo SDK 58 codebase (`com.emmannyyy.caloriekaki`). iOS behavior and `ios/` are unchanged; Android differences sit behind small platform boundaries and an Expo config plugin (`plugins/withOtterlyAndroid.js`).

## Prerequisites

- **Node.js 22** (`/opt/homebrew/opt/node@22/bin`)
- **JDK 21** (Android Studio bundled JBR: `/Applications/Android Studio.app/Contents/jbr/Contents/Home`)
- **Android SDK** (`~/Library/Android/sdk`) with API 37 platform & build tools (`compileSdkVersion: 37`, `targetSdkVersion: 36`, `minSdkVersion: 26`, NDK `27.1.12297006`)
- Optional on 16 GB Macs: put `GRADLE_USER_HOME` and `TMPDIR` on an external SSD, and close any emulator or simulator before running a release Gradle build.

> `compileSdkVersion` is `37` because Expo SDK 58 prebuilt AARs require it; `targetSdkVersion` stays `36` for Google Play API 36 compliance, with `android.suppressUnsupportedCompileSdk=37` injected by `plugins/withOtterlyAndroid.js`.

## Generate the native Android project

`android/` is generated and gitignored — never edit it by hand, and never run `expo prebuild --clean` or `--platform ios`.

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
npx expo prebuild --platform android --no-install
```

All native setup lives in:
- `app.json` (Android permissions, icons, splash, `softwareKeyboardLayoutMode: "resize"`, `expo-build-properties`)
- `plugins/withOtterlyAndroid.js` (backup/data-extraction rules, Health Connect `<queries>`, rationale intent filter, deduplicated `ViewPermissionUsageActivity` alias, stripping `ACCESS_BACKGROUND_LOCATION` and `com.android.vending.BILLING`, light status/nav bars, `#E85D2A` `colorAccent`/`colorControlActivated`, conditional Play signing & `-PplayVersionCode`/`-PplayVersionName`)
- `react-native.config.js` and `package.json` `expo.autolinking` (exclude iOS-only `expo-maps`, `expo-iap`, `@kingstinct/react-native-healthkit` on Android; exclude `@maplibre/maplibre-react-native`, `react-native-health-connect` on iOS)
- `modules/vault-guard/android` (local Expo module implementing `VaultGuard` with `FLAG_SECURE`)

## Build debug and release

```bash
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export GRADLE_USER_HOME="/Volumes/Regular Files/Builds/gradle"
export TMPDIR="/Volumes/Regular Files/Repos/tmp"
export PATH="$JAVA_HOME/bin:/opt/homebrew/opt/node@22/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

cd android
# Debug APK (development client / Metro)
./gradlew assembleDebug --no-daemon

# Signed release AAB (Google Play) + standalone release APK
./gradlew bundleRelease assembleRelease -PplayVersionCode=1 -PplayVersionName=1.0.0 --no-daemon
```

Outputs:
- `android/app/build/outputs/bundle/release/app-release.aab`
- `android/app/build/outputs/apk/release/app-release.apk`
- `android/app/build/outputs/apk/debug/app-debug.apk`

Always pass a strictly increasing `-PplayVersionCode` across all Play tracks.

## Signing

Generate an upload key once using the Play helper script (run after `prebuild`, since `prebuild` recreates `android/`):

```bash
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
  ~/.claude/skills/ship-android-play-store/scripts/new-upload-key.sh "$PWD/android" otterlyfit
```

- Stores the PKCS12 upload keystore at `~/.android-upload-keys/otterlyfit-upload.jks` (mode `600`, backed up to `/Volumes/Regular Files/Backups/android-upload-keys/` if mounted).
- Writes gitignored `android/signing.properties` (never print or commit it).
- When `android/signing.properties` is absent, release builds skip signing rather than falling back to the debug key.
- Re-running `npx expo prebuild --platform android` clears `android/`; restore or regenerate `signing.properties` afterwards (never overwrite an existing `.jks`).

## What differs from iOS and why

| Area | Android | Why |
|---|---|---|
| **Health** | `react-native-health-connect@5.2.0` (`src/services/healthAndroid.ts`, `healthConnectMapper.ts`) | HealthKit is iOS-only. Stays on `5.2.0` (`6.0.0` requires RN >= 0.89). Readings stay on-device; writes are opt-in and deduplicated. Defaults to 30-day history (omits `READ_HEALTH_DATA_HISTORY` to keep Play review lighter). Unsupported metrics (`walkingHr`, `hrRecovery`, `waist`, `exercise`) are hidden. Copy says **Health Connect**. |
| **Maps** | `@maplibre/maplibre-react-native@11.5.2` with OpenFreeMap (`liberty` / `positron`) and attribution (`RunningMapAndroid.tsx`) | Avoids requiring a Google Maps API key or billing. Offers **Map** and **Minimal** styles (no Satellite or Look Around). Uses `androidView="texture"` for smooth sheet/modal rendering. |
| **Run recording** | Foreground service (`LocationTaskService`) with `POST_NOTIFICATIONS`, monochrome otter icon, accent `#E05224`, and `killServiceOnDestroy: false` | Google Play requires foreground-service location + ongoing notification instead of silent background tracking; `ACCESS_BACKGROUND_LOCATION` is stripped. Draft persistence survives force-stop. |
| **Photo vault & backups** | `VaultGuardModule.kt` applies `FLAG_SECURE` to both the `Activity` and RN `Modal` `Dialog` windows; `otterly_backup_rules.xml` & `otterly_data_extraction_rules.xml` exclude `physique_vault`, `health-private`, `health-written.json`, `SecureStore`, and `SecureStore.xml` | Matches iOS screenshot/app-switcher protection and keeps vault photos, health-derived files, and keys out of cloud backups and device transfers. Returns `NO_PASSCODE` when the phone has no screen lock. |
| **Purchases** | StoreKit paths guarded off on Android; no `com.android.vending.BILLING` permission; buy and "Manage plan" buttons hidden | Avoids selling subscriptions before Google Play Billing is wired up. Free trial, tester codes, own API keys (Token Pass, OpenCode Go, Claude, OpenAI), and the two-way AI connector all work. |
| **Notifications** | Explicit channels (`meal-reminders`, `rest-timer`, `scans-ready`, `journey`) without `sound: 'default'` | Android treats `'default'` in `setNotificationChannelAsync` as a custom raw resource filename and logs an error; omitting `sound` uses the system default sound. |
| **Audio** | Explicit `.m4a` / `mpeg4` / `aac` recording preset in `CoachChatScreen.tsx` | Expo's `LOW_QUALITY` Android preset records `.3gp`/`amr_nb`, which mismatches the `audio/mp4` upload MIME type. |
| **UI & navigation** | `BackHandler` (tabs return to Today, modals dismiss via `onRequestClose`), `pageSheetTopInset`, `insets.bottom` on bottom sheets, `android_ripple`, `#E85D2A` `colorAccent`/`colorControlActivated`, unclipped wrapped monospace connector URL/token, platform wording via `src/services/platformCopy.ts` | Android renders `presentationStyle="pageSheet"` full-screen, does not fire `Modal.onDismiss`, and clips wrapped `selectable` + `numberOfLines={1}` monospace text. |

## Backend notes (`convex/`)

No server files were changed or deployed by the Android port. The backend still assumes Apple receipts for paid subscriptions:
- `convex/purchases.ts`, `convex/http.ts` (`/billing/apple`, `/billing/apple-notifications`), `src/server/appleJws.ts`, and `convex/schema.ts` (`gracePeriodExpiresDate`) verify **Apple JWS only** — there is no Google Play Developer API or RTDN verifier yet.
- `convex/testers.ts` comments say "TestFlight testers", though tester codes already work on Android.
- Auth, AI scans/Coach, BYOK/own-plan calls, MCP connector, and `DELETE /api/account` are platform-agnostic.

## Parity status since 24 Dec 2026

Verified on `Play_Phone` (Android 15, API 35, release APK signed with the Android debug keystore, tested with real Gboard soft keyboard, normal 411 dp and 360 dp at 1.3× font scale):

| Feature | Android status | Difference and why |
|---|---|---|
| **Onboarding + Health Connect page + step count** | Parity | Step count shows 7 steps when Health Connect is available (step 5 is Health Connect with Connect and Not now). Copy uses **Health Connect** and **phone**. Fixed: full-screen Modal `KeyboardAvoidingView` now uses `padding` on Android and scrolls the expanded invite code box clear of Gboard. Declining Health Connect permissions now shows "Health Connect not connected" instead of "Couldn't open Health Connect". |
| **Today energy strip & "Your energy today" sheet** | Parity | Clams pill, streak pill, vault pill, resting burn / eaten / exercise strip, Kaki weekly mood ("Rested week" / "Cosy week"), and `HealthPrompt` (closing persists across relaunch) all match iOS. Fixed: `RESTING BURN` and `Add food` / `Add exercise` use `adjustsFontSizeToFit` so nothing truncates or wraps unevenly at 360 dp / 1.3×. |
| **By hand mode & food search** | Parity | Search, chain chips, Your usuals, PortionSheet (`137.5 g` decimal pad clears Gboard), OwnFoodSheet (per serving & per 100 g), My foods edit/delete, Exact numbers editor, "Track food by hand" toggle (updates FAB and Add food icon), and system Back discard prompt all work. Fixed: `PortionSheet` Android footer uses `Math.max(insets.bottom, spacing.md)` so Add sits clear of the gesture bar; `ScanScreen` system Back dismisses `addingPhoto` before prompting discard and uses `padding` keyboard avoidance on Android. |
| **Add exercise typed calories & Train > F45** | Parity | Both sheets log custom calories cleanly. Fixed: `AddExerciseSheet` scrolls its calorie input clear of Gboard on focus; `TrainScreen` wraps its `ScrollView` in `KeyboardAvoidingView` (`behavior="padding"` on Android) and scrolls the F45 calorie box into view on focus. |
| **Kaki world, Shop, Badges & Weekly recap** | Parity | Journey hero, Shop try/wear/backgrounds (`Void Deck`, `Hawker Centre`, `East Coast Park`, `MRT Platform`), Badges cabinet, and Weekly recap (4:5 + 9:16 + offscreen `ViewShot` PNG capture into Android share sheet) all render cleanly. Fixed: system Back on Recap/Invite subpages returns to Journey instead of closing the modal; `KakiShopView` shows insufficient-clams notes even during try-on and no longer truncates helper text; `BadgeCabinetView` prevents the clams pill from overflowing at 360 dp / 1.3×; `InviteFriendsView` scrolls the friend code box clear of Gboard on focus. |
| **Profile, Developer options & Claude connector** | Parity | Shows `Keystore` instead of `Keychain`, wraps the MCP URL cleanly without clipping, and displays Claude/Cursor/Hermes setup steps cleanly. |

## Real-phone verification checklist

Verify on physical Android hardware (API 26–36) before widening past internal testing:
- Biometric / screen-lock unlock inside Physique Vault (`BiometricPrompt` fingerprint/face/PIN) and `FLAG_SECURE` in Recents & screenshots.
- Live Health Connect sync with a real watch/band (Samsung Health, Fitbit, Garmin, WHOOP) and confirming duplicate-workout collapsing and opt-in meal writes.
- GPS run recording with the screen locked for 20+ minutes (verify OEM battery optimization does not kill `LocationTaskService`, verify `geo:` handoff opens Google Maps).
- Soft keyboard resize (`adjustResize`) on Coach, Scan type, Onboarding, and Physique check-in inputs with a real keyboard (emulator automation replaces the active IME).
- Camera photo capture, barcode scanning, photo picker, and `.m4a` voice note upload in Coach.
- Deep links (`otterlyfit://...`, `caloriekaki://...`), share sheet (Run Summary & Daily Collage), and rest-timer/meal-reminder notifications on a locked screen.
- Android Auto Backup exclusion test (optional `adb shell bmgr backupnow com.emmannyyy.caloriekaki`).
