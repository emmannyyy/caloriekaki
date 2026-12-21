# CalorieKaki — DAG Architecture & Implementation Log

## Topological DAG Execution

| Node | Owner / Model | Scope | Verification |
|---|---|---|---|
| **N0** | Gemini Neon (Orchestrator) | GitHub repo `emmannyyy/caloriekaki`, Expo SDK 58 TypeScript scaffold, shared `src/types/index.ts`, Jest | `tsc --noEmit` clean, pushed to `main` |
| **N1** | OpenCode Go (`deepseek-v4.1-flash`) | HPB SG FoodID (2,692 items) + SG Chains (90 items) = 2,782 items, fuzzy Singlish search, Open Food Facts barcode, 18-meal eval corpus | 49/49 Jest tests passing |
| **N2** | OpenCode Go (`deepseek-v4.1-flash`) | Streaming SSE parser, Gemini BYOK / DeepSeek BYOK / OpenRouter Paid / Local Heuristic engine, 4-round tool-calling loop, 896px JPEG downscaler | 25/25 Jest tests passing |
| **N3** | OpenCode Go (`deepseek-v4.1-flash`) | Local-first `expo-sqlite` + `InMemoryRepository`, Keychain BYOK wrapper, habits, SGT meal nudges, JSON/CSV/HealthKit export, v1.1 `workouts` stub | 22/22 Jest tests passing |
| **N4** | OpenCode Go (`deepseek-v4.1-flash`) | Supabase Postgres schema + RLS + `pg_trgm` + quota RPC, `ai-analyze-proxy` Edge Function, hosted Streamable HTTP `mcp` + REST API | 18/18 Jest tests passing + local Postgres 14 migration verified |
| **N5a/b** | Antigravity Gemini Helium (`gemini-helium`) | Design tokens, SVG `MacroRings`, `StreakNudgeCard`, `UncertaintyBadge`, `MealCard`, `PhotoCollageCard`, all 6 iOS screens + `OnboardingModal` | `tsc --noEmit` clean, iOS Simulator visual QA |
| **N6** | Gemini Neon + Helium | 18-meal SG Accuracy Benchmark (**4.33% MAPE, 17/18 within ±10%**), 115/115 Jest tests, iOS Simulator build + live `agent-device` visual QA + GitHub PR | Real simulator screenshots + PR |
| **N7** | Gemini Neon + Helium | `https://caloriekaki.emmanbuilds.com` (Vercel + Cloudflare DNS) + `emmanbuilds.com` portfolio update | Live HTTP/2 200 + desktop/mobile visual QA |

## Xcode 26/27 Swift 6 Note
Expo SDK 58's `expo-modules-jsi` triggers a Swift 6 strict-concurrency diagnostic on `JavaScriptObject.swift:946` (`sending 'slot' risks causing data races`). Binding `nonisolated(unsafe) let valueSlot = JavaScriptValue.Slot(slot)` before `JavaScriptActor.assumeIsolated` resolves it cleanly.
