# Launch checklist

Last checked 22 December 2026.

## Backend (Convex)

| | Deployment | Used by |
|---|---|---|
| Production | `pleasant-schnauzer-634` | The app, the site and the connector. Live. |
| Staging | `cool-rabbit-290` (called "dev" by Convex) | Testing only. No AI keys. |

- Every function is internal. The public surface is the HTTP routes in `convex/http.ts`, which check a token and rate limits.
- Test on staging first: `npx convex dev --once`. Then deploy: `npm run deploy:backend`. Needs Node 22 (`.nvmrc`).
- Back up before schema changes: `npx convex export --prod --path <folder>`.
- `DELETE /api/account` removes a person's meals, habits, workouts, coach notes and tokens. It keeps the usage total, and whether the phone was proven (below).

## Tester codes

Each tester gets a named code to type in Profile. Make one with `node scripts/tester_code.mjs "Name"`. Only its hash is stored on the server.

## Must be done before submitting

- [ ] Switch Otterly Fit AI to its production provider keys.
- [x] Done 26 December 2026: set `TESTER_CODES_ENABLED` to `false` in `src/components/TesterCodeCard.tsx`, and `TESTER_CODES_DISABLED` to `true` on production.
- [ ] Check the provider balance and monthly limit.
- [ ] Turn on Pro (see below), or decide what happens after the 3-day trial without it. Photo scans and Kaki's AI stop then.
- [ ] Fill in App Privacy in App Store Connect with the answers below.
- [x] New screenshots and store text, uploaded 22 December 2026.
- [ ] Try a watch sync and a photo scan on a real iPhone.
- [ ] On a real iPhone, check the Physique Vault: Face ID, passcode fallback, no passcode set, and the app switcher picture.
- [ ] Publish the site's privacy page together with the app version it describes.

## App Privacy answers

These match `PrivacyInfo.xcprivacy`. Nothing is used for tracking. Purpose for all: App Functionality. Linked to the user: yes, through the anonymous device ID.

| Data type | Why |
|---|---|
| Photos or Videos | Meal photos sent for a scan |
| Audio Data | Voice notes sent to Coach |
| Other User Content | Typed meals and Coach messages |
| Health | Diet, body details used for the plan, and notes such as allergies |
| Device ID | Runs the trial and rate limits |
| Product Interaction | AI usage totals |
| Purchase History | Which plan someone has and when it ends |

Apple Health data is not on this list because it never leaves the phone.

## Turning on Pro

The app and server are ready. Upgrade buttons stay hidden until Apple returns these products.

1. Sign the Paid Apps agreement in App Store Connect, with bank and tax details. Owner only.
2. Done 22 December 2026: group "Otterly Fit Pro" with `caloriekaki.pro.annual` and `caloriekaki.pro.monthly`, priced in 175 countries from the Singapore price. No introductory offer: the app says the charge is immediate.
3. Done: App Store Server Notifications (version 2, production and sandbox) point at `https://pleasant-schnauzer-634.convex.site/billing/apple-notifications`.
4. Test buying, restoring, cancelling and a refund on TestFlight.
5. Attach the subscriptions to the app version when submitting. Update `ios/store/review/notes.txt`, which says there are no purchases, and the description.

## AI limits

- [ ] Limits per person, per device and per day are set in `convex/` and tested on staging.
- [ ] The daily AI budget (`AI_DAILY_BUDGET_USD`) is set for the expected number of people.
  Without it: US$20 a day in total, of which US$5 is for trials and US$5 for testers and free months from friends together. Of the trials' US$5, US$1 is for phones that aren't proven. `AI_TRIAL_DAILY_BUDGET_USD`, `AI_TESTER_DAILY_BUDGET_USD` and `AI_UNPROVEN_DAILY_BUDGET_USD` change those three.
- [ ] Someone gets an alert for the log line "Half of today's AI budget is used". It is written once a day for each total.
- [ ] `src/ai/guard.ts` runs in the app and again on the server.
- [ ] API keys exist only in Convex, not in the app or this repo.

See today's spending: `npx convex run --prod ai:status`.

## Proven phones (App Attest)

An iPhone proves itself once, quietly, after its free trial starts (`src/services/appAttest.ts`, `convex/attest.ts`). Nobody is blocked for not doing it. Android, simulators and builds up to 31 share a small daily AI total instead, and see the usual "busy today" message when it is used up. Anyone with a purchase or a tester code counts as proven.

- `ai:status` shows both totals, new phones by proof, and how many proved themselves today.
- Refusals are logged as "Attestation refused:" with the check that failed.
- `APP_ATTEST_OFF=1` on production treats everyone as proven, for emergencies.
- `APP_ATTEST_ALLOW_DEVELOPMENT=1` accepts builds run from Xcode with the development entitlement. Staging only.
- Deploy the server before the app build that uses it.
- [x] Add the App Attest entitlement to `ios/CalorieKaki/CalorieKaki.entitlements` by hand (it is in `app.json` too), then run `pod install`.
- [ ] On a real iPhone with a TestFlight build, check that `attestedToday` in `ai:status` goes up.
- [x] The privacy page says, under Deletion, that we keep a note that the phone was checked with Apple.

## Apple Health

- What is read and written, and the rules behind it, are in [HEALTH.md](HEALTH.md).
- `src/services/healthMerge.ts` keeps one entry when a watch and a person log the same session.
- Only workouts count as burned calories. Steps and other movement are already in the daily target.
- Sessions linked to Health are left out of what Coach is sent.
- `ios/` is generated. Permissions and entitlements live in `app.json`.

## Release

`cd ios && ~/.claude/skills/ship-ios-app-store/scripts/fl.sh beta` for TestFlight. Submitting to Apple needs the owner's go-ahead.

## Name

The app was called CalorieKaki until 23 December 2026. These keep the old name on purpose, because changing them would lose people's data, purchases or links: the bundle id `com.emmannyyy.caloriekaki`, product ids `caloriekaki.pro.*`, the database `caloriekaki.db`, secure storage keys, the `caloriekaki://` link (alongside `otterlyfit://`), the `x-caloriekaki-*` response headers, the generated Xcode project `ios/CalorieKaki.xcodeproj`, and `caloriekaki.emmanbuilds.com` (same site as `otterlyfit.emmanbuilds.com`).

- `ios/` is generated and edited by hand since. Don't run `expo prebuild --clean`: it would name the project after the new app name and break `ios/store/ship.json`.
- [ ] Retake the App Store screenshots in `ios/store/screenshots`. They still show the old name.
