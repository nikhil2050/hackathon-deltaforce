"""Generates the DEMO washing-machine dataset (NOT live idealo data). Deterministic (seeded)."""
import json, random, datetime
random.seed(42)
# id, brand, model, type, kg, width, depth, noise_spin_dB(None=missing), energy, rpm, base_price, features
P = [
 ("wm01","Bosch","WGG14403 Serie 6","front",9,60,59,72,"A",1400,549,["AutoDosing-ready","Anti-stain","ActiveWater Plus"]),
 ("wm02","Bosch","WAN28123 Serie 4","front",7,60,55,74,"C",1400,399,["SpeedPerfect","EcoSilence Drive"]),
 ("wm03","Siemens","WG44G2040 iQ500","front",9,60,59,71,"A",1400,589,["iQdrive","Steam","Home Connect WiFi"]),
 ("wm04","Siemens","WM14N0K4 iQ300","front",8,60,55,73,"B",1400,469,["iQdrive","Quick 15'"]),
 ("wm05","Miele","WCB390 WPS 125 Edition","front",8,60,63,72,"A",1400,849,["TwinDos-ready","Honeycomb drum","20-year design life"]),
 ("wm06","Miele","WSG663 WCS TDos","front",9,60,64,70,"A",1400,1099,["TwinDos","Steam","Miele@home WiFi"]),
 ("wm07","Samsung","WW90T534AAW EcoBubble","front",9,60,55,72,"A",1400,479,["EcoBubble","AddWash door","SmartThings WiFi"]),
 ("wm08","Samsung","WW11BB744DGB Bespoke AI","front",11,60,60,71,"A",1400,699,["AI Wash","Steam","SmartThings WiFi"]),
 ("wm09","LG","F4WV309S0 Serie 3","front",9,60,56,73,"A",1400,449,["AI DD","Steam"]),
 ("wm10","LG","F4WR510S0W","front",10,60,61,None,"A",1400,529,["AI DD","TurboWash 360","ThinQ WiFi"]),
 ("wm11","AEG","L7FEE48SA ProSteam","front",8,60,58,75,"A",1400,599,["ProSteam","OkoMix"]),
 ("wm12","AEG","L6FBA51480","front",8,60,58,77,"B",1400,429,["ProSense"]),
 ("wm13","Beko","WML 71433 NP1","front",7,60,50,79,"D",1400,289,["Quick 14'"]),
 ("wm14","Beko","B5WFT89418W SteamCure","front",9,60,55,76,"A",1400,399,["SteamCure","AquaTech"]),
 ("wm15","Gorenje","WNEI84APS","front",8,60,55,75,"A",1400,379,["SterilTub","WaveActive"]),
 ("wm16","Candy","CS 1482DE-S Smart","front",8,60,53,78,"D",1400,279,["Smart Touch"]),
 ("wm17","Haier","HW80-B14939 I-Pro 3","front",8,60,46,71,"A",1400,429,["Direct Motion","Steam"]),
 ("wm18","Hisense","WFQA8014EVJM","front",8,60,49,76,"B",1400,329,["Steam Mode"]),
 ("wm19","Bosch","WLR24M90 Serie 6 Slim","front",8,60,45,70,"A",1200,559,["Slim depth 45 cm","EcoSilence Drive"]),
 ("wm20","Samsung","WW70T4543TE Slim","front",7,60,45,74,"B",1400,419,["Slim depth 45 cm","Steam"]),
 ("wm21","Candy","CST 06LET/1-S","top",6,40,60,78,"D",1000,349,["Top loader 40 cm wide"]),
 ("wm22","AEG","LTR7E273E Top","top",7,40,60,None,"B",1200,649,["Top loader 40 cm wide","ProSense"]),
 ("wm23","Bosch","WNA14400 Serie 6 Washer-Dryer","washer_dryer",9,60,59,71,"E",1400,899,["Wash & dry 9/5 kg","AutoDry"]),
 ("wm24","LG","F4DV709H1 Washer-Dryer","washer_dryer",10,60,56,None,"E",1400,749,["Wash & dry 10/6 kg","Steam","ThinQ WiFi"]),
 ("wm25","Siemens","WN44G240 iQ500 Washer-Dryer","washer_dryer",9,60,62,72,"E",1400,989,["Wash & dry 9/6 kg","iQdrive"]),
 ("wm26","Bauknecht","W Active 823 PS","front",8,60,61,79,"C",1200,349,["Steam Hygiene"]),
]
SHOPS=[("MediaMarkt",4.4),("Otto",4.6),("Amazon",4.5),("Saturn",4.3),("Expert",4.5),("Euronics",4.4),("AO.de",4.7),("Alternate",4.6),("Cyberport",4.5)]
today=datetime.date(2026,11,27)
out=[]
for (pid,brand,model,typ,kg,w,d,noise,en,rpm,base,feat) in P:
    # 30-day price history (mirrors the real idealo MCP 30-day window)
    pattern=random.choice(["falling","rising","flat","spike_drop","black_friday"])
    hist=[]; p=base*random.uniform(1.0,1.12)
    for i in range(30):
        day=today-datetime.timedelta(days=29-i)
        if pattern=="falling": p*=random.uniform(0.990,1.0)
        elif pattern=="rising": p*=random.uniform(1.0,1.008)
        elif pattern=="spike_drop": p*= (1.006 if i<18 else 0.985)
        elif pattern=="black_friday": p*= (1.0 if i<25 else 0.96)
        else: p*=random.uniform(0.997,1.003)
        hist.append({"date":day.isoformat(),"price":round(p,2)})
    cur=hist[-1]["price"]
    shops=random.sample(SHOPS,random.randint(3,6))
    offers=[]
    for j,(s,r) in enumerate(shops):
        price=round(cur*(1+ (0 if j==0 else random.uniform(0.01,0.12))),2)
        ship=random.choice([0,0,0,9.99,19.99,29.99])
        offers.append({"shop":s,"shop_rating":r,"price":price,"shipping":ship,"total":round(price+ship,2),
                       "delivery":random.choice(["1-2 working days","2-4 working days","3-5 working days","approx. 1 week"]),
                       "in_stock":random.random()>0.12,"free_return_days":random.choice([14,30,30,100])})
    if all(not o["in_stock"] for o in offers): offers[0]["in_stock"]=True
    rec={"id":pid,"brand":brand,"model":model,"name":f"{brand} {model}","type":typ,
         "specs":{"capacity_kg":kg,"width_cm":w,"depth_cm":d,"noise_spin_db":noise,"energy_class":en,"max_rpm":rpm},
         "features":feat,"offers":offers,"price_history":hist,
         "rating":round(random.uniform(3.9,4.8),1),"review_count":random.randint(12,900)}
    # listing_price = what the (cached) search index shows; for wm07 deliberately stale to exercise T06
    rec["listing_price"]=round(min(o["total"] for o in offers if o["in_stock"]) - (40 if pid=="wm07" else 0),2)
    out.append(rec)
json.dump({"source":"DEMO DATA - synthetic, not live idealo data","generated":today.isoformat(),"products":out},open("data/demo_washing_machines.json","w"),indent=1)
print(len(out),"products")
