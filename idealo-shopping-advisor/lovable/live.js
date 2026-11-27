// Live refresh from idealo MCP via the Lovable Cloud edge function `idealo-live`. Falls back to the embedded snapshot on any failure.
(function(){
const cfg=()=>window.IDEALO_LIVE||{};
const eurP=s=>{if(s==null)return null;if(typeof s==="number")return s/100;const m=String(s).replace(/\u00a0/g,"").match(/[\d.]+,\d{2}|\d+/);if(!m)return null;const v=m[0];return v.includes(",")?parseFloat(v.replace(/\./g,"").replace(",",".")):parseFloat(v)};
const num=v=>{if(!v)return null;const m=String(v).replace(/\u00a0/g," ").match(/\d+(?:[.,]\d+)*/);if(!m)return null;let x=m[0];if(/^\d{1,3}(\.\d{3})+$/.test(x))x=x.replace(/\./g,"");return parseFloat(x.replace(",","."))};
async function call(tool,args){const c=cfg();if(!c.url)throw new Error("live endpoint not configured");
  const r=await fetch(c.url,{method:"POST",headers:{"Content-Type":"application/json",...(c.anon?{apikey:c.anon,Authorization:"Bearer "+c.anon}:{})},body:JSON.stringify({tool,arguments:args})});
  const j=await r.json().catch(()=>({ok:false,error:"bad response "+r.status}));if(!j.ok)throw new Error(j.error||("HTTP "+r.status));return j}
function normalize(r,d,band){const at={};((d.productSpecification||{}).groups||[]).forEach(g=>g.attributes.forEach(a=>at[a.name]=a.value));const g=(...ks)=>{for(const k of ks)if(k in at)return at[k];return null};
  const name=d.name||r.name,typ=band==="wd"||/Waschtrockner/.test(name)?"washer_dryer":(/Toplader/.test(g("Waschmaschinentyp")||"")?"top":"front");
  const feats=(g("Hersteller-Besonderheiten")||"").split(",").map(x=>x.trim()).filter(Boolean).slice(0,3);const allf=Object.values(at).join(" ").toLowerCase();
  if(/dampf|steam/.test(allf))feats.push("Steam");if(/wlan|wifi|home connect/.test(allf))feats.push("WiFi / app");
  const offers=(d.offers||[]).map(o=>{const price=eurP(o.price),ship=eurP(o.minShippingCost)||0;return{shop:o.shop.name,shop_rating:(o.shop.rating||{}).avg,price,shipping:ship,total:Math.round((price+ship)*100)/100,delivery:(o.delivery||{}).deliveryText,in_stock:true,free_return_days:o.freeReturnDays,url:o.relocatorUrl}});
  const hist=(((d.priceTrend||{}).history)||[]).filter(h=>h.price).map(h=>({date:new Date(h.dateTime).toISOString().slice(0,10),price:eurP(h.price)}));const ur=r.userReviewsSummary||{};
  return{id:"live_"+r.productRef.slice(9,30),productRef:r.productRef,brand:name.split(" ")[0],model:name.split(" ").slice(1).join(" "),name,type:typ,
   specs:{capacity_kg:num(g("Füllmenge","Füllmenge Waschen","Fassungsvermögen","Fassungsvermögen Waschen","Waschen")),width_cm:num(g("Breite")),depth_cm:num(g("Tiefe")),noise_spin_db:num(g("Schleuderlautstärke")),
     energy_class:((g("Energieeffizienzklasse")||"").trim()[0])||null,max_rpm:num(g("max. Schleuderdrehzahl","maximale Schleuderdrehzahl"))},
   features:feats,rating:ur.averageRating??null,review_count:ur.totalReviewCount??null,listing_price:eurP(r.price),offers,total_offer_count:r.totalOfferCount,price_history:hist,url:d.url||r.url,
   image:(d.imageUrls||[r.imageUrl])[0],pros:((d.prosCons||{}).pros||[]).slice(0,3),test_grade:(((d.testReports||{}).summary)||{}).grade}}
window.refreshLive=async function(c,adapter,onStatus){
  const wd=c.type==="washer_dryer",slim=c.install==="slim";const filters={availableOnly:true,includeCategories:[wd?"3959":"1941"]};if(c.budget_max)filters.maxPrice=Math.floor(c.budget_max);
  const q=wd?"Waschtrockner":(slim?"Waschmaschine schmal":"Waschmaschine")+(c.brands&&c.brands.length?" "+c.brands[0]:"");
  onStatus("Searching idealo live…");const s=await call("search_products",{query:q,country:"DE",filters});const res=(s.data.results||[]).filter(r=>r.itemType!=="SINGLE_OFFER").slice(0,4);
  if(!res.length)throw new Error("no live results");const out=[];let fetched=s.fetched_at;
  for(const [i,r] of res.entries()){onStatus(`Fetching live details ${i+1}/${res.length}…`);try{const d=await call("get_product_details",{productRef:r.productRef,country:"DE"});const p=normalize(r,d.data,wd?"wd":"wm");p.live_at=d.fetched_at;out.push(p);fetched=d.fetched_at}catch(e){console.warn(e)}
    await new Promise(z=>setTimeout(z,400));}
  if(!out.length)throw new Error("live details failed");
  // replace snapshot entries for the same product name, add new ones
  Object.values(adapter.db).forEach(p=>{if(out.some(o=>o.name===p.name))delete adapter.db[p.id]});out.forEach(p=>adapter.db[p.id]=p);
  const t=new Date(fetched).toLocaleTimeString("de-DE",{timeZone:"Europe/Berlin",hour:"2-digit",minute:"2-digit"});
  return{count:out.length,time:t+" CET",cached:s.cached};}
})();
