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
