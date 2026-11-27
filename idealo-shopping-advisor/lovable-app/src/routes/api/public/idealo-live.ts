import { createFileRoute } from "@tanstack/react-router";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

export const Route = createFileRoute("/api/public/idealo-live")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: cors }),
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as { tool?: unknown; arguments?: unknown };
          const { ALLOWED, handleIdealo } = await import("@/lib/idealo-live.server");
          if (typeof body?.tool !== "string" || !ALLOWED.has(body.tool)) return json({ ok: false, error: "tool_not_allowed" }, 400);
          const args = body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments) ? (body.arguments as Record<string, unknown>) : {};
          if (JSON.stringify(args).length > 2000) return json({ ok: false, error: "arguments_too_large" }, 400);
          const r = await handleIdealo(body.tool, args);
          return json(r.body, r.status);
        } catch (e) {
          return json({ ok: false, error: String((e as Error).message ?? e) }, 502);
        }
      },
    },
  },
});
