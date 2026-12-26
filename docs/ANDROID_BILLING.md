# Android Billing (Google Play)

Google Play Billing for Otterly Fit Pro is built and tested with fakes, and **OFF by default**. Until Play Console, Google Cloud and the Convex secrets below are set up and `EXPO_PUBLIC_ANDROID_BILLING=1` is turned on:

- The Android build strips `com.android.vending.BILLING` and excludes `expo-iap` from autolinking.
- `loadOffers()`, `buyPro()`, `syncPro()` and `manageSubscription()` stay inactive on Android, so buy and "Manage plan" buttons stay hidden.
- Unless all three Google variables below are set, `GET /billing/google/status` returns `{ "enabled": false }`, `POST /billing/google` returns HTTP `503` (`not_configured`), and `POST /billing/google-notifications` returns HTTP `503` (`not_configured`).

## Build-time switch

One environment variable controls everything on the Android app side:

| Variable | Default | When set to `1` or `true` |
|---|---|---|
| `EXPO_PUBLIC_ANDROID_BILLING` | off | Keeps `com.android.vending.BILLING` in `AndroidManifest.xml`, lets `expo-iap` autolink on Android (`plugins/withOtterlyAndroid.js` and `react-native.config.js`), and turns on the Play purchase code in `src/services/purchases.ts` |

Set it **before both** `npx expo prebuild --platform android --no-install` and the Gradle/JS build. If you change it later, re-run `prebuild` so the manifest and `settings.gradle` match the JS bundle.

## Server environment variables (Convex)

Set these on your Convex deployment (staging first, then production) with `npx convex env set <NAME> <VALUE>`. Never commit values to this repo. All three are needed: without the notification settings the server would never hear about a refund, so billing stays off.

| Variable | Purpose |
|---|---|
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Full JSON key for the Google Cloud service account that has Play Developer API access. Used to call `purchases.subscriptionsv2.get`. |
| `GOOGLE_PLAY_RTDN_AUDIENCE` | Exact push endpoint URL configured on your Cloud Pub/Sub push subscription, e.g. `https://<deployment>.convex.site/billing/google-notifications`. Checked against the OIDC `aud` claim. |
| `GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL` | Email of the Google Cloud service account selected on the Pub/Sub push subscription to sign OIDC tokens. Checked against the OIDC `email` claim (must also have `email_verified: true`). |

Package name checked by the server is fixed to `com.emmannyyy.caloriekaki`. Allowed subscription product IDs are fixed to `caloriekaki.pro.monthly` and `caloriekaki.pro.annual`.

## Setup steps (in order)

### 1. Upload the first signed build to Play Console

1. In Google Play Console, create the app with package name `com.emmannyyy.caloriekaki`.
2. Build a signed AAB following [ANDROID.md](ANDROID.md) (with `EXPO_PUBLIC_ANDROID_BILLING=1` once you are ready to test billing; Play requires at least one uploaded AAB containing `com.android.vending.BILLING` before it lets you create subscriptions).
3. Upload it to an **Internal testing** track.

### 2. Create the two subscriptions in Play Console

Match the iOS product IDs exactly:

1. Go to **Monetize with Play -> Products -> Subscriptions**.
2. Create `caloriekaki.pro.monthly`:
   - Add one auto-renewing **Base plan** (for example `monthly`), billing period **1 month**.
   - Do not add a free trial or intro offer (the app copy says the charge is immediate).
   - Set prices across countries and activate the base plan.
3. Create `caloriekaki.pro.annual`:
   - Add one auto-renewing **Base plan** (for example `annual`), billing period **1 year**.
   - Do not add a free trial or intro offer.
   - Set prices across countries and activate the base plan.

Prices are always read live from Google Play, never hardcoded.

### 3. Enable the Google Cloud APIs

1. Open Google Cloud Console and select (or create) the project for Otterly Fit.
2. Enable **Google Play Android Developer API** (`androidpublisher.googleapis.com`).
3. Enable **Cloud Pub/Sub API** (`pubsub.googleapis.com`).

### 4. Create the Play API service account

1. In Google Cloud Console, go to **IAM & Admin -> Service Accounts** and create a service account (for example `otterly-play-verifier`).
2. Under the **Keys** tab, create a new **JSON** key and save it somewhere private outside this repo.
3. In Google Play Console, go to **Users and permissions -> Invite new users**.
4. Invite that service account's email address.
5. Under **App permissions**, choose `com.emmannyyy.caloriekaki` and grant:
   - **View financial data, orders, and cancellation survey responses**
   - **Manage orders and subscriptions**
6. Save and wait a few minutes for permissions to propagate (Google can take up to 24 hours on a brand-new app).

### 5. Set up Real-time developer notifications (RTDN)

1. In Google Cloud Console, open **Pub/Sub -> Topics** and create a topic (for example `otterly-play-rtdn`).
2. On that topic's **Permissions** tab, grant `google-play-developer-notifications@system.gserviceaccount.com` the role **Pub/Sub Publisher**.
3. Create a service account for push authentication (for example `otterly-play-rtdn-push`). No extra roles are required on the app data; if Pub/Sub asks, allow the Cloud Pub/Sub service agent (`service-<PROJECT_NUMBER>@gcp-sa-pubsub.iam.gserviceaccount.com`) the **Service Account Token Creator** role on that service account.
4. Create a **Push** subscription on the topic:
   - **Endpoint URL**: `https://<deployment>.convex.site/billing/google-notifications`
     - Staging: `https://cool-rabbit-290.convex.site/billing/google-notifications`
     - Production: `https://pleasant-schnauzer-634.convex.site/billing/google-notifications`
   - Check **Enable authentication**.
   - **Service account**: pick `otterly-play-rtdn-push`.
   - **Audience**: paste the exact same endpoint URL as above.
5. In Play Console, go to **Monetize with Play -> Monetization setup -> Real-time developer notifications**:
   - Paste the full topic name: `projects/<PROJECT_ID>/topics/otterly-play-rtdn`.
   - Choose **Subscriptions and voided purchases**.
   - Save changes.

### 6. Configure Convex and verify the test notification

1. Set the three environment variables on **staging** first (see table above):
   - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (paste the single-line JSON key contents)
   - `GOOGLE_PLAY_RTDN_AUDIENCE` (staging endpoint URL)
   - `GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL` (`otterly-play-rtdn-push@...`)
2. Confirm `GET https://<deployment>.convex.site/billing/google/status` returns `{"enabled":true}`.
3. Click **Send test notification** in Play Console. The push subscription should deliver it with HTTP `200`.
4. Repeat on **production** when ready.

### 7. Turn on the Android build switch

When ready to build and test:

```bash
export EXPO_PUBLIC_ANDROID_BILLING=1
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
npx expo prebuild --platform android --no-install
```

Then run the normal Android Gradle build from [ANDROID.md](ANDROID.md) with `EXPO_PUBLIC_ANDROID_BILLING=1` still exported in your shell so Metro/JS bundles it too.

To turn Android billing back off, unset `EXPO_PUBLIC_ANDROID_BILLING` (or set it to `0`), re-run `npx expo prebuild --platform android --no-install`, and rebuild.

### 8. Test with a licence tester

1. In Play Console, go to **Setup -> License testing** and add your Google account email.
2. Under **License test response**, keep `RESPOND_NORMALLY`.
3. Install the Internal testing build from the Play Store opt-in link on a real Android device signed into that Google account.
4. Check each case:
   - **Monthly & annual prices** come from Play (no hardcoded values) and the annual saving matches.
   - **Test purchase** completes with the Play test card, unlocks Pro, shows the US$2 sandbox spend cap (same as Apple sandbox), and is counted in the trial pool.
   - **Slow / pending payment** (use Play's "Slow test card, approves after a few minutes"): app shows the pending alert, does **not** unlock Pro, and does **not** acknowledge yet. Pro turns on after approval and sync/RTDN.
   - **Upgrade / downgrade** (monthly to annual or back): old subscription token is revoked via `linkedPurchaseToken` so two plans are never live together.
   - **Grace period, account hold, pause, cancel and refund**: trigger or wait through shortened test renewal intervals; verify grace keeps Pro until expiry, account hold / pause / refund remove Pro immediately, and cancelled-but-not-expired keeps Pro until the end date.
   - **Already owned & Restore**: uninstall/reinstall or clear app data, tap Restore, confirm Pro comes back and transfers from the previous anonymous key (max 3 new phones in 30 days).
   - **Manage plan**: opens Google Play's subscriptions screen for `com.emmannyyy.caloriekaki`.
   - **Offline**: airplane mode hides offers cleanly or keeps an unconfirmed purchase unacknowledged so Play retries later.

### 9. Store compliance before public rollout

- Update **App content -> Data safety** in Play Console to declare **Purchase history** (App functionality, linked to user).
- Deploy the updated `site/privacy.html` so it matches both Apple and Google Play billing.
- Note on `package.json`: `expo-iap` was removed from the static `expo.autolinking.android.exclude` list so `plugins/withOtterlyAndroid.js` can toggle it via `settings.gradle` using `EXPO_PUBLIC_ANDROID_BILLING`. With the switch off, Gradle still excludes `expo-iap` on Android and strips `com.android.vending.BILLING`.
