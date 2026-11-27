// Browser-only API shim: serves /api/* from the in-page engine (no backend, no keys).
(function(){const E=window.AdvisorEngine,adapter=new E.Adapter(window.IDEALO_SNAPSHOT),advisor=new E.Advisor(adapter);window.__adapter=adapter;window.__advisor=advisor;
const KEY="idealo_advisor_events";const load=()=>{try{return JSON.parse(localStorage.getItem(KEY)||"[]")}catch(e){return[]}};
const log=(session,event,props)=>{const ev=load();ev.push({ts:new Date().toISOString().slice(0,19),session,event,...(props||{})});localStorage.setItem(KEY,JSON.stringify(ev.slice(-2000)))};
const J=o=>Promise.resolve(new Response(JSON.stringify(o),{headers:{"Content-Type":"application/json"}}));const orig=window.fetch.bind(window);
window.fetch=function(url,opt){const u=String(url);if(!u.startsWith("/api/")||u.startsWith("/api/public/"))return orig(url,opt);const body=opt&&opt.body?JSON.parse(opt.body):{};
 if(u==="/api/meta")return J({source:adapter.source_label,live:true,llm:"rule-based parser (in-browser)"});
 if(u==="/api/chat"){const sid=body.session_id||"s"+Math.random();const r=advisor.respond(sid,body.message,body.set);r.session_id=sid;log(sid,"advisor_response",{type:r.type,n_products:(r.products||[]).length,ms:r.ms});
  (r.products||[]).forEach(p=>log(sid,"product_impression",{id:p.id}));if(r.question)log(sid,"chip_impression",{n:r.question.options.length});return J(r)}
 if(u.startsWith("/api/offers/")){const id=u.split("/").pop(),o=adapter.get_offers(id),h=adapter.get_price_history(id),st=o.offers.filter(x=>x.in_stock);
  return J({...o,history:h,verdict:E.verdict(h,st.length?Math.min(...st.map(x=>x.price)):null),source:adapter.source_label})}
 if(u==="/api/event"){log(body.session_id,body.event,body.props);return J({ok:true})}
 if(u==="/api/kpis"){const ev=load(),c={};ev.forEach(e=>c[e.event]=(c[e.event]||0)+1);const sess=new Set(ev.filter(e=>e.event==="advisor_start").map(e=>e.session));
  const dec=new Set(ev.filter(e=>["offer_click","compare_open"].includes(e.event)).map(e=>e.session));const r=(a,b)=>b?Math.round(a/b*1000)/1000:null;
  return J({counts:c,sessions:sess.size,kpis:{"Quick-chip CTR (chip clicks ÷ chip impressions)":r(c.chip_click||0,c.chip_impression||0),"CPC CTR (product clicks ÷ product impressions)":r((c.product_click||0)+(c.offer_click||0),c.product_impression||0),
   "Qualified Shopping Decision Rate (sessions with offer/compare ÷ advisor sessions)":r([...dec].filter(x=>sess.has(x)).length,sess.size)},recent:ev.slice(-30).reverse()})}
 if(u==="/api/eval")return J(E.runEval(adapter));return J({error:"unknown"})};})();
