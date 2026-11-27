import json, os, time, uuid, collections
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from adapters import get_adapter
from advisor import Advisor, verdict

adapter = get_adapter(); advisor = Advisor(adapter)
app = FastAPI(title="idealo Shopping Advisor MVP")
EVENTS = []; LOG = os.path.join(os.path.dirname(__file__), "data/events.jsonl")

@app.get("/")
def index(): return FileResponse(os.path.join(os.path.dirname(__file__), "static/index.html"))

@app.get("/api/meta")
def meta(): return {"source": adapter.source_label, "live": adapter.is_live, "llm": "Groq gpt-oss-120b (extraction) + rule fallback" if os.environ.get("GROQ_API_KEY") and os.environ.get("ADVISOR_LLM","1")!="0" else "rules only"}

@app.post("/api/chat")
async def chat(req: Request):
    b = await req.json(); sid = b.get("session_id") or str(uuid.uuid4())
    r = advisor.respond(sid, b.get("message"), b.get("set")); r["session_id"] = sid
    _log(sid, "advisor_response", {"type": r["type"], "n_products": len(r.get("products", [])), "ms": r.get("ms")})
    for p in r.get("products", []): _log(sid, "product_impression", {"id": p["id"]})
    if r.get("question"): _log(sid, "chip_impression", {"n": len(r["question"]["options"])})
    return r

@app.get("/api/offers/{pid}")
def offers(pid: str):
    o = adapter.get_offers(pid); h = adapter.get_price_history(pid)
    st = [x for x in o["offers"] if x.get("in_stock")]
    return {**o, "url": o.get("url"), "history": h, "verdict": verdict(h, min(x["price"] for x in st) if st else None), "source": adapter.source_label}

def _log(sid, ev, props):
    e = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "session": sid, "event": ev, **props}; EVENTS.append(e)
    with open(LOG, "a") as f: f.write(json.dumps(e) + "\n")

@app.post("/api/event")
async def event(req: Request):
    b = await req.json(); _log(b.get("session_id"), b.get("event"), b.get("props") or {}); return {"ok": True}

@app.get("/api/kpis")
def kpis():
    c = collections.Counter(e["event"] for e in EVENTS); sess = {e["session"] for e in EVENTS if e["event"] == "advisor_start"}
    dec = {e["session"] for e in EVENTS if e["event"] in ("offer_click", "compare_open")}
    r = lambda a, b: round(a / b, 3) if b else None
    return {"counts": c, "sessions": len(sess),
            "kpis": {"Quick-chip CTR (chip clicks ÷ chip impressions)": r(c["chip_click"], c["chip_impression"]),
                     "CPC CTR (product clicks ÷ product impressions)": r(c["product_click"] + c["offer_click"], c["product_impression"]),
                     "Qualified Shopping Decision Rate (sessions with offer/compare ÷ advisor sessions)": r(len(dec & sess), len(sess))},
            "recent": EVENTS[-30:][::-1]}

@app.get("/api/eval")
def run_eval():
    import evals; return evals.run(adapter)

app.mount("/static", StaticFiles(directory=os.path.join(os.path.dirname(__file__), "static")), name="static")
