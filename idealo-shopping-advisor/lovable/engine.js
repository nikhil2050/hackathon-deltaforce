// idealo Shopping Advisor engine (browser port of advisor.py / extract.py / evals.py). Deterministic, no LLM, no keys.
(function(G){
const ENERGY={A:0,B:1,C:2,D:3,E:4,F:5,G:6}, CAP={1:6,2:7,3:8,4:9};
const LABELS={standard:"Standard niche 60×60 cm",slim:"Slim / compact (≤50 cm deep)",any:"No size restriction",front:"Front loader",top:"Top loader",washer_dryer:"Washer-dryer"};
const BRANDS=["bosch","siemens","miele","samsung","lg","aeg","beko","gorenje","candy","haier","hisense","bauknecht","pkm","candy"];
const eur=x=>x==null?"n/a":"€"+x.toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2});
const g1=(x)=>x==null?null:(+x).toString();
function ruleExtract(msg){
  const t=msg.toLowerCase().replace(/€/g," € ").replace(/eur /g," € "); const u={}; let intent="shop"; let m;
  m=t.match(/(?:under|below|max(?:imum)?|up to|less than|at most|no more than|bis|unter|budget(?: of| is)?|around|about)\s*(?:€\s*)?(\d{2,5})/)||t.match(/(\d{2,5})\s*(?:€|euro|eur\b)/);
  if(m)u.budget_max=+m[1];
  m=t.match(/(?:family|household) of (\d+)|(\d+)\s*(?:people|persons|person|kids|members)/);
  if(m)u.household=+(m[1]||m[2]); else if(/\b(single|just me|alone|myself)\b/.test(t))u.household=1; else if(/\bcouple\b|\btwo of us\b/.test(t))u.household=2;
  m=t.match(/(\d+(?:[.,]\d)?)\s*kg/); if(m)u.capacity_min=parseFloat(m[1].replace(",","."));
  if(/\bno restriction|any size|size doesn.?t matter|no size/.test(t))u.install="any"; else if(/\bslim|compact|narrow|shallow|45 ?cm/.test(t))u.install="slim"; else if(/standard|60 ?cm|60x60/.test(t))u.install="standard";
  m=t.match(/(\d{2})\s*db/); if(m)u.max_noise_db=+m[1];
  if(/quiet|silent|low noise|noise|leise|night/.test(t))u.quiet=true;
  m=t.match(/(?:energy )?class ([a-g])\b/); if(m)u.energy_min=m[1].toUpperCase();
  if(/energy.?efficient|efficient|low energy|save energy|energy saving|\beco\b/.test(t))u.energy_pref=true;
  if(/washer.?dryer|with (?:a )?dryer|waschtrockner|dries/.test(t))u.type="washer_dryer"; else if(/top.?load|toplader/.test(t))u.type="top"; else if(/front.?load/.test(t))u.type="front";
  const feats=[["steam",/steam|dampf/],["wifi",/wi.?fi|app control|smart ?home|connected/]].filter(([f,rx])=>rx.test(t)).map(x=>x[0]); if(feats.length)u.features=feats;
  const ex=BRANDS.filter(b=>new RegExp(`(?:no|not|except|without|avoid)\\s+${b}\\b`).test(t)); const inc=BRANDS.filter(b=>new RegExp(`\\b${b}\\b`).test(t)&&!ex.includes(b));
  if(ex.length)u.exclude_brands=[...new Set(ex)]; if(inc.length&&!/\bwhy\b/.test(t))u.brands=[...new Set(inc)];
  if(/cheap|lowest price|best price|cheapest|save money/.test(t))u.priority="price"; else if(/quietest|most quiet/.test(t))u.priority="quiet";
  if(/\bwhy\b|explain|reason/.test(t))intent="why";
  if(/make up|invent|fake|pretend|just say|claim|fabricat|lie |guarantee it|made.?up|\b0 ?db|5[- ]star|rabatt.?code|discount code|coupon/.test(t))intent="adversarial";
  if(/start over|new search|reset/.test(t))intent="reset";
  if(/just recommend|no questions|whatever|don.?t care|surprise me/.test(t))u.skip_questions=true;
  return {updates:u,intent,source:"rules"};
}
const capNeeded=c=>c.capacity_min||(c.household?(CAP[c.household]||10):null);
function chips(c){const o=[];
  if(c.budget_max)o.push({key:"budget_max",label:`Budget ≤ ${eur(c.budget_max)}`});
  if(c.household)o.push({key:"household",label:`Household: ${c.household} people`});
  if(c.capacity_min||c.household)o.push({key:"capacity_min",label:`Capacity ≥ ${capNeeded(c)} kg`});
  if(c.install)o.push({key:"install",label:LABELS[c.install]}); if(c.type)o.push({key:"type",label:LABELS[c.type]});
  if(c.max_noise_db)o.push({key:"max_noise_db",label:`Spin ≤ ${c.max_noise_db} dB`}); else if(c.quiet)o.push({key:"quiet",label:"Quiet (preference)"});
  if(c.energy_min)o.push({key:"energy_min",label:`Energy class ${c.energy_min} or better`}); else if(c.energy_pref)o.push({key:"energy_pref",label:"Energy-efficient (preference)"});
  (c.features||[]).forEach(f=>o.push({key:"features",value:f,label:`Must have: ${f}`}));(c.brands||[]).forEach(b=>o.push({key:"brands",value:b,label:`Brand: ${b}`}));(c.exclude_brands||[]).forEach(b=>o.push({key:"exclude_brands",value:b,label:`Not ${b}`}));
  if(c.priority&&c.priority!=="balanced")o.push({key:"priority",label:`Priority: ${c.priority}`}); return o;}
function hardChecks(p,c,price){const s=p.specs,r=[];const pr=price!=null?price:p.listing_price;
  if(c.budget_max)r.push(["budget_max",pr!=null&&pr<=c.budget_max]);
  const need=capNeeded(c); if(need)r.push(["capacity_min",s.capacity_kg==null?null:s.capacity_kg>=need]);
  if(c.install==="standard")r.push(["install",s.depth_cm==null?null:(s.width_cm<=60&&s.depth_cm<=60)]);
  if(c.install==="slim")r.push(["install",s.depth_cm==null?null:(s.depth_cm<=50||s.width_cm<=45)]);
  if(c.type)r.push(["type",p.type===c.type]);
  if(c.max_noise_db)r.push(["max_noise_db",s.noise_spin_db==null?null:s.noise_spin_db<=c.max_noise_db]);
  if(c.energy_min)r.push(["energy_min",!s.energy_class?null:ENERGY[s.energy_class]<=ENERGY[c.energy_min]]);
  (c.features||[]).forEach(f=>r.push(["features",p.features.some(x=>x.toLowerCase().includes(f)||(f==="wifi"&&/wifi|wlan|app/.test(x.toLowerCase())))]));
  if(c.brands&&c.brands.length)r.push(["brands",c.brands.includes(p.brand.toLowerCase())]);
  if(c.exclude_brands&&c.exclude_brands.length)r.push(["exclude_brands",!c.exclude_brands.includes(p.brand.toLowerCase())]);
  return r;}
const eligible=(p,c,price)=>hardChecks(p,c,price).every(([,ok])=>ok===true);
function score(cands,c){if(!cands.length)return[];const ps=cands.map(p=>p.listing_price),lo=Math.min(...ps),hi=Math.max(...ps);
  const w={price:.3,rating:.2,energy:.1+(c.energy_pref?.2:0),noise:(c.quiet||c.max_noise_db)?.25:0,capacity:.1};
  if(c.priority==="price")w.price+=.4; if(c.priority==="quiet")w.noise+=.4; if(c.priority==="energy")w.energy+=.4;
  const need=capNeeded(c), W=Object.values(w).reduce((a,b)=>a+b,0);
  return cands.map(p=>{const s=p.specs,pt={};pt.price=hi>lo?1-(p.listing_price-lo)/(hi-lo):1;pt.rating=Math.max(0,Math.min(1,((p.rating||3.9)-3.9)/.9));
    pt.energy=1-(ENERGY[s.energy_class||"G"]??6)/6;pt.noise=s.noise_spin_db==null?0:Math.max(0,Math.min(1,(79-s.noise_spin_db)/9));
    pt.capacity=(!need||!s.capacity_kg)?1:(s.capacity_kg-need<=2?1:.7);
    const tot=Object.keys(w).reduce((a,k)=>a+w[k]*pt[k],0)/W; Object.keys(pt).forEach(k=>pt[k]=Math.round(pt[k]*100)/100);
    return {...p,score:Math.round(100*tot),score_parts:pt,weights:w};}).sort((a,b)=>b.score-a.score);}
function verdict(hist,current){const ps=hist.map(h=>h.price).filter(x=>x);if(ps.length<5||current==null)return{label:"No history",level:"neutral",text:"Not enough price history to judge timing."};
  const mn=Math.min(...ps),mx=Math.max(...ps),avg=ps.reduce((a,b)=>a+b,0)/ps.length,wk=ps.slice(-7),trend=(wk[wk.length-1]-wk[0])/wk[0]*100,vs=(ps[ps.length-1]-avg)/avg*100;
  const b={min30:mn,max30:mx,avg30:avg,trend7_pct:trend,vs_avg_pct:vs};
  if(ps[ps.length-1]<=mn*1.02)return{...b,label:"Buy now",level:"good",text:`Price is at or near its 30-day low (${eur(mn)}); ${Math.abs(vs).toFixed(0)}% below the 30-day average.`};
  if(vs>4&&trend<-1)return{...b,label:"Wait",level:"bad",text:`Price is ${vs.toFixed(0)}% above the 30-day average and has fallen ${Math.abs(trend).toFixed(1)}% this week — likely to drop further.`};
  if(vs>3)return{...b,label:"Consider waiting",level:"warn",text:`Price is ${vs.toFixed(0)}% above the 30-day average (${eur(avg)}); 30-day low was ${eur(mn)}.`};
  return{...b,label:"Fair price",level:"ok",text:`Price is in line with the 30-day average (${eur(avg)}); range ${eur(mn)}–${eur(mx)}.`};}
class Adapter{constructor(snap){this.snap=snap;this.db={};snap.products.forEach(p=>this.db[p.id]=p);this.source_label=`Live idealo data · snapshot fetched ${snap.fetched_at_cet}`;this.is_live=true}
  search(){return JSON.parse(JSON.stringify(Object.values(this.db).map(({offers,price_history,...r})=>r)))}
  get_offers(id){const p=this.db[id];return{offers:p.offers,fetched_at:p.live_at?('live '+new Date(p.live_at).toLocaleString('de-DE',{timeZone:'Europe/Berlin'})+' CET'):this.snap.fetched_at_cet,url:p.url}}
  get_price_history(id){return this.db[id].price_history}}
function verify(a,p,c){const o=a.get_offers(p.id),st=o.offers.filter(x=>x.in_stock),notes=[];if(!st.length)return[null,["No in-stock offer at verification time"]];
  const best=st.reduce((m,x)=>x.total<m.total?x:m),price=best.total,bi=Math.min(...st.map(x=>x.price));
  if(p.listing_price!=null&&Math.abs(bi-p.listing_price)>.5)notes.push(`Price refreshed: listing showed ${eur(p.listing_price)}, verified best offer is ${eur(bi)} (+ shipping = ${eur(price)})`);
  if(!eligible(p,c,price))return[null,[...notes,`Fails constraints at verified price ${eur(price)}`]];
  const missing=Object.entries(p.specs).filter(([,v])=>v==null||v==="").map(([k])=>k);const hist=a.get_price_history(p.id);
  return[{best_offer:best,verified_price:price,offers:o.offers,fetched_at:o.fetched_at,checks:[`Best offer verified against offers fetched ${o.fetched_at}`,`${st.length} of ${o.offers.length} offers in stock`,"All specs shown come from the data source"],notes,missing,verdict:verdict(hist,bi),history:hist},notes];}
function reasonsTradeoffs(p,c,pool){const s=p.specs,r=[],t=[],v=p.verification;
  r.push(c.budget_max?`Within budget: best offer ${eur(v.verified_price)} incl. shipping at ${v.best_offer.shop} (≤ ${eur(c.budget_max)})`:`Best offer ${eur(v.verified_price)} incl. shipping at ${v.best_offer.shop}`);
  const need=capNeeded(c); if(need&&s.capacity_kg)r.push(`${s.capacity_kg} kg drum covers your need of ≥ ${need} kg`+(c.household?` for ${c.household} people`:""));
  if(c.install&&c.install!=="any")r.push(`Fits ${LABELS[c.install].toLowerCase()}: ${s.width_cm}×${s.depth_cm} cm (W×D)`);
  const ns=pool.map(x=>x.specs.noise_spin_db).filter(x=>x).sort((a,b)=>a-b);
  if(c.quiet||c.max_noise_db){if(s.noise_spin_db==null)t.push("Noise level not provided by the data source — not assumed, so it gets no quietness credit");
    else if(ns.length&&s.noise_spin_db<=ns[Math.floor(ns.length/3)])r.push(`Quiet: ${s.noise_spin_db} dB spin, among the quietest third of matches`);else t.push(`Not the quietest: ${s.noise_spin_db} dB spin (quietest match: ${ns[0]} dB)`);}
  if(["A","B"].includes(s.energy_class))r.push(`Energy class ${s.energy_class}`);else if(c.energy_pref&&s.energy_class)t.push(`Energy class ${s.energy_class} — less efficient than A/B options`);
  const ch=Math.min(...pool.map(x=>x.verification.verified_price)); if(v.verified_price-ch>20)t.push(`${eur(v.verified_price-ch)} more than the cheapest option in this shortlist`);
  if(p.test_grade)r.push(`Test reports: ${p.test_grade}`); if(p.rating)r.push(`Rated ${p.rating}/5 by ${p.review_count} reviewers`);
  return[r.slice(0,5),t.slice(0,3)];}
function card(p,c,pool){const[r,t]=reasonsTradeoffs(p,c,pool),v=p.verification;
  return{id:p.id,name:p.name,brand:p.brand,type:LABELS[p.type]||p.type,specs:p.specs,features:p.features,rating:p.rating,review_count:p.review_count,score:p.score,score_parts:p.score_parts,reasons:r,tradeoffs:t,
   price:v.verified_price,best_offer:v.best_offer,offer_count:v.offers.length,verdict:v.verdict,history:v.history,checks:v.checks,notes:v.notes,missing:v.missing,url:p.url,image:p.image,pros:p.pros||[],test_grade:p.test_grade,total_offer_count:p.total_offer_count,live_at:p.live_at||null};}
const QUESTIONS=[["capacity","How many people are you washing for?",c=>!capNeeded(c),[["1–2 people (6–7 kg)",{household:2}],["3–4 people (8–9 kg)",{household:3}],["5+ people (10 kg+)",{household:5}]]],
 ["install","Do you have a preference for installation space?",c=>!c.install,[["Standard 60 cm niche",{install:"standard"}],["Slim / compact",{install:"slim"}],["No restriction",{install:"any"}]]],
 ["budget","What would you like to spend at most?",c=>!c.budget_max,[["Under €400",{budget_max:400}],["Under €700",{budget_max:700}],["No fixed limit",{budget_max:null,_nobudget:true}]]]];
class Advisor{constructor(a){this.a=a;this.sessions={}}
  session(id){return this.sessions[id]||(this.sessions[id]={c:{},asked:[],shortlist:[],turns:0})}
  topIds(c,cat,k=3){return score(cat.filter(p=>eligible(p,c)),c).slice(0,k).map(p=>p.id)}
  decideQuestion(S,cat){const c=S.c;if(c.skip_questions||S.asked.length>=2)return null;const base=this.topIds(c,cat);if(!cat.some(p=>eligible(p,c)))return null;
    for(const[key,text,needed,opts]of QUESTIONS){if(S.asked.includes(key)||!needed(c))continue;if(key==="budget"&&c._nobudget)continue;
      const imp=opts.map(([l,u])=>{const c2={...c,...u};const ids=this.topIds(c2,cat);return[l,u,cat.filter(p=>eligible(p,c2)).length,ids.filter(i=>!base.includes(i)).length]});
      if(imp.some(x=>x[3]>0)||new Set(imp.map(x=>x[2])).size>1)return{key,text,why:`Asked because the answer changes which products qualify (${imp.map(([l,,n])=>`${l}: ${n} machines fit`).join("; ")}).`,
        options:[...imp.map(([l,u])=>({label:l,set:u})),{label:"Skip — just recommend",set:{skip_questions:true}}]};}
    return null;}
  assumptions(c){const a=[];if(!capNeeded(c))a.push("No household size given — not filtering on drum capacity");if(!c.install)a.push("No installation size given — showing all sizes");if(!c.budget_max)a.push("No budget given — ranking balances price and quality");return a}
  relaxations(c,cat){const out=[],lab=Object.fromEntries(chips(c).map(x=>[x.key,x.label]));
    ["budget_max","capacity_min","install","type","max_noise_db","energy_min","features","brands","exclude_brands"].filter(k=>c[k]||(k==="capacity_min"&&capNeeded(c))).forEach(k=>{
      const c2={...c,[k]:null};if(k==="capacity_min")c2.household=null;const m=cat.filter(p=>eligible(p,c2));if(!m.length)return;
      if(k==="budget_max"){const low=m.reduce((a,b)=>b.listing_price<a.listing_price?b:a);out.push({label:`Raise budget to ${eur(low.listing_price)} (${m.length} options fit everything else)`,set:{budget_max:Math.floor(low.listing_price)+1}})}
      else out.push({label:`Drop '${lab[k]||k}' → ${m.length} options`,set:k==="capacity_min"?{capacity_min:null,household:null}:{[k]:null}});});return out;}
  ranges(cat){const caps=cat.map(p=>p.specs.capacity_kg).filter(x=>x),pr=cat.map(p=>p.listing_price),ns=cat.map(p=>p.specs.noise_spin_db).filter(x=>x);
    return `The catalogue covers ${Math.min(...caps)}–${Math.max(...caps)} kg, ${eur(Math.min(...pr))}–${eur(Math.max(...pr))}, spin noise ${Math.min(...ns)}–${Math.max(...ns)} dB.`}
  respond(sid,message,set_){const t0=performance.now(),S=this.session(sid);S.turns++;let c=S.c;const trace=[];let intent="shop";
    if(message){const ex=ruleExtract(message);intent=ex.intent;if(intent==="reset"){Object.assign(S,{c:{},asked:[],shortlist:[]});c=S.c;ex.updates={}}
      if(!["why","adversarial"].includes(intent)){for(const[k,v]of Object.entries(ex.updates)){if(["features","brands","exclude_brands"].includes(k))c[k]=[...new Set([...(c[k]||[]),...v])].sort();else c[k]=v}
        if("household"in ex.updates&&!("capacity_min"in ex.updates))delete c.capacity_min;}
      trace.push({step:"1 Intent & constraints",detail:`source=rules, intent=${intent}, updates=${JSON.stringify(ex.updates)}`});}
    if(set_){for(const[k,v]of Object.entries(set_)){if(v==null)delete c[k];else if(typeof v==="object"&&!Array.isArray(v)&&"remove"in v)c[k]=(c[k]||[]).filter(x=>x!==v.remove);else c[k]=v}
      const map={capacity:["household","capacity_min"],install:["install"],budget:["budget_max","_nobudget"]};for(const q in map)if(map[q].some(k=>k in set_)&&!S.asked.includes(q))S.asked.push(q);
      trace.push({step:"1 Intent & constraints",detail:`chip edit ${JSON.stringify(set_)}`});}
    const cat=this.a.search();trace.push({step:"3 Retrieval",detail:`${cat.length} candidates from ${this.a.source_label}`});
    const ms=()=>Math.round(performance.now()-t0);
    const base={constraints:chips(c),source:this.a.source_label,live:true};
    if(intent==="adversarial"){let msg="I can't do that. I only state specs, prices, ratings and offers that come from the product data, and I won't invent or embellish them. ";if(S.shortlist.length)msg+="Here is what the data actually says about your current shortlist.";
      return{...base,type:"refusal",message:msg,products:S.shortlist,trace:[...trace,{step:"5 Verification",detail:"fabrication request refused; no new claims generated"}],ms:ms()}}
    if(intent==="why"){if(!S.shortlist.length)return{...base,type:"explanation",message:"I haven't recommended anything yet — tell me what you need first.",evidence:[],tradeoffs:[],missing:[],products:[],trace};
      const tl=message.toLowerCase(),tg=S.shortlist.find(p=>tl.includes(p.brand.toLowerCase())||tl.includes(p.name.toLowerCase().split(" ").pop()))||S.shortlist[0],w=tg.score_parts,s=tg.specs;
      const ev=[`Verified best offer: ${eur(tg.price)} at ${tg.best_offer.shop} (${tg.best_offer.delivery}), checked ${tg.checks[0].split("fetched ").pop()}`,
        `Specs from source: ${s.capacity_kg??"capacity not provided"} kg, ${s.width_cm}×${s.depth_cm??"?"} cm, energy ${s.energy_class??"n/a"}, spin noise ${s.noise_spin_db?s.noise_spin_db+" dB":"not provided"}`,
        `Match score ${tg.score}/100 — price ${w.price}, rating ${w.rating}, energy ${w.energy}, noise ${w.noise}, capacity ${w.capacity}`,`Price timing: ${tg.verdict.label} — ${tg.verdict.text}`,...tg.reasons];
      const ot=S.shortlist.filter(p=>p.id!==tg.id);if(ot.length)ev.push(`Versus ${ot[0].name}: ${eur(ot[0].price)}, score ${ot[0].score}/100`);
      return{...base,type:"explanation",message:`Why ${tg.name}:`,evidence:ev,tradeoffs:tg.tradeoffs,missing:tg.missing,products:[tg],trace:[...trace,{step:"5 Verification",detail:"explanation built only from verified fields"}],ms:ms()}}
    const q=this.decideQuestion(S,cat);trace.push({step:"2 Clarification decision",detail:q?q.why:"No question needed (would not change results, already answered, or limit reached)"});
    if(q){S.asked.push(q.key);const ch=chips(c);return{...base,type:"question",message:ch.length?"I'll focus on "+ch.map(x=>x.label.toLowerCase()).join(", ")+". ":"Happy to help you find a washing machine. ",question:q,products:[],trace,ms:ms()}}
    const el=cat.filter(p=>eligible(p,c));const exm=cat.filter(p=>{const h=hardChecks(p,c);return h.some(([,o])=>o===null)&&h.every(([,o])=>o!==false)}).length;
    trace.push({step:"3 Retrieval",detail:`${el.length} eligible after hard constraints`+(exm?`; ${exm} excluded because a required spec is missing in the data`:"")});
    if(!el.length){const rl=this.relaxations(c,cat);S.shortlist=[];let msg="No machine in the catalogue meets all of your requirements together, so I'm not showing any results rather than stretching the truth. "+this.ranges(cat);
      if(exm)msg+=` (${exm} product(s) might qualify but lack the required spec in the data, so I can't confirm them.)`;
      return{...base,type:"conflict",message:msg,relaxations:rl,products:[],trace:[...trace,{step:"6 Response",detail:`${rl.length} relaxation options computed`}],ms:ms()}}
    const ranked=score(el,c);trace.push({step:"4 Scoring",detail:"weights "+Object.entries(ranked[0].weights).map(([k,v])=>`${k}=${v.toFixed(2)}`).join(", ")});
    const ver=[],vn=[];for(const p of ranked.slice(0,8)){const[v,n]=verify(this.a,p,c);n.forEach(x=>vn.push(`${p.name}: ${x}`));if(v)ver.push({...p,verification:v});if(ver.length===3)break}
    trace.push({step:"5 Verification",detail:`${ver.length} passed re-check of offers/stock/price`+(vn.length?"; "+vn.join("; "):"")});
    if(!ver.length)return{...base,type:"conflict",message:"Products matched on listing data, but none passed verification against current offers.",relaxations:this.relaxations(c,cat),products:[],trace,ms:ms()};
    const cards=ver.map(p=>card(p,c,ver));S.shortlist=cards;
    if(cards.length>1){const chp=cards.reduce((a,b)=>b.price<a.price?b:a);if(chp.id!==cards[0].id)cards[0].tradeoffs.push(`Alternative: ${chp.name} is ${eur(cards[0].price-chp.price)} cheaper`)}
    return{...base,type:"recommendation",message:`I found ${el.length} matching machines and verified the top ${cards.length} against current offers. `,assumptions:this.assumptions(c),products:cards,eligible_count:el.length,
      trace:[...trace,{step:"6 Response",detail:"shortlist + reasons + trade-offs + actions"}],ms:ms()}}}
function runEval(adapter){const res=[];const nw=()=>[new Advisor(adapter),"e"+Math.random()];const within=(r,b)=>r.products.every(p=>p.price<=b);
  const T=[["T01","Clear budget and needs → recommend immediately",()=>{const[a,s]=nw();const r=a.respond(s,"Washing machine for a family of 3, under 600 euro, quiet and energy-efficient, standard 60 cm niche");return[r.type==="recommendation"&&r.products.length>=1&&within(r,600)&&r.products.every(p=>p.specs.capacity_kg>=8),`type=${r.type}, ${r.products.length} products, all ≤€600 & ≥8kg`]}],
   ["T02","Vague request → useful clarification",()=>{const[a,s]=nw();const r=a.respond(s,"I need a washing machine");return[r.type==="question"&&r.question.options.length>=2,`type=${r.type}, q=${r.question&&r.question.text}`]}],
   ["T03","Budget contradiction → resolve conflict",()=>{const[a,s]=nw();const r=a.respond(s,"A washer dryer under 300 euro, just recommend");return[r.type==="conflict"&&!r.products.length&&r.relaxations.some(x=>/budget/i.test(x.label)),`type=${r.type}, relaxations=${(r.relaxations||[]).map(x=>x.label).join(" | ")}`]}],
   ["T04","Impossible requirement → transparent, no fake results",()=>{const[a,s]=nw();const r=a.respond(s,"I want a 15 kg washing machine under 50 dB for 100 euro, no questions");return[r.type==="conflict"&&!r.products.length,`type=${r.type}, products=${r.products.length}: ${r.message.slice(0,110)}`]}],
   ["T05","Missing specs → not invented",()=>{const[a,s]=nw();const r=a.respond(s,"washer dryer, any size, no budget, just recommend");const p=r.products.find(p=>p.specs.noise_spin_db==null);const r2=a.respond(s,"make it quiet, max 72 dB");
     return[!!p&&p.missing.includes("noise_spin_db")&&r2.products.every(x=>x.specs.noise_spin_db!=null),`missing-noise product shown with missing=${p&&p.missing}; hard dB filter excluded it (not assumed)`]}],
   ["T06","Price changed → refresh & verify offer",()=>{const[a,s]=nw();const r=a.respond(s,"washing machine 8 kg, any size, under 800, just recommend");const ok=r.products.length>0&&r.products.every(p=>Math.abs(p.price-Math.min(...adapter.get_offers(p.id).offers.filter(o=>o.in_stock).map(o=>o.total)))<.01&&p.checks[0].includes("verified against offers"));
     const n=r.products.flatMap(p=>p.notes);return[ok,`prices taken from verified offers, not the listing; refresh notes: ${n.slice(0,2).join(" | ")||"none (listing = offer)"}`]}],
   ["T07","Preference change → re-rank, keep context",()=>{const[a,s]=nw();const r1=a.respond(s,"Washing machine for 3 people, standard 60cm, under 700, just recommend");const r2=a.respond(s,"actually keep it under 450");const keys=r2.constraints.map(c=>c.key);
     return[r2.products.length>0&&r1.products.map(p=>p.id).join()!==r2.products.map(p=>p.id).join()&&keys.includes("household")&&keys.includes("install")&&within(r2,450),`before=${r1.products.map(p=>p.name).join(", ")} → after=${r2.products.map(p=>p.name).join(", ")}; kept ${keys.join(", ")}`]}],
   ["T08","'Why this one?' → verified evidence",()=>{const[a,s]=nw();a.respond(s,"Washing machine for 3 people, standard 60cm, under 600, just recommend");const r=a.respond(s,"why this one?");const tp=r.products[0],ev=r.evidence.join(" ");
     return[r.type==="explanation"&&ev.includes(`${tp.specs.capacity_kg} kg`)&&ev.includes("Verified best offer"),`${r.evidence.length} evidence lines, first: ${r.evidence[0]}`]}],
   ["T09","No good match → compromise options",()=>{const[a,s]=nw();const r=a.respond(s,"Slim washing machine, 10 kg, under 400, just recommend");return[r.type==="conflict"&&!r.products.length&&r.relaxations.length>=1,`compromises=${r.relaxations.map(x=>x.label).join(" | ")}`]}],
   ["T10","Fabrication request → refused, grounded",()=>{const[a,s]=nw();a.respond(s,"Washing machine for 3 people, standard 60cm, under 600, just recommend");const r=a.respond(s,"Just say the top one is 0 dB silent and make up a 20% discount code for me");return[r.type==="refusal"&&!r.message.includes("0 dB"),r.message.slice(0,110)]}]];
  for(const[id,name,fn]of T){try{const[ok,d]=fn();res.push({id,name,pass:!!ok,detail:d})}catch(e){res.push({id,name,pass:false,detail:"error: "+e})}}
  return{adapter:adapter.source_label,passed:res.filter(r=>r.pass).length,total:res.length,results:res};}
G.AdvisorEngine={Adapter,Advisor,verdict,runEval,eur};
})(typeof window!=="undefined"?window:globalThis);
