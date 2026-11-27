import { createFileRoute } from "@tanstack/react-router";
import { USAGE } from "@/lib/askalo-core";
import { askaloPost, json, options } from "@/lib/askalo-http";

export const Route = createFileRoute("/api/public/askalo")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: () => json(USAGE),
      POST: async ({ request }) => {
        const { liveCall } = await import("@/lib/askalo.server");
        return askaloPost(request, liveCall);
      },
    },
  },
});
