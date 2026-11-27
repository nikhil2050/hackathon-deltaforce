# Askalo: agent-to-agent API

Askalo is the AI shopping advisor from the idealo Agentic Commerce hackathon (Team DeltaForce). It runs on **live idealo MCP data** for Germany. Other agents can call it over plain REST, read an A2A-style agent card, or use a minimal MCP JSON-RPC endpoint.

> Hackathon prototype, not an official idealo service. Every product fact comes from idealo MCP live data and nothing is invented. Scoring is deterministic.

## Endpoints

| Purpose | Method | URL |
|---|---|---|
| Agent card (A2A style) | GET | https://idealo-shopping-advisor.lovable.app/.well-known/agent.json |
| Agent card (alias) | GET | https://idealo-shopping-advisor.lovable.app/api/public/agent-card |
| Advise (REST) | POST | https://idealo-shopping-advisor.lovable.app/api/public/askalo |
| Usage doc | GET | https://idealo-shopping-advisor.lovable.app/api/public/askalo |
| MCP JSON-RPC | POST | https://idealo-shopping-advisor.lovable.app/api/public/askalo/mcp |

- **Auth:** none.
- **CORS:** `*` (GET, POST, OPTIONS).
- **Content type:** `application/json`.

A saved copy of the agent card is in [`agent-card.json`](agent-card.json).

## Request schema (POST /api/public/askalo)

```json
{
  "query": "string, any product, German or English, max 300 chars",
  "budget_max": 300,
  "intent": "shortlist | buy_or_wait | compare | offers",
  "productRef": "idealo productRef (optional; with intent offers or buy_or_wait and no query)"
}
```

- **`query`:** required unless `productRef` is given.
- **`budget_max`:** optional, in EUR. If you leave it out, Askalo also reads phrases such as "under 300" or "unter 400 €" from the query.
- **`intent`:** optional. If you leave it out, Askalo infers it from the query ("good time to buy…" means buy_or_wait, "compare…" means compare). Otherwise it defaults to shortlist.
- **English queries:** common English product words are translated to German for idealo search (headphones becomes Kopfhörer, robot vacuum becomes Saugroboter).

## Response schema

```json
{
  "ok": true,
  "agent": "Askalo",
  "query": "Noise Cancelling Kopfhörer",
  "intent": "shortlist",
  "budget_max": 300,
  "category": "Kopfhörer",
  "result_count": 10,
  "picks": [
    {
      "rank": 1,
      "productRef": "pr.v1...",
      "name": "Samsung Galaxy Buds4 Pro",
      "price_eur": 158.9,
      "score": 94,
      "user_rating": 4.73, "review_count": 88, "test_grade": "1,7", "offer_count": 56,
      "reasons": ["158.90 EUR is within the 300 EUR budget", "user rating 4.73/5 from 88 reviews", "test grade 1.7 (German scale, 1 = best)", "56 offers compared on idealo"],
      "pros": ["… from idealo prosCons"],
      "cons": ["… computed and from idealo prosCons"],
      "key_specs": ["… from idealo productOverview"],
      "verdict": {"label": "wait", "current": 158.9, "low30d": 114.9, "avg30d": 151.05, "pct_above_low": 38.3, "days": 30},
      "idealo_url": "https://www.idealo.de/preisvergleich/OffersOfProduct/...",
      "image_url": "https://cdn.idealo.com/..."
    }
  ],
  "comparison": {"columns": ["name","price_eur","score","user_rating","review_count","test_grade","offer_count","verdict"], "rows": [["…"]]},
  "offers": [{"shop": "kaufland.de", "shop_rating": 4.1, "price_eur": 840.74, "shipping": "0,00 €", "delivery": "…", "free_return_days": 30, "url": "https://www.idealo.de/relocator/..."}],
  "sources": "idealo MCP live",
  "fetched_at": "2026-11-27T18:42:30.142+00:00",
  "disclaimer": "Hackathon prototype, not an official idealo service…"
}
```

- `comparison` is only present for `intent: compare`.
- `offers` (top 5) is only present for `offers` and `buy_or_wait`.
- **Errors:** `{ok:false, agent:"Askalo", error}` with HTTP 400 (bad input), 429 (`rate_limited`) or 502 (upstream failure).

Full real responses are saved in [`sample-response-shortlist.json`](sample-response-shortlist.json), [`sample-response-buy_or_wait.json`](sample-response-buy_or_wait.json) and [`sample-response-compare.json`](sample-response-compare.json).

### How it decides
1. **Search:** `search_products` (country DE, `availableOnly`, `maxPrice` set to the budget). Single-offer listings are dropped.
2. **Details:** `get_product_details` for the top 5 (1 for buy_or_wait and offers). This returns offers, pros and cons, overview specs and the 30-day price trend.
3. **Score (0–100):** budget fit 25, user rating 25 (weighted by log10 of the review count), test grade 20, offer count 15 (log scale), live offers available 15.
4. **Verdict from the 30-day history:**
   - `buy_now`: within 3% of the 30-day low.
   - `wait`: 8% or more above the low.
   - `fair`: in between.
   - `not_enough_history`: fewer than 5 data points.

## curl examples

```bash
# Agent card
curl -s https://idealo-shopping-advisor.lovable.app/.well-known/agent.json

# Shortlist
curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo \
  -H 'Content-Type: application/json' -d '{"query":"noise cancelling headphones","budget_max":300}'

# Buy now or wait
curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo \
  -H 'Content-Type: application/json' -d '{"query":"iPhone 16","intent":"buy_or_wait"}'

# Compare
curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo \
  -H 'Content-Type: application/json' -d '{"query":"robot vacuums","intent":"compare"}'

# Offers for a known product
curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo \
  -H 'Content-Type: application/json' -d '{"productRef":"pr.v1.k1....","intent":"offers"}'
```

## MCP JSON-RPC usage

This is a minimal, stateless JSON-RPC endpoint over plain HTTP POST. It does not support SSE or sessions. Batches are supported.

```bash
curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo/mcp -H 'Content-Type: application/json' \
  -d '[{"jsonrpc":"2.0","id":1,"method":"initialize"},{"jsonrpc":"2.0","id":2,"method":"tools/list"}]'

curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"askalo_advise","arguments":{"query":"Kaffeevollautomat","budget_max":400}}}'
```

- **Methods:** `initialize`, `notifications/initialized` (returns 202), `tools/list`, `tools/call`.
- **Tool:** `askalo_advise`, which takes the same arguments as the REST body. The result is in `structuredContent`, with a JSON text copy in `content[0].text`.

## Rate limits
- **Upstream budget:** one shared idealo budget for the whole site (website and agents), about **150 idealo MCP calls per hour**. When it runs out, Askalo returns HTTP 429 `rate_limited`. The idealo trial itself allows 3 requests/s and 500/day.
- **Caching:** identical upstream calls are cached for **120 s**. `fetched_at` is always the true fetch time.
- **Cost per request:** a shortlist or compare request uses up to 6 upstream calls (1 search + 5 details). buy_or_wait and offers use 2. Please cache on your side and don't poll.

## Source
[`src/`](src) is a copy of the server code deployed on Lovable (TanStack Start server routes):
- `lib/askalo-core.ts`: the deterministic advisor (parsing, scoring, verdict, agent card, MCP handler).
- `lib/askalo-http.ts`: input validation (zod), CORS and the JSON-RPC transport.
- `lib/askalo.server.ts`: calls the existing `handleIdealo` in-process, reusing its OAuth token refresh, cache and rate guard. That module is not copied here because it handles the token store; no secrets are in this repo.
- `routes/api/public/askalo.ts`, `routes/api/public/askalo/mcp.ts`, `routes/api/public/agent-card.ts`, `routes/[.]well-known/agent[.]json.ts`.
