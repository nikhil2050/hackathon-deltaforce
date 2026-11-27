import type { LiveCall } from "@/lib/askalo-core";

// Reuse the existing cache, token refresh and shared upstream call budget.
export const liveCall: LiveCall = async (tool, args) => {
  const { ALLOWED, handleIdealo } = await import("@/lib/idealo-live.server");
  if (!ALLOWED.has(tool)) return { ok: false, error: "tool_not_allowed" };
  const result = await handleIdealo(tool, args);
  return result.body;
};
