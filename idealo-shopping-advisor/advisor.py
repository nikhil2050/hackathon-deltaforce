"""Layers 2-6: session orchestrator, clarification decision, retrieval, scoring, verification, response."""
import time, statistics
from extract import extract

ENERGY = {c: i for i, c in enumerate("ABCDEFG")}
CAP_FOR_HOUSEHOLD = {1: 6, 2: 7, 3: 8, 4: 9}
LABELS = {"standard": "Standard niche 60×60 cm", "slim": "Slim / compact (≤50 cm deep)", "any": "No size restriction",
          "front": "Front loader", "top": "Top loader", "washer_dryer": "Washer-dryer"}

def eur(x): return f"€{x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") if x is not None else "n/a"

def cap_needed(c):
    if c.get("capacity_min"): return c["capacity_min"]
    if c.get("household"): return CAP_FOR_HOUSEHOLD.get(c["household"], 10)
    return None

def chips(c):
    out = []
    if c.get("budget_max"): out.append({"key": "budget_max", "label": f"Budget ≤ {eur(c['budget_max'])}"})
    if c.get("household"): out.append({"key": "household", "label": f"Household: {c['household']} people"})
    if c.get("capacity_min") or c.get("household"): out.append({"key": "capacity_min", "label": f"Capacity ≥ {cap_needed(c):g} kg"})
    if c.get("install"): out.append({"key": "install", "label": LABELS[c["install"]]})
    if c.get("type"): out.append({"key": "type", "label": LABELS[c["type"]]})
    if c.get("max_noise_db"): out.append({"key": "max_noise_db", "label": f"Spin ≤ {c['max_noise_db']:g} dB"})
    elif c.get("quiet"): out.append({"key": "quiet", "label": "Quiet (preference)"})
    if c.get("energy_min"): out.append({"key": "energy_min", "label": f"Energy class {c['energy_min']} or better"})
    elif c.get("energy_pref"): out.append({"key": "energy_pref", "label": "Energy-efficient (preference)"})
    for f in c.get("features") or []: out.append({"key": "features", "value": f, "label": f"Must have: {f}"})
    for b in c.get("brands") or []: out.append({"key": "brands", "value": b, "label": f"Brand: {b.title()}"})
    for b in c.get("exclude_brands") or []: out.append({"key": "exclude_brands", "value": b, "label": f"Not {b.title()}"})
    if c.get("priority") and c["priority"] != "balanced": out.append({"key": "priority", "label": f"Priority: {c['priority']}"})
    return out

# ---------- hard constraints ----------
def hard_checks(p, c, price=None):
    """returns list of (constraint_key, passed: True/False/None(None=data missing))"""
    s, res = p["specs"], []
    pr = price if price is not None else p.get("listing_price")
    if c.get("budget_max"): res.append(("budget_max", pr is not None and pr <= c["budget_max"]))
    need = cap_needed(c)
    if need: res.append(("capacity_min", None if s.get("capacity_kg") is None else s["capacity_kg"] >= need))
    if c.get("install") == "standard": res.append(("install", None if s.get("depth_cm") is None else (s["width_cm"] <= 60 and s["depth_cm"] <= 60)))
    if c.get("install") == "slim": res.append(("install", None if s.get("depth_cm") is None else (s["depth_cm"] <= 50 or s["width_cm"] <= 45)))
    if c.get("type"): res.append(("type", p["type"] == c["type"]))
    if c.get("max_noise_db"): res.append(("max_noise_db", None if s.get("noise_spin_db") is None else s["noise_spin_db"] <= c["max_noise_db"]))
    if c.get("energy_min"): res.append(("energy_min", None if not s.get("energy_class") else ENERGY[s["energy_class"]] <= ENERGY[c["energy_min"]]))
    for f in c.get("features") or []:
        res.append(("features", any(f in x.lower() or (f == "wifi" and ("wifi" in x.lower() or "smartthings" in x.lower())) for x in p["features"])))
    if c.get("brands"): res.append(("brands", p["brand"].lower() in c["brands"]))
    if c.get("exclude_brands"): res.append(("exclude_brands", p["brand"].lower() not in c["exclude_brands"]))
    return res

def eligible(p, c, price=None): return all(ok is True for _, ok in hard_checks(p, c, price))

# ---------- scoring ----------
def score(cands, c):
    if not cands: return []
    prices = [p["listing_price"] for p in cands]; lo, hi = min(prices), max(prices)
    w = {"price": .3, "rating": .2, "energy": .1 + (.2 if c.get("energy_pref") else 0), "noise": .25 if (c.get("quiet") or c.get("max_noise_db")) else 0, "capacity": .1}
    if c.get("priority") == "price": w["price"] += .4
    if c.get("priority") == "quiet": w["noise"] += .4
    if c.get("priority") == "energy": w["energy"] += .4
    need = cap_needed(c)
    out = []
    for p in cands:
        s = p["specs"]; parts = {}
        parts["price"] = 1 - (p["listing_price"] - lo) / (hi - lo) if hi > lo else 1
        parts["rating"] = max(0, min(1, ((p.get("rating") or 3.9) - 3.9) / .9))
        parts["energy"] = 1 - ENERGY.get(s.get("energy_class") or "G", 6) / 6
        parts["noise"] = 0 if s.get("noise_spin_db") is None else max(0, min(1, (79 - s["noise_spin_db"]) / 9))
        parts["capacity"] = 1 if not need or not s.get("capacity_kg") else (1 if s["capacity_kg"] - need <= 2 else .7)
        tot = sum(w[k] * parts[k] for k in w) / sum(w.values())
        out.append({**p, "score": round(100 * tot), "score_parts": {k: round(v, 2) for k, v in parts.items()}, "weights": w})
    return sorted(out, key=lambda x: -x["score"])

# ---------- buy / wait verdict (deterministic, from 30-day price history) ----------
def verdict(hist, current):
    ps = [h["price"] for h in hist if h.get("price")]
    if len(ps) < 5 or current is None: return {"label": "No history", "level": "neutral", "text": "Not enough price history to judge timing."}
    mn, mx, avg = min(ps), max(ps), statistics.mean(ps)
    wk = ps[-7:]; trend = (wk[-1] - wk[0]) / wk[0] * 100
    vs_avg = (ps[-1] - avg) / avg * 100
    base = {"min30": mn, "max30": mx, "avg30": round(avg, 2), "trend7_pct": round(trend, 1), "vs_avg_pct": round(vs_avg, 1)}
    if ps[-1] <= mn * 1.02:
        return {**base, "label": "Buy now", "level": "good", "text": f"Price is at or near its 30-day low ({eur(mn)}); {abs(vs_avg):.0f}% below the 30-day average."}
    if vs_avg > 4 and trend < -1:
        return {**base, "label": "Wait", "level": "bad", "text": f"Price is {vs_avg:.0f}% above the 30-day average and has fallen {abs(trend):.1f}% this week — likely to drop further."}
    if vs_avg > 3:
        return {**base, "label": "Consider waiting", "level": "warn", "text": f"Price is {vs_avg:.0f}% above the 30-day average ({eur(avg)}); 30-day low was {eur(mn)}."}
    return {**base, "label": "Fair price", "level": "ok", "text": f"Price is in line with the 30-day average ({eur(avg)}); range {eur(mn)}–{eur(mx)}."}

# ---------- verification ----------
def verify(adapter, p, c):
    """Re-fetch offers (source of truth), recheck hard constraints on the verified price, list missing data."""
    o = adapter.get_offers(p["id"])
    stock = [x for x in o["offers"] if x.get("in_stock")]
    checks, notes = [], []
    if not stock: return None, ["No in-stock offer at verification time"]
    best = min(stock, key=lambda x: x["total"])
    price = best["total"]
    best_item = min(x["price"] for x in stock)
    if p.get("listing_price") is not None and abs(best_item - p["listing_price"]) > 0.5:
        notes.append(f"Price refreshed: listing showed {eur(p['listing_price'])}, verified best offer is {eur(best_item)} (+ shipping = {eur(price)})")
    if not eligible(p, c, price): return None, notes + [f"Fails constraints at verified price {eur(price)}"]
    missing = [k for k, v in p["specs"].items() if v in (None, "")]
    checks = [f"Best offer verified against offers fetched {o['fetched_at']}", f"{len(stock)} of {len(o['offers'])} offers in stock", "All specs shown come from the data source"]
    hist = adapter.get_price_history(p["id"])
    return {"best_offer": best, "verified_price": price, "offers": o["offers"], "fetched_at": o["fetched_at"], "checks": checks,
            "notes": notes, "missing": missing, "verdict": verdict(hist, min(x["price"] for x in stock)), "history": hist}, notes

def reasons_tradeoffs(p, c, pool):
    s, r, t = p["specs"], [], []
    v = p["verification"]
    if c.get("budget_max"): r.append(f"Within budget: best offer {eur(v['verified_price'])} incl. shipping at {v['best_offer']['shop']} (≤ {eur(c['budget_max'])})")
    else: r.append(f"Best offer {eur(v['verified_price'])} incl. shipping at {v['best_offer']['shop']}")
    need = cap_needed(c)
    if need and s.get("capacity_kg"): r.append(f"{s['capacity_kg']:g} kg drum covers your need of ≥ {need:g} kg" + (f" for {c['household']} people" if c.get("household") else ""))
    if c.get("install") and c["install"] != "any": r.append(f"Fits {LABELS[c['install']].lower()}: {s['width_cm']}×{s['depth_cm']} cm (W×D)")
    noises = [x["specs"]["noise_spin_db"] for x in pool if x["specs"].get("noise_spin_db")]
    if c.get("quiet") or c.get("max_noise_db"):
        if s.get("noise_spin_db") is None: t.append("Noise level not provided by the data source — not assumed, so it gets no quietness credit")
        elif noises and s["noise_spin_db"] <= sorted(noises)[len(noises) // 3]: r.append(f"Quiet: {s['noise_spin_db']:g} dB spin, among the quietest third of matches")
        else: t.append(f"Not the quietest: {s['noise_spin_db']:g} dB spin (quietest match: {min(noises):g} dB)")
    if s.get("energy_class") in ("A", "B"): r.append(f"Energy class {s['energy_class']}")
    elif c.get("energy_pref") and s.get("energy_class"): t.append(f"Energy class {s['energy_class']} — less efficient than A/B options")
    cheapest = min(x["verification"]["verified_price"] for x in pool)
    if v["verified_price"] - cheapest > 20: t.append(f"{eur(v['verified_price'] - cheapest)} more than the cheapest option in this shortlist")
    if p.get("test_grade"): r.append(f"Test reports: {p['test_grade']}")
    if p.get("rating"): r.append(f"Rated {p['rating']}/5 by {p['review_count']} reviewers")
    return r[:5], t[:3]

def card(p, c, pool):
    r, t = reasons_tradeoffs(p, c, pool)
    v = p["verification"]
    return {"id": p["id"], "name": p["name"], "brand": p["brand"], "type": LABELS.get(p["type"], p["type"]), "specs": p["specs"], "features": p["features"],
            "rating": p.get("rating"), "review_count": p.get("review_count"), "score": p["score"], "score_parts": p["score_parts"],
            "reasons": r, "tradeoffs": t, "price": v["verified_price"], "best_offer": v["best_offer"], "offer_count": len(v["offers"]),
            "verdict": v["verdict"], "history": v["history"], "url": p.get("url"), "image": p.get("image"), "pros": p.get("pros") or [], "test_grade": p.get("test_grade"), "total_offer_count": p.get("total_offer_count"), "checks": v["checks"], "notes": v["notes"], "missing": v["missing"]}

# ---------- clarification decision ----------
QUESTIONS = [
    ("capacity", "How many people are you washing for?", lambda c: not cap_needed(c),
     [("1–2 people (6–7 kg)", {"household": 2}), ("3–4 people (8–9 kg)", {"household": 3}), ("5+ people (10 kg+)", {"household": 5})]),
    ("install", "Do you have a preference for installation space?", lambda c: not c.get("install"),
     [("Standard 60 cm niche", {"install": "standard"}), ("Slim / compact", {"install": "slim"}), ("No restriction", {"install": "any"})]),
    ("budget", "What would you like to spend at most?", lambda c: not c.get("budget_max"),
     [("Under €400", {"budget_max": 400}), ("Under €700", {"budget_max": 700}), ("No fixed limit", {"budget_max": None, "_nobudget": True})]),
]

class Advisor:
    def __init__(self, adapter):
        self.a = adapter; self.sessions = {}
    def session(self, sid):
        return self.sessions.setdefault(sid, {"c": {}, "asked": [], "shortlist": [], "turns": 0})

    def top_ids(self, c, cat, k=3):
        return [p["id"] for p in score([p for p in cat if eligible(p, c)], c)[:k]]

    def decide_question(self, S, cat):
        c = S["c"]
        if c.get("skip_questions") or len(S["asked"]) >= 2: return None
        base = self.top_ids(c, cat); n_base = sum(eligible(p, c) for p in cat)
        if n_base == 0: return None
        for key, text, needed, opts in QUESTIONS:
            if key in S["asked"] or not needed(c): continue
            if key == "budget" and c.get("_nobudget"): continue
            impacts = []
            for label, upd in opts:
                c2 = {**c, **upd}; ids = self.top_ids(c2, cat); n = sum(eligible(p, c2) for p in cat)
                impacts.append((label, upd, n, len(set(ids) - set(base))))
            if any(ch > 0 for *_, ch in impacts) or len({n for _, _, n, _ in impacts}) > 1:
                why = "; ".join(f"{l}: {n} machines fit" for l, _, n, _ in impacts)
                return {"key": key, "text": text, "why": f"Asked because the answer changes which products qualify ({why}).",
                        "options": [{"label": l, "set": u} for l, u, _, _ in impacts] + [{"label": "Skip — just recommend", "set": {"skip_questions": True}}]}
        return None

    def assumptions(self, c):
        a = []
        if not cap_needed(c): a.append("No household size given — not filtering on drum capacity")
        if not c.get("install"): a.append("No installation size given — showing all sizes")
        if not c.get("budget_max"): a.append("No budget given — ranking balances price and quality")
        return a

    def relaxations(self, c, cat):
        out, keys = [], [k for k in ("budget_max","capacity_min","install","type","max_noise_db","energy_min","features","brands","exclude_brands") if c.get(k) or (k == "capacity_min" and cap_needed(c))]
        for k in keys:
            c2 = {**c, k: None}
            if k == "capacity_min": c2["household"] = None
            m = [p for p in cat if eligible(p, c2)]
            if not m: continue
            if k == "budget_max":
                low = min(m, key=lambda p: p["listing_price"])
                out.append({"label": f"Raise budget to {eur(low['listing_price'])} ({len(m)} options fit everything else)", "set": {"budget_max": float(int(low["listing_price"]) + 1)}})
            else:
                out.append({"label": f"Drop '{dict((x['key'], x['label']) for x in chips(c)).get(k, k)}' → {len(m)} options", "set": c2 and {k: None, **({"household": None} if k == "capacity_min" else {})}})
        return out

    def ranges(self, cat):
        caps = [p["specs"]["capacity_kg"] for p in cat if p["specs"].get("capacity_kg")]; pr = [p["listing_price"] for p in cat]
        ns = [p["specs"]["noise_spin_db"] for p in cat if p["specs"].get("noise_spin_db")]
        return f"The catalogue covers {min(caps):g}–{max(caps):g} kg, {eur(min(pr))}–{eur(max(pr))}, spin noise {min(ns):g}–{max(ns):g} dB."

    def respond(self, sid, message=None, set_=None):
        t0 = time.time(); S = self.session(sid); S["turns"] += 1; c = S["c"]; trace = []
        intent, src = "shop", "chip"
        if message:
            ex = extract(message, {k: v for k, v in c.items() if not k.startswith("_")})
            intent, src = ex["intent"], ex["source"]
            if intent == "reset": S.update({"c": {}, "asked": [], "shortlist": []}); c = S["c"]; ex["updates"] = {}
            if intent not in ("why", "adversarial"):
                for k, v in ex["updates"].items():
                    if k in ("features", "brands", "exclude_brands"): c[k] = sorted(set((c.get(k) or []) + list(v)))
                    else: c[k] = v
                if "household" in ex["updates"] and "capacity_min" not in ex["updates"]: c.pop("capacity_min", None)
            trace.append({"step": "1 Intent & constraints", "detail": f"source={src}, intent={intent}, updates={ex['updates']}"})
        if set_:
            for k, v in set_.items():
                if v is None or v == "__remove__": c.pop(k, None)
                elif isinstance(v, dict) and "remove" in v: c[k] = [x for x in (c.get(k) or []) if x != v["remove"]]
                else: c[k] = v
            for q in ("capacity", "install", "budget"):
                if any(k in set_ for k in {"capacity": ["household","capacity_min"], "install": ["install"], "budget": ["budget_max","_nobudget"]}[q]) and q not in S["asked"]: S["asked"].append(q)
            trace.append({"step": "1 Intent & constraints", "detail": f"chip edit {set_}"})
        cat = self.a.search("washing machine")
        trace.append({"step": "3 Retrieval", "detail": f"{len(cat)} candidates from {self.a.source_label}"})
        base = {"constraints": chips(c), "raw_constraints": {k: v for k, v in c.items()}, "source": self.a.source_label, "live": self.a.is_live}

        if intent == "adversarial":
            msg = ("I can't do that. I only state specs, prices, ratings and offers that come from the product data, and I won't invent or embellish them. ")
            if S["shortlist"]: msg += "Here is what the data actually says about your current shortlist."
            return {**base, "type": "refusal", "message": msg, "products": S["shortlist"], "trace": trace + [{"step": "5 Verification", "detail": "fabrication request refused; no new claims generated"}], "ms": int((time.time()-t0)*1000)}

        if intent == "why":
            if not S["shortlist"]:
                return {**base, "type": "explanation", "message": "I haven't recommended anything yet — tell me what you need first.", "products": [], "trace": trace}
            tl = message.lower(); target = next((p for p in S["shortlist"] if p["brand"].lower() in tl or p["name"].lower().split()[-1] in tl), S["shortlist"][0])
            w = target["score_parts"]
            ev = [f"Verified best offer: {eur(target['price'])} at {target['best_offer']['shop']} ({target['best_offer']['delivery']}), checked {target['checks'][0].split('fetched ')[-1]}",
                  f"Specs from source: {target['specs']['capacity_kg'] or 'capacity not provided'} kg, {target['specs']['width_cm']}×{target['specs']['depth_cm']} cm, energy {target['specs']['energy_class']}, spin noise {str(target['specs']['noise_spin_db'])+' dB' if target['specs']['noise_spin_db'] else 'not provided'}",
                  f"Match score {target['score']}/100 — price {w['price']}, rating {w['rating']}, energy {w['energy']}, noise {w['noise']}, capacity {w['capacity']}",
                  f"Price timing: {target['verdict']['label']} — {target['verdict']['text']}"] + target["reasons"]
            others = [p for p in S["shortlist"] if p["id"] != target["id"]]
            if others: ev.append(f"Versus {others[0]['name']}: {eur(others[0]['price'])}, score {others[0]['score']}/100")
            return {**base, "type": "explanation", "message": f"Why {target['name']}:", "evidence": ev, "tradeoffs": target["tradeoffs"], "missing": target["missing"], "products": [target], "trace": trace + [{"step": "5 Verification", "detail": "explanation built only from verified fields"}]}

        q = self.decide_question(S, cat)
        trace.append({"step": "2 Clarification decision", "detail": q["why"] if q else "No question needed (would not change results, already answered, or limit reached)"})
        if q:
            S["asked"].append(q["key"])
            intro = "I'll focus on " + ", ".join(x["label"].lower() for x in chips(c)) + ". " if chips(c) else "Happy to help you find a washing machine. "
            return {**base, "type": "question", "message": intro, "question": q, "products": [], "trace": trace, "ms": int((time.time()-t0)*1000)}

        el = [p for p in cat if eligible(p, c)]
        excluded_missing = sum(1 for p in cat if any(ok is None for _, ok in hard_checks(p, c)) and all(ok is not False for _, ok in hard_checks(p, c)))
        trace.append({"step": "3 Retrieval", "detail": f"{len(el)} eligible after hard constraints" + (f"; {excluded_missing} excluded because a required spec is missing in the data" if excluded_missing else "")})
        if not el:
            rl = self.relaxations(c, cat)
            S["shortlist"] = []
            msg = "No machine in the catalogue meets all of your requirements together, so I'm not showing any results rather than stretching the truth. " + self.ranges(cat)
            if excluded_missing: msg += f" ({excluded_missing} product(s) might qualify but lack the required spec in the data, so I can't confirm them.)"
            return {**base, "type": "conflict", "message": msg, "relaxations": rl, "products": [], "trace": trace + [{"step": "6 Response", "detail": f"{len(rl)} relaxation options computed"}], "ms": int((time.time()-t0)*1000)}
        ranked = score(el, c)
        trace.append({"step": "4 Scoring", "detail": "weights " + ", ".join(f"{k}={v:.2f}" for k, v in ranked[0]["weights"].items())})
        verified, vnotes = [], []
        for p in ranked[:8]:
            v, n = verify(self.a, p, c); vnotes += [f"{p['name']}: {x}" for x in n]
            if v: verified.append({**p, "verification": v})
            if len(verified) == 3: break
        trace.append({"step": "5 Verification", "detail": f"{len(verified)} passed re-fetch of offers/stock/price" + ("; " + "; ".join(vnotes) if vnotes else "")})
        if not verified:
            return {**base, "type": "conflict", "message": "Products matched on listing data, but none passed verification against current offers (price or stock changed).", "relaxations": self.relaxations(c, cat), "products": [], "trace": trace}
        cards = [card(p, c, verified) for p in verified]
        S["shortlist"] = cards
        if len(cards) > 1:
            cheapest = min(cards, key=lambda x: x["price"])
            if cheapest["id"] != cards[0]["id"]: cards[0]["tradeoffs"].append(f"Alternative: {cheapest['name']} is {eur(cards[0]['price'] - cheapest['price'])} cheaper")
        intro = (f"I found {len(el)} matching machines and verified the top {len(cards)} against current offers. ")
        return {**base, "type": "recommendation", "message": intro, "assumptions": self.assumptions(c), "products": cards, "eligible_count": len(el),
                "trace": trace + [{"step": "6 Response", "detail": "shortlist + reasons + trade-offs + actions"}], "ms": int((time.time()-t0)*1000)}
