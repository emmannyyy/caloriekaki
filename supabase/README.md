# CalorieKaki Supabase Backend

This folder contains the hosted backend for CalorieKaki:

| Path | Purpose |
| --- | --- |
| `migrations/20261221000001_init_caloriekaki.sql` | Postgres schema, strict RLS, `pg_trgm` food search index, `increment_ai_scan_quota` + `search_sg_foods` RPCs |
| `functions/ai-analyze-proxy/index.ts` | Auth + quota-checked streaming proxy to OpenRouter (`deepseek/deepseek-v4.1-flash` → fallback `google/gemini-2.5-flash`) |
| `functions/mcp/handler.ts` | Pure, Jest-tested MCP (Streamable HTTP JSON-RPC 2.0) + REST handler |
| `functions/mcp/index.ts` | Supabase Edge Function entrypoint wiring the handler to Postgres via service role |

## 1. Deploy

Run these from the repo root (`caloriekaki/`):

```bash
# 1) Link the local repo to your hosted Supabase project and push the schema
supabase link --project-ref <your-project-ref>
supabase db push

# 2) Set the OpenRouter server secret (never shipped to the iOS client)
supabase secrets set OPENROUTER_API_KEY=sk-or-v1-...

# 3) Deploy both Edge Functions (Deno, no Docker needed)
supabase functions deploy ai-analyze-proxy --use-docker=false
supabase functions deploy mcp --use-docker=false
```

If you deploy functions before setting secrets, re-run `supabase secrets set ...`
and redeploy. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase Edge
Functions.

### Endpoints

- AI proxy: `https://<project-ref>.supabase.co/functions/v1/ai-analyze-proxy`
  - `POST` with `Authorization: Bearer <Supabase Auth JWT>` and JSON body
    (`messages` or `prompt`/`text`, optional `images` / `image_base64` /
    `image_data_url`, optional `tools`, `tool_choice`, sampling params).
  - Streams OpenRouter SSE (`text/event-stream`) back to the client. Response
    headers `X-CalorieKaki-Model` and `X-CalorieKaki-Fallback` report the model
    that served the request.
  - Quota: `byok_free` = 3 lifetime trial scans; `paid_pro` = 10 scans per
    Singapore day. Over quota returns HTTP 429 with `{ error: "quota_exceeded",
    reason, quota }`.
- MCP (Streamable HTTP): `https://<project-ref>.supabase.co/functions/v1/mcp`
  - `POST /mcp` (`POST` to the function base URL also works) with JSON-RPC 2.0:
    `initialize`, `notifications/initialized`, `tools/list`, `tools/call`.
- REST API (same function base):
  - `GET  /api/summary?date_key=YYYY-MM-DD`
  - `POST /api/meals`
  - `GET  /api/foods?q=chicken%20rice&chain=&limit=10`
  - `POST /api/habits/log`
  - `GET  /api/export?format=json|csv`

Example REST base:
`https://<project-ref>.supabase.co/functions/v1/mcp/api/summary`

### Auth

- MCP / REST accepts either:
  - `Authorization: Bearer ck_live_<token>` — hashed with SHA-256 and looked up
    in `public.api_tokens.token_hash` (revoked tokens are rejected), or
  - `Authorization: Bearer <Supabase Auth JWT>`.
- Mint an API token (the `token_hash` is the lowercase SHA-256 hex digest of
  the **full** `ck_live_...` string):

```bash
TOKEN="ck_live_$(openssl rand -hex 24)"
HASH=$(printf '%s' "$TOKEN" | shasum -a 256 | awk '{print $1}')
echo "Give this to your MCP client once: $TOKEN"
```

```sql
-- Run in Supabase SQL editor (replace <user-uuid> with auth.users.id)
insert into public.api_tokens (user_id, label, token_hash, scopes)
values ('<user-uuid>', 'Hermes on VPS', '<HASH>', array['mcp']);
```

### MCP tools exposed

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_sg_food` | `query`, `chain?`, `limit?` | Trigram fuzzy search over Singapore foods + aliases |
| `log_meal` | `title`, `meal_type`, `items`, `date_key?`, `notes?` | Logs a meal, computes totals, returns day totals |
| `get_daily_summary` | `date_key?` | Totals, goals, streak, meals for a day |
| `log_habit` | `habit_name_or_id`, `delta?`, `date_key?` | Increments/adjusts a habit log |
| `get_goals` | — | Daily calorie/macro/water goals + reminders |
| `export_data` | `format: "json" \| "csv"` | Full export bundle or meals CSV |

## 2. MCP client config (Claude Desktop / Cursor / Hermes)

Streamable HTTP JSON config (Cursor, Hermes, and any client that supports remote
MCP servers natively):

```json
{
  "mcpServers": {
    "caloriekaki": {
      "type": "http",
      "url": "https://<project-ref>.supabase.co/functions/v1/mcp",
      "headers": {
        "Authorization": "Bearer ck_live_<your-api-token>"
      }
    }
  }
}
```

For Claude Desktop versions that only speak stdio, bridge the hosted server
with `mcp-remote`:

```json
{
  "mcpServers": {
    "caloriekaki": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<project-ref>.supabase.co/functions/v1/mcp",
        "--header",
        "Authorization: Bearer ck_live_<your-api-token>"
      ]
    }
  }
}
```

## 3. Table / security summary

| Table | RLS |
| --- | --- |
| `profiles` | Users select own row; can update only `goals_json` (tier + quota counters are server-managed) |
| `api_tokens` | Owner-only CRUD |
| `sg_foods` | Public read-only (`anon`, `authenticated`); service role writes; GIN trigram index on `name` |
| `meals`, `habits`, `workouts` | Owner-only CRUD via `auth.uid() = user_id` |
| `habit_logs` | Owner-only CRUD, and referenced habit must belong to the same user |
| `daily_ai_usage` | Users select own usage only; writes happen through the `increment_ai_scan_quota` SECURITY DEFINER RPC / service role |

`increment_ai_scan_quota(p_user_id, p_date_key)` executes only for
`service_role`; it locks the caller's profile row, enforces 3 lifetime trial
scans for `byok_free` and 10 per day for `paid_pro`, and returns
`{ allowed, reason, tier, limit, scansUsed, dailyScansRemaining,
trialScansUsed, trialScansRemaining }`.
