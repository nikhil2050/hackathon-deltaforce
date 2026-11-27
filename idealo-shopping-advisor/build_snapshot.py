"""Builds live/snapshot.json from raw idealo MCP responses (search_*.json + details/*.json)."""
import json, glob, re, os, sys, datetime
A = sys.argv[1] if len(sys.argv) > 1 else None
picked = json.load(open("live/picked.json")); refs = {p["productRef"]: p for p in picked}
if A:
    for f in sorted(glob.glob(A + "/01M8EZ9*.txt") + glob.glob(A + "/01M8EZA*.txt") + glob.glob(A + "/01M8EZB*.txt")):
        t = open(f).read()
        try: d = json.loads(t[t.index("{"):t.rindex("}") + 1])
        except Exception: continue
        if d.get("productRef") in refs: json.dump(d, open(f"live/details/{d['productRef'][9:30]}.json", "w"), ensure_ascii=False)
def eur(s):
    if s is None: return None
    if isinstance(s, (int, float)): return s / 100.0
    m = re.search(r"[\d\.]+,\d{2}|\d+", str(s).replace("\xa0", ""));
    v = m.group(0); return float(v.replace(".", "").replace(",", ".")) if "," in v else float(v)
def num(v):
    m = re.search(r"\d+(?:[.,]\d+)*", v.replace("\xa0", " "));
    if not m: return None
    x = m.group(0)
    if re.fullmatch(r"\d{1,3}(\.\d{3})+", x): x = x.replace(".", "")
    return float(x.replace(",", "."))
out = []
for ref, p in refs.items():
    fn = f"live/details/{ref[9:30]}.json"
    if not os.path.exists(fn): print("missing", p["name"]); continue
    d = json.load(open(fn))
    at = {a["name"]: a["value"] for g in (d.get("productSpecification") or {}).get("groups", []) for a in g.get("attributes", [])}
    g = lambda *ks: next((at[k] for k in ks if k in at), None)
    cap = g("Füllmenge", "Füllmenge Waschen", "Fassungsvermögen", "Fassungsvermögen Waschen", "Waschen")
    wtype = g("Waschmaschinentyp") or ""
    typ = "washer_dryer" if p["band"] == "washerdryer" or "Waschtrockner" in d.get("name", "") else ("top" if "Toplader" in wtype else "front")
    feats = [x.strip() for x in (g("Hersteller-Besonderheiten") or "").split(",") if x.strip()][:3]
    allf = " ".join(at.values()).lower()
    if "dampf" in allf or "steam" in allf: feats.append("Steam")
    if "wlan" in allf or "wifi" in allf or "app" in allf.split() or "home connect" in allf: feats.append("WiFi / app")
    offers = []
    for o in d.get("offers", []):
        price = eur(o.get("price")); ship = eur(o.get("minShippingCost")) or 0.0
        offers.append({"shop": o["shop"]["name"], "shop_rating": (o["shop"].get("rating") or {}).get("avg"), "price": price, "shipping": ship,
                       "total": round(price + ship, 2), "delivery": (o.get("delivery") or {}).get("deliveryText"), "in_stock": True,
                       "free_return_days": o.get("freeReturnDays"), "url": o.get("relocatorUrl")})
    hist = [{"date": datetime.datetime.fromtimestamp(h["dateTime"] / 1000).strftime("%Y-%m-%d"), "price": eur(h["price"])} for h in ((d.get("priceTrend") or {}).get("history") or []) if h.get("price")]
    ur = p.get("userReviewsSummary") or {}
    best = min([o["total"] for o in offers], default=eur(p["price"]))
    out.append({"id": ref[9:30], "productRef": ref, "brand": p["name"].split()[0], "model": " ".join(p["name"].split()[1:]), "name": d.get("name") or p["name"], "type": typ,
                "specs": {"capacity_kg": num(cap) if cap else None, "width_cm": num(g("Breite")) if g("Breite") else None, "depth_cm": num(g("Tiefe")) if g("Tiefe") else None,
                          "noise_spin_db": num(g("Schleuderlautstärke")) if g("Schleuderlautstärke") else None, "energy_class": (g("Energieeffizienzklasse") or "").strip()[:1] or None,
                          "max_rpm": num(g("max. Schleuderdrehzahl", "maximale Schleuderdrehzahl")) if g("max. Schleuderdrehzahl", "maximale Schleuderdrehzahl") else None},
                "features": feats, "rating": ur.get("averageRating"), "review_count": ur.get("totalReviewCount"), "listing_price": eur(p["price"]),
                "offers": offers, "total_offer_count": p.get("totalOfferCount"), "price_history": hist, "url": d.get("url") or p.get("url"),
                "image": (d.get("imageUrls") or [p.get("imageUrl")])[0], "pros": (d.get("prosCons") or {}).get("pros", [])[:3],
                "cons": (d.get("prosCons") or {}).get("cons", [])[:2], "test_grade": ((d.get("testReports") or {}).get("summary") or {}).get("grade")})
now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1)))
json.dump({"source": "idealo MCP (mcp.idealo.com), country DE", "fetched_at_cet": now.strftime("%d %b %Y %H:%M CET"), "products": out}, open("live/snapshot.json", "w"), ensure_ascii=False, indent=1)
print(len(out), "products")
for r in out: print(r["name"][:35].ljust(36), r["type"], r["specs"], r["listing_price"], len(r["offers"]), len(r["price_history"]), r["rating"])
