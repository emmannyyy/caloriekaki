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
- `DELETE /api/account` removes a person's meals, habits, workouts, coach notes and tokens. It keeps the usage total so the trial can't be restarted.

## Tester codes

Each tester gets a named code to type in Profile. It gives Pro limits for 90 days on up to 3 phones and counts their AI use by name.

- New code: `node scripts/tester_code.mjs "Name"`. Only its hash is stored on the server.
- See everyone's use: `npx convex run --prod testers:usage`.
- Switch someone off: `npx convex run --prod testers:setActive '{"name":"Name","active":false}'`.

## Must be done before submitting

- [ ] Move Otterly Fit AI off the owner's Token Pass and OpenCode Go plans before public launch (remove `TOKEN_PASS_API_KEY` and `OPENCODE_GO_API_KEY`). Both plans' terms bar serving other people. Testing only.
- [ ] Set `TESTER_CODES_ENABLED` to `false` in `src/components/TesterCodeCard.tsx`. Apple doesn't allow codes that unlock paid features. Close the server side too: `npx convex env set --prod TESTER_CODES_DISABLED true`. People who already used a code keep it.
- [ ] Top up OpenRouter. Photo scans fail while the balance is below zero.
- [ ] Give the app its own OpenRouter key with a monthly limit. The current key looks shared with other projects.
- [ ] Turn on Pro (see below), or decide what happens after the 3-day trial without it. Photo scans and Kaki's AI stop then.
- [ ] Fill in App Privacy in App Store Connect with the answers below.
- [x] New screenshots and store text, uploaded 22 December 2026.
- [ ] Try a watch sync and a photo scan on a real iPhone.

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

## Keeping AI costs and abuse down

| Guard | Limit |
|---|---|
| Per person | 20 requests a minute; on the trial, 3 photo scans, 40 typed meals and 150 chat requests a day; on Pro, 120, 120 and 400. Retries and fixes of one photo count once, and failures on our side are given back |
| Spending per person | US$1 for the whole trial; US$20 every 30 days on Pro; US$2 every 30 days on a test (sandbox) purchase |
| Everyone, a day | US$40 in total (`AI_DAILY_BUDGET_USD`). Trials and test purchases can use at most US$10 of it (`AI_TRIAL_DAILY_BUDGET_USD`), so they can't stop paying users. Testers can use at most US$10 of the rest (`AI_TESTER_DAILY_BUDGET_USD`). Setting any of them to 0 switches that group's AI off |
| Trials on one network | US$3 a day, 40 new phones an hour |
| Subscription | Its allowance and daily counts follow it, whichever phone it is on. It can move to 3 new phones in 30 days |
| Size | 12,000 characters a message, 60,000 a request, 4 photos, 1 voice note, 1,024 tokens per chat reply |
| Topic, prompts, tools and model | Ours only; whatever the caller asks for is ignored |
| Diary | 60 changes a minute and 1,000 a day; 8,000 meals a person; 40 items a meal |

Days are Singapore days. Costs are the provider's reported use at list price, reserved at an upper estimate before each call. Prices are in `convex/aiRequest.ts`; update them when a model changes.

See today's spending, the biggest accounts and new phones: `npx convex run --prod ai:status`.

Not covered yet: many fake devices from many networks. The trial total caps the damage. Apple's App Attest would close it. Also set a spending limit with each AI provider.

API keys exist only in Convex. They are not in the app, this repo or its history. GitHub blocks pushes that contain a key.

## Apple Health

- Reads workouts, steps, active energy, distance, heart rate, resting heart rate, sleep and weight. Writes workouts.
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
