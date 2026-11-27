# Askalo: AI shopping advisor on idealo data

**Live:** https://idealo-shopping-advisor.lovable.app · **Agent card:** https://idealo-shopping-advisor.lovable.app/.well-known/agent.json

Built by Team DeltaForce at the AI Agents Berlin × idealo Agentic Commerce hackathon (27 Nov 2026).
> Hackathon prototype, not an official idealo page or service.

## Problem
Price comparison sites show thousands of products and offers, but shoppers still have to work out for themselves which product fits, why it fits, and whether to buy now or wait. Generic chatbots answer confidently but invent specs and prices.

## What Askalo does
- **Starts from a blank, multi-category page.** Shoppers ask for anything ("noise-cancelling headphones under €300", "Is now a good time to buy an iPhone 16?", "Compare robot vacuums", "Kaffeevollautomat unter 400 €"), from the Askalo panel or the idealo-style header search.
- **Live idealo data on every query:**
  1. Search, then fetch details for the top 5 (offers, pros and cons, specs, ratings, test grades, 30-day price trend).
  2. Score them deterministically on budget fit, rating weighted by review count, test grade, offer count and availability.
  3. Return the top 3, each with reasons, pros and cons and key specs.
- **Buy now or wait:** a verdict from the 30-day price history, with the numbers (current price, 30-day low, % above the low).
- **Compare and offers:** a side-by-side comparison, plus live shop offers (shop, price, shipping, delivery, outbound link) and a price-history chart.
- **Washing machines (pilot category):** the full decision flow from the first prototype. Askalo extracts the shopper's constraints, asks a clarifying question only when the answer would change the results, handles conflicts and compromises, and uses a labelled snapshot fallback.
- **Grounding:** Askalo never invents specs, discount codes or prices. It refuses fabrication requests (eval T10). When live data is unavailable it says so and shows a clearly labelled snapshot.
- **Agent-to-agent:** other agents can call Askalo over REST, an A2A-style agent card or MCP JSON-RPC. See [`askalo-agent-to-agent/`](askalo-agent-to-agent/README.md).

## Architecture
```
Browser (public/advisor.html: idealo-style UI + Askalo panel, deterministic engine in JS)
   │  POST /api/public/idealo-live {tool, arguments}
   ▼
Lovable TanStack Start server routes (Cloudflare Worker runtime)
   ├─ /api/public/idealo-live  → handleIdealo: tool allow-list, 120 s cache, ~150 calls/h guard
   ├─ /api/public/askalo       → server-side Askalo core (same scoring/verdict) for agents
   ├─ /api/public/askalo/mcp   → JSON-RPC (initialize, tools/list, tools/call askalo_advise)
   └─ /.well-known/agent.json  → A2A agent card
   │  Streamable HTTP JSON-RPC + OAuth (PKCE, refresh token stored server-side, auto-refresh)
   ▼
idealo MCP  https://mcp.idealo.com/mcp
   search_products · get_product_details · get_product_offers · get_product_price_history
```
- **Database (Lovable Cloud Postgres, RLS on, no public policies):** three tables.
  - `idealo_oauth`: token, refreshed automatically.
  - `idealo_cache`.
  - `idealo_call_log`: the rate guard.
- **No keys in frontend code.** The browser only talks to our own server route.
- **Local reference implementation:** [`idealo-shopping-advisor/`](idealo-shopping-advisor/README.md) holds the Python/FastAPI version with the AD-01 adapter layer (demo, snapshot, live MCP), LLM-assisted constraint extraction, and the eval harness.

## idealo MCP usage
- **`search_products`:** query, country DE, filters (`availableOnly`, `maxPrice`, `minPrice`, `includeCategories`). `availableCategories` and `availableManufacturers` drive the page heading and filter chips.
- **`get_product_details`:** offers, `prosCons`, `productOverview`, `productSpecification`, test reports, and `priceTrend.history` (30 days, prices in cents) for the verdict.
- **Rate limits:** the trial allows 3 req/s and 500/day. We cache for 120 s and cap at about 150 calls/hour.

## Evals
- **Benchmark v1, T01–T10:** clear request, vague request, budget contradiction, impossible requirement, refinement, compare, buy/wait, explanation grounding, no-match compromise, and fabrication refusal.
  - Runnable in the browser (Evaluation tab) and in Python (`idealo-shopping-advisor/evals.py`).
  - Result: **10/10**.
- **Headless end-to-end checks on the published site:** headphones, iPhone buy-or-wait, robot-vacuum compare, coffee machines and washing machines, with no page errors.
- **Analytics:** an event log (advisor_start, refine, chip_click, compare_open, offer_click, product_click, live_refresh, generic_search) with KPIs in the Analytics tab.

## Repo layout
- `idealo-shopping-advisor/`: the advisor project (local FastAPI app, evals, snapshot builder, Lovable page versions v4–v7).
- `askalo-agent-to-agent/`: the agent-to-agent API docs, agent card, sample responses and server route source.
