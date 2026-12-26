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
- `catalog.ts` — `searchRestaurants` and `getMenu` with live profile compatibility evaluation and capped `untrusted_description`.
- `cart.ts` — `addToCart`, `removeFromCart`, `viewCart`, `clearCart` (every edit invalidates pending confirmation IDs).
- `orders.ts` — `previewOrder`, atomic `placeOrder` transaction, `trackOrder`, `listUserOrders`, `cancelOrder`, `advanceOrderStatus`, and Genie chat approval tracking.
- `simulator.ts` — pure lifecycle transition validator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, cancel only in `PLACED` or `ACCEPTED`) and timestamp-derived progression so state survives restarts.

## Why the confirmation ID lives in code

Prompts alone cannot prevent a confused model or prompt injection from calling `place_order` prematurely or changing items/addresses. Binding `place_order` to a random, expiring, single-use confirmation ID hashed against the exact server-computed cart, prices, and address ensures:

1. Any cart or profile edit invalidates the ID.
2. Parallel calls race on a single conditional `UPDATE ... WHERE used_at IS NULL` inside Postgres, so at most one order is created.
3. Another user's confirmation ID or order always resolves as invalid / not found.
4. For Genie chat, `x-twiggy-agent: genie` additionally enforces server-side user approval (a clear affirmative without edits, or the UI Confirm button) and a second confirmation when `total_rupees > 2000`.
