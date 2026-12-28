"use strict";
/* VERITAS dashboard. Plain JS + SVG, no external libraries, works offline. */
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num=(v,d=1)=>Number(v||0).toFixed(d);
const safeUrl=u=>/^https:\/\/github\.com\//.test(u||"")?u:"#";
const date=iso=>{const t=Date.parse(iso);return isNaN(t)?"-":new Date(t).toISOString().slice(0,10)};
/* reports saved by older versions have literal \\n instead of line breaks in diffs */
const fixNl=s=>{s=String(s??"");return s.includes("\n")?s:s.replace(/\\n/g,"\n")};
const trunc=(s,n)=>{s=String(s??"");return s.length>n?s.slice(0,n-1)+"…":s};
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;

/* file-pair strength bands (by the pair's combined score) */
const BANDS=[{key:"dup",label:"Near-identical",min:85,color:"#b3402f"},{key:"strong",label:"Strong",min:65,color:"#d9822b"},{key:"mod",label:"Moderate",min:40,color:"#d4b13a"},{key:"weak",label:"Weak",min:0,color:"#3f9b86"}];
const bandOf=v=>BANDS.find(b=>v>=b.min)||BANDS[3];
const SCORE_COLOR={low:"#2f8f6f",moderate:"#d4b13a",high:"#d9822b",duplicate:"#b3402f",unknown:"#9aa7a1"};
const METRICS=[["token_sequence","Token sequence"],["normalized_logic","Normalized logic"],["identifier_overlap","Identifier overlap"],["minilm_similarity","MiniLM"],["graphcodebert_similarity","GraphCodeBERT"],["combined","Combined"]];

let R=null,CANDS=[],ALL=[],REVIEWS=new Map(),A={};
const S={tab:"overview",sel:-1,band:"",min:0,q:"",sort:{key:"combined",dir:-1},thr:60,barSort:"score",open:new Set(),llmFilter:""};

/* ---------------- scoring fallback (mirror of app/services/scoring.py for older reports) ---------------- */
function assessment(r){
 const a=r.assessment||{};if("authenticity_score" in a)return a;
 const ok=(r.candidates||[]).filter(c=>!c.error&&(c.matches||[]).length),ms=(r.similarity_window||{}).model_status||{};
 const loaded=["minilm","graphcodebert"].filter(k=>String(ms[k]||"").startsWith("loaded"));
 const files=(r.target||{}).files_analysed||0;let pts=(ok.length>=3)+(ok.length>=6)+loaded.length+(files>=5);
 const why=[`${ok.length} candidate(s) compared successfully`,loaded.length?"Embedding models used: "+loaded.join(", "):"No embedding models loaded (lexical only)",`${files} source file(s) analysed`];
 const conf=pts>=4?"High":pts>=2?"Medium":"Low",W={top1:.5,top3:.2,peak:.3};
 if(!ok.length)return{...a,authenticity_score:null,band:"Insufficient evidence",band_key:"unknown",components:{},weights:W,confidence:"Low",confidence_reasons:why};
 const sc=ok.map(c=>c.score||0).sort((x,y)=>y-x),top1=sc[0],t3=sc.slice(0,3),top3=t3.reduce((x,y)=>x+y,0)/t3.length;
 const peak=Math.max(...ok.flatMap(c=>c.matches.map(m=>m.metrics.combined))),ov=W.top1*top1+W.top3*top3+W.peak*peak;
 const s=Math.round(Math.max(0,Math.min(100,100-ov))*10)/10,b=s>=70?["low","Low overlap"]:s>=45?["moderate","Moderate overlap"]:s>=20?["high","High overlap"]:["duplicate","Near-duplicate"];
 return{...a,authenticity_score:s,overlap_index:Math.round(ov*10)/10,band_key:b[0],band:b[1],components:{top1,top3,peak},weights:W,confidence:conf,confidence_reasons:why};
}

/* ---------------- tooltip ---------------- */
const tip=$("#tip");
function placeTip(e){const w=tip.offsetWidth,h=tip.offsetHeight;let x=e.clientX+14,y=e.clientY+14;if(x+w>innerWidth-8)x=e.clientX-w-14;if(y+h>innerHeight-8)y=e.clientY-h-14;tip.style.left=Math.max(4,x)+"px";tip.style.top=Math.max(4,y)+"px"}
document.addEventListener("mousemove",e=>{const t=e.target.closest&&e.target.closest("[data-tip]");if(!t){tip.hidden=true;return}tip.textContent=t.dataset.tip;tip.hidden=false;placeTip(e)});
document.addEventListener("mouseleave",()=>tip.hidden=true);
document.addEventListener("scroll",()=>tip.hidden=true,true);

/* ---------------- chart builders ---------------- */
const pt=(cx,cy,r,a)=>[cx+r*Math.cos(a),cy+r*Math.sin(a)];
function gaugeSVG(score,key){
 const cx=110,cy=104,r=82,col=SCORE_COLOR[key]||SCORE_COLOR.unknown,C=Math.PI*r;
 const P=v=>{const a=Math.PI*(1-v/100);return[cx+r*Math.cos(a),cy-r*Math.sin(a)]};
 const arc=(v1,v2,rr=r)=>{const a1=Math.PI*(1-v1/100),a2=Math.PI*(1-v2/100);return`M${cx+rr*Math.cos(a1)} ${cy-rr*Math.sin(a1)} A${rr} ${rr} 0 0 1 ${cx+rr*Math.cos(a2)} ${cy-rr*Math.sin(a2)}`};
 const zones=[[0,20,"duplicate"],[20,45,"high"],[45,70,"moderate"],[70,100,"low"]].map(z=>`<path class="g-zone" d="${arc(z[0],z[1],r+15)}" stroke="${SCORE_COLOR[z[2]]}" opacity=".85"/>`).join("");
 const ticks=[0,20,45,70,100].map(v=>{const a=Math.PI*(1-v/100);return`<text class="g-tick" x="${cx+(r+27)*Math.cos(a)}" y="${cy-(r+27)*Math.sin(a)+3}">${v}</text>`}).join("");
 const label=score==null?"n/a":num(score);
 return`<svg class="gauge" viewBox="-14 0 248 128" role="img" aria-label="Authenticity score ${esc(label)} out of 100">${zones}${ticks}
  <path class="g-track" d="${arc(0,100)}"/>
  <path id="g-arc" class="g-arc" d="${arc(0,100)}" stroke="${col}" style="stroke-dasharray:${C};stroke-dashoffset:${reduced||score==null?C*(1-(score||0)/100):C}" data-off="${C*(1-(score||0)/100)}"/>
  <text id="g-num" class="g-num" x="${cx}" y="${cy-14}" data-v="${score==null?"":score}">${reduced||score==null?label:"0.0"}</text>
  <text class="g-sub" x="${cx}" y="${cy+4}">out of 100</text></svg>`;
}
function animateGauge(){
 const arc=$("#g-arc"),n=$("#g-num");if(!arc||reduced||n.dataset.v==="")return;
 requestAnimationFrame(()=>{arc.style.strokeDashoffset=arc.dataset.off});
 const target=+n.dataset.v,t0=performance.now();
 (function step(t){const k=Math.min(1,(t-t0)/1000),e=1-Math.pow(1-k,3);n.textContent=num(target*e);if(k<1)requestAnimationFrame(step)})(t0);
}
function donutSVG(data,o){
 const size=240,cx=120,cy=120,r=82,w=32,total=data.reduce((s,d)=>s+d.value,0);
 if(!total)return`<div class="empty">No data to chart.</div>`;
 const live=data.filter(d=>d.value>0);let a=-Math.PI/2;const out=live.map(d=>{
  const frac=d.value/total,sweep=frac*2*Math.PI,gap=live.length>1?Math.min(.035,sweep*.25):0,a0=a+gap/2,a1=a+sweep-gap/2;a+=sweep;
  let path;if(frac>.9999)path=`M${cx} ${cy-r} A${r} ${r} 0 1 1 ${cx-.01} ${cy-r}`;
  else{const[x0,y0]=pt(cx,cy,r,a0),[x1,y1]=pt(cx,cy,r,a1);path=`M${x0} ${y0} A${r} ${r} 0 ${a1-a0>Math.PI?1:0} 1 ${x1} ${y1}`}
  const act=d.act?` data-act="${d.act}" data-v="${esc(d.v)}" role="button" tabindex="0"`:"";
  return`<path class="slice" d="${path}" fill="none" stroke="${d.color}" stroke-width="${w}"${act} data-tip="${esc(d.tip)}" data-big="${esc(d.big)}" data-sub="${esc(d.sub)}" aria-label="${esc(d.tip.replace(/\n/g,", "))}"/>`}).join("");
 return`<svg class="donut" viewBox="0 0 ${size} ${size}" data-big="${esc(o.big)}" data-sub="${esc(o.sub)}" role="group" aria-label="${esc(o.label)}">${out}<text class="d-big" x="${cx}" y="${cy+4}">${esc(o.big)}</text><text class="d-sub" x="${cx}" y="${cy+22}">${esc(o.sub)}</text></svg>`;
}
/* centre label follows hover / keyboard focus */
function setCentre(slice,on){const svg=slice.closest(".donut");if(!svg)return;const src=on?slice:svg;$(".d-big",svg).textContent=src.dataset.big;$(".d-sub",svg).textContent=src.dataset.sub}
document.addEventListener("mouseover",e=>{const s=e.target.closest&&e.target.closest(".slice");if(s)setCentre(s,true)});
document.addEventListener("mouseout",e=>{const s=e.target.closest&&e.target.closest(".slice");if(s)setCentre(s,false)});
document.addEventListener("focusin",e=>{const s=e.target.closest&&e.target.closest(".slice");if(s)setCentre(s,true)});
document.addEventListener("focusout",e=>{const s=e.target.closest&&e.target.closest(".slice");if(s)setCentre(s,false)});

function radarSVG(axes,series){
 const cx=190,cy=160,Rr=100,n=axes.length,ang=i=>-Math.PI/2+i*2*Math.PI/n,P=(i,v)=>pt(cx,cy,Rr*v/100,ang(i));
 const rings=[25,50,75,100].map(l=>`<polygon class="r-ring" points="${axes.map((_,i)=>P(i,l).join(",")).join(" ")}"/>`).join("");
 const lines=axes.map((_,i)=>{const[x,y]=P(i,100);return`<line class="r-axis" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`}).join("");
 const labs=axes.map((ax,i)=>{const[x,y]=pt(cx,cy,Rr+18,ang(i)),c=Math.cos(ang(i));return`<text class="r-lab" x="${x}" y="${y+4}" text-anchor="${Math.abs(c)<.2?"middle":c>0?"start":"end"}">${esc(ax.label)}</text>`}).join("");
 const polys=series.map(s=>{const pts=s.values.map((v,i)=>P(i,v||0).join(",")).join(" ");
  const dots=s.values.map((v,i)=>{const[x,y]=P(i,v||0);return`<circle class="r-dot" cx="${x}" cy="${y}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="1.5" data-tip="${esc(s.name+"\n"+axes[i].label+": "+num(v)+"%")}"/>`}).join("");
  return`<polygon points="${pts}" fill="${s.color}" fill-opacity="${s.fill}" stroke="${s.color}" stroke-width="2" ${s.dash?'stroke-dasharray="5 4"':""}/>${dots}`}).join("");
 return`<svg class="radar" viewBox="0 0 380 320" role="img" aria-label="Metric profile radar chart">${rings}${lines}${polys}${labs}</svg>`;
}
const mean=(arr,k)=>{const v=arr.map(p=>p.m[k]).filter(x=>typeof x==="number");return v.length?v.reduce((a,b)=>a+b,0)/v.length:null};

/* ---------------- data prep ---------------- */
function prep(r){
 R=r;CANDS=r.candidates||[];A=assessment(r);ALL=[];REVIEWS=new Map();
 CANDS.forEach((c,ci)=>(c.matches||[]).forEach(m=>ALL.push({ci,repo:c.full_name,t:m.target_file,c:m.candidate_file,m:m.metrics||{}})));
 (r.restructuring_window?.reviews||[]).forEach((x,i)=>REVIEWS.set(x.repository+"|"+x.target_file+"|"+x.candidate_file,i));
 Object.assign(S,{tab:"overview",sel:-1,band:"",min:0,q:"",sort:{key:"combined",dir:-1},thr:60,barSort:"score",open:new Set(),llmFilter:""});
}
const modelsUsed=()=>{const ms=R.similarity_window?.model_status||{};return["minilm","graphcodebert"].filter(k=>String(ms[k]||"").startsWith("loaded"))};
const availMetrics=()=>METRICS.filter(([k])=>ALL.some(p=>typeof p.m[k]==="number"));

/* ---------------- renderers ---------------- */
function render(r){
 prep(r);
 $("#results").hidden=false;$("#title").textContent=r.target.full_name||"Repository";
 $("#demo-banner").hidden=!r.demo;
 const t=r.target,chips=[t.language,`${t.files_analysed||0} files analysed`,`created ${date(t.created_at)}`,`last push ${date(t.pushed_at)}`,t.stargazers_count!=null?`★ ${t.stargazers_count}`:""].filter(Boolean);
 $("#chips").innerHTML=chips.map(c=>`<span class="chip">${esc(c)}</span>`).join("");
 const pdf=$("#pdf"),js=$("#json");
 if(r.demo){pdf.hidden=js.hidden=true}else{pdf.hidden=js.hidden=false;pdf.href="/api/reports/"+r.id+"/pdf";js.href="/api/reports/"+r.id+"/json"}
 renderOverview();renderExplore();renderProvenance();renderLLM();renderMethod();
 go("overview",false);$("#results").scrollIntoView({behavior:reduced?"auto":"smooth"});
}
function go(tab,scroll=true){
 S.tab=tab;$$(".panel").forEach(p=>p.hidden=p.id!==tab);
 $$(".tabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.v===tab)));
 if(tab==="overview")animateOverview();
 if(scroll)$(".tabs").scrollIntoView({behavior:reduced?"auto":"smooth",block:"start"});
}
function strengthData(){
 return BANDS.map(b=>{const n=ALL.filter(p=>bandOf(p.m.combined||0).key===b.key).length;
  return{key:b.key,label:b.label,range:b.min?`≥ ${b.min}%`:"< 40%",value:n,color:b.color}});
}
function renderOverview(){
 const sd=strengthData(),totalPairs=ALL.length;
 const sorted=CANDS.map((c,i)=>({c,i})).filter(x=>(x.c.score||0)>0).sort((a,b)=>b.c.score-a.c.score);
 const top=sorted.slice(0,6),rest=sorted.slice(6),palette=["#176b5b","#3f9b86","#d9822b","#b3402f","#6d5bb3","#4a78b5"];
 const shareData=top.map((x,k)=>({value:x.c.score,color:palette[k],act:"cand",v:x.i,tip:`${x.c.full_name}\nSimilarity ${num(x.c.score)}%\nClick to explore`,big:num(x.c.score)+"%",sub:trunc(x.c.full_name,22),label:x.c.full_name}));
 if(rest.length){const v=rest.reduce((s,x)=>s+x.c.score,0);shareData.push({value:v,color:"#b9c4be",tip:`${rest.length} other candidates\nCombined signal ${num(v)}`,big:String(rest.length),sub:"others",label:"others"})}
 const shareTotal=sorted.reduce((s,x)=>s+x.c.score,0);
 const shareDonut=donutSVG(shareData,{big:String(sorted.length),sub:"candidates with signal",label:"Share of similarity signal by candidate"});
 const legendShare=shareData.map(d=>`<${d.act?`button data-act="cand" data-v="${esc(d.v)}"`:"div class='lg-static' style='display:flex;gap:8px;padding:5px 6px;font-size:13px'"}><i class="sw" style="background:${d.color};width:12px;height:12px;flex:none;margin-top:4px"></i><span>${esc(trunc(d.label,30))}</span><span class="n" style="margin-left:auto;color:#687570">${shareTotal?num(d.value/shareTotal*100,0):0}%</span></${d.act?"button":"div"}>`).join("");
 const sc=A.authenticity_score,key=A.band_key||"unknown",comps=A.components||{},W=A.weights||{top1:.5,top3:.2,peak:.3};
 const compRows=[["top1","Top candidate"],["top3","Top-3 average"],["peak","Strongest file"]].map(([k,l])=>comps[k]==null?"":`<div class="comp"><span>${l}</span><span class="mini"><i style="width:${Math.min(100,comps[k])}%;background:${bandOf(comps[k]).color}"></i></span><span>${num(comps[k])}%</span></div>`).join("");
 const flagged=ALL.filter(p=>(p.m.combined||0)>=S.thr).length;
 const best=sorted[0];
 $("#overview").innerHTML=`
 <div class="grid">
  <div class="card w4 hero">
   <h3>Authenticity score</h3>
   ${gaugeSVG(sc,key)}
   <div class="band" style="color:${SCORE_COLOR[key]||"inherit"}">${esc(A.band||"")}</div>
   <span class="pill ${esc(A.confidence)}" data-tip="${esc("Evidence confidence is "+A.confidence+":\n• "+(A.confidence_reasons||[]).join("\n• "))}">Evidence confidence: ${esc(A.confidence)}</span>
   ${sc==null?`<p class="disclaimer">No candidate could be compared, so no score can be given.</p>`:`
   <details class="how"><summary>How is this calculated?</summary>
    <p style="margin:8px 0">Authenticity = 100 − overlap, where overlap = ${W.top1*100}% × top candidate + ${W.top3*100}% × top-3 average + ${W.peak*100}% × strongest single file match.</p>
    ${compRows}<div class="comp"><span><b>Overlap</b></span><span></span><span><b>${num(A.overlap_index)}</b></span></div>
   </details>`}
   <p class="disclaimer">A heuristic index to prioritise human review. It is not a verdict about originality or authorship.</p>
  </div>
  <div class="card w4">
   <h3>Match strength <small>top file pairs</small></h3>
   ${donutSVG(sd.map(d=>({value:d.value,color:d.color,act:"band",v:d.key,tip:`${d.label} (${d.range})\n${d.value} file pair${d.value===1?"":"s"}\nClick to list them`,big:String(d.value),sub:d.label+" pairs",label:d.label})),{big:String(totalPairs),sub:"file pairs",label:"Distribution of file-pair match strength"})}
   <div class="legend">${sd.map(d=>`<button data-act="band" data-v="${d.key}"><i class="sw" style="background:${d.color}"></i>${d.label} <span class="muted">${d.range}</span><span class="n">${d.value}</span></button>`).join("")}</div>
   <div class="slider"><label for="thr">Flag pairs ≥</label><input id="thr" type="range" min="10" max="95" step="5" value="${S.thr}"><b id="thrv">${S.thr}%</b></div>
   <div class="flagline" id="flagline"></div>
  </div>
  <div class="card w4">
   <h3>Who contributes the signal <small>click a slice</small></h3>
   ${shareDonut}
   <div class="legend">${legendShare}</div>
  </div>
  <div class="card w12">
   <h3>Candidate similarity <small>click a bar to explore</small></h3>
   <div class="sortbar"><label for="bsort">Sort by</label><select id="bsort"><option value="score">Similarity</option><option value="stars">Stars</option><option value="name">Name</option></select>
   <span>${best?`Most similar: <b>${esc(best.c.full_name)}</b> (${num(best.c.score)}%)`:"No candidate produced a similarity signal."}</span></div>
   <div class="bars" id="bars"></div>
  </div>
 </div>
 <div class="warn">Similarity indicates resemblance, not plagiarism. Check the matched source, licences and context before drawing conclusions.</div>`;
 $("#bsort").value=S.barSort;renderBars();updateFlag();
}
function renderBars(){
 const items=CANDS.map((c,i)=>({c,i}));
 if(S.barSort==="stars")items.sort((a,b)=>(b.c.stars||0)-(a.c.stars||0));else if(S.barSort==="name")items.sort((a,b)=>a.c.full_name.localeCompare(b.c.full_name));else items.sort((a,b)=>(b.c.score||0)-(a.c.score||0));
 $("#bars").innerHTML=items.map(({c,i})=>{const s=c.score||0,col=c.error?"#b3402f":bandOf(s).color;
  return`<button class="bar-row ${c.error?"err":""}" data-act="cand" data-v="${i}" data-tip="${esc(c.error?c.full_name+"\nCould not be compared:\n"+c.error:c.full_name+"\nSimilarity "+num(s)+"%\n"+(c.matches||[]).length+" matched files\n★ "+(c.stars||0))}"><span class="bar-name">${esc(c.full_name)}</span><span class="bar-track"><i style="--w:${Math.max(s,c.error?0:.5)}%;background:${col}"></i></span><span class="bar-val">${c.error?"failed":num(s)+"%"}</span></button>`}).join("")||`<div class="empty">No candidates were retrieved.</div>`;
 requestAnimationFrame(()=>requestAnimationFrame(()=>$("#bars")?.classList.add("in")));
}
function animateOverview(){animateGauge()}
function updateFlag(){
 const n=ALL.filter(p=>(p.m.combined||0)>=S.thr).length,el=$("#flagline");if(!el)return;
 el.innerHTML=ALL.length?`<b>${n}</b> of ${ALL.length} file pairs are at or above ${S.thr}% (${num(n/ALL.length*100,0)}%).${n?`<button class="ghost" data-act="flagged">View them</button>`:""}`:"No file pairs to flag.";
}

/* ----- explore ----- */
function renderExplore(){
 const items=[`<button data-act="select" data-v="-1" aria-pressed="${S.sel===-1}"><span class="nm">All candidates</span><span class="sc">${ALL.length}</span></button>`]
  .concat(CANDS.map((c,i)=>`<button data-act="select" data-v="${i}" aria-pressed="${S.sel===i}" data-tip="${esc(c.full_name)}"><span class="nm">${esc(c.full_name)}</span><span class="sc" style="color:${c.error?"#b3402f":bandOf(c.score||0).color}">${c.error?"fail":num(c.score||0,0)+"%"}</span></button>`));
 $("#explore").innerHTML=`<div class="explore"><div class="clist" role="group" aria-label="Candidates">${items.join("")}</div><div id="xdetail"></div></div>`;
 renderDetail();
}
function renderDetail(){
 $$("#explore .clist button").forEach((b,i)=>b.setAttribute("aria-pressed",String(i-1===S.sel)));
 const c=S.sel>=0?CANDS[S.sel]:null,pairs=ALL.filter(p=>S.sel<0||p.ci===S.sel),axes=availMetrics().map(([k,l])=>({key:k,label:l}));
 const sel={name:c?c.full_name:"All candidates",color:"#176b5b",fill:.22,values:axes.map(a=>mean(pairs,a.key)||0)};
 const bench={name:"Average of all pairs",color:"#d9822b",fill:.06,dash:true,values:axes.map(a=>mean(ALL,a.key)||0)};
 const head=c?`<h3><a href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener noreferrer">${esc(c.full_name)}</a></h3>
  <p style="margin:0 0 8px">${esc(c.description||"No description")}</p>
  <div class="chips"><span class="chip">★ ${c.stars||0}</span><span class="chip">${c.forks||0} forks</span><span class="chip">created ${date(c.created_at)}</span><span class="chip">last push ${date(c.pushed_at)}</span>${c.is_fork?`<span class="chip">fork of ${esc(c.parent||"unknown")}</span>`:""}</div>
  ${c.error?`<div class="warn">This candidate could not be compared: ${esc(c.error)}</div>`:""}`
  :`<h3>All candidates</h3><p style="margin:0 0 8px">Every stored file-pair match across the ${CANDS.length} retrieved repositories.</p>`;
 const kp=[["Similarity",c?num(c.score||0)+"%":num(Math.max(0,...CANDS.map(x=>x.score||0)))+"%",c?"":"top candidate"],["File pairs",pairs.length],["Flagged ≥ "+S.thr+"%",pairs.filter(p=>(p.m.combined||0)>=S.thr).length]];
 $("#xdetail").innerHTML=`<div class="card" style="margin-top:0">${head}
  <div class="kpis">${kp.map(k=>`<div class="kpi"><b>${esc(k[1])}</b><span>${esc(k[0])}${k[2]?" · "+k[2]:""}</span></div>`).join("")}</div>
  ${axes.length>=3&&pairs.length?`${radarSVG(axes,c?[bench,sel]:[sel])}<div class="legend-inline"><span><i style="background:#176b5b"></i>${esc(sel.name)}</span>${c?`<span><i style="background:#d9822b"></i>Average of all pairs</span>`:""}</div>`:`<div class="empty">No metrics to chart.</div>`}</div>
  <div class="card"><h3>Matched files</h3>
  <div class="filters"><button class="fchip" data-act="chip" data-v="" aria-pressed="${S.band===""}">All</button>${BANDS.map(b=>`<button class="fchip" data-act="chip" data-v="${b.key}" aria-pressed="${S.band===b.key}">${b.label}</button>`).join("")}
  <input id="q" type="search" placeholder="Filter by file or repository" value="${esc(S.q)}" aria-label="Filter file pairs"><span class="muted" id="tcount"></span></div>
  <div class="tbl-wrap" id="tbl"></div></div>`;
 renderTable();
}
function renderTable(){
 let rows=ALL.filter(p=>S.sel<0||p.ci===S.sel);
 if(S.band)rows=rows.filter(p=>bandOf(p.m.combined||0).key===S.band);
 if(S.min)rows=rows.filter(p=>(p.m.combined||0)>=S.min);
 if(S.q)rows=rows.filter(p=>(p.t+" "+p.c+" "+p.repo).toLowerCase().includes(S.q.toLowerCase()));
 const k=S.sort.key,d=S.sort.dir,val=p=>k==="repo"?p.repo:k==="target"?p.t:k==="candidate"?p.c:(p.m[k]??-1);
 rows.sort((a,b)=>{const x=val(a),y=val(b);return(typeof x==="string"?x.localeCompare(y):x-y)*d});
 const cols=[["repo","Repository",S.sel<0],["target","Your file"],["candidate","Candidate file"],["combined","Combined"],["lexical_combined","Lexical"],["minilm_similarity","MiniLM"],["graphcodebert_similarity","GraphCodeBERT"]].filter(c=>c[2]!==false&&(c[0]!=="minilm_similarity"||ALL.some(p=>"minilm_similarity" in p.m))&&(c[0]!=="graphcodebert_similarity"||ALL.some(p=>"graphcodebert_similarity" in p.m)));
 const th=cols.map(c=>`<th aria-sort="${S.sort.key===c[0]?(d>0?"ascending":"descending"):"none"}"><button data-act="sort" data-v="${c[0]}">${c[1]}${S.sort.key===c[0]?(d>0?" ▲":" ▼"):""}</button></th>`).join("");
 const body=rows.map(p=>{const key=p.ci+"|"+p.t+"|"+p.c,open=S.open.has(key),cb=bandOf(p.m.combined||0);
  const cell=c=>{const v=p.m[c];return c==="repo"?`<td>${esc(trunc(p.repo,28))}</td>`:c==="target"?`<td class="file">${esc(p.t)}</td>`:c==="candidate"?`<td class="file">${esc(p.c)}</td>`
   :c==="combined"?`<td><div class="cell-bar"><span class="mini"><i style="width:${v||0}%;background:${cb.color}"></i></span><b>${num(v)}%</b></div></td>`:`<td class="num">${typeof v==="number"?num(v)+"%":"-"}</td>`};
  let r=`<tr class="row" data-act="openrow" data-v="${esc(key)}" tabindex="0" role="button" aria-expanded="${open}" data-tip="${esc(cb.label+" match. Click for details")}">${cols.map(c=>cell(c[0])).join("")}</tr>`;
  if(open){const ri=REVIEWS.get(p.repo+"|"+p.t+"|"+p.c),rev=ri!=null?R.restructuring_window.reviews[ri]:null;
   r+=`<tr class="detail"><td colspan="${cols.length}"><div class="mgrid">${availMetrics().map(([m,l])=>typeof p.m[m]==="number"?`<div class="comp"><span>${l}</span><span class="mini"><i style="width:${p.m[m]}%;background:${bandOf(p.m[m]).color}"></i></span><span>${num(p.m[m])}</span></div>`:"").join("")}</div>
   ${rev?`<p class="note"><span class="badge ${esc(rev.llm.status)}">${esc(rev.llm.status)}</span> ${esc(rev.llm.summary||rev.llm.message||"")} <button class="ghost sm" data-act="llmjump" data-v="${ri}">Open full review</button></p>`:`<p class="note muted">No LLM review was requested for this pair.</p>`}</td></tr>`}
  return r}).join("");
 $("#tbl").innerHTML=rows.length?`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`:`<div class="empty">No file pairs match these filters. <button class="ghost sm" data-act="clear">Clear filters</button></div>`;
 $("#tcount").textContent=`${rows.length} of ${ALL.filter(p=>S.sel<0||p.ci===S.sel).length} pairs${S.min?` (≥ ${S.min}% only)`:""}`;
}

/* ----- provenance ----- */
function timelineSVG(){
 const rows=[],tg=R.target,tc=(R.provenance?.target?.commits||[]);
 const cd=cs=>(cs||[]).map(x=>Date.parse(x?.commit?.author?.date||x?.commit?.committer?.date)).filter(x=>!isNaN(x));
 const mk=(name,c,p,commits,color,score,extra)=>{const a=Date.parse(c),b=Date.parse(p);if(isNaN(a))return;rows.push({name,a,b:isNaN(b)?a:b,commits:cd(commits),color,score,extra,isT:rows.length===0})};
 mk(tg.full_name,tg.created_at,tg.pushed_at,tc,"#176b5b",null,"This is the analysed repository");
 (R.provenance?.candidates||[]).forEach((p,i)=>{const c=CANDS[i]||{};mk(p.repository,p.created_at,p.pushed_at,p.commits,c.error?"#9aa7a1":bandOf(c.score||0).color,c.score||0,p.is_fork?"Fork of "+(p.parent||"unknown"):"")});
 if(!rows.length)return`<div class="empty">No repository dates are available.</div>`;
 const all=rows.flatMap(r=>[r.a,r.b,...r.commits]),t0=Math.min(...all),t1=Math.max(...all),pad=(t1-t0)*.03||864e5,L=230,Rm=24,W=980,H=44+rows.length*28,x=t=>L+(t-(t0-pad))/((t1+pad)-(t0-pad))*(W-L-Rm);
 const y0=new Date(t0).getUTCFullYear(),y1=new Date(t1).getUTCFullYear();let ticks=[];
 if(y1-y0>=1){for(let y=y0;y<=y1+1;y++){const t=Date.UTC(y,0,1);if(t>=t0-pad&&t<=t1+pad)ticks.push([t,String(y)])}}
 else{for(let m=0;m<12;m++){const t=Date.UTC(y0,m,1);if(t>=t0-pad&&t<=t1+pad)ticks.push([t,new Date(t).toISOString().slice(0,7)])}}
 const grid=ticks.map(([t,l])=>`<line class="tl-axis" x1="${x(t)}" x2="${x(t)}" y1="26" y2="${H-8}"/><text class="tl-tick" x="${x(t)}" y="18">${l}</text>`).join("");
 const tx=x(rows[0].a),tline=`<line x1="${tx}" x2="${tx}" y1="26" y2="${H-8}" stroke="#176b5b" stroke-dasharray="4 4" opacity=".7"/>`;
 const body=rows.map((r,i)=>{const y=40+i*28,tt=`${r.name}\nCreated ${date(new Date(r.a).toISOString())}\nLast push ${date(new Date(r.b).toISOString())}${r.score!=null?"\nSimilarity "+num(r.score)+"%":""}${r.extra?"\n"+r.extra:""}\n${r.commits.length} sampled commits`;
  const dots=r.commits.map(t=>`<circle cx="${x(t)}" cy="${y+4}" r="3.2" fill="#fff" stroke="${r.color}" stroke-width="1.5"/>`).join("");
  return`<g data-tip="${esc(tt)}"><rect x="0" y="${y-8}" width="${W}" height="26" fill="transparent"/><text class="tl-lab" x="${L-10}" y="${y+8}" text-anchor="end"${r.isT?' font-weight="700"':""}>${esc(trunc(r.name,30))}</text><rect x="${x(r.a)}" y="${y}" width="${Math.max(4,x(r.b)-x(r.a))}" height="8" rx="2" fill="${r.color}" opacity=".85"/>${dots}</g>`}).join("");
 return`<div class="scroll-x"><svg class="tl" viewBox="0 0 ${W} ${H}" role="img" aria-label="Repository chronology timeline">${grid}${tline}${body}</svg></div>`;
}
function renderProvenance(){
 const tgt=Date.parse(R.target.created_at),pc=R.provenance?.candidates||[];
 const earlier=CANDS.map((c,i)=>({c,p:pc[i]})).filter(x=>x.p&&Date.parse(x.p.created_at)<tgt&&(x.c.score||0)>=40);
 const tp=R.provenance?.target||{},counts=["commits","pull_requests","contributors","forks","branches","tags"];
 $("#provenance").innerHTML=`
 <div class="card"><h3>Chronology <small>bars span created → last push; dots are sampled commits; hover for detail</small></h3>${timelineSVG()}
  <p class="note">${earlier.length?`<b>${earlier.length}</b> candidate${earlier.length>1?"s":""} with similarity ≥ 40% ${earlier.length>1?"were":"was"} created before the target: ${earlier.map(x=>esc(x.c.full_name)).join(", ")}. An earlier creation date is context, not proof of origin.`:"No candidate with similarity ≥ 40% was created before the target."}</p></div>
 <div class="card"><h3>Target activity <small>sampled, up to 10 per category</small></h3><div class="kpis">${counts.map(k=>`<div class="kpi"><b>${(tp[k]||[]).length}</b><span>${k.replace("_"," ")}</span></div>`).join("")}</div>
  ${(tp.commits||[]).length?`<ul class="clean">${tp.commits.slice(0,5).map(c=>`<li>${esc(trunc((c.commit?.message||"").split("\n")[0],80))} <span class="muted">${esc(c.commit?.author?.name||"")} · ${date(c.commit?.author?.date)}</span></li>`).join("")}</ul>`:""}</div>
 <div class="card"><h3>Candidates</h3><div class="tbl-wrap"><table><thead><tr><th>Repository</th><th>Created</th><th>Last push</th><th>Fork</th><th>Commits</th><th>PRs</th><th>Contributors</th></tr></thead><tbody>
  ${pc.map(p=>`<tr><td>${esc(p.repository)}</td><td>${date(p.created_at)}</td><td>${date(p.pushed_at)}</td><td>${p.is_fork?"fork of "+esc(p.parent||"?"):"-"}</td><td class="num">${(p.commits||[]).length}</td><td class="num">${(p.pull_requests||[]).length}</td><td class="num">${(p.contributors||[]).length}</td></tr>`).join("")||`<tr><td colspan="7" class="empty">No candidate history.</td></tr>`}</tbody></table></div></div>`;
}

/* ----- llm ----- */
function renderLLM(){
 const revs=R.restructuring_window?.reviews||[],repos=[...new Set(revs.map(x=>x.repository))];
 $("#llm").innerHTML=`<div class="warn">The LLM can describe observable transformations but cannot prove AI authorship.</div>
 ${repos.length>1?`<div class="sortbar"><label for="lf">Repository</label><select id="lf"><option value="">All (${revs.length})</option>${repos.map(r=>`<option ${S.llmFilter===r?"selected":""} value="${esc(r)}">${esc(r)}</option>`).join("")}</select></div>`:""}
 <div id="llmlist"></div>`;renderLLMList();
}
function renderLLMList(){
 const revs=R.restructuring_window?.reviews||[];
 $("#llmlist").innerHTML=revs.map((x,i)=>({x,i})).filter(o=>!S.llmFilter||o.x.repository===S.llmFilter).map(({x,i})=>{const l=x.llm||{},dims=Object.entries(l.dimensions||{});
  return`<div class="card" id="rev-${i}"><b>${esc(x.repository)}</b> <span class="badge ${esc(l.status)}">${esc(l.status||"unknown")}</span>
  <p class="note" style="margin:6px 0"><span class="file">${esc(x.candidate_file)}</span> → <span class="file">${esc(x.target_file)}</span> · combined ${num(x.metrics?.combined)}%</p>
  <p style="max-width:none">${esc(l.summary||l.message||"LLM review unavailable")}</p>
  ${dims.length?`<div class="dims">${dims.map(([k,v])=>`<div class="dim"><b>${esc(k.replace(/_/g," "))}</b>${v&&v.confidence?` <span class="badge">${esc(v.confidence)}</span>`:""}<br>${esc(v?.finding)}<span class="ev">${esc(v?.evidence)}</span></div>`).join("")}</div>`:""}
  ${l.logic_preservation?`<p class="note"><b>Logic preservation:</b> ${esc(typeof l.logic_preservation==="string"?l.logic_preservation:JSON.stringify(l.logic_preservation))}</p>`:""}
  ${Array.isArray(l.alternative_explanations)&&l.alternative_explanations.length?`<p class="note"><b>Alternative explanations:</b></p><ul class="clean">${l.alternative_explanations.map(a=>`<li>${esc(typeof a==="string"?a:JSON.stringify(a))}</li>`).join("")}</ul>`:""}
  <details><summary>Show diff</summary><pre>${esc(fixNl(x.diff))}</pre></details></div>`}).join("")||`<div class="empty">No LLM reviews were returned.</div>`;
}

/* ----- method ----- */
function renderMethod(){
 const ms=R.similarity_window?.model_status||{},W=A.weights||{top1:.5,top3:.2,peak:.3},cm=A.components||{};
 const badge=v=>{const s=String(v||"unknown"),ok=s.startsWith("loaded");return`<span class="badge ${ok?"completed":s==="disabled"?"":"unavailable"}" ${s.length>14?`data-tip="${esc(s)}"`:""}>${esc(trunc(s,60))}</span>`};
 $("#method").innerHTML=`<div class="card"><h3>Model status</h3><div class="mstat"><span>MiniLM ${badge(ms.minilm)}</span><span>GraphCodeBERT ${badge(ms.graphcodebert)}</span></div></div>
 <div class="card"><h3>Authenticity score</h3>
  <p style="max-width:none">${A.authenticity_score==null?"No score was produced for this report.":`<b>${num(A.authenticity_score)} / 100</b> (${esc(A.band)}). Overlap = ${W.top1} × top candidate (${num(cm.top1)}) + ${W.top3} × top-3 average (${num(cm.top3)}) + ${W.peak} × strongest file pair (${num(cm.peak)}) = ${num(A.overlap_index)}; authenticity = 100 − overlap.`}</p>
  <p class="note"><b>Bands:</b> ≥ 70 low overlap · 45-70 moderate · 20-45 high · &lt; 20 near-duplicate. Unrelated code typically scores 15-30% overlap because of shared boilerplate.</p>
  <p class="note"><b>Evidence confidence: ${esc(A.confidence)}</b></p><ul class="clean">${(A.confidence_reasons||[]).map(x=>`<li>${esc(x)}</li>`).join("")}</ul></div>
 <div class="card"><h3>What the metrics mean</h3><ul class="clean">
  <li><b>Token sequence</b>: how similar the raw token streams are, in order.</li><li><b>Normalized logic</b>: the same after replacing strings and numbers with placeholders.</li>
  <li><b>Identifier overlap</b>: shared variable / function names.</li><li><b>MiniLM</b>: semantic similarity of the whole file (embedding model).</li><li><b>GraphCodeBERT</b>: code-aware embedding similarity.</li><li><b>Combined</b>: weighted blend of the available metrics.</li></ul></div>
 <div class="card"><h3>Limitations</h3>${(R.limitations||[]).map(x=>`<p style="max-width:none">• ${esc(x)}</p>`).join("")}</div>`;
}

/* ---------------- actions ---------------- */
function copySummary(){
 const b=[...CANDS].filter(c=>!c.error).sort((x,y)=>(y.score||0)-(x.score||0))[0];
 const txt=`VERITAS: ${R.target.full_name}\nAuthenticity score: ${A.authenticity_score==null?"n/a":num(A.authenticity_score)+"/100"} (${A.band}), evidence confidence ${A.confidence}.\n${b?`Most similar candidate: ${b.full_name} (${num(b.score)}%).\n`:""}${ALL.filter(p=>(p.m.combined||0)>=S.thr).length} of ${ALL.length} file pairs at or above ${S.thr}%.\nHeuristic evidence for human review, not a verdict.`;
 const done=()=>{const btn=$('[data-act="copy"]');const o=btn.textContent;btn.textContent="Copied";setTimeout(()=>btn.textContent=o,1400)};
 (navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(done).catch(()=>{const t=document.createElement("textarea");t.value=txt;document.body.append(t);t.select();try{document.execCommand("copy");done()}catch(e){}t.remove()});
}
const ACTS={
 tab:v=>go(v),
 band:v=>{S.sel=-1;S.band=v;S.min=0;S.q="";renderExplore();go("explore")},
 cand:v=>{S.sel=+v;S.band="";S.min=0;S.q="";renderExplore();go("explore")},
 select:v=>{S.sel=+v;renderDetail()},
 chip:v=>{S.band=v;renderDetail()},
 sort:v=>{S.sort=S.sort.key===v?{key:v,dir:-S.sort.dir}:{key:v,dir:v==="repo"||v==="target"||v==="candidate"?1:-1};renderTable()},
 openrow:v=>{S.open.has(v)?S.open.delete(v):S.open.add(v);renderTable()},
 flagged:()=>{S.sel=-1;S.band="";S.min=S.thr;S.q="";renderExplore();go("explore")},
 clear:()=>{S.band="";S.min=0;S.q="";renderDetail()},
 llmjump:v=>{S.llmFilter="";renderLLM();go("llm",false);const el=$("#rev-"+v);el&&el.scrollIntoView({behavior:reduced?"auto":"smooth",block:"start"})},
 copy:()=>copySummary()
};
document.addEventListener("click",e=>{const el=e.target.closest("[data-act]");if(el&&ACTS[el.dataset.act])ACTS[el.dataset.act](el.dataset.v)});
document.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches&&e.target.matches('[data-act][role="button"]')){e.preventDefault();e.target.dispatchEvent(new MouseEvent("click",{bubbles:true}))}  /* SVGElement has no .click() */});
document.addEventListener("input",e=>{
 if(e.target.id==="thr"){S.thr=+e.target.value;$("#thrv").textContent=S.thr+"%";updateFlag()}
 else if(e.target.id==="q"){S.q=e.target.value;renderTable()}
});
document.addEventListener("change",e=>{
 if(e.target.id==="bsort"){S.barSort=e.target.value;$("#bars").classList.remove("in");renderBars()}
 else if(e.target.id==="lf"){S.llmFilter=e.target.value;renderLLMList()}
});

/* ---------------- running an analysis ---------------- */
const STEPS=["Metadata","Clone","History & search","Models","Candidates","LLM review","Report"];
function stageInfo(s){s=s||"";let m;
 if(/metadata/i.test(s))return{i:0,pct:4};if(/Cloning target/i.test(s))return{i:1,pct:10};if(/history/i.test(s))return{i:2,pct:20};if(/Searching/i.test(s))return{i:2,pct:26};if(/Loading ML/i.test(s))return{i:3,pct:34};
 if(m=s.match(/^Candidate (\d+)\/(\d+)/)){const k=(+m[1]-1+(/comparing/.test(s)?.5:0))/(+m[2]);return{i:4,pct:38+k*42}}
 if(m=s.match(/^LLM review (\d+)\/(\d+)/))return{i:5,pct:82+((+m[1]-1)/(+m[2]))*14};
 if(/Building/i.test(s))return{i:6,pct:98};return{i:0,pct:2};
}
const clock=s=>`${Math.floor(s/60)}:${String(Math.round(s%60)).padStart(2,"0")}`;
function showProgress(state){
 const box=$("#progress");box.hidden=false;const info=stageInfo(state.stage);
 $("#pfill").style.width=info.pct+"%";$("#pstage").textContent=state.stage||"Queued…";
 $("#pmeta").textContent=`Elapsed ${clock(state.elapsed_s||0)} · progress bar is approximate`;
 $("#psteps").innerHTML=STEPS.map((s,i)=>`<li class="${i<info.i?"done":i===info.i?"now":""}">${s}</li>`).join("");
}
const status=(m,err)=>{const el=$("#status");el.textContent=m||"";el.classList.toggle("err",!!err)};
async function api(path,opt){const r=await fetch(path,opt);let b=null;try{b=await r.json()}catch(e){}
 if(!r.ok)throw new Error(typeof b?.detail==="string"?b.detail:`Request failed (${r.status})`);return b}
async function run(){
 const url=$("#url").value.trim();if(!url){status("Enter a GitHub repository URL.",true);return}
 $("#run").disabled=$("#demo").disabled=true;status("Starting…");showProgress({stage:"Queued…"});
 try{
  const a=await api("/api/analyze",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repository_url:url})});
  let st;do{await new Promise(r=>setTimeout(r,1200));
   try{st=await api("/api/jobs/"+a.job_id)}catch(e){throw new Error(/404|not found/i.test(e.message)?"The analysis job was lost (the server may have restarted). Please run it again.":e.message)}
   showProgress(st);status("Analysis "+st.status+"…");if(st.status==="failed")throw new Error(st.error||"Analysis failed")}while(st.status!=="completed");
  const rep=await api("/api/reports/"+st.report_id);$("#progress").hidden=true;status("");history.replaceState(null,"","#r="+st.report_id);render(rep);
 }catch(e){status("Error: "+e.message,true);$("#progress").hidden=true}
 finally{$("#run").disabled=$("#demo").disabled=false}
}
async function loadFixed(path,label){status("Loading "+label+"…");try{const r=await api(path);status("");render(r)}catch(e){status("Could not load "+label+": "+e.message,true)}}
$("#run").onclick=run;
$("#url").addEventListener("keydown",e=>{if(e.key==="Enter")run()});
$("#demo").onclick=()=>{history.replaceState(null,"","#demo");loadFixed("/static/demo_report.json","the demo")};
(function boot(){const h=location.hash,m=h.match(/^#r=([0-9a-f]{32})$/);
 if(h==="#demo")loadFixed("/static/demo_report.json","the demo");else if(m)loadFixed("/api/reports/"+m[1],"the report")})();
