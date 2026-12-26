# Otterly Fit — Singapore AI Calorie & Habit Tracker

**Otterly Fit** (`com.emmannyyy.caloriekaki`) is a clean-room, local-first, Singapore-localised AI calorie and habit tracker built with **Expo (React Native + TypeScript)**, iOS-first and Android-ready.

- **Website & Privacy Policy:** https://otterlyfit.emmanbuilds.com
- **Free Forever with BYOK:** Bring your own free **Google AI Studio Gemini** key (or **DeepSeek V4.1 Flash** key) — stored locally in the iOS Keychain (`expo-secure-store`) with zero middleman servers.
- **Optional Pro:** Managed AI, cloud sync and a hosted connector on the Convex backend in `convex/`.
- **Exposed Hosted MCP & REST API:** Connect Claude Desktop, Cursor, Hermes, or any personal AI agent directly to your meal & habit log via Streamable HTTP MCP (`POST /mcp`) or bearer-token REST API.

---

## Key Features

1. **7-Step Biometric Onboarding & Personalized Plans:**
   - Mifflin-St Jeor BMR + TDEE + body-weight macro split tailored to sex, age, height, current/target weight, weekly pace, activity level, and training styles (Gym, Running/Marathon, HYROX, BFT, Revel, F45, SG IPPT).
   - Subscription-first happy path (**Otterly Fit Pro**), with **Developer / BYOK Keys** (Google AI Studio Gemini + OpenRouter with SGT monthly scan cap + DeepSeek) discreetly tucked under Advanced settings.
2. **Singapore Food & Chain Nutrition Index (`2,857` verified items):**
   - **2,692** official **HPB SG FoodID** (Health Promotion Board) dishes including hawker centre plates, *cai fan*, and *kopi/teh* modifiers (`kopi o kosong`, `teh c siu dai`, `peng`, etc.).
   - **90** published Singapore chain menu items (**McDonald's SG, KFC SG, Subway SG, Ya Kun Kaya Toast, Toast Box, Stuff'd, LiHO, Gong Cha, Starbucks SG**).
   - **75** bottled, canned and packet drinks from Singapore labels, each with its source link.
   - **Open Food Facts** barcode lookup for NTUC / Cold Storage packaged foods.
2. **Tool-Grounded Streaming Vision AI :**
   - Streams SSE tokens directly into an editable review sheet for zero perceived latency.
   - Calls `search_sg_food_db`, `lookup_chain_menu`, and `lookup_barcode` tools to anchor every plate component to official nutrition sources instead of raw pixel guesses.
   - Downscales meal photos (~896px JPEG) to stay well within Google AI Studio's free-tier TPM/RPD limits.
   - **Own AI plans:** Vercel Token Pass and OpenCode Go keys, called directly from the phone (`src/ai/aiPlans.ts`).
   - **Measured photo accuracy:** 26.4% mean calorie error on 60 weighed, unseen meals ([docs/PHOTO_ACCURACY.md](docs/PHOTO_ACCURACY.md)).
3. **Hybrid Athlete Training Hub (`125` exercises) & Official Singapore IPPT Trainer:**
   - **Weightlifting / Gym:** 83 exercises, Push/Pull/Legs templates, Sets × Reps × kg, Epley 1RM, PR detection, and active calorie burn.
   - **Running / Half & Full Marathon:** Pace calculator + Riegel race-time predictor.
   - **HYROX, BFT & Revel:** All 8 official HYROX stations + 8×1km runs (Men/Women Open & Pro), all 9 BFT classes, and Revel Spin/HIIT classes.
   - **Singapore MINDEF IPPT Trainer:** All 14 age groups (18–60), 60s countdown timer, 400m lap splits, Gold/Silver/Pass thresholds, and S$500/S$300/S$200 awards.
   - **Gamification:** Strict-day streak, XP, Athlete Ranks (`Rookie → Gold Standard`), and Net Calories (`Eaten − Burned`).
4. **Private On-Device Physique Progress Vault (Security-Hardened):**
   - Face ID / Touch ID / Passcode locked (auto-locks on app background), guided Front/Side/Back monthly check-ins, and side-by-side Before/After comparison with Weight/Waist Δ.
   - **100% On-Device Only:** Random UUID filenames in private app storage + sharded Keychain (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) index; strictly excluded from cloud sync, AI vision, and JSON/CSV exports.
5. **Retention, Shareable Day Card & Data Portability:**
   - Animated SVG calorie/macro rings, streaks, tailored goal modes (Cut / Maintain / Bulk), and contextual SGT meal-time nudges (`expo-notifications`).
   - Shareable **day card** with every meal on it, sized for a story, TikTok or a post, in five templates (Clean, Big number, Receipt, Film, Picnic). `src/services/dayCard/` decides where everything goes, one small file per template; `scripts/day_card_sheet.mjs` draws it without a phone.
   - Built-in **Habit Tracker** (water, protein target, no sugary drinks, custom habits + streaks) and a v1.1-ready `workouts` schema stub.
4. **Data Portability:**
   - 1-tap full **JSON** (`ExportBundle` v1.0.0) and RFC-4180 **CSV** export.
6. **Apple Health (optional, stays on the phone):**
   - A **Body** view: heart, sleep, body and movement against the person's own last 28 days, from Apple Watch, Garmin, WHOOP, Oura or just an iPhone. No scores.
   - Workouts go to Apple Health. Meals and typed weight go too, if switched on. See [docs/HEALTH.md](docs/HEALTH.md).

---

## Architecture

```
caloriekaki/
├── App.tsx                 # SafeAreaProvider + AppProvider + floating iOS tab bar
├── src/
│   ├── ai/                 # SSE parser, Gemini/DeepSeek/OpenRouter streaming + tool-calling loop
│   ├── data/               # 2,857-item SG Food Index (HPB SG FoodID + SG Chains + packaged drinks)
│   ├── db/                 # Local-first expo-sqlite repository + InMemoryRepository
│   ├── services/           # Fuzzy SG search, Open Food Facts barcode, Keychain BYOK, export, nudges
│   ├── components/         # SVG MacroRings, StreakNudgeCard, MealCard, DayCard
│   ├── screens/            # Today, Scan/Stream, DayCard, Habits, Settings/MCP, Onboarding
│   └── theme/              # Warm kopitiam light-first design tokens
├── convex/                 # Backend: accounts, sync, AI proxy with limits, purchases, connector
├── scripts/                # HPB dataset builder & 18-meal SG eval corpus
├── site/                   # Static landing & privacy site (otterlyfit.emmanbuilds.com)
└── __tests__/              # Jest unit, integration, MCP & accuracy benchmark tests
```

---

## Quick Start

```bash
# 1. Install dependencies (Node 22+ recommended for Expo SDK 58)
npm install

# 2. Run the unit, MCP & 18-meal Singapore accuracy benchmark tests
npm test
npm run typecheck

# 3. Rebuild SG Food Index from HPB SG FoodID + SG Chains
node scripts/build_sg_food_db.mjs

# 4. Run on iOS Simulator
npx expo prebuild --platform ios
npx expo run:ios
```

### Backend

See [convex/README.md](convex/README.md). [NOTICE.md](NOTICE.md) has the open-data and MIT attributions.
