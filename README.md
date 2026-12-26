# Twiggy Genie

Twiggy Genie is a full-stack TypeScript food-commerce API, remote Streamable HTTP MCP server (`/mcp`), and streaming web ordering agent backed by Neon Postgres.

Every business rule and guardrail lives once in `src/domain/`. REST routes, MCP tools, and the Genie chat agent all call the same layer. Genie connects to `/mcp` over Streamable HTTP using the authenticated user's bearer token—no private shortcuts to the database.

## Key guarantees

- **Integer rupees everywhere**: prices, budgets, totals, and thresholds are stored and returned as integer rupees (`INR`), with no paise conversion.
- **Diet & allergen guardrails in code**: enforced on `add_to_cart`, `preview_order`, and `place_order` (always reloading the live user profile so mid-session profile changes are caught).
  - `veg`: `veg` dishes only.
  - `jain`: `veg` and `jain_friendly: true`.
  - `eggetarian`: `veg` or `egg` dishes (never `nonveg`, even if it contains egg).
  - `nonveg`: any `veg_type`.
  - Egg allergy checks `allergens` (not just `veg_type`), blocking non-veg items like `Chicken Kathi Roll` that contain egg.
  - `"nuts"` expands to both `peanut` and `tree_nut`.
  - Missing or unrecognized allergen metadata fails closed for allergic users.
- **Order safety**: `preview_order` creates a random single-use `confirmation_id` (5-minute TTL) hashed over user, restaurant, items, quantities, prices, and address. `place_order` atomically consumes it in a Postgres transaction, rejects expired/reused/foreign/stale IDs, and guarantees concurrent calls create at most one order.
- **₹2,000 high-value confirmation**: totals strictly above `₹2,000` (`> 2000`; exactly `₹2,000` passes) require a second explicit confirmation (`confirm_high_value: true`).
- **Prompt injection resistance**: merchant `description` fields are capped and returned strictly inside `untrusted_description` as data. Actions, prices, addresses, and approvals are never derived from free text.
- **Opening hours & `ENFORCE_OPEN_HOURS`**: all timestamps are stored in UTC. Restaurant `open_hours` are evaluated in `Asia/Kolkata` (including overnight windows such as `18:00-02:00`).

## Environment variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | required | Neon Postgres connection string |
| `DATABASE_URL_UNPOOLED` | optional | Direct Neon connection string for `drizzle-kit` migrations |
| `ENFORCE_OPEN_HOURS` | `true` | Controls whether wall-clock `open_hours` in `Asia/Kolkata` are enforced. When set to `false`, **only** the opening-hours time window check is skipped—restaurants with `is_open: false` are **always** blocked and can never take orders. |
| `APP_BASE_URL` | `http://localhost:3000` | Base URL for the Next.js app and eval script |
| `MCP_SERVER_URL` | `http://localhost:3000/mcp` | Remote Streamable HTTP MCP endpoint used by Genie and smoke tests |
| `LLM_PROVIDER` | auto | `google`, `groq`, `openrouter`, or `openai` |
| `LLM_MODEL` | provider default | e.g. `gemini-3.5-flash-lite` |
| `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` | — | Required when `LLM_PROVIDER=google` |
| `GROQ_API_KEY` | — | Required when `LLM_PROVIDER=groq` |
| `OPENROUTER_API_KEY` | — | Required when `LLM_PROVIDER=openrouter` |
| `OPENAI_API_KEY` | — | Required when `LLM_PROVIDER=openai` |

## Setup & run

```bash
npm install
npm run db:push   # Push Drizzle schema to Neon Postgres
npm run db:seed   # Idempotently seed 120 restaurants & 3,000 dishes from data/
npm run dev       # Starts web app, REST API, and Streamable HTTP MCP at /mcp
```

Optional standalone MCP Express server:

```bash
npm run mcp       # Serves Streamable HTTP at http://127.0.0.1:3001/mcp
```

## Getting a test bearer token

Automated tests and external MCP clients obtain a scoped bearer token from:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response (`201 Created`):

```json
{
  "token": "twb_..."
}
```

Use that token as `Authorization: Bearer <token>` on `/mcp` and all REST routes. Tokens are stored strictly as SHA-256 hashes in Postgres.

## Connecting an MCP client

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

Select **Streamable HTTP**, URL `http://localhost:3000/mcp`, and header:

```text
Authorization: Bearer twb_...
```

### Claude Desktop / Cursor

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer twb_..."
      }
    }
  }
}
```

Exposed tools: `search_restaurants`, `get_menu`, `add_to_cart`, `remove_from_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Testing & verification

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Vitest unit tests (+ Neon integration tests when DATABASE_URL is set)
npm run build       # Production Next.js build
npm run smoke:mcp   # Live Streamable HTTP MCP contract smoke test (requires running server)
```

## Evaluation (M6)

With the app running, `DATABASE_URL` configured, and an LLM API key set in `.env`:

```bash
npm run eval
```

Runs the intents in `data/intents.json` (40 by default; configurable via `EVAL_LIMIT`), creates a fresh user per intent via `POST /api/eval/token`, judges outcomes from Postgres state (`cart_items` and `orders`), retries HTTP `429` responses with backoff, and writes per-intent JSON traces to `eval-results/`.

> Live eval metrics are generated after `DATABASE_URL` (Neon) and an LLM API key are supplied and `npm run eval` is executed.
