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

## Must be done before submitting

- [ ] Top up OpenRouter. Photo scans fail while the balance is below zero.
- [ ] Give the app its own OpenRouter key with a monthly limit. The current key looks shared with other projects.
- [ ] Decide what happens after the 3-day trial. Photo scans and Kaki's AI stop, and there is nothing to buy yet.
- [ ] Fill in App Privacy in App Store Connect with the answers below.
- [ ] New screenshots.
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

Apple Health data is not on this list because it never leaves the phone.

## Apple Health

- Reads workouts, steps, active energy, distance, heart rate, resting heart rate, sleep and weight. Writes workouts.
- `src/services/healthMerge.ts` keeps one entry when a watch and a person log the same session.
- Only workouts count as burned calories. Steps and other movement are already in the daily target.
- Sessions linked to Health are left out of what Coach is sent.
- `ios/` is generated. Permissions and entitlements live in `app.json`.

## Release

`cd ios && ~/.claude/skills/ship-ios-app-store/scripts/fl.sh beta` for TestFlight. Submitting to Apple needs the owner's go-ahead.
