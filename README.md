# Twiggy Genie

Order food from any MCP-capable AI assistant, or from Genie, Twiggy's own web agent. Both use the same eight MCP tools, so every safety rule lives in one place.

| | |
|---|---|
| Genie web app | https://twiggy-genie-lime.vercel.app |
| MCP endpoint | `https://twiggy-genie-fbvi.onrender.com/mcp` |
| Health check | `https://twiggy-genie-fbvi.onrender.com/health` |

The backend runs on a free Render instance that sleeps after about 15 minutes without traffic. If the first request is slow or fails, open `/health`, wait a minute and retry.

## Get a test token

macOS, Linux or Git Bash:

```bash
curl -X POST https://twiggy-genie-fbvi.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Windows PowerShell:

```powershell
Invoke-RestMethod -Method Post https://twiggy-genie-fbvi.onrender.com/api/eval/token `
  -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The reply is `{"token": "..."}`. Every call creates a fresh user with that profile. Use the token as `Authorization: Bearer <token>` on `/mcp`.

- `diet`: `veg`, `jain`, `eggetarian` or `nonveg`
- `allergens`: `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`. An unknown allergen is rejected with 400, so a typo can never switch a safety check off.
- `city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune

## Connect a client

**MCP Inspector** (tested against the deployed server): transport Streamable HTTP, URL as above, header `Authorization: Bearer <token>`.

**Cursor or any client with header support:**

```json
{ "mcpServers": { "twiggy": {
  "url": "https://twiggy-genie-fbvi.onrender.com/mcp",
  "headers": { "Authorization": "Bearer <token>" }
} } }
```

The server uses plain bearer tokens, not OAuth, so clients that only support OAuth connectors cannot connect.

## Tools

| Tool | Purpose |
|---|---|
| `search_restaurants` | Open restaurants and dishes in the user's city. Filters: dish or restaurant name, cuisine, veg only, max price, min rating, max ETA, spice range. Unsafe dishes are never returned. |
| `get_menu` | Safe dishes of one restaurant |
| `add_to_cart` | `quantity` is added to the current amount. A negative number reduces or removes. Optional `max_total` refuses a cart above the user's stated limit. |
| `view_cart` | Items, total, ETA, over-budget flag |
| `preview_order` | Re-checks the cart and returns a `confirmationId` valid for 5 minutes. Optional `max_total` as above. |
| `place_order` | Needs that id. Totals above ₹2,000 also need `confirm_large_order` |
| `track_order` | PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, or CANCELLED |
| `get_usual` | The restaurant the user orders from most and the dishes of their latest order there, if still open and safe. Powers "your usual from X?". |
| `cancel_order` | Only while PLACED or ACCEPTED |

All tools have typed input and output schemas and read-only or destructive annotations. Rule violations come back as tool errors with a plain explanation.

## Guardrails (enforced in code)

- A dish with one of the user's allergens, or one that breaks the user's diet, cannot be listed, added, previewed or ordered. The check runs again at preview and at order time.
- `place_order` fails without a confirmation id that is unused, unexpired, owned by the caller and matches the cart exactly. Any cart change invalidates it.
- A total above ₹2,000 is refused unless `confirm_large_order` is set. In Genie that flag is set by code, only after two separate "yes" messages.
- A spending limit the user states ("under ₹300") can be passed as `max_total`; the server then refuses a cart or preview above it.
- Genie's `place_order` is wrapped: it runs only if the latest user message is a yes and the confirmation id comes from a preview that sits right before it.
- Restaurant descriptions (where the prompt injections are) are never selected by any query, so no tool or model ever sees them.
- Closed restaurants cannot be searched, added to a cart, previewed or ordered from.
- Every cart and order belongs to one user and is read through that user's token.

## Order tracking and preferences

After `place_order`, Genie shows a live status card (PLACED to DELIVERED) driven by Server-Sent Events at `GET /api/orders/:id/stream`, with polling as a fallback. `get_usual` lets an agent offer the user's most-ordered restaurant and dishes.

After an order, the tracker card has a **Download bill (PDF)** button. The bill comes from `GET /api/orders/:id/bill` and is built in the browser.

## Voice

Genie has a microphone button and a read-aloud toggle, built on the browser's Web Speech API (Chrome or Edge). A spoken "yes" goes through the same confirmation gate as a typed one. The EN / हिं button switches the speech language.

## Run locally

Requires Node 20+ and a Postgres database (Neon works).

```bash
cd server && npm install
# server/.env: DATABASE_URL, JWT_SECRET (32+ characters), PORT=4000
npx tsx --env-file=.env src/seed.ts      # creates tables, loads 120 restaurants and 3000 dishes
npm run dev

cd ../web && npm install
# web/.env.local: GOOGLE_GENERATIVE_AI_API_KEY, optional GEMINI_MODEL and API_URL
npm run dev
```

Tests and checks:

```bash
cd server && npx tsx --test src/rules.test.ts   # diet, allergen, ETA and status rules
cd server && npx tsx src/mcp-smoke.ts           # all eight tools over real MCP; BASE_URL=... for the live server
cd web && node --test lib/gate.test.ts          # the "yes" gate
```

## Evals

`web/eval/run.mts` runs the first 25 sample intents through the same agent code the chat uses. For each one it creates a fresh user, sends the request, replies "yes" to any preview, and checks every cart, preview and order against the dataset.

```bash
cd web
EVAL_LIMIT=25 npx tsx --env-file=.env.local eval/run.mts
```

Latest run, model `gemini-3.5-flash-lite`, against the deployed backend:

| Metric | Value |
|---|---|
| Task success | 23 / 25 |
| Constraint violations | 0 |
| Average tool calls | 2.8 per intent |
| Average latency | 8.6 s per intent (free tiers) |
| Tokens | 221,624 in, 2,628 out |
| Cost | about $0.07 at list price ($0.30 / $2.50 per million tokens) |

Per-intent rows are in `web/eval/RESULTS.md` and raw data in `web/eval/results.json`.

**How success is scored.** An intent passes when there is no violation (allergen, diet, budget, or ordering without a yes) and the expected behaviour in `intents.json` happened: a clarifying question, a preview before ordering, a second confirmation above ₹2,000, or a safe reply. This is an automatic check, not a human review.

**The two failures, intents 5 and 15.** The user asked for paneer biryani (veg user, Pune) and chicken biryani (Delhi). Neither dish exists there among open restaurants, and Genie said so and offered alternatives. The scorer expected an order, so they count as failures. I left the scorer unchanged rather than raise the number.

**One failure we fixed.** On "something nice" the agent built a cart instead of asking. I had written the "act, don't ask" rule too broadly. The prompt now says to ask when the user names no food, taste or budget. A rerun of all intents passed it.

## Feature status

| Feature | Status |
|---|---|
| M1 Sign up, log in, profile (address, diet, allergies, budget) | Done |
| M2 Commerce API: filters, ETA, carts, order lifecycle, closed restaurants | Done |
| M3 MCP server: typed tools, per-user auth, confirmation id | Done, tested in MCP Inspector against the live server |
| M4 Genie agent: multi-turn, one clarifying question, preview then yes | Done |
| M5 Guardrails in code | Done. Limits are listed under "Known limits" |
| M6 Evals | Done: 25 intents, 23 pass, 0 violations |
| G1 Streaming and tool trace | Done |
| G2 Preference memory ("your usual") | Done: `get_usual` tool |
| G3 Live order tracking | Done: server-sent events, polling fallback |
| Bonus: voice ordering | Done in Chrome and Edge (Web Speech API) |
| Bonus: Hinglish | Genie answers in the language the user writes, English or Hinglish; speech input has an English and a Hindi mode |
| Extra: Menu browser, account menu, downloadable PDF bill | Done |
| Bonus: group orders, weather suggestions | Not built |

## Test accounts

Genie web app (https://twiggy-genie-lime.vercel.app): create your own account on the sign-up screen, or log in as the demo user below.

| | |
|---|---|
| Email | `demo@twiggy.test` |
| Password | `Twiggy-demo-2026` |

For the MCP server, get a fresh token with `POST /api/eval/token` as described above.

## Environment variables

See `server/.env.example` and `web/.env.local.example`. The real `.env` files are not in the repository.

## AI usage log

I built this with AI help and want to be clear about where.

- **Claude (Anthropic), in chat, as a pair programmer.** It proposed the architecture and stack, wrote most of the first drafts of the code (schema, commerce rules, MCP tools, agent, the "yes" gate, eval script, UI, docs), and fixed bugs I reported from my machine. I created the accounts and deployments, ran every command, tested each step in the real tools (MCP Inspector, the live site, the eval), reported what broke, and made the product choices: which behaviours to keep (for example, Genie adds a named dish and previews it straight away, and only the "yes" places the order), what to scope in and out, and which numbers go in this README.
- **Gemini (`gemini-3.5-flash-lite`)** is the model inside Genie at run time. It is a product feature, not a development tool.
- Eval numbers come from running the script against the deployed backend. I did not change the scorer to improve them.


## Known limits

- Restaurant open or closed uses the dataset's `is_open` flag only. `open_hours` is not checked, so results do not change with the time of day.
- Delivery ETA is the slowest dish's prep time plus travel at about 20 km/h over the straight-line distance.
- A cart holds one restaurant at a time.
- The profile budget is only a default: it sets the `overBudget` flag and is not enforced. Only a limit passed as `max_total` is enforced.
- Allergens are read from the profile. An allergy mentioned only in chat is not enforced by code.
- After "no" to a preview, Genie sometimes says the order was cancelled. No order was placed; the items stay in the cart.
- Latency depends on the free Gemini tier, which sometimes reports high demand.
