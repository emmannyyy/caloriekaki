# Otterly Fit Convex Backend (Production Live)

Otterly Fit uses **Convex** (`$0/mo` free tier, up to 40 deployments/team, never pauses) for:
- **2,782-item Singapore Food Index** (`sg_foods` with native full-text search index `search_sg_foods`)
- **Cloud Sync** (`profiles`, `meals`, `habits`, `habit_logs`, v1.1 `workouts` stub)
- **Hosted Streamable HTTP MCP** (`POST /mcp`) & **Bearer-Token REST API** (`/api/foods`, `/api/summary`, `/api/meals`, `/api/habits/log`, `/api/export`, `/api/tokens`)
- **Streaming OpenRouter Vision Proxy** (`POST /ai/analyze`, primary `deepseek/deepseek-v4.1-flash`, fallback `google/gemini-3.5-flash-lite`, enforcing 3 trial scans / 10/day Pro quota)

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

# Seed / refresh all 2,782 HPB + SG chain foods
node scripts/seed_convex_foods.mjs --prod
```
