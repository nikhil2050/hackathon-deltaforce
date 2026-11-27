import { createFileRoute } from "@tanstack/react-router";
import { agentCard } from "@/lib/askalo-core";
import { json, options, requestOrigin } from "@/lib/askalo-http";

export const Route = createFileRoute("/.well-known/agent.json")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: ({ request }) => json(agentCard(requestOrigin(request))),
    },
  },
});
