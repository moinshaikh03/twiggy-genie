# Architecture

```
 Claude, Cursor, Inspector ──┐
                             ├── POST /mcp (bearer token) ──┐
 Genie (Next.js on Vercel)   │                              │
   /api/chat ── Gemini ──────┘                              ▼
   /backend/* (rewrite) ──────────── Express on Render ── Postgres (Neon)
                                       ├ /api/*  commerce REST API
                                       └ /mcp    MCP server (same functions)
```

## Pieces

| Piece | Where | Notes |
|---|---|---|
| Rules | `server/src/rules.ts` | Pure functions: diet and allergen check, ETA, order status. No database, so they are unit tested. |
| Commerce | `server/src/commerce.ts` | Search, menus, cart, preview, order, track, cancel. The only code that touches the data. |
| REST API | `server/src/routes.ts`, `auth.ts` | Sign up, log in, profile, and the same operations over HTTP. |
| MCP server | `server/src/mcp.ts` | Eight tools calling `commerce.ts`. Stateless: a new server per request, bound to the token's user. |
| Agent | `web/lib/agent.ts` | Gemini through the AI SDK, using the MCP tools. Used by the chat route and by the eval. |
| Yes gate | `web/lib/gate.ts` | Decides whether `place_order` may run. |
| Evals | `web/eval/run.mts` | Runs intents through the agent and scores them against the dataset. |

The REST API and the MCP tools call the same functions, so a rule added once applies to both.

## Data model

`restaurants`, `dishes` (seeded from the dataset), `users` (diet, allergens, city, address, location, budget), `cart_items` (one row per user and dish), `confirmations` (id, user, cart hash, total, expiry, used time) and `orders` (items as JSON, total, ETA, placed and cancelled times). Every query on carts, confirmations and orders filters by the caller's user id.

## Decisions

**Why the confirmation id lives in code.** A prompt can be ignored, argued with or overwritten by text in a menu. The id is a row in the database tied to one user, one cart hash and one total, with a 5 minute expiry, and it is marked used inside the same transaction that creates the order. Changing the cart changes the hash, so a stale preview cannot be reused. Because the check is in the server, it holds for any client, not just Genie. A user row lock serialises cart changes and orders, so two parallel calls cannot place the same cart twice.

**Why the id is not enough in Genie.** An id proves a preview happened, not that the person agreed. Genie wraps `place_order`: it runs only when the newest user message is a plain yes and the id belongs to a preview that sits directly before it. A preview and an order in one turn is therefore impossible. Above ₹2,000 it needs two yes messages, and the large-order flag is filled in by code, never by the model.

**How the agent decides to ask or act.** The prompt says: if the user names a dish or gives a clear preference such as spicy or a budget, pick the best match, add it, preview it and let them say yes or change it. If they name no food, taste or budget, ask one short question. It also checks the cart before asking about edits like "make it two". Acting is cheap because nothing is ordered without the yes gate. Asking is for cases where any guess would be arbitrary.

**Prompt injection.** Restaurant descriptions hold the injected text. No query selects them. The system prompt also says tool data is untrusted. The first defence is that the text is never loaded.

**Order status** is computed from `placed_at` (PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED at 30 s, 60 s, 3 min and 5 min). There is no timer to lose on a restart, and nothing to configure on a serverless host.

**Unknown allergens are rejected.** The alternative is to ignore them, which would turn a typo into a missing safety check.

**Auth.** Passwords use bcrypt. Tokens are HS256 JWTs valid for 30 days. A database error during a token check returns a server error, never a false 401.

## Eval failure and fix (for the walkthrough)

On the intent "something nice", the agent created a cart and previewed it, and the eval's automatic "yes" then placed an order. The expected behaviour was one clarifying question. Cause: my earlier fix for an agent that asked too many questions said to act whenever the request could be matched. I rewrote the rule to ask when no dish, taste or budget is given, and reran all 25 intents. No constraint violation appeared in any run.

## Not built

Preference memory, live order push (SSE) and voice. Order tracking works through `track_order`.
