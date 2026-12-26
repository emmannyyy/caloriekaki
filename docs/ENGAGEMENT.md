# Otterly Fit: Kaki World (Engagement, Clams, Shop, Badges & Referrals)

Status: **In review (PR #20)** on branch `feat/kaki-world` (base `main` at `a29146a`).
Last updated: 25 December 2026.

## Core Design Principles

1. **Everything earned is derived from history.** Just like `src/features/journey/engine.ts` computes streaks, stages, and passes from logged dates, **clams earned**, **badges**, and **weekly vibe** are computed purely from SQLite history (`meals`, `workouts`, `habit_logs`, `habits`, `goals`). Backfilling, editing, or deleting logs automatically recalculates everything accurately.
2. **Spending uses a minimal append-only ledger.** Only clam *spending* (and any future refunds) is stored in SQLite (`clam_ledger`). Balance is `Math.max(0, earned - spent)`.
3. **100% vector art.** All outfits, accessories, companion pets, Singapore backgrounds, badges, and clam icons are drawn in pure vector SVG (`src/components/kaki/*` + `react-native-svg`). No raster or AI-generated images.
4. **Kind & safe for eating-disorder recovery.** Kaki never looks fat, thin, sad, or ashamed. Low calories or big deficits are **never** rewarded. Quiet weeks simply make Kaki cosy or rested — never punished.
5. **Referrals are verified on the server.** A friend qualifies after logging on **3 different Singapore days**. That gives clams, the invite-only outfit (`buddy_scarf`), badges and two friend rewards, and every 5 friends give a free month of Pro (see Section 6).

---

## 1. Currency: Clams

Pure calculation lives in `src/features/journey/clams.ts`.

### Daily Earning Rules (per valid SGT date `<= todayDateKey`)

| Action | Clams | Cap / Rule |
|---|---|---|
| 1st meal logged | +2 | Once per day |
| 2nd meal logged | +1 | Once per day |
| 3rd+ meal logged | +1 | Once per day (max +4/day from meals) |
| Protein target hit (`proteinG >= goals.proteinG`) | +3 | Once per day (only when `goals.proteinG > 0`) |
| Water habit target hit (`count >= targetCount`) | +2 | Once per day (any active water habit) |
| Any workout or run logged | +3 | Once per day |

**Max steady daily clams:** **12 clams/day** (4 meals + 3 protein + 2 water + 3 workout).
**Typical casual user (2 meals + water):** **5 clams/day**.
**Typical steady user (3 meals + protein + water, or 3 meals + workout):** **9–10 clams/day**.

### Streak Milestone Bonuses (based on `journey.best`)

| Streak | Clams |
|---|---|
| 3 days | +10 |
| 7 days | +20 |
| 14 days | +30 |
| 30 days | +50 |
| 50 days | +75 |
| 100 days | +120 |
| 200 days | +180 |
| 365 days | +300 |

### Badge Bonuses

Every non-streak badge awards **+8 to +25 clams** once earned (see Section 4).

### Verified Referral Bonus

- **+40 clams** per qualified friend (after friend logs on 3 distinct SGT calendar days verified on the Convex server). Capped at **20 rewarded referrals** (`800` clams max).
- Invitee also earns **+40 clams** once they complete their 3rd active day.

### Anti-Gaming & Edge-Case Invariants

- Invalid dates (e.g. `2026-02-29`) and future dates (`dateKey > todayDateKey`) are ignored.
- Editing/deleting logs reduces `earned`; `balance` is clamped to `>= 0`. Items already purchased stay owned in `clam_ledger`.
- Calorie deficit / low intake is **never** a clam trigger.
- Logging 10 tiny snacks in one day still caps at **+4 clams** for meals.
- Logging 3 workouts in one day still caps at **+3 clams** for workouts.
- Feedback: `+X clams` pill toast (`ClamToast`) with pearl-clam vector icon, haptics, and `clam_earn.wav` sound (`src/services/feedback.ts`). Always respects Reduce Motion and never fires on initial app hydration, wipe, or bundle import.

---

## 2. Kaki's Shop & Unlock Pacing

Catalog lives in `src/features/journey/shop.ts`.

### Outfits (15 total)

- **Streak / Active-Day Only (9 existing — price 0, keep streaks meaningful):**
  - `headband` (0 active days), `towel` (2 active days), `cap` (5 active days), `shades` (7-day streak), `apron` (10 active days), `medal` (21 active days), `hoodie` (30-day streak), `cape` (75 active days), `crown` (100-day streak)
- **Shop Outfits (5):**
  - `singlet` — **25 clams** (Army PT Singlet)
  - `bucket_hat` — **28 clams** (Safari Bucket Hat)
  - `hawker_tee` — **35 clams** (Kopitiam Tee)
  - `batik` — **42 clams** (Batik Shirt)
  - `raincoat` — **50 clams** (Monsoon Raincoat)
- **Invite-Only Outfit (1):**
  - `buddy_scarf` — **Unlock by inviting 1 friend who logs 3 days** (Kaki Squad Scarf)

- **Friends-Only Outfit (1):**
  - `captain_cap` — **15 qualified friends** (Captain's Cap)

### Accessories (6 shop items)

| Item ID | Name | Price |
|---|---|---|
| `kopi_cup` | Kopi Cup | 15 clams |
| `water_bottle` | Water Bottle | 18 clams |
| `ezlink` | EZ-Link Card | 20 clams |
| `kettlebell` | Kettlebell | 22 clams |
| `smartwatch` | Fitness Watch | 24 clams |
| `boba` | Boba Cup | 26 clams |

### Companion Pets (5 shop items)

| Item ID | Name | Price |
|---|---|---|
| `mynah` | Javan Mynah | 40 clams |
| `kingfisher` | Kingfisher | 45 clams |
| `community_cat` | Void Deck Cat | 55 clams |
| `baby_otter` | Baby Otter | 60 clams |
| `hornbill` | Hornbill | 75 clams |
| `raft_pup` | Raft Pup | Not for sale: 5 qualified friends |

### Singapore Backgrounds (6 shop items)

| Item ID | Name | Price |
|---|---|---|
| `void_deck` | HDB Void Deck | 30 clams |
| `hawker` | Hawker Centre | 35 clams |
| `ecp` | East Coast Park | 40 clams |
| `mrt` | MRT Platform | 45 clams |
| `bukit_timah` | Bukit Timah Hill | 50 clams |
| `marina_bay` | Marina Bay Night | 65 clams |

### Pacing Check (Target: 1 unlock every 2–4 days)

A steady user earning ~9 clams/day + milestone/badge bonuses unlocks:
- **Day 1:** 3 meals + water + protein (+9) + `protein_day` badge (+8) = **17 clams** → can grab `kopi_cup` (15).
- **Day 2:** +9 + `towel` (streak item) = **26 clams** total → `water_bottle` (18) or `singlet` (25).
- **Day 3:** +9 + 3-day streak (+10) = **45 clams** → `hawker` (35) or `mynah` (40).
- **Day 5–7:** +27 + 7-day streak (+20) + `ten_meals` (+8) = **100+ clams** → `kingfisher` (45) + `ecp` (40).
- **Days 8–30:** 9 clams/day × 23 days = 207 clams + 14-day (+30) + 30-day (+50) + badges (~60) = **~347 clams** → enough for **8–10 shop items** across the month (~1 new unlock every **2.5–3 days**).

---

## 3. Weekly Vibe (Kind Mascot Reactions)

Pure calculation lives in `src/features/journey/weeklyVibe.ts`. Window: last 7 SGT days `[today - 6 .. today]`.

| Vibe | Trigger | Visual & Tone |
|---|---|---|
| `radiant` | `activeDays >= 5`, OR (`activeDays >= 4 && workoutDays + proteinDays >= 2`) | Warm golden halo + gentle sparkles. Cheerful, proud copy. |
| `steady` | `activeDays >= 3` | Soft sunlit glow. Encouraging, grounded copy. |
| `cozy` | `activeDays >= 1` | Soft cream halo, gentle warmth. Kind, zero guilt. |
| `rested` | `activeDays === 0` | Calm lavender-cream halo, sleepy/cosy tone. Welcoming back, zero shame. |

**Strict ED-safety rules:**
- `weeklyVibe` never reads calorie totals or deficits.
- Kaki's body proportions never change based on logging frequency, weight, or calories.
- No guilt copy ("you missed", "lazy", "slacking", "fat", "skinny").

---

## 4. Badges (6 Groups, 31 Badges Total)

Pure calculation lives in `src/features/journey/badges.ts`.

### Logging (4 badges)
- `first_snap` — First Snap (1 photo meal logged, **+8 clams**)
- `ten_meals` — Getting Going (10 meals logged, **+8 clams**)
- `fifty_meals` — Steady Hands (50 meals logged, **+15 clams**)
- `hundred_meals` — Century Club (100 meals logged, **+25 clams**)

### Food (4 badges)
- `protein_day` — Protein Win (1 day hitting protein target, **+8 clams**)
- `protein_week` — Protein Week (5 protein-goal days inside any 7-day window, **+15 clams**)
- `water_week` — Hydrated Week (5 water-goal days inside any 7-day window, **+15 clams**)
- `full_day_trio` — Full Trio (breakfast, lunch & dinner on the same day, **+8 clams**)

### Training (5 badges)
- `first_workout` — First Session (1 workout logged, **+8 clams**)
- `first_run` — First Run (1 running session, **+10 clams**)
- `first_ippt` — IPPT Logged (1 IPPT session or result, **+15 clams**)
- `hyrox_set` — HYROX Grit (1 HYROX session or ≥4 completed station splits, **+15 clams**)
- `weekend_warrior` — Weekend Warrior (workouts on both Saturday & Sunday of the same weekend, **+15 clams**)

### Streaks (8 badges — from `MILESTONES`)
- `3, 7, 14, 30, 50, 100, 200, 365` days (based on `journey.best`). Clam rewards listed in Section 1.

### Singapore (4 badges)
- `hawker_explorer` — Hawker Explorer (10 distinct SG hawker/local dishes logged, **+20 clams**)
- `kopi_siu_dai_week` — Kopi Siu Dai Week (kosong/siu dai/zero-sugar drink OR kosong habit completed on 5 days in any 7-day window, **+15 clams**)
- `kopitiam_morning` — Kopitiam Morning (5 SG breakfast logs, **+12 clams**)
- `cai_fan_pro` — Cai Fan Pro (5 cai fan / mixed veg rice / nasi padang logs, **+12 clams**)

### Friends (6 badges)
- By qualified friends, from the server's count: `raft_starter` (1, **+10 clams**), `good_company` (3, **+15 clams**), `full_raft` (5, **+20 clams**), `otter_colony` (15, **+25 clams**)
- By days a picture was shared, at most one a day: `show_and_tell` (1, **+8 clams**), `storyteller` (10, **+15 clams**). Counted only when the share sheet says it was shared. Android never says, so these two are left out there.
- The first fresh reply from the server after an update marks friend badges already earned as seen, so they don't replay.

---

## 5. Share Cards

- **Weekly Recap Card** (`src/features/journey/components/WeeklyRecapView.tsx` + `src/features/journey/recap.ts`):
  - Two sizes: **4:5 Post** (`1080 × 1350`) and **9:16 Story** (`1080 × 1920`), captured via `react-native-view-shot` and shared with `expo-sharing`.
  - Shows Kaki in their equipped outfit, accessory, pet, Singapore background, and weekly vibe glow + proud stats (active days, streak, meals logged, workouts, protein wins) + mini badges + `Otterly Fit` + user's short invite code (when available).
  - **Weight privacy:** weight is **never** shown unless the user explicitly turns on the `"Include weight"` toggle (default **OFF**).
- **Celebration Share Card** (`src/features/journey/components/CelebrationScreen.tsx`):
  - Supports streak milestones, stage upgrades, outfit unlocks, and badge unlocks (`AchievementBadge` + `+X clams` pill).
  - Share picture shows Kaki in their full look + app name + invite code (when available).

---

## 6. Phase 2: Invite Friends (Convex Staging)

- Backend tables in `convex/schema.ts`: `referral_codes` and `referrals`.
- Backend logic in `convex/referrals.ts`:
  - `INVITE_REWARD_CLAMS = 40`, `INVITE_REQUIRED_DAYS = 3`, `MAX_REWARDED_REFERRALS = 20`.
  - Server-side qualification uses **server clock SGT dates** (`getSgtDateKey(new Date(now))`) on `POST /api/referrals/checkin`. Client-supplied dates are never trusted.
  - Prevents self-referrals, circular `A <-> B` referrals, and repeat redemptions by `userKey` OR `deviceFingerprint`.
  - Rate limits redemptions (5/day/user, 10/7d/network).
- Free months (`FREE_MONTHS` in `convex/referrals.ts`, sent to the app in the status reply):
  - Every **5** friends who qualified and whose phone is proven give one month of **30** days, at most **3** per person, ever. Both are checked when the status is read or a month is started, so either can come first.
  - Months are banked. The person starts one when they want, and one started while another runs adds its days on the end. They wait while someone has a purchase or tester access. A month already running keeps its end date if they buy a plan.
  - Plan order in `refreshPlan`: purchase, tester, free month, nothing. The account kind is `reward`: Pro counts, US$3 of AI per 30 days (`REWARD_SPEND_CAP_USD`), and it shares the testers' daily AI total.
  - Deleting data keeps `rewardMonthsUsed`, so the limit of 3 stays. New friends after that count on from there.
- HTTP routes in `convex/http.ts` (all require `phone` session token via `withToken('phone', ...)`):
  - `GET /api/referrals/status`
  - `POST /api/referrals/redeem`
  - `POST /api/referrals/checkin`
  - `POST /api/referrals/claim-month`
- App client in `src/services/referrals.ts` (uses `DEFAULT_CONVEX_SITE_URL`, never reads `EXPO_PUBLIC_CONVEX_SITE_URL`; degrades cleanly offline or if prod returns 404).
- Deployed and verified on **staging** (`cool-rabbit-290`) only — **never** deployed to prod here.

---

## 7. Phase 3: Kaki's Holt (Design Doc Only)

See [KAKI_HOLT.md](./KAKI_HOLT.md) for the full design covering squads of 2–6 friends pooling clams to upgrade a shared otter den, "splash" nudges, backend data model, privacy/ED-safety boundaries, and anti-abuse mitigations.

---

## Verification Log

- **Typechecks:**
  - `npm run typecheck` (`tsc --noEmit`): PASS (0 errors)
  - `npx tsc -p convex/tsconfig.json --noEmit`: PASS (0 errors)
- **Unit & backend tests:**
  - `npm test`: **53/53 suites passed, 1013/1013 tests passed**
  - Includes `__tests__/clamsAndShop.test.ts`, `__tests__/badgesAndRecap.test.ts` (including multi-badge `describeCelebration` note), `__tests__/kaki.test.ts`, and `__tests__/referrals.test.ts` (FakeConvex end-to-end backend + abuse + rate-limit + zero-Pro-grant tests).
- **Convex staging deploy (`cool-rabbit-290` only; prod untouched):**
  - `npx convex dev --once` succeeded (`https://cool-rabbit-290.ap-southeast-2.convex.cloud`, 3.51s) and regenerated `convex/_generated/api.d.ts` (`referrals` only). Also pushed pre-existing `meals.by_deleted_at` and `meals.by_user_seq` indexes to staging.
  - Live staging smoke test against `https://cool-rabbit-290.ap-southeast-2.convex.site`: created 2 test device sessions (`200`/`200`), fetched A's code (`200`), verified self-redeem rejected (`400 self_referral`), redeemed A's code from B (`200 pending`), sent 2 same-day check-ins including a forged `dateKey: '2026-01-01'` (both returned `daysLogged: 1`), confirmed A saw `pendingCount: 1, qualifiedCount: 0, bonusClamsEarned: 0`, and cleaned up both test sessions via `DELETE /api/account` (`200`/`200`).
- **iPhone 16e Simulator QA (iOS 26.2, Release bundle via `npx expo export:embed`):**
  - All 8 screenshots captured under `docs/screenshots/kaki-world/` via T3 `device_open` + `agent-device open <deep-link>` + `agent-device screenshot` (`press` failed on this macOS host with `"Runner did not accept connection: this Xcode cannot start its simulator service on this macOS"` because the running `agent-device` daemon uses `/Applications/Xcode.app` instead of `Xcode-27.app`):
    - `docs/screenshots/kaki-world/01-today.png`
    - `docs/screenshots/kaki-world/02-journey.png`
    - `docs/screenshots/kaki-world/03-shop.png`
    - `docs/screenshots/kaki-world/04-badges.png`
    - `docs/screenshots/kaki-world/05-celebration.png`
    - `docs/screenshots/kaki-world/06-share-card-4x5.png`
    - `docs/screenshots/kaki-world/07-share-card-9x16.png`
    - `docs/screenshots/kaki-world/08-invite.png`
  - Visual polish fixed during QA: rounded Kaki's background frame on `Today` (`KakiSays.tsx`), fixed deep-link tab switching while `JourneySheet` is already open (`App.tsx`, `look.tsx`, `JourneyContext.tsx`, `JourneySheet.tsx`), added `?format=story|4x5` deep-link support for `WeeklyRecapView`, shortened recap stat labels + switched `9:16` Story stats to a 2×2 grid (`recap.ts`, `WeeklyRecapView.tsx`) to eliminate truncation, added seamless sky/ground framing for `9:16` Story in `KakiBackdrop.tsx`, and noted extra badges in `describeCelebration` (`engine.ts`) when multiple badges unlock together.
- **Guardrails verified:**
  - Zero edits to tester code or Token Pass paths.
  - Zero `.env*` or secrets committed.
  - No production Convex deploy, no TestFlight upload, no merge.
