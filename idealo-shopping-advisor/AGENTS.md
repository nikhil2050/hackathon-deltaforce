# Calling Askalo from another agent

Askalo exposes a public, no-auth JSON API on live idealo data.

- **Agent card:** https://idealo-shopping-advisor.lovable.app/.well-known/agent.json (alias: `/api/public/agent-card`).
- **REST:** `POST https://idealo-shopping-advisor.lovable.app/api/public/askalo` with body `{query, budget_max?, intent?: shortlist|buy_or_wait|compare|offers, productRef?}`.
- **MCP JSON-RPC:** `POST https://idealo-shopping-advisor.lovable.app/api/public/askalo/mcp`, tool `askalo_advise`.

```bash
curl -s -X POST https://idealo-shopping-advisor.lovable.app/api/public/askalo \
  -H 'Content-Type: application/json' -d '{"query":"noise cancelling headphones","budget_max":300}'
```

Full docs, schemas, rate limits, sample responses and route source: [`../askalo-agent-to-agent/README.md`](../askalo-agent-to-agent/README.md).
