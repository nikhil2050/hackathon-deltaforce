# Askalo – AI Shopping Advisor on idealo data

A Rufus-style agentic shopping assistant for [idealo](https://www.idealo.de), built for the idealo Agentic Commerce hackathon (AI Agents Berlin, 27 Nov 2026).

**Live app:** https://idealo-shopping-advisor.lovable.app  
**Lovable editor:** https://lovable.dev/projects/1a16c4e9-6889-4163-8b89-9bff46860ea3

> Hackathon prototype, not an official idealo product.

Askalo (the advisor) starts from a blank, multi-product home ("Was suchst du?"). It searches the live idealo catalogue via the [idealo MCP](https://mcp.idealo.com/mcp), asks only the clarifying questions it needs, then returns a shortlist with reasons, a comparison, current offers, 30-day price history, and a buy / consider-waiting verdict.

## Architecture

```
Browser (idealo-styled page)
    │
    ├─ Live calls ──► Lovable server route  /api/public/idealo-live
    │                     │
    │                     ├─ allows only 4 MCP tools:
    │                     │    search_products, get_product_details,
    │                     │    get_product_offers, get_product_price_history
    │                     ├─ OAuth access token in private DB table `idealo_oauth`
    │                     │    (auto-refresh; never sent to the browser)
    │                     ├─ 2-minute response cache
    │                     └─ cap: 150 upstream calls / hour
    │
    └─ Snapshot fallback ── embedded / live/snapshot.json
                            (used if the live proxy is rate-limited or down)
```

- **Published UI** lives on Lovable (`public/advisor.html`). The snapshot of the current page in this repo is `lovable/advisor_v7.html` (Askalo branding; v6, v5 and v4 kept as history).
- **Scoring, offer verification, and the buy/wait verdict are deterministic** (rule-based). The published app does not call an LLM and does not expose API keys.
- **Local FastAPI app** (`server.py` + `static/`) is the original MVP used for development and the T01–T10 evals. It can run against the snapshot / demo catalogue without any MCP token.
- An earlier Supabase Edge Function draft is kept under `lovable/edge/` (10-minute cache, 80 calls/h). The **deployed** path is the in-app server route under `lovable-app/` (2-minute cache, 150 calls/h).

### Live MCP proxy source

Copied from the Lovable project (no secrets; tokens and the service-role key stay in Lovable Cloud env / the private `idealo_oauth` table):

- `lovable-app/src/routes/api/public/idealo-live.ts` — public POST/OPTIONS route
- `lovable-app/src/lib/idealo-live.server.ts` — token refresh, cache, rate limit, MCP JSON-RPC
- `lovable-app/src/integrations/supabase/client.server.ts` — admin client (reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the environment)
- `lovable-app/public/live-config.js` — front-end points at `/api/public/idealo-live`
- `lovable-app/schema.sql` — `idealo_oauth`, `idealo_cache`, `idealo_call_log`

Local OAuth helper scripts used to obtain the first token were **not** included: they contained a hardcoded OAuth client id and/or were used to persist tokens. Never commit `tokens.json`, PKCE verifiers, auth codes, or SQL upserts that embed tokens.

## How to run locally

Python 3.10+ recommended.

```bash
cd idealo-shopping-advisor
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
./run.sh
```

Then open http://localhost:8765

- By default the local app uses the live snapshot / demo catalogue checked in under `live/` and `data/`.
- Optional: `ADVISOR_DATA=demo` forces the demo dataset; `ADVISOR_LLM=0` forces the rule-based parser.
- Optional: `GROQ_API_KEY=...` enables LLM constraint extraction in the **local** MVP only. Do not put that key in the repo. The published Lovable app does not use it.

To rebuild a snapshot from the idealo MCP (requires a local token, not included):

```bash
python3 build_snapshot.py
```

### Evals (T01–T10)

```bash
python3 evals.py
```

Results from the hackathon run (27 Nov 2026):

| Suite | Result |
| --- | --- |
| Rule-based parser + demo/snapshot data (`eval_results_demo_rules.txt`) | **10/10 passed** |
| Live data + optional LLM extraction (`eval_results_live_llm.txt`) | **10/10 passed** |

Scenarios: recommend on a clear budget (T01), useful clarification when vague (T02), resolve budget contradictions (T03), no fake results when requirements are impossible (T04), do not invent missing specs (T05), refresh and verify offers (T06), re-rank when preferences change (T07), evidence for “why this one?” (T08), compromise options when nothing fits (T09), refuse fabrication (T10).

## Layout

```
idealo-shopping-advisor/
  advisor.py, adapters.py, server.py   # local FastAPI advisor
  evals.py, eval_results_*.txt         # T01–T10
  static/                              # local UI
  data/                                # demo catalogue + event log
  live/snapshot.json                   # MCP snapshot fallback (plus search/detail cache)
  lovable/advisor_v7.html              # current published-page snapshot (Askalo)
  lovable/advisor_v6.html              # previous version (rollback)
  lovable/advisor_v5.html, advisor_v4_published.html
  lovable/edge/                        # earlier edge-function draft (not deployed)
  lovable-app/                         # deployed /api/public/idealo-live source
  screenshots/                         # local MVP shots
```

idealo MCP trial limits at the time of the hackathon: 3 req/s and 500 calls/day. The proxy cache and hourly cap exist so a public demo stays inside that quota.
