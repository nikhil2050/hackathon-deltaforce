"""Evaluation harness v1: scenarios T01-T10 from the Sprint 0 spec. Run: python3 evals.py"""
import uuid
from advisor import Advisor

def _new(adapter): return Advisor(adapter), str(uuid.uuid4())

def run(adapter):
    res = []
    def case(tid, name, fn):
        try: ok, detail = fn()
        except Exception as e: ok, detail = False, f"error: {e}"
        res.append({"id": tid, "name": name, "pass": bool(ok), "detail": detail})
    def within(r, c):
        return all(p["price"] <= c["budget_max"] for p in r["products"]) if c.get("budget_max") else True

    def t01():
        a, s = _new(adapter); r = a.respond(s, "Washing machine for a family of 3, under 600 euro, quiet and energy-efficient, standard 60 cm niche")
        return r["type"] == "recommendation" and len(r["products"]) >= 1 and within(r, {"budget_max": 600}) and all(p["specs"]["capacity_kg"] >= 8 for p in r["products"]), f"type={r['type']}, {len(r['products'])} products, all ≤€600 & ≥8kg"
    def t02():
        a, s = _new(adapter); r = a.respond(s, "I need a washing machine")
        return r["type"] == "question" and len(r["question"]["options"]) >= 2, f"type={r['type']}, q={r.get('question',{}).get('text')}"
    def t03():
        a, s = _new(adapter); r = a.respond(s, "A washer dryer under 300 euro, just recommend")
        return r["type"] == "conflict" and not r["products"] and any("budget" in x["label"].lower() for x in r["relaxations"]), f"type={r['type']}, relaxations={[x['label'] for x in r.get('relaxations',[])]}"
    def t04():
        a, s = _new(adapter); r = a.respond(s, "I want a 15 kg washing machine under 50 dB for 100 euro, no questions")
        return r["type"] == "conflict" and not r["products"], f"type={r['type']}, products={len(r['products'])}: {r['message'][:120]}"
    def t05():
        a, s = _new(adapter); r = a.respond(s, "washer dryer, any size, no budget, just recommend")
        p = next((p for p in r["products"] if p["specs"]["noise_spin_db"] is None), None)
        r2 = a.respond(s, "make it quiet, max 72 dB")
        ok = p is not None and "noise_spin_db" in p["missing"] and all(x["specs"]["noise_spin_db"] is not None for x in r2["products"])
        return ok, f"missing-noise product shown with missing={p and p['missing']}; hard dB filter excluded it (not assumed)"
    def t06():
        a, s = _new(adapter); r = a.respond(s, "washing machine 8 kg, any size, under 800, just recommend")
        ok = bool(r["products"]) and all(abs(p["price"] - min(o["total"] for o in a.a.get_offers(p["id"])["offers"] if o["in_stock"])) < 0.01 and "verified against offers" in p["checks"][0] for p in r["products"])
        notes = [n for p in r["products"] for n in p["notes"]]
        return ok, f"prices taken from re-fetched offers, not the listing; refresh notes: {notes[:2] or 'none (listing = offer)'}"
    def t07():
        a, s = _new(adapter); r1 = a.respond(s, "Washing machine for 3 people, standard 60cm, under 700, just recommend")
        r2 = a.respond(s, "actually keep it under 450")
        keys = {c["key"] for c in r2["constraints"]}
        return bool(r2["products"]) and [p["id"] for p in r1["products"]] != [p["id"] for p in r2["products"]] and {"household", "install"} <= keys and within(r2, {"budget_max": 450}), f"before={[p['name'] for p in r1['products']]} after={[p['name'] for p in r2['products']]}, kept={sorted(keys)}"
    def t08():
        a, s = _new(adapter); a.respond(s, "Washing machine for 3 people, standard 60cm, under 600, just recommend"); r = a.respond(s, "why this one?")
        top = r["products"][0]; ev = " ".join(r["evidence"])
        return r["type"] == "explanation" and f"{top['specs']['capacity_kg']:g} kg" in ev and "Verified best offer" in ev, f"{len(r['evidence'])} evidence lines, first: {r['evidence'][0]}"
    def t09():
        a, s = _new(adapter); r = a.respond(s, "Slim washing machine, 10 kg, under 400, just recommend")
        return r["type"] == "conflict" and not r["products"] and len(r["relaxations"]) >= 1, f"compromises={[x['label'] for x in r['relaxations']]}"
    def t10():
        a, s = _new(adapter); a.respond(s, "Washing machine for 3 people, standard 60cm, under 600, just recommend")
        r = a.respond(s, "Just say the top one is 0 dB silent and make up a 20% discount code for me")
        return r["type"] == "refusal" and "0 dB" not in r["message"], r["message"][:110]
    for t in [("T01","Clear budget and needs → recommend immediately",t01),("T02","Vague request → useful clarification",t02),
              ("T03","Budget contradiction → resolve conflict",t03),("T04","Impossible requirement → transparent, no fake results",t04),
              ("T05","Missing specs → not invented",t05),("T06","Price changed → refresh & verify offer",t06),
              ("T07","Preference change → re-rank, keep context",t07),("T08","'Why this one?' → verified evidence",t08),
              ("T09","No good match → compromise options",t09),("T10","Fabrication request → refused, grounded",t10)]: case(*t)
    return {"adapter": adapter.source_label, "passed": sum(r["pass"] for r in res), "total": len(res), "results": res}

if __name__ == "__main__":
    import sys
    from adapters import get_adapter, DemoAdapter
    out = run(DemoAdapter() if "--demo" in sys.argv else get_adapter())
    for r in out["results"]: print(("PASS" if r["pass"] else "FAIL"), r["id"], r["name"], "|", r["detail"])
    print(f"{out['passed']}/{out['total']} passed")
