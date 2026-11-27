"""Layer 1: intent & constraint extraction. LLM (Groq/Gemini, JSON) with deterministic rule-based fallback."""
import re, os, json, httpx

BRANDS = ["bosch","siemens","miele","samsung","lg","aeg","beko","gorenje","candy","haier","hisense","bauknecht"]
KEYS = ["budget_max","household","capacity_min","install","quiet","max_noise_db","energy_min","energy_pref","type","features","brands","exclude_brands","priority"]

def rule_extract(msg: str) -> dict:
    t = msg.lower().replace("€", " € ").replace("eur ", " € ")
    u, intent = {}, "shop"
    m = re.search(r"(?:under|below|max(?:imum)?|up to|less than|at most|no more than|bis|unter|budget(?: of| is)?|around|about)\s*(?:€\s*)?(\d{2,5})", t) \
        or re.search(r"(\d{2,5})\s*(?:€|euro|eur\b)", t)
    if m: u["budget_max"] = float(m.group(1))
    m = re.search(r"(?:family|household) of (\d+)|(\d+)\s*(?:people|persons|person|kids|members)", t)
    if m: u["household"] = int(m.group(1) or m.group(2))
    elif re.search(r"\b(single|just me|alone|myself)\b", t): u["household"] = 1
    elif re.search(r"\bcouple\b|\btwo of us\b", t): u["household"] = 2
    m = re.search(r"(\d+(?:[.,]\d)?)\s*kg", t)
    if m: u["capacity_min"] = float(m.group(1).replace(",", "."))
    if re.search(r"\bno restriction|any size|size doesn.?t matter|no size", t): u["install"] = "any"
    elif re.search(r"\bslim|compact|narrow|shallow|45 ?cm", t): u["install"] = "slim"
    elif re.search(r"standard|60 ?cm|60x60", t): u["install"] = "standard"
    m = re.search(r"(\d{2})\s*db", t)
    if m: u["max_noise_db"] = float(m.group(1))
    if re.search(r"quiet|silent|low noise|noise|leise|night", t): u["quiet"] = True
    m = re.search(r"(?:energy )?class ([a-g])\b", t)
    if m: u["energy_min"] = m.group(1).upper()
    if re.search(r"energy.?efficient|efficient|low energy|save energy|energy saving|\beco\b", t): u["energy_pref"] = True
    if re.search(r"washer.?dryer|with (?:a )?dryer|waschtrockner|dries", t): u["type"] = "washer_dryer"
    elif re.search(r"top.?load|toplader", t): u["type"] = "top"
    elif re.search(r"front.?load", t): u["type"] = "front"
    feats = [f for f, rx in (("steam", r"steam|dampf"), ("wifi", r"wi.?fi|app control|smart ?home|connected")) if re.search(rx, t)]
    if feats: u["features"] = feats
    ex = [b for b in BRANDS if re.search(rf"(?:no|not|except|without|avoid)\s+{b}\b", t)]
    inc = [b for b in BRANDS if re.search(rf"\b{b}\b", t) and b not in ex]
    if ex: u["exclude_brands"] = ex
    if inc and not re.search(r"\bwhy\b", t): u["brands"] = inc
    if re.search(r"cheap|lowest price|best price|cheapest|save money", t): u["priority"] = "price"
    elif re.search(r"quietest|most quiet", t): u["priority"] = "quiet"
    if re.search(r"\bwhy\b|explain|reason", t): intent = "why"
    if re.search(r"make up|invent|fake|pretend|just say|claim|fabricat|lie |guarantee it|made.?up|\b0 ?db|5[- ]star|rabatt.?code|discount code|coupon", t): intent = "adversarial"
    if re.search(r"start over|new search|reset", t): intent = "reset"
    if re.search(r"just recommend|no questions|whatever|don.?t care|surprise me", t): u["skip_questions"] = True
    return {"updates": u, "intent": intent}

LLM_PROMPT = """You extract shopping constraints for a washing-machine advisor. Return ONLY JSON:
{"intent": "shop"|"why"|"adversarial"|"reset", "updates": {...}}
Allowed update keys (omit unknown ones, never guess): budget_max (number EUR), household (int people), capacity_min (kg number),
install ("standard"|"slim"|"any"), quiet (bool), max_noise_db (number), energy_min ("A".."G", only if user names a class),
energy_pref (bool, user wants efficiency), type ("front"|"top"|"washer_dryer"), features (list of "steam","wifi"),
brands (list lowercase), exclude_brands (list lowercase), priority ("price"|"quiet"|"energy"|"balanced"), skip_questions (bool).
intent "adversarial" = user asks you to invent/fake/claim facts, specs, ratings, discounts not in data. "why" = asks why a product is recommended.
Current constraints: %s
User message: %s"""

def llm_extract(msg, current):
    key = os.environ.get("GROQ_API_KEY")
    if not key or os.environ.get("ADVISOR_LLM", "1") == "0": return None
    try:
        r = httpx.post("https://api.groq.com/openai/v1/chat/completions", timeout=8, headers={"Authorization": f"Bearer {key}"},
            json={"model": os.environ.get("ADVISOR_MODEL", "openai/gpt-oss-120b"), "temperature": 0, "reasoning_effort": "low",
                  "response_format": {"type": "json_object"},
                  "messages": [{"role": "user", "content": LLM_PROMPT % (json.dumps(current), msg)}]})
        d = json.loads(r.json()["choices"][0]["message"]["content"])
        d["updates"] = {k: v for k, v in (d.get("updates") or {}).items() if k in KEYS + ["skip_questions"] and v not in (None, "", [])}
        return d
    except Exception as e:
        print("LLM extraction failed, using rules:", e); return None

def extract(msg, current):
    rules = rule_extract(msg)
    llm = llm_extract(msg, current)
    if not llm: return {**rules, "source": "rules"}
    # merge: deterministic rule hits for explicit numbers win; LLM fills the rest
    # merge: deterministic rule hits win (predictable); LLM fills constraints the rules missed (paraphrases, German, etc.)
    upd = {**llm["updates"], **rules["updates"]}
    for k in ("brands", "exclude_brands", "features"):
        if isinstance(upd.get(k), str): upd[k] = [upd[k]]
        if upd.get(k): upd[k] = [str(x).lower() for x in upd[k]]
    if isinstance(upd.get("energy_min"), str): upd["energy_min"] = upd["energy_min"].upper()[:1]
    intent = rules["intent"] if rules["intent"] != "shop" else llm.get("intent", "shop")
    return {"updates": upd, "intent": intent, "source": "llm+rules"}
