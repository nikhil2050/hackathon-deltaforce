// Askalo core: deterministic, category-agnostic advisor on live idealo MCP data.
// `call(tool, args)` must return { ok, cached, fetched_at, data } (same shape as /api/public/idealo-live).
export type LiveCall = (tool: string, args: Record<string, unknown>) => Promise<{ ok: boolean; fetched_at?: string; data?: any; error?: string }>;
export type AskaloInput = { query?: string; budget_max?: number; intent?: "shortlist" | "buy_or_wait" | "compare" | "offers"; productRef?: string };

const DISCLAIMER = "Hackathon prototype, not an official idealo service. All product facts come from idealo MCP live data; nothing is invented. Scores are deterministic (budget fit, rating x reviews, test grade, offer count, availability).";
const pc = (s: unknown): number | null => { if (s == null) return null; const m = String(s).replace(/\./g, "").replace(",", ".").match(/[\d.]+/); return m ? +m[0] : null; };
const DE: [RegExp, string][] = [[/robot(ic)? vacuums?( cleaners?)?/i, "Saugroboter"], [/noise[- ]cancell?ing headphones?/i, "Noise Cancelling Kopfhörer"], [/headphones?/i, "Kopfhörer"], [/earbuds?/i, "In-Ear Kopfhörer"], [/coffee machines?|espresso machines?/i, "Kaffeevollautomat"], [/vacuums?( cleaners?)?/i, "Staubsauger"], [/\btvs?\b|televisions?/i, "Fernseher"], [/fridges?|refrigerators?/i, "Kühlschrank"], [/dishwashers?/i, "Geschirrspüler"], [/washing machines?|washers?/i, "Waschmaschine"], [/laptops?|notebooks?/i, "Notebook"], [/\bsmartphones?\b|\bphones?\b/i, "Smartphone"], [/tablets?/i, "Tablet"], [/air fryers?/i, "Heißluftfritteuse"]];

export function parseQuery(text: string, budget?: number, intent?: string) {
  let t = (text || "").trim(); let max: number | null = typeof budget === "number" && budget > 0 ? budget : null; let it = intent || "shortlist";
  const m = t.match(/(?:under|unter|bis|max\.?|below|less than|<)\s*€?\s*(\d{2,5})\s*(?:€|euro|eur)?/i) || t.match(/(\d{2,5})\s*(?:€|euro|eur)\b/i);
  if (m) { if (max == null) max = Number(m[1]); t = t.replace(m[0], " "); }
  if (!intent) { if (/good time to buy|buy now|or wait|jetzt kaufen|warten/i.test(text)) it = "buy_or_wait"; else if (/^\s*(compare|vergleich)/i.test(text)) it = "compare"; }
  t = t.replace(/\b(is now a good time to buy( an?)?|should i buy( an?)?|buy now or wait|compare|vergleiche?|best|beste[rns]?|the|a|an|good|cheap|recommend|for me|please|bitte|what|which|i need|i want|looking for)\b/gi, " ").replace(/[?!.,]/g, " ").replace(/\s+/g, " ").trim();
  for (const [re, de] of DE) if (re.test(t)) { t = t.replace(re, de); break; }
  return { q: t || text, max, intent: it };
}

export function verdict(hist?: { dateTime: number; price: number }[]) {
  if (!hist || hist.length < 5) return { label: "not_enough_history", current: null, low30d: null, avg30d: null, pct_above_low: null, days: hist ? hist.length : 0 };
  const ps = hist.map((h) => h.price / 100); const cur = (ps[ps.length - 1] as number), lo = Math.min(...ps), avg = ps.reduce((a, b) => a + b, 0) / ps.length;
  const days = Math.round(((hist[hist.length - 1] as { dateTime: number; price: number }).dateTime - (hist[0] as { dateTime: number; price: number }).dateTime) / 864e5); const above = ((cur - lo) / lo) * 100;
  return { label: above <= 3 ? "buy_now" : above >= 8 ? "wait" : "fair", current: cur, low30d: lo, avg30d: Math.round(avg * 100) / 100, pct_above_low: Math.round(above * 10) / 10, days };
}

function score(r: any, d: any, max: number | null) {
  const price = pc(r.price), rv = r.userReviewsSummary || {}, avg = rv.averageRating, n = rv.totalReviewCount || 0, grade = pc((r.testReportsSummary || {}).grade), offers = r.totalOfferCount || 0;
  let s = 0; const reasons: string[] = [], cons: string[] = [];
  if (max) { if (price != null && price <= max) { s += 25; reasons.push(`${price.toFixed(2)} EUR is within the ${max} EUR budget`); } else cons.push("above budget"); } else s += 15;
  if (avg != null) { const w = Math.min(1, Math.log10(1 + n) / 2); s += (avg / 5) * 25 * w; reasons.push(`user rating ${avg}/5 from ${n} reviews`); if (n < 5) cons.push(`only ${n} user reviews`); } else cons.push("no user reviews yet");
  if (grade != null) { s += Math.max(0, (5 - grade) / 4) * 20; reasons.push(`test grade ${grade} (German scale, 1 = best)`); }
  s += Math.min(15, Math.log2(1 + offers) * 2.5); if (offers >= 10) reasons.push(`${offers} offers compared on idealo`);
  const live = ((d && d.offers) || []).length; if (live) s += 15; else cons.push("no live offers returned");
  const pr = (d && d.prosCons) || {};
  return { score: Math.round(s), reasons, pros: (pr.pros || []).slice(0, 4), cons: cons.concat((pr.cons || []).slice(0, 3)), key_specs: ((d && d.productOverview) || []).slice(0, 8) };
}

const offersOf = (d: any) => ((d && d.offers) || []).slice(0, 5).map((o: any) => ({ shop: o.shop?.name ?? null, shop_rating: o.shop?.rating?.avg ?? null, price_eur: pc(o.price), shipping: o.minShippingCost ?? null, delivery: o.delivery?.deliveryText ?? null, free_return_days: o.freeReturnDays ?? null, url: o.relocatorUrl ?? null }));

export async function askalo(input: AskaloInput, call: LiveCall) {
  const P = parseQuery(input.query || "", input.budget_max, input.intent);
  if (!input.query && !input.productRef) return { status: 400, body: { ok: false, agent: "Askalo", error: "query or productRef required" } };
  if (input.productRef && (P.intent === "offers" || P.intent === "buy_or_wait") && !input.query) {
    const dj = await call("get_product_details", { productRef: input.productRef, country: "DE" }); if (!dj.ok) return { status: 502, body: { ok: false, agent: "Askalo", error: dj.error } };
    const d = dj.data; const v = verdict(d?.priceTrend?.history);
    return { status: 200, body: { ok: true, agent: "Askalo", intent: P.intent, product: { productRef: input.productRef, name: d?.name, idealo_url: d?.url, verdict: v }, offers: offersOf(d), sources: "idealo MCP live", fetched_at: dj.fetched_at, disclaimer: DISCLAIMER } };
  }
  const filters: Record<string, unknown> = { availableOnly: true }; if (P.max) filters["maxPrice"] = P.max;
  const sj = await call("search_products", { query: P.q, country: "DE", filters });
  if (!sj.ok) return { status: 502, body: { ok: false, agent: "Askalo", error: sj.error || "idealo live search failed" } };
  const res = ((sj.data?.results) || []).filter((r: any) => r.itemType !== "SINGLE_OFFER");
  const category = sj.data?.availableCategories?.[0]?.categoryName ?? null;
  const base = { ok: true, agent: "Askalo", query: P.q, intent: P.intent, budget_max: P.max, category, result_count: res.length, sources: "idealo MCP live", fetched_at: sj.fetched_at, disclaimer: DISCLAIMER };
  if (!res.length) return { status: 200, body: { ...base, picks: [], note: "idealo returned no products; try a broader query or higher budget" } };
  const top = res.slice(0, P.intent === "buy_or_wait" || P.intent === "offers" ? 1 : 5);
  const ds: any[] = []; for (const r of top) { try { const dj = await call("get_product_details", { productRef: r.productRef, country: "DE" }); ds.push(dj.ok ? dj.data : null); } catch { ds.push(null); } }
  const scored = top.map((r: any, i: number) => ({ r, d: ds[i], ...score(r, ds[i], P.max) })).sort((a: any, b: any) => b.score - a.score);
  const picks = scored.slice(0, 3).map((x: any, i: number) => ({ rank: i + 1, productRef: x.r.productRef, name: x.r.name, price_eur: pc(x.r.price), score: x.score, user_rating: x.r.userReviewsSummary?.averageRating ?? null, review_count: x.r.userReviewsSummary?.totalReviewCount ?? 0, test_grade: x.r.testReportsSummary?.grade ?? null, offer_count: x.r.totalOfferCount ?? null, reasons: x.reasons, pros: x.pros, cons: x.cons, key_specs: x.key_specs, verdict: verdict(x.d?.priceTrend?.history), idealo_url: x.r.url, image_url: x.r.imageUrl ?? null }));
  const out: any = { ...base, picks };
  if (P.intent === "compare") out.comparison = { columns: ["name", "price_eur", "score", "user_rating", "review_count", "test_grade", "offer_count", "verdict"], rows: picks.map((p: any) => [p.name, p.price_eur, p.score, p.user_rating, p.review_count, p.test_grade, p.offer_count, p.verdict.label]) };
  if (P.intent === "offers" || P.intent === "buy_or_wait") out.offers = offersOf(scored[0].d);
  return { status: 200, body: out };
}

export const USAGE = { agent: "Askalo", description: "AI shopping advisor on live idealo (DE) data. POST JSON to this URL.", input: { query: "string (any product, DE or EN)", budget_max: "number EUR (optional)", intent: "shortlist | buy_or_wait | compare | offers (optional, inferred)", productRef: "idealo productRef (optional, for offers/buy_or_wait on one product)" }, example: { query: "noise cancelling headphones", budget_max: 300 }, agent_card: "/.well-known/agent.json", mcp: "/api/public/askalo/mcp", disclaimer: DISCLAIMER };

export function agentCard(origin: string) {
  return {
    name: "Askalo", description: "AI shopping advisor on live idealo price-comparison data (Germany): shortlists with reasons, buy-now-or-wait verdicts from 30-day price history, comparisons and shop offers. Deterministic scoring; never invents specs.",
    url: `${origin}/api/public/askalo`, version: "0.7.0", protocolVersion: "0.2", provider: { organization: "Team DeltaForce (AI Agents Berlin Agentic Commerce hackathon)", note: "Hackathon prototype, not official idealo" },
    documentationUrl: `${origin}/api/public/askalo`, capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    authentication: { schemes: ["none"] }, defaultInputModes: ["application/json", "text/plain"], defaultOutputModes: ["application/json"],
    rateLimits: { note: "Shared upstream budget: ~150 idealo calls/hour, responses cached 120 s. One shortlist request uses up to 6 upstream calls. HTTP 429 when exhausted." },
    endpoints: { rest: `${origin}/api/public/askalo`, mcp: `${origin}/api/public/askalo/mcp`, agent_card: `${origin}/.well-known/agent.json` },
    skills: [
      { id: "shortlist", name: "Shortlist", description: "Top 3 products for a need, with reasons, pros/cons, key specs and verdict.", examples: [{ input: { query: "noise cancelling headphones", budget_max: 300 }, output: "{ok, picks:[{rank, name, price_eur, score, reasons, verdict}], ...}" }] },
      { id: "buy_or_wait", name: "Buy now or wait", description: "Verdict from idealo 30-day price history: buy_now / fair / wait with current, low30d, pct_above_low.", examples: [{ input: { query: "iPhone 16", intent: "buy_or_wait" }, output: "{picks:[{name, verdict:{label:'wait', current:738, low30d:648, pct_above_low:13.9}}], offers:[...]}" }] },
      { id: "compare", name: "Compare", description: "Side-by-side table of the top 3 matches.", examples: [{ input: { query: "robot vacuums", intent: "compare" }, output: "{picks:[...], comparison:{columns, rows}}" }] },
      { id: "offers", name: "Offers", description: "Top 5 live shop offers (shop, price, delivery, url) for the best match or a productRef.", examples: [{ input: { query: "Kaffeevollautomat", budget_max: 400, intent: "offers" }, output: "{offers:[{shop, price_eur, delivery, url}]}" }] },
    ],
  };
}

const TOOL = { name: "askalo_advise", description: "Ask Askalo (live idealo data) for a product shortlist, buy-or-wait verdict, comparison or offers.", inputSchema: { type: "object", properties: { query: { type: "string" }, budget_max: { type: "number" }, intent: { type: "string", enum: ["shortlist", "buy_or_wait", "compare", "offers"] }, productRef: { type: "string" } } } };
export async function mcpRpc(msg: any, call: LiveCall) {
  const id = msg?.id ?? null; const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result }); const err = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  switch (msg?.method) {
    case "initialize": return ok({ protocolVersion: "2025-03-26", serverInfo: { name: "askalo", version: "0.7.0" }, capabilities: { tools: {} } });
    case "notifications/initialized": return null;
    case "tools/list": return ok({ tools: [TOOL] });
    case "tools/call": { if (msg.params?.name !== "askalo_advise") return err(-32602, "unknown tool"); const r = await askalo(msg.params?.arguments || {}, call); return ok({ content: [{ type: "text", text: JSON.stringify(r.body) }], structuredContent: r.body, isError: r.status !== 200 }); }
    default: return err(-32601, "method not found");
  }
}


