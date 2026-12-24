# Otterly Fit Convex Backend (Production Live)

Otterly Fit uses **Convex** (`$0/mo` free tier, up to 40 deployments/team, never pauses) for:
- **2,857-item Singapore Food Index** (`sg_foods` with native full-text search index `search_sg_foods`)
- **Cloud Sync** (`profiles`, `meals`, `habits`, `habit_logs`, v1.1 `workouts` stub)
- **Hosted Streamable HTTP MCP** (`POST /mcp`) & **Bearer-Token REST API** (`/api/foods`, `/api/summary`, `/api/meals`, `/api/habits/log`, `/api/export`, `/api/tokens`)
- **AI for meals and Coach** (`POST /ai/analyze`, `/ai/chat`, `/ai/onboarding-plan`). `aiRequest.ts` rebuilds each request and prices it; `ai.ts` reserves and settles its cost. Limits are set in `ai.ts`, `core.ts` and `limits.ts`
- **Two kinds of token**: the phone's own, and one connector token per person that can only use `/mcp` and the diary routes. `withToken` in `http.ts` checks this for every route

## Live Production Endpoints
- **Base HTTP URL:** `https://pleasant-schnauzer-634.convex.site`
- **Health Check:** `GET https://pleasant-schnauzer-634.convex.site/health`
- **Hosted MCP:** `POST https://pleasant-schnauzer-634.convex.site/mcp`
- **Streaming AI Proxy:** `POST https://pleasant-schnauzer-634.convex.site/ai/analyze`

## Commands
```bash
# Deploy functions & schema to production
npx convex deploy --yes

# Set OpenRouter key for Pro tier streaming proxy
npx convex env set --prod OPENROUTER_API_KEY <your-openrouter-key>

# Seed / refresh all 2,857 HPB + SG chain + packaged drink foods
node scripts/seed_convex_foods.mjs --prod
```
