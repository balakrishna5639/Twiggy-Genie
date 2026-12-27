# Architecture

Twiggy Genie follows a single-domain-layer architecture so no business rule or guardrail is ever duplicated across REST, MCP, or chat.

```text
Web UI (Next.js App Router)
  │
  ├── POST /api/chat ───────────► Genie Agent (Vercel AI SDK)
  │                                  │  (Streamable HTTP + Bearer token + x-twiggy-agent: genie)
  │                                  ▼
  ├── External MCP Clients ─────► /mcp (MCP TypeScript SDK v2, createMcpHandler)
  │                                  │
  └── REST API (/api/*) ─────────────┴──► Shared Domain Layer (src/domain/*)
                                             │
                                             ▼
                                      Neon Postgres (Drizzle ORM)
```

## Domain layer (`src/domain/`)

- `constants.ts` — city defaults (coordinates & addresses for eval users), `HIGH_VALUE_THRESHOLD_RUPEES = 2000`, `CONFIRMATION_TTL_MINUTES = 5`, ETA constants (`20 km/h` + 4-minute handoff buffer), simulator stage timings.
- `allergens.ts` — canonical dataset allergen set (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`), synonym normalization (`"nuts"` → `peanut` + `tree_nut`), and additive merge helper.
- `time.ts` — `Asia/Kolkata` `open_hours` parser supporting overnight wraparound (`18:00-02:00`), combined with `is_open` and `ENFORCE_OPEN_HOURS`.
- `geo.ts` — Haversine distance and single `computeEtaMinutes` function used across search, menu, preview, and tracking.
- `guardrails.ts` — pure checks for diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens (fail-closed), rupee budgets, `> 2000` high-value threshold, untrusted text capping, and canonical SHA-256 cart hashing.
- `auth.ts` — `scrypt` password hashing, SHA-256 token hashing, `resolveUserFromToken`, signup/login/logout, profile updates (which invalidate pending confirmations if diet, allergens, or address change), and `createEvalUserAndToken`.
- `catalog.ts` — `searchRestaurants` and `getMenu` with a 5-minute in-memory TTL catalog snapshot cache (for read-only discovery only; strict `cuisine`/`dish.name` matching avoids false restaurant-name matches like `"Biryani Express 31"` serving Desserts), live open-hours/profile compatibility evaluation, and `available_cuisines_in_city` hints on empty results.
- `cart.ts` — `addToCart`, `removeFromCart`, `viewCart`, `clearCart` supporting multi-restaurant carts grouped by restaurant (delivered separately), joined DB queries to minimize roundtrips, and invalidating pending confirmations on every edit.
- `orders.ts` — `previewOrder`, atomic `placeOrder` transaction (creating one separate order per restaurant for multi-restaurant carts under a single consumed confirmation ID), `trackOrder`, `listUserOrders`, `cancelOrder`, `advanceOrderStatus`, and Genie chat approval tracking.
- `simulator.ts` — pure lifecycle transition validator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, cancel only in `PLACED` or `ACCEPTED`) and timestamp-derived progression so state survives restarts.

## Performance & cost design (`src/agent/` & `src/mcp/`)

- **Zero-token fast paths**: greetings, `view cart`, `track ord_...`, and `cancel ord_...` execute directly in code against the real `/mcp` endpoint (no DB shortcut, 0 LLM tokens).
- **Compact MCP JSON & prompt caching**: tool outputs are minified JSON, search omits `untrusted_description`, history sent to the LLM is capped at the last 8 messages (while additive `extraAllergens` scan all user turns), and static rules stay at the start of the system prompt.
- **Duplicate tool call guard & failover**: identical read-only calls inside one turn are deduplicated in `mcp-client.ts`, `MAX_AGENT_STEPS` is capped at `6`, and transient `429`/`503`/`high demand` errors retry once against a configured fallback provider (`GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`).

## Data model (`src/db/schema.ts`, Neon Postgres)

All money is **integer rupees** (`price_rupees`, `total_rupees`, `default_budget_rupees`). All timestamps are **UTC** (`timestamptz`).

| Table | Key columns & role |
|---|---|
| `users` | `id`, `email` (unique), `password_hash` (`scrypt`), `diet` (`veg\|jain\|eggetarian\|nonveg`), `allergens` (`text[]`), `default_budget_rupees`, `city`, `address_text`, `lat`, `lng`, `is_eval_user` |
| `auth_tokens` | `id`, `user_id` FK, `token_hash` (SHA-256 hex, unique — raw tokens never stored), `kind` (`session\|bearer`), `expires_at`, `revoked_at` |
| `restaurants` | `id` (`R001`–`R120`), `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `timezone` (`Asia/Kolkata`), `is_open`, `price_band` |
| `dishes` | `id` (`D0001`–`D3000`), `restaurant_id` FK, `name`, `veg_type` (`veg\|egg\|nonveg`), `jain_friendly`, `spice_level` (`0`–`5`), `allergens` (`text[]`), `price_rupees`, `prep_minutes`, `rating` |
| `carts` / `cart_items` | Per-user cart items uniquely indexed on `(user_id, dish_id)`. Multi-restaurant carts are grouped by `dish.restaurant_id`. |
| `order_confirmations` | Random `id` (`cfm_...`), `user_id`, `cart_hash` (SHA-256), `total_rupees`, `eta_minutes`, `requires_high_value_confirmation`, `expires_at` (+5 min), `used_at`, `invalidated_at`, `approved_at`, `approved_high_value_at` |
| `orders` / `order_items` / `order_events` | Immutable order snapshots per restaurant (`confirmation_id` FK non-unique so multi-restaurant checkouts create separate orders atomically), lifecycle status enum, and timestamped event history |

Neon Managed Better Auth manages browser sign-up/sign-in credentials in the `neon_auth` schema and bridges verified sessions to `public.users` + hashed bearer tokens via `POST /api/auth/neon-session`.

## Key trade-offs

- **Multi-restaurant carts vs. single-restaurant carts:** Allowing multiple restaurants in one cart (delivered separately as separate `orders` rows under one consumed `confirmation_id`) avoids silently overwriting earlier items when users ask for dishes from two kitchens. Trade-off: `orders.confirmation_id` is non-unique, so double-order prevention relies strictly on the atomic conditional `UPDATE order_confirmations SET used_at = NOW() WHERE used_at IS NULL`.
- **In-memory static catalog cache (5 min TTL) vs. live DB reads:** Read-only discovery (`searchRestaurants`, `getMenu`) uses a ~750 KB in-memory snapshot for fast search and lower Neon egress, while `addToCart`, `previewOrder`, `placeOrder`, and `users` always read live rows from Postgres so safety checks are never stale.
- **Timestamp-derived order simulator vs. background cron jobs:** Computing status transitions from `placed_at` elapsed time guarantees restart safety on serverless hosts (Vercel) with zero cron infrastructure.
- **Browser Web Speech API for voice vs. cloud STT/TTS:** Free, zero-latency, zero extra API keys, works well in Chrome/Edge (`en-IN`). Trade-off: browsers without `SpeechRecognition` gracefully hide the mic button.
- **`ENFORCE_OPEN_HOURS` env flag (default `true`):** Skips only the `open_hours` IST time window when set to `false` (useful if automated tests run overnight); `is_open: false` restaurants are always blocked regardless of the flag.

## Why the confirmation ID lives in code

Prompts alone cannot prevent a confused model or prompt injection from calling `place_order` prematurely or changing items/addresses. Binding `place_order` to a random, expiring, single-use confirmation ID hashed against the exact server-computed cart, prices, and address ensures:

1. Any cart or profile edit invalidates the ID.
2. Parallel calls race on a single conditional `UPDATE ... WHERE used_at IS NULL` inside Postgres, so at most one order is created.
3. Another user's confirmation ID or order always resolves as invalid / not found.
4. For Genie chat, `x-twiggy-agent: genie` additionally enforces server-side user approval (a clear affirmative without edits, or the UI Confirm button) and a second confirmation when `total_rupees > 2000`.
