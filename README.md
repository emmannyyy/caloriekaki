# CalorieKaki — Singapore AI Calorie & Habit Tracker

**CalorieKaki** (`com.emmannyyy.caloriekaki`) is a clean-room, local-first, Singapore-localised AI calorie and habit tracker built with **Expo (React Native + TypeScript)**, iOS-first and Android-ready.

- **Website & Privacy Policy:** https://caloriekaki.emmanbuilds.com
- **Free Forever with BYOK:** Bring your own free **Google AI Studio Gemini** key (or **DeepSeek V4.1 Flash** key) — stored locally in the iOS Keychain (`expo-secure-store`) with zero middleman servers.
- **Optional Pro Tier (Zero VPS):** Managed OpenRouter streaming proxy via Supabase Edge Function (`deepseek/deepseek-v4.1-flash` with Gemini Flash fallback), 10 AI scans/day + cloud sync + hosted MCP.
- **Exposed Hosted MCP & REST API:** Connect Claude Desktop, Cursor, Hermes, or any personal AI agent directly to your meal & habit log via Streamable HTTP MCP (`POST /mcp`) or bearer-token REST API.

---

## Key Features

1. **Singapore Food & Chain Nutrition Index (`2,782` verified items):**
   - **2,692** official **HPB SG FoodID** (Health Promotion Board) dishes including hawker centre plates, *cai fan*, and *kopi/teh* modifiers (`kopi o kosong`, `teh c siu dai`, `peng`, etc.).
   - **90** published Singapore chain menu items (**McDonald's SG, KFC SG, Subway SG, Ya Kun Kaya Toast, Toast Box, Stuff'd, LiHO, Gong Cha, Starbucks SG**).
   - **Open Food Facts** barcode lookup for NTUC / Cold Storage packaged foods.
2. **Tool-Grounded Streaming Vision AI (±5–10% Accuracy Target):**
   - Streams SSE tokens directly into an editable review sheet for zero perceived latency.
   - Calls `search_sg_food_db`, `lookup_chain_menu`, and `lookup_barcode` tools to anchor every plate component to official nutrition sources instead of raw pixel guesses.
   - Downscales meal photos (~896px JPEG) to stay well within Google AI Studio's free-tier TPM/RPD limits.
   - **18-Meal Singapore Accuracy Benchmark:** **17/18 meals within ±10%**, **4.33% MAPE** ([docs/ACCURACY_BENCHMARK.md](docs/ACCURACY_BENCHMARK.md)).
3. **Retention, Daily Photo Collage & Habit Tracker:**
   - Animated SVG calorie/macro rings, streaks, tailored goal modes (Cut / Maintain / Bulk), and contextual SGT meal-time nudges (`expo-notifications`).
   - Shareable **Daily Photo Collage** (`react-native-view-shot`) in Warm Cream & Obsidian Dark themes.
   - Built-in **Habit Tracker** (water, protein target, no sugary drinks, custom habits + streaks) and a v1.1-ready `workouts` schema stub.
4. **Data Portability:**
   - 1-tap full **JSON** (`ExportBundle` v1.0.0) and RFC-4180 **CSV** export, plus Apple HealthKit nutrition payload builder.

---

## Architecture

```
caloriekaki/
├── App.tsx                 # SafeAreaProvider + AppProvider + floating iOS tab bar
├── src/
│   ├── ai/                 # SSE parser, Gemini/DeepSeek/OpenRouter streaming + tool-calling loop
│   ├── data/               # 2,782-item SG Food Index (HPB SG FoodID + SG Chains)
│   ├── db/                 # Local-first expo-sqlite repository + InMemoryRepository
│   ├── services/           # Fuzzy SG search, Open Food Facts barcode, Keychain BYOK, export, nudges
│   ├── components/         # SVG MacroRings, StreakNudgeCard, UncertaintyBadge, MealCard, PhotoCollageCard
│   ├── screens/            # Today, Scan/Stream, Collage, Habits, Settings/MCP, Onboarding
│   └── theme/              # Warm kopitiam light-first design tokens
├── supabase/
│   ├── migrations/         # Postgres schema, pg_trgm SG food search, RLS, quota RPC
│   └── functions/
│       ├── ai-analyze-proxy/  # OpenRouter streaming vision proxy (10/day Pro, 3 trial)
│       └── mcp/               # Hosted Streamable HTTP MCP + REST API
├── scripts/                # HPB dataset builder & 18-meal SG eval corpus
├── site/                   # Static landing & privacy site (caloriekaki.emmanbuilds.com)
└── __tests__/              # 115 Jest unit, integration, MCP & accuracy benchmark tests
```

---

## Quick Start

```bash
# 1. Install dependencies (Node 22+ recommended for Expo SDK 58)
npm install

# 2. Run all 115 unit, MCP & 18-meal Singapore accuracy benchmark tests
npm test
npm run typecheck

# 3. Rebuild SG Food Index from HPB SG FoodID + SG Chains
node scripts/build_sg_food_db.mjs

# 4. Run on iOS Simulator
npx expo prebuild --platform ios
npx expo run:ios
```

### Deploy Supabase Backend & Hosted MCP (Zero VPS)

```bash
supabase link --project-ref <your-project-ref>
supabase db push
supabase secrets set OPENROUTER_API_KEY=<your-openrouter-key>
supabase functions deploy ai-analyze-proxy --use-docker=false
supabase functions deploy mcp --use-docker=false
```

See [supabase/README.md](supabase/README.md) for Claude Desktop, Cursor, and Hermes MCP client configs, and [NOTICE.md](NOTICE.md) for open-data & MIT attributions.
