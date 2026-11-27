import { z } from "zod";
import { askalo, mcpRpc, type LiveCall } from "@/lib/askalo-core";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
export const options = () => new Response(null, { status: 204, headers: cors });
const failure = (error: string, status: number) => json({ ok: false, agent: "Askalo", error }, status);
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export const inputSchema = z.object({
  query: z.string().max(300).optional(),
  budget_max: z.number().optional(),
  intent: z.enum(["shortlist", "buy_or_wait", "compare", "offers"]).optional(),
  productRef: z.string().optional(),
}).passthrough();

const rpcSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string(),
  params: z.object({ name: z.string().optional(), arguments: inputSchema.optional() }).passthrough().optional(),
}).passthrough();

export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (host) url.host = host;
  if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
  return url.origin;
}

export async function askaloPost(request: Request, call: LiveCall) {
  try {
    let body: unknown;
    try { body = await request.json(); } catch { return failure("invalid_json", 400); }
    const parsed = inputSchema.safeParse(body);
    if (!parsed.success) return failure("invalid_input: query must be a string of at most 300 characters; check input types", 400);
    // Omit absent optional fields for the core's exactOptionalPropertyTypes contract.
    const input = {
      ...(parsed.data.query !== undefined ? { query: parsed.data.query } : {}),
      ...(parsed.data.budget_max !== undefined ? { budget_max: parsed.data.budget_max } : {}),
      ...(parsed.data.intent !== undefined ? { intent: parsed.data.intent } : {}),
      ...(parsed.data.productRef !== undefined ? { productRef: parsed.data.productRef } : {}),
    };
    const result = await askalo(input, call);
    return json(result.body, result.status);
  } catch (error) { return failure(errorText(error), 502); }
}

export async function mcpPost(request: Request, call: LiveCall) {
  try {
    let body: unknown;
    try { body = await request.json(); } catch { return failure("invalid_json", 400); }
    const batch = Array.isArray(body);
    const messages: unknown[] = Array.isArray(body) ? body : [body];
    if (!messages.length) return failure("invalid_request", 400);
    const parsed = messages.map((msg) => rpcSchema.safeParse(msg));
    if (parsed.some((msg) => !msg.success)) return failure("invalid_request", 400);
    const results = [];
    // Sequential handling prevents bursts against the shared live-data budget.
    for (const msg of parsed) {
      if (!msg.success) continue;
      const result = await mcpRpc(msg.data, call);
      if (result !== null) results.push(result);
    }
    if (!results.length) return new Response(null, { status: 202, headers: cors });
    return json(batch ? results : results[0]);
  } catch (error) { return failure(errorText(error), 502); }
}

