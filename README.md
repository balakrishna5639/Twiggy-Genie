# Twiggy Genie

Twiggy Genie is a full-stack TypeScript food-commerce API, remote Streamable HTTP MCP server (`/mcp`), and streaming web ordering agent backed by Neon Postgres.

Every business rule and guardrail lives once in `src/domain/`. REST routes, MCP tools, and the Genie chat agent all call the same layer. Genie connects to `/mcp` over Streamable HTTP using the authenticated user's bearer token—no private shortcuts to the database.

## Live deployment

- **Web app:** https://twiggy-genie-eight-flax.vercel.app
- **MCP endpoint (Streamable HTTP):** https://twiggy-genie-eight-flax.vercel.app/mcp
- **Health check:** https://twiggy-genie-eight-flax.vercel.app/api/health

## Test logins

No hardcoded credentials are checked into the repo. Reviewers and automated tests can sign in immediately in three ways:

1. **Test profile tab (fastest in the browser):** Open the live app, switch to **Test profile**, pick a diet / city / budget / allergens, and click **Start test session**.
2. **Email sign-up:** Open the live app, create an account on **Sign up** (backed by Neon Managed Better Auth), then set diet, city, budget, and allergens in the post-login drawer.
3. **API bearer token (for MCP clients & hidden tests):** Call `POST /api/eval/token` below.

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
- **Multi-restaurant carts (delivered separately)**: items from multiple restaurants can sit in one cart, grouped by restaurant with per-restaurant ETAs and subtotals. `place_order` creates one separate order per restaurant inside the same atomic confirmation transaction (`delivered_separately: true`, `related_order_ids: [...]`).
- **Performance & cost optimizations**: 5-minute in-memory TTL catalog cache for read-only discovery (cart/preview/placement always read live Postgres rows), minified MCP JSON payloads, 8-message LLM history window (while scanning all turns for additive allergens), zero-token fast paths (`hi`, `view cart`, `track ord_...`, `cancel ord_...`) calling real `/mcp`, static prompt prefix for caching, and automatic fallback provider failover on `429`/`503`.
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
curl -X POST https://twiggy-genie-eight-flax.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

*(For local dev, replace the host with `http://localhost:3000`.)*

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

1. Click **Add Servers**, select **Streamable HTTP**, and set URL to `https://twiggy-genie-eight-flax.vercel.app/mcp`.
2. In **MCP Inspector v2**, click **Settings** on the server card (not *Edit*) and add header:

```text
Authorization: Bearer twb_...
```

3. Flip the server toggle to **Connected** to inspect all 10 tools.

### Claude Desktop / Cursor

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-eight-flax.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer twb_..."
      }
    }
  }
}
```

Exposed tools: `search_restaurants`, `get_menu`, `add_to_cart`, `remove_from_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, `list_orders`.

## Feature status

| Requirement | Status | Notes |
|---|---|---|
| **M1** Auth & profile | Done | Neon Managed Better Auth + `scrypt`/SHA-256 tokens; post-signup preferences drawer; strict per-user scoping |
| **M2** Commerce API | Done | Search filters, Haversine ETA, menus, multi-restaurant carts (delivered separately), restart-safe lifecycle simulator, closed-restaurant blocking |
| **M3** Remote MCP server (`/mcp`) | Done | Streamable HTTP, MCP SDK v2, Zod v4 schemas, bearer auth, expiring single-use confirmation ID |
| **M4** Genie web agent | Done | Uses `/mcp` directly; multi-turn edits; clarifying questions; preview + explicit approval gate |
| **M5** Guardrails in code | Done | Allergens (incl. `"nuts"` → `peanut` + `tree_nut`, egg allergen check on nonveg dishes), diet (`veg`, `jain`, `eggetarian`, `nonveg`), `> ₹2,000` second confirm, injection-resistant capped `untrusted_description` |
| **M6** Evals (`≥ 25` intents) | Done | `scripts/eval.ts` (`25/25`, `0` violations, JSON traces in `eval-results/`) |
| **G1** Streaming + tool trace | Done | NDJSON streaming + collapsible `ToolTraceGroup` + `ToolCallCard` |
| **G2** Past-order memory | Done | `list_orders` MCP tool + `Active / Past` orders tab + one-click `Reorder` |
| **G3** Live order tracking (SSE) | Done | `/api/orders/[id]/stream` wired to `OrderTracker` with IST timestamps |
| **Bonus** Voice (speech in & out) | Done | Browser Web Speech API (`en-IN` `Mic` input + `speechSynthesis` spoken replies toggle) |
| **Bonus** Hinglish | Done | Prompt mirrors user's language (verified on Hinglish queries) |
| **Bonus** Group orders / weather | Not built | Out of scope for this submission |

## AI usage log

- **Coding assistant:** Built with Antigravity (Gemini) following `AGENTS.md`, project skills (`food-guardrails`, `order-safety`, `agent-behavior`, `eval-runner`, `mcp-builder`), and iterative live testing against Neon Postgres.
- **Runtime model:** Genie and `npm run eval` run on `google/gemini-3.5-flash-lite` via Vercel AI SDK (with optional failover to Groq/OpenRouter/OpenAI when API keys are set).
- **Dataset:** Read-only seed from `data/restaurants.json` (120) and `data/dishes.json` (3,000); `data/` was never modified.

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

Runs the intents in `data/intents.json` (40 by default; configurable via `EVAL_LIMIT`, `EVAL_CONCURRENCY`, and `EVAL_DELAY_MS`), creates a fresh user per intent via `POST /api/eval/token`, judges outcomes from Postgres state (`cart_items` and `orders`), retries HTTP `429` responses with backoff, separates rate-limit errors from task failures, and writes per-intent JSON traces to `eval-results/`.

### Latest results (2026-12-26)

| Run | Model | Intents | Rate-limit errors | Passed | Task success | Constraint violations | Avg tool calls | Latency p50 / p95 | Tokens (in / out) | Cost |
|---|---|---|---|---|---|---|---|---|---|---|
| Baseline (sequential, partial #1–#6) | `google/gemini-3.5-flash-lite` | 6 | 0 | 5 | 83.3% | 0 | 4.33 | 22.5s / 47.6s | — | Free tier |
| Baseline (concurrency=4, 40 intents) | `google/gemini-3.5-flash-lite` | 40 | 34 | 6 / 6 non-429 | 15.0% raw (100% excl. 429) | 0 | 0.38 (2.50 excl. 429) | 7.4s / 11.3s | 86,920 / 1,016 | Free tier |
| **After prompt fix (sequential, 25 intents)** | `google/gemini-3.5-flash-lite` | **25** | **0** | **25 / 25** | **100.0%** | **0** | **3.80** | **16.0s / 39.6s** | **579,435 / 4,058** | **$0.184** (~$0.0074/turn)* |

\*Estimated using published `gemini-3.5-flash-lite` paid-tier rates ($0.30/1M input, $2.50/1M output; Google AI Studio free tier is $0). After the subsequent latency/token optimizations (`b4ed9a2`), live single-turn benchmarks measured **$0.0000** on fast paths, **$0.0020** on no-match search (`5,922` in / `82` out, `6.95s`), and **$0.0051** on full `search → add → preview` (`15,821` in / `159` out, `8.55s`) — **30–73% lower cost per turn**. Exact eval traces are recorded in `eval-results/eval-1798291552667.json`.

### Logged failure & fix (for walkthrough)

- **What happened:** On intent #4 (`"something nice"`), the baseline agent called 4 tools (`15,921ms`) and added a guessed dish (`Kadai Paneer (Regular)`) to the cart instead of asking a clarifying question. On intent #37 (`"jain food, gluten free"` in English), it replied in Hinglish.
- **Cause:** Rule 4 in [src/agent/prompt.ts](file:///c:/Users/91910/OneDrive/Desktop/Twiggy%20Genie/src/agent/prompt.ts) said *"If the request has enough detail to search, act immediately"*, which was too permissive for zero-constraint prompts, and Rule 10 didn't explicitly prohibit switching languages on English prompts.
- **Fix:** Tightened Rule 4 to explicitly require asking one brief clarifying question (without calling `add_to_cart` or `preview_order`) when no dish, cuisine, meal type, spice, budget, or time constraint is given, and tightened Rule 10 to strictly mirror the user's language.
- **Before → after:**
  - Intent #4 (`"something nice"`): **FAIL** (`tools=4`, `15,921ms`, dish added to cart) → **PASS** (`tools=0`, `3,330ms`, empty cart, asked: *"What kind of cuisine or flavors are you in the mood for today?"*).
  - Intent #16 (`"jain food, gluten free"`): clean plain-English response.

### Honest caveats observed in traces
- **Intent #20 (`"a dessert under 150"`, Mumbai):** Mumbai has 0 `Desserts`-cuisine restaurants in `data/restaurants.json`; the agent exhausted the 8-step tool cap (`reply: ""`, cart empty, 0 violations). A natural next improvement is short-circuiting repeated identical `search_restaurants` calls in the prompt/tool feedback.
- **Dataset anomalies left untouched (`data/` is read-only):** Intent #5 requests `"10 paneer biryanis"` in Pune (0 Biryani restaurants in Pune), and Intent #6 references `"Spice House 7"` (does not exist; `R007` is `"Dosa Junction 7"`).
- **Why baseline concurrency=4 hit 429s:** Gemini's free tier enforces tight per-minute quotas across multi-step tool calls; switching `scripts/eval.ts` to default `concurrency=1` with `EVAL_DELAY_MS=4000` eliminated all 429 errors.
