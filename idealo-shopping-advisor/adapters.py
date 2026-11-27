"""AD-01 Commerce Capability Layer.
The Advisor talks only to CommerceAdapter. Two implementations:
  - IdealoMCPAdapter: real idealo MCP (https://mcp.idealo.com/mcp, OAuth bearer token required)
  - DemoAdapter: local synthetic dataset (clearly labelled demo data)
"""
import json, os, re, time, datetime, httpx

class CommerceAdapter:
    source_label = "unknown"; is_live = False
    def search(self, category: str, max_price=None) -> list: raise NotImplementedError
    def get_offers(self, product_id: str) -> dict: raise NotImplementedError
    def get_price_history(self, product_id: str) -> list: raise NotImplementedError

class DemoAdapter(CommerceAdapter):
    source_label = "Demo data, not live idealo data"; is_live = False
    def __init__(self, path=os.path.join(os.path.dirname(__file__), "data/demo_washing_machines.json")):
        self.db = {p["id"]: p for p in json.load(open(path))["products"]}
    def search(self, category="washing machine", max_price=None):
        # returns catalogue rows with listing (index) price, like a search result
        out = []
        for p in self.db.values():
            if max_price and p["listing_price"] > max_price * 1.15: continue
            out.append({k: p[k] for k in ("id","brand","model","name","type","specs","features","rating","review_count","listing_price")})
        return json.loads(json.dumps(out))
    def get_offers(self, pid):
        p = self.db[pid]
        return {"offers": p["offers"], "fetched_at": datetime.datetime.now().isoformat(timespec="seconds")}
    def get_price_history(self, pid):
        return self.db[pid]["price_history"]

class LiveSnapshotAdapter(DemoAdapter):
    """Real idealo MCP data captured into live/snapshot.json (search_products + get_product_details incl. offers & 30-day priceTrend).
    Same interface; get_offers returns the offers captured with the product (re-fetch possible via IdealoMCPAdapter)."""
    is_live = True
    def __init__(self, path=os.path.join(os.path.dirname(__file__), "live/snapshot.json")):
        d = json.load(open(path)); self.db = {p["id"]: p for p in d["products"]}
        self.source_label = f"Live idealo data · snapshot fetched {d['fetched_at_cet']}"
        self.fetched = d["fetched_at_cet"]
    def search(self, category="washing machine", max_price=None):
        out = []
        for p in self.db.values():
            row = {k: p.get(k) for k in ("id","brand","model","name","type","specs","features","rating","review_count","listing_price","url","image","pros","cons","test_grade","total_offer_count")}
            out.append(row)
        return json.loads(json.dumps(out))
    def get_offers(self, pid):
        return {"offers": self.db[pid]["offers"], "fetched_at": self.fetched, "url": self.db[pid].get("url")}

def _eur(s):
    if s is None: return None
    if isinstance(s, (int, float)): return float(s)
    m = re.search(r"[\d\.]+,\d{2}|\d+(?:\.\d+)?", str(s).replace("\xa0", ""))
    if not m: return None
    v = m.group(0)
    return float(v.replace(".", "").replace(",", ".")) if "," in v else float(v)

class IdealoMCPAdapter(CommerceAdapter):
    """Streamable-HTTP MCP client (JSON-RPC). Needs IDEALO_MCP_TOKEN (OAuth access token from the
    Trial OAuth browser login, or Partner client-credentials). Tools: search_products,
    get_product_details, get_product_offers, get_product_price_history."""
    source_label = "Live idealo MCP data"; is_live = True
    URL = "https://mcp.idealo.com/mcp"
    def __init__(self, token, country="DE"):
        self.token, self.country, self.sid, self.refs, self._id = token, country, None, {}, 0
        self.c = httpx.Client(timeout=20)
        self._rpc("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "idealo-advisor", "version": "0.1"}})
        self._rpc("notifications/initialized", None, notify=True)
    def _rpc(self, method, params, notify=False):
        h = {"Authorization": f"Bearer {self.token}", "Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if self.sid: h["Mcp-Session-Id"] = self.sid
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None: body["params"] = params
        if not notify: self._id += 1; body["id"] = self._id
        r = self.c.post(self.URL, headers=h, json=body); r.raise_for_status()
        self.sid = r.headers.get("mcp-session-id", self.sid)
        if notify: return None
        txt = r.text
        if "text/event-stream" in r.headers.get("content-type", ""):
            txt = [l[5:] for l in txt.splitlines() if l.startswith("data:")][-1]
        return json.loads(txt).get("result")
    def _tool(self, name, args):
        res = self._rpc("tools/call", {"name": name, "arguments": args})
        if res.get("structuredContent"): return res["structuredContent"]
        return json.loads(res["content"][0]["text"])
    def search(self, category="Waschmaschine", max_price=None):
        f = {"availableOnly": True}
        if max_price: f["maxPrice"] = int(max_price * 1.15)
        data = self._tool("search_products", {"query": "Waschmaschine", "country": self.country, "filters": f})
        out = []
        for r in data.get("results", [])[:20]:
            pid = str(abs(hash(r["productRef"])))[:10]; self.refs[pid] = r["productRef"]
            specs = self._specs(pid)
            out.append({"id": pid, "name": r["name"], "brand": r["name"].split()[0], "model": " ".join(r["name"].split()[1:]),
                        "type": specs.pop("_type", "front"), "specs": specs, "features": specs.pop("_features", []),
                        "rating": (r.get("userReviewsSummary") or {}).get("averageRating"),
                        "review_count": (r.get("userReviewsSummary") or {}).get("totalReviewCount"),
                        "listing_price": _eur(r.get("price")), "url": r.get("url")})
        return out
    def _specs(self, pid):
        d = self._tool("get_product_details", {"productRef": self.refs[pid], "country": self.country})
        attrs = {a["name"].lower(): a["value"] for g in (d.get("productSpecification") or {}).get("groups", []) for a in g.get("attributes", [])}
        def num(keys):
            for k, v in attrs.items():
                if any(x in k for x in keys):
                    m = re.search(r"\d+(?:[,.]\d+)?", v)
                    if m: return float(m.group(0).replace(",", "."))
            return None
        en = next((re.search(r"\b([A-G])\b", v).group(1) for k, v in attrs.items() if "energieeffizienz" in k and re.search(r"\b([A-G])\b", v)), None)
        typ = "washer_dryer" if "trockner" in d.get("name", "").lower() else ("top" if any("toplader" in v.lower() for v in attrs.values()) else "front")
        return {"capacity_kg": num(["fassungsverm", "kapazit", "beladung"]), "width_cm": num(["breite"]), "depth_cm": num(["tiefe"]),
                "noise_spin_db": num(["schleudern", "geräusch"]), "energy_class": en, "max_rpm": num(["schleuderdrehzahl", "u/min"]),
                "_type": typ, "_features": (d.get("prosCons") or {}).get("pros", [])[:3]}
    def get_offers(self, pid):
        d = self._tool("get_product_offers", {"productRef": self.refs[pid], "country": self.country})
        offers = []
        for o in d.get("offers", []):
            price, ship = _eur(o.get("price")), _eur(o.get("minShippingCost")) or 0
            offers.append({"shop": o["shop"]["name"], "shop_rating": (o["shop"].get("rating") or {}).get("avg"), "price": price, "shipping": ship,
                           "total": round((price or 0) + ship, 2), "delivery": (o.get("delivery") or {}).get("deliveryText"),
                           "in_stock": True, "free_return_days": o.get("freeReturnDays"), "url": o.get("relocatorUrl")})
        return {"offers": offers, "fetched_at": datetime.datetime.now().isoformat(timespec="seconds")}
    def get_price_history(self, pid):
        d = self._tool("get_product_price_history", {"productRef": self.refs[pid], "country": self.country})
        pts = ((d or {}).get("priceTrend") or {}).get("history") or []
        return [{"date": (p.get("dateTimeISO") or "")[:10], "price": _eur(p.get("price"))} for p in pts]

def get_adapter():
    if os.environ.get("ADVISOR_DATA", "live") == "live" and os.path.exists(os.path.join(os.path.dirname(__file__), "live/snapshot.json")):
        return LiveSnapshotAdapter()
    tok = os.environ.get("IDEALO_MCP_TOKEN")
    if tok:
        try: return IdealoMCPAdapter(tok)
        except Exception as e: print("idealo MCP unavailable, falling back to demo:", e)
    return DemoAdapter()
