import { createFileRoute } from "@tanstack/react-router";
import { agentCard } from "@/lib/askalo-core";
import { json, options, requestOrigin } from "@/lib/askalo-http";

export const Route = createFileRoute("/api/public/agent-card")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: ({ request }) => json(agentCard(requestOrigin(request))),
    },
  },
});
