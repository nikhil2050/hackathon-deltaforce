// supabase/functions/idealo-live/index.ts
// Thin, rate-limited proxy to the idealo MCP (Streamable HTTP JSON-RPC). Token lives server-side in table idealo_oauth (RLS on, no policies).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const MCP = "https://mcp.idealo.com/mcp";
const TOKEN_URL = "https://mcp.idealo.com/oauth2/token";
const ALLOWED = new Set(["search_products", "get_product_details", "get_product_offers", "get_product_price_history"]);
const CACHE_TTL_S = 600;          // 10 min cache per identical call
const MAX_CALLS_PER_HOUR = 80;    // cap well under the 500/day trial quota
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function getToken(): Promise<string> {
  const { data, error } = await db.from("idealo_oauth").select("*").eq("id", 1).maybeSingle();
  if (error || !data) throw new Error("no_token");
  if (data.expires_at && new Date(data.expires_at).getTime() - Date.now() > 60_000) return data.access_token;
  if (!data.refresh_token) return data.access_token;
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: data.refresh_token, client_id: data.client_id }) });
  if (!r.ok) throw new Error("refresh_failed_" + r.status);
  const t = await r.json();
  await db.from("idealo_oauth").update({ access_token: t.access_token, refresh_token: t.refresh_token ?? data.refresh_token,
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
    const lines = txt.split("\n").filter((l) => l.startsWith("data:")); txt = lines[lines.length - 1].slice(5);
  }
  const j = JSON.parse(txt);
  if (j.error) throw new Error("mcp_error_" + JSON.stringify(j.error).slice(0, 200));
  return { sid: newSid, result: j.result };
}

async function callTool(name: string, args: Record<string, unknown>) {
  const token = await getToken();
  let { sid } = await rpc(token, null, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "idealo-shopping-advisor", version: "0.2" } } });
  await rpc(token, sid, { jsonrpc: "2.0", method: "notifications/initialized" });
  const { result } = await rpc(token, sid, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
  if (result?.isError) throw new Error("tool_error_" + JSON.stringify(result.content).slice(0, 200));
  if (result?.structuredContent) return result.structuredContent;
  return JSON.parse(result.content[0].text);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const { tool, arguments: args } = await req.json();
    if (!ALLOWED.has(tool)) return json({ ok: false, error: "tool_not_allowed" }, 400);
    const key = tool + ":" + JSON.stringify(args ?? {});
    const { data: hit } = await db.from("idealo_cache").select("payload, fetched_at").eq("key", key).maybeSingle();
    if (hit && Date.now() - new Date(hit.fetched_at).getTime() < CACHE_TTL_S * 1000) return json({ ok: true, cached: true, fetched_at: hit.fetched_at, data: hit.payload });
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("idealo_call_log").select("id", { count: "exact", head: true }).gte("created_at", since);
    if ((count ?? 0) >= MAX_CALLS_PER_HOUR) return json({ ok: false, error: "rate_limited" }, 429);
    await db.from("idealo_call_log").insert({ tool });
    const data = await callTool(tool, args ?? {});
    const fetched_at = new Date().toISOString();
    await db.from("idealo_cache").upsert({ key, payload: data, fetched_at });
    return json({ ok: true, cached: false, fetched_at, data });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message ?? e) }, 502);
  }
});
