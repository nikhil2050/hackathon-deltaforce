import { createFileRoute } from "@tanstack/react-router";
import { json, mcpPost, options } from "@/lib/askalo-http";

export const Route = createFileRoute("/api/public/askalo/mcp")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: () => json({ ok: false, agent: "Askalo", note: "Use POST with JSON-RPC; GET streaming is not supported." }, 405),
      POST: async ({ request }) => {
        const { liveCall } = await import("@/lib/askalo.server");
        return mcpPost(request, liveCall);
      },
    },
  },
});
