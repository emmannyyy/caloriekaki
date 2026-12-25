# Phase 3 Design Doc: Kaki's Holt (Otter Den Squads)

Status: **Design only — no code in this PR.**
Last updated: 25 December 2026.

## Overview

Inspired by Charlie Town's shared House loop, **Kaki's Holt** lets 2 to 6 friends form a private squad (an otter family "holt") where everyone pools clams to upgrade a shared Singapore riverfront den and sends lighthearted **"splash"** nudges to cheer each other on.

Core rule: **shared joy, zero body or diet surveillance.** A holt celebrates showing up, never calories, macros, weight, or deficits.

---

## 1. Holt Tiers (Shared Clam Pool)

Squadmates tap **"Chip in clams"** to donate clams from their own balance into the holt's pool. Cosmetic only — leaving a holt never deletes a player's personal outfits, pets, or badges.

| Tier | Name | Cumulative Clams | Visual (Vector Scene) |
|---|---|---|---|
| 1 | Mud Bank | 0 | Cozy riverbank patch, driftwood, reed grass |
| 2 | Leaf Hut | 120 | Woven palm-leaf shelter, hanging lantern, dry stones |
| 3 | Kampong Shack | 320 | Timber stilts, zinc roof, kopi table outside, potted plants |
| 4 | Shophouse Nook | 650 | Peranakan tiled front, bamboo blinds, fairy lights |
| 5 | Kallang Boathouse | 1,200 | Floating deck, kayaks, warm string lights, river skyline |
| 6 | Marina Penthouse | 2,200 | Rooftop garden terrace overlooking Marina Bay vector lights |

Each squadmate's Kaki appears lounging, waving, or floating together in the shared holt vector scene using only their equipped cosmetic look (`stage`, `outfit`, `accessory`, `pet`, `vibe`).

---

## 2. "Splash" Nudge

- One-tap warm nudge inside the holt view (e.g., *"Splash Kai to say hi!"*).
- Sends a friendly push notification: *"Mei splashed you at Kallang Boathouse — hope your day's going well!"*
- Never says *"Kai hasn't logged today!"* or reveals whether someone logged meals or hit targets.
- Optional quick preset sticker reactions: Wave, Kopi cheer, High five. No free-text chat in v1 (avoids moderation load and mean comments).

---

## 3. Convex Data Model (Proposed)

### `holts`
- `name`: string (max 32 chars, profanity-filtered)
- `joinCode`: string (6-char unambiguous uppercase code, unique via index)
- `tier`: number (`1..6`)
- `totalClams`: number (incremented atomically in contribution mutation)
- `ownerUserKey`: string
- `createdAt`: number
- `archivedAt`: optional number
- Indexes: `by_join_code` (`['joinCode']`), `by_owner` (`['ownerUserKey']`)

### `holt_members`
- `holtId`: `Id<'holts'>`
- `userKey`: string
- `displayName`: string (first name / nickname only, max 16 chars)
- `lookJson`: string (sanitised cosmetic fields only: `{ stage, outfit, accessory, pet, vibe }`)
- `contributedClams`: number
- `lastActiveDay`: optional string (bucketed weekly presence only — NOT exact meal timestamps)
- `splashesMuted`: boolean
- `joinedAt`: number
- `leftAt`: optional number
- Indexes: `by_holt` (`['holtId']`), `by_user` (`['userKey']`)

### `holt_contributions`
- `holtId`: `Id<'holts'>`
- `userKey`: string
- `amount`: number (integer, capped per day)
- `dateKey`: string (server SGT date)
- `idempotencyKey`: string (client UUID so retries never double-spend)
- `createdAt`: number
- Indexes: `by_holt_date` (`['holtId', 'dateKey']`), `by_user_date` (`['userKey', 'dateKey']`), `by_idem` (`['idempotencyKey']`)

### `holt_splashes`
- `holtId`: `Id<'holts'>`
- `fromUserKey`: string
- `toUserKey`: string
- `preset`: `'wave' | 'kopi' | 'high_five'`
- `createdAt`: number
- Indexes: `by_pair` (`['fromUserKey', 'toUserKey', 'createdAt']`), `by_recipient` (`['toUserKey', 'createdAt']`)

### Server-side Clam Spend Reconciliation
Because clams are currently local SQLite (earned from local logs), Phase 3 must add a lightweight **server-side clam wallet** (or signed daily claim receipt) before letting users donate clams to a shared holt:
- Client sends daily activity claim booleans (`hadMeal`, `hitProtein`, `hitWater`, `hadWorkout`) for the server SGT date **without** sending meal contents, calories, or macros.
- Server caps claims per SGT day to match local rules (max 12/day) so a modified client cannot mint unlimited clams and boost a holt to Tier 6 overnight.
- Personal shop purchases continue to work 100% offline; only holt contributions require server-verified balance.

---

## 4. Identity & Account Evolution

Today, Otterly Fit uses anonymous `deviceId`-backed sessions (`dev_<hash>`). Before shipping Kaki's Holt:
- Let users optionally link **Sign in with Apple** (and Google Sign-In on Android) so switching phones or reinstalling preserves their holt membership, squadmates, and contributed clams.
- Keep anonymous participation working for Phase 3 testing, but warn users that deleting the app without linking an account may lose access to their holt.
- Add `displayName` + avatar look sync only when a user opts into creating or joining a holt.

---

## 5. Privacy & ED-Safety Boundaries

### What squadmates CAN see
- Nickname (chosen specifically for Kaki's Holt)
- Kaki's cosmetic look (`stage`, `outfit`, `accessory`, `pet`) and gentle `vibe` (`radiant`, `steady`, `cozy`, `rested`)
- Total clams contributed to the holt
- Squad tier & combined contribution progress

### What squadmates MUST NEVER see
- Calories eaten, calorie goal, remaining calories, or deficits
- Macro grams or targets (protein/carbs/fat)
- Weight, target weight, body measurements, or physique vault photos
- Individual meal titles, meal photos, or meal timestamps
- Exact missed-day counts or broken-streak shaming indicators
- Whether a friend ate "too little" or "too much"

### Notifications & Quiet Hours
- Enforce Singapore quiet hours (`22:30` to `07:30` SGT) on server-dispatched push notifications.
- Per-member toggle: **"Mute splashes"** (keeps user in the holt silently).
- Per-member setting: **"Leave holt"** at any time with zero penalty or dramatic notice.

---

## 6. Abuse & Anti-Gaming Mitigations

1. **Mule / alt accounts boosting a holt:**
   - Require each member to pass the same 3-distinct-server-day gate before joining or contributing (mirrors Phase 2 referrals).
   - Cap daily contributions per user at **30 clams/day** and enforce unique `deviceFingerprint` per holt.
2. **Splash spam / harassment:**
   - Max **1 splash per sender → recipient per 24 hours**, and max **3 received splashes per user per day**.
   - Preset messages only (no free text). Easy mute + block controls.
3. **Holt-hopping / churn:**
   - Max **1 holt per user** in v1 (keeps it cozy and prevents farming).
   - **7-day cooldown** after leaving a holt before joining another.
4. **Offensive holt names / nicknames:**
   - Strict length cap, basic blocklist + Unicode normalization, and one-tap **Report name** action that resets the name for review.
5. **Account deletion (`DELETE /api/account`):**
   - Removes the user's `holt_members` row, anonymizes historical `holt_contributions` (`userKey: 'deleted'`, keeping the shared tier intact so friends aren't punished), deletes `holt_splashes` involving the user, and transfers `ownerUserKey` to the longest-tenured remaining member (or archives the holt if empty).
6. **Join-code brute force:**
   - Rate-limit `POST /api/holts/join` by user + network (5 tries/hour, matching referral safety patterns). Unambiguous 6-char charset (32^6 ≈ 1 billion combinations).

---

## 7. Open Product Questions Before Building Phase 3

1. Should a user's `totalClams` stay with the holt when they leave, or be refunded? *(Recommended: stays with the holt so friends never lose a tier, with clear copy before chipping in.)*
2. Should holt membership be free or Pro? *(Recommended: free to join and create up to 1 holt of 4; maybe Pro unlocks custom holt themes or up to 6 members — owner decides.)*
3. Should Kaki's Holt live as a 4th tab inside `JourneySheet` ("Holt") or replace a header pill? *(Recommended: 4th tab inside `JourneySheet` so Today stays calm and uncluttered.)*
