// Thin, rate-limited proxy to the idealo MCP (Streamable HTTP JSON-RPC). Ported from idealo-live-index.ts.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const MCP = "https://mcp.idealo.com/mcp";
const TOKEN_URL = "https://mcp.idealo.com/oauth2/token";
export const ALLOWED = new Set(["search_products", "get_product_details", "get_product_offers", "get_product_price_history"]);
const CACHE_TTL_S = 120;
const MAX_CALLS_PER_HOUR = 150;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabaseAdmin as any;

async function getToken(): Promise<string> {
  const { data, error } = await db().from("idealo_oauth").select("*").eq("id", 1).maybeSingle();
  if (error || !data) throw new Error("no_token");
  if (data.expires_at && new Date(data.expires_at).getTime() - Date.now() > 60_000) return data.access_token;
  if (!data.refresh_token) return data.access_token;
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: data.refresh_token, client_id: data.client_id ?? "" }) });
  if (!r.ok) throw new Error("refresh_failed_" + r.status);
  const t = await r.json();
  await db().from("idealo_oauth").update({ access_token: t.access_token, refresh_token: t.refresh_token ?? data.refresh_token,
    expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString(), updated_at: new Date().toISOString() }).eq("id", 1);
  return t.access_token;
}

async function rpc(token: string, sid: string | null, body: Record<string, unknown>) {
  const h: Record<string, string> = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  if (sid) h["Mcp-Session-Id"] = sid;
  const r = await fetch(MCP, { method: "POST", headers: h, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("mcp_http_" + r.status);
  const newSid = r.headers.get("mcp-session-id") ?? sid;
  if (!("id" in body)) return { sid: newSid, result: null };
  let txt = await r.text();
  if ((r.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const lines = txt.split("\n").filter((l) => l.startsWith("data:"));
    txt = lines[lines.length - 1]?.slice(5) ?? "{}";
  }
  const j = JSON.parse(txt);
  if (j.error) throw new Error("mcp_error_" + JSON.stringify(j.error).slice(0, 200));
  return { sid: newSid, result: j.result };
}

async function callTool(name: string, args: Record<string, unknown>) {
  const token = await getToken();
  const { sid } = await rpc(token, null, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "idealo-shopping-advisor", version: "0.2" } } });
  await rpc(token, sid, { jsonrpc: "2.0", method: "notifications/initialized" });
  const { result } = await rpc(token, sid, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
  if (result?.isError) throw new Error("tool_error_" + JSON.stringify(result.content).slice(0, 200));
  if (result?.structuredContent) return result.structuredContent;
  return JSON.parse(result.content[0].text);
}

export async function handleIdealo(tool: string, args: Record<string, unknown>) {
  const key = tool + ":" + JSON.stringify(args);
  const { data: hit } = await db().from("idealo_cache").select("payload, fetched_at").eq("key", key).maybeSingle();
  // Date.parse() returns epoch milliseconds, so compare it directly against Date.now() - TTL in ms.
  if (hit && Date.parse(hit.fetched_at) > Date.now() - CACHE_TTL_S * 1000)
    return { status: 200, body: { ok: true, cached: true, fetched_at: hit.fetched_at, data: hit.payload } };
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db().from("idealo_call_log").select("id", { count: "exact", head: true }).gte("created_at", since);
  if ((count ?? 0) >= MAX_CALLS_PER_HOUR) return { status: 429, body: { ok: false, error: "rate_limited" } };
  await db().from("idealo_call_log").insert({ tool });
  const data = await callTool(tool, args);
  const fetched_at = new Date().toISOString();
  await db().from("idealo_cache").upsert({ key, payload: data, fetched_at });
  return { status: 200, body: { ok: true, cached: false, fetched_at, data } };
}
