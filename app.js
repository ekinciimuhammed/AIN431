
function escapeHtml(value){return String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");}

function _stripPromptLeakage(text){
  const lines=String(text||"").split(/\r?\n/);const cleaned=[];
  const auditHead=/^(?:#+\s*)?(?:self[-\s]?audit|compliance|kontrol\s*listesi|checklist|uyum\s*kontrol)/i;
  const auditLine=/^(?:[-*•]\s*)?(?:\d+[.)]\s*)?(?:no\s+greetings?|greetings?|selamlama|giriş\s+cümlesi|direct\s+start|doğrudan\s+başla|latex\s+used|markdown\s+table|turkish|türkçe|instruction|system\s+prompt|talimat|prompt).{0,120}\b(?:check(?:ed)?|ok|done|tamam|uyuldu|evet)\.?$/i;
  const auditOnly=/^(?:[-*•]\s*)?(?:check|checked|ok|done|tamam)\.?$/i;
  let inAudit=false;
  for(const line of lines){
    const normalized=line.trim().replace(/[`*_]+/g,"").trim();
    if(!normalized){inAudit=false;if(cleaned.length&&cleaned[cleaned.length-1].trim())cleaned.push(line);continue;}
    if(auditHead.test(normalized)){inAudit=true;continue;}
    if(auditLine.test(normalized)||auditOnly.test(normalized))continue;
    if(inAudit&&/\b(?:check(?:ed)?|ok|done|tamam|uyuldu|evet)\b/i.test(normalized))continue;
    cleaned.push(line);
  }
  return cleaned.join("\n").replace(/\n{3,}/g,"\n\n").trim();
}

function _scanDollar(text,start,display){
  const n=text.length;
  for(let i=start;i<n;i++){
    const c=text[i];
    if(c==="\\"){i++;continue;}
    if(c==="$"){if(display){if(text[i+1]==="$")return i;continue;}return i;}
    if(!display){
      if(c==="\n")return -1;
      if(c==="|"&&/\s/.test(text[i-1]||"")&&/\s/.test(text[i+1]||""))return -1;
    }else if(c==="\n"&&(text[i+1]==="\n"||/^[ \t]*\n/.test(text.slice(i+1)))){return -1;}
  }
  return -1;
}

function _protectMath(text,store){
  const s=String(text||"");const n=s.length;let out="";let i=0;
  const push=(display,src)=>{store.push({display,src});return `MATHPLACEHOLDER${store.length-1}ENDMATH`;};
  while(i<n){
    const c=s[i];
    if(c==="`"){let j=i;while(s[j]==="`")j++;const ticks=s.slice(i,j);const close=s.indexOf(ticks,j);const end=close===-1?n:close+ticks.length;out+=s.slice(i,end);i=end;continue;}
    if(c==="\\"){const next=s[i+1];
      if(next==="("||next==="["){const closer=next==="("?"\\)":"\\]";const end=s.indexOf(closer,i+2);
        if(end!==-1){out+=push(next==="[",s.slice(i+2,end));i=end+2;continue;}}
      out+=s.slice(i,i+2);i+=2;continue;}
    if(c==="$"){const display=s[i+1]==="$";const innerStart=i+(display?2:1);
      if(display||!/\s/.test(s[innerStart]||"")){const end=_scanDollar(s,innerStart,display);
        if(end!==-1){const inner=s.slice(innerStart,end);const closeOk=display||!/\s/.test(inner[inner.length-1]||"");
          if(inner.trim()&&closeOk){out+=push(display,inner);i=end+(display?2:1);continue;}}}}
    out+=c;i++;
  }
  return out;
}

function _renderRich(text){
  text=_stripPromptLeakage(text);
  text=String(text||"").replace(/(^[ \t]{0,3}(?:[-*•]|\d+[.)])\s+.*)\n(?:[ \t]*\n)+(?=[ \t]{0,3}(?:[-*•]|\d+[.)])\s)/gm,"$1\n");
  if(typeof marked==="undefined"||typeof DOMPurify==="undefined")return escapeHtml(text);
  const mathStore=[];const safe=_protectMath(text,mathStore);
  let html=marked.parse(safe,{breaks:true,gfm:true});
  html=html.replace(/MATHPLACEHOLDER(\d+)ENDMATH/g,(_,idx)=>{
    const m=mathStore[Number(idx)];
    const escaped=m.src.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    return m.display?`<span class="math-display" data-math="${escaped}"></span>`:`<span class="math-inline" data-math="${escaped}"></span>`;});
  html=DOMPurify.sanitize(html,{ADD_ATTR:["data-math"],
    ALLOWED_TAGS:["p","br","strong","b","em","i","u","s","del","h1","h2","h3","h4","h5","h6","ul","ol","li","blockquote","hr","table","thead","tbody","tr","th","td","code","pre","a","span","div"],
    ALLOWED_ATTR:["class","href","target","data-math"]});
  return html;
}

function _applyKatex(el){
  if(typeof katex==="undefined")return;
  el.querySelectorAll(".math-display,[data-math]").forEach(span=>{
    const src=span.getAttribute("data-math")||"";const display=span.classList.contains("math-display");
    try{katex.render(src,span,{throwOnError:false,displayMode:display});}
    catch(_){span.textContent=(display?"$$":"$")+src+(display?"$$":"$");}
  });
}


// ── Statik görüntüleyici mantığı ──────────────────────────────────────────
const DATA = window.STUDY_DATA || {courses:[], general_notes:[]};
const state = {course:null, doc:null, pageIdx:0, tab:"explanation", starredOnly:false};
const $ = id => document.getElementById(id);

function pageHasContent(p){
  return !!(p.explanation || p.notes || (p.materials && Object.keys(p.materials).length));
}
function docPages(doc){
  return state.starredOnly ? doc.pages.filter(p=>p.starred) : doc.pages;
}

const MAT_LABELS = {
  sorular:"Sınav Soruları", dogru_yanlis:"Doğru / Yanlış",
  aciklayici_sinav:"Konu Anlatımı", notlar:"Ders Notu",
  flashcard:"Flashcard", vize_hazirla:"Vize Hazırlık",
};
function matLabel(k){return MAT_LABELS[k]||k;}

function renderInto(el, md){ el.className="chat-msg assistant"; el.innerHTML=_renderRich(md); _applyKatex(el); }

// ── Kenar çubuğu ──
function buildSidebar(){
  const tree=$("course-tree");tree.innerHTML="";
  DATA.courses.forEach((course,ci)=>{
    const node=document.createElement("div");node.className="course-node";
    const exam=[course.exam_date,course.exam_time].filter(Boolean).join(" ");
    node.innerHTML=`<div class="course-name"><span>${escapeHtml(course.name)}</span>
      <span class="course-meta">${escapeHtml(exam)}</span></div><div class="doc-list"></div>`;
    const list=node.querySelector(".doc-list");
    course.docs.forEach((doc,di)=>{
      const withC=doc.pages.filter(pageHasContent).length;
      const pct=doc.page_count?Math.round(withC/doc.page_count*100):0;
      const it=document.createElement("div");it.className="doc-item";it.dataset.doc=doc.id;
      it.style.animationDelay=(60+(ci*120)+(di*40))+"ms";
      it.innerHTML=`<span class="doc-name">${escapeHtml(doc.filename.replace(/\.pdf$/i,""))}</span>
        <div class="doc-prog"><i style="width:${pct}%"></i></div>
        <div class="doc-pc">${withC}/${doc.page_count} sayfa hazır</div>`;
      it.onclick=()=>openDoc(course,doc);
      list.appendChild(it);
    });
    tree.appendChild(node);
  });
}

function openDoc(course,doc){
  state.course=course;state.doc=doc;state.starredOnly=false;state.tab="explanation";
  $("star-filter").classList.remove("active");
  document.querySelectorAll(".doc-item").forEach(el=>el.classList.toggle("active",el.dataset.doc===doc.id));
  const pages=docPages(doc);const idx=pages.findIndex(pageHasContent);
  state.pageIdx=idx<0?0:idx;
  $("welcome").style.display="none";$("main-body").style.display="flex";
  if(window.innerWidth<=680)$("sidebar").classList.remove("open");
  renderPage();
}

function curPages(){return docPages(state.doc);}
function curPage(){return curPages()[state.pageIdx]||null;}
function gotoIdx(i){const p=curPages();if(!p.length)return;state.pageIdx=Math.max(0,Math.min(p.length-1,i));renderPage();}

function availableTabs(page){
  const t=[];
  if(page&&page.explanation)t.push("explanation");
  if(page&&page.materials)Object.keys(page.materials).forEach(k=>t.push("mat:"+k));
  if(page&&page.notes)t.push("notes");
  return t;
}

function renderPage(){
  const doc=state.doc;const page=curPage();const pages=curPages();
  $("crumb").textContent=state.course.name;
  $("doc-title").textContent=doc.filename.replace(/\.pdf$/i,"");
  const avail=availableTabs(page);
  if(avail.length&&!avail.includes(state.tab))state.tab=avail[0];
  // slayt
  const img=$("slide-img"),fig=$("slide-figure"),empty=$("slide-empty");
  if(page&&doc.has_images){
    img.src=`pages/${doc.id}/${page.page}.png`;fig.style.display="";empty.style.display="none";
    $("slide-cap").textContent="Slayt "+page.page;
  }else{fig.style.display="none";empty.style.display="";}
  const dl=$("pdf-dl");
  if(doc.pdf_file){dl.style.display="";dl.href=doc.pdf_file;}else{dl.style.display="none";}
  // nav
  $("page-cur").textContent=page?page.page:"–";
  $("page-total").textContent="/ "+doc.page_count;
  $("prev-btn").disabled=state.pageIdx<=0;
  $("next-btn").disabled=state.pageIdx>=pages.length-1;
  const sc=$("star-cur");sc.textContent=page&&page.starred?"★":"☆";sc.classList.toggle("on",!!(page&&page.starred));
  buildTabs(page);buildRail();showTab(state.tab);
}

function buildTabs(page){
  const tabs=$("info-tabs");tabs.innerHTML="";
  const add=(key,label,has)=>{
    const t=document.createElement("div");
    t.className="info-tab"+(state.tab===key?" active":"")+(has?"":" muted");
    t.innerHTML=label;
    t.onclick=()=>{state.tab=key;renderPage();};
    tabs.appendChild(t);
  };
  add("explanation","Anlatım",!!(page&&page.explanation));
  (page&&page.materials?Object.keys(page.materials):[]).forEach(k=>add("mat:"+k,matLabel(k),true));
  add("notes",'Notlar'+((page&&page.notes)?' <span class="star">★</span>':""),!!(page&&page.notes));
}

function showTab(key){
  const scroll=$("info-scroll");const body=$("info-body");const page=curPage();
  scroll.scrollTop=0;
  if(!page){body.innerHTML='<div class="empty">Sayfa yok.</div>';return;}
  let content="";
  if(key==="explanation")content=page.explanation;
  else if(key==="notes")content=page.notes;
  else if(key.startsWith("mat:"))content=(page.materials||{})[key.slice(4)]||"";
  body.classList.remove("swap");void body.offsetWidth;body.classList.add("swap");
  if(!content){body.innerHTML='<div class="empty">Bu sayfa için bu bölümde içerik yok.</div>';}
  else{body.innerHTML="";const el=document.createElement("div");body.appendChild(el);renderInto(el,content);}
}

function buildRail(){
  const track=$("rail-track");track.innerHTML="";
  curPages().forEach((p,i)=>{
    const t=document.createElement("div");
    t.className="tick"+(pageHasContent(p)?" has":"")+(p.starred?" star":"")+(i===state.pageIdx?" cur":"");
    t.dataset.no=p.page;t.title="Sayfa "+p.page;
    t.onclick=()=>gotoIdx(i);
    track.appendChild(t);
    if(i===state.pageIdx)setTimeout(()=>t.scrollIntoView({inline:"center",block:"nearest"}),0);
  });
}

function openGeneralNotes(){
  const notes=DATA.general_notes||[];
  document.querySelectorAll(".doc-item").forEach(el=>el.classList.remove("active"));
  $("welcome").style.display="none";$("main-body").style.display="flex";
  $("crumb").textContent="Genel";$("doc-title").textContent="Genel Notlar";
  $("slide-figure").style.display="none";$("slide-empty").style.display="";
  $("slide-empty").textContent="Sayfadan bağımsız notların.";
  $("info-tabs").innerHTML="";$("rail-track").innerHTML="";
  $("page-cur").textContent="–";$("page-total").textContent="";
  $("prev-btn").disabled=$("next-btn").disabled=true;
  const body=$("info-body");
  if(!notes.length){body.innerHTML='<div class="empty">Genel not yok.</div>';return;}
  body.innerHTML="";
  notes.forEach(n=>{
    const box=document.createElement("div");box.className="note-box";
    box.innerHTML=`<h4>${escapeHtml(n.title)}</h4>`;
    const el=document.createElement("div");box.appendChild(el);renderInto(el,n.content);
    body.appendChild(box);
  });
}

// ── Tercihler (tema + okuma boyutu) ──
function applyTheme(t){document.documentElement.setAttribute("data-theme",t);
  try{localStorage.setItem("sv-theme",t);}catch(e){}
  $("theme-toggle").textContent=t==="paper"?"Koyu":"Kağıt";}
function applyRead(px){px=Math.max(0.88,Math.min(1.3,px));
  document.documentElement.style.setProperty("--read-size",px.toFixed(2)+"rem");
  try{localStorage.setItem("sv-read",px);}catch(e){}return px;}

// ── Olaylar ──
document.addEventListener("DOMContentLoaded",()=>{
  let theme="dark",read=1.02;
  try{theme=localStorage.getItem("sv-theme")||"dark";read=parseFloat(localStorage.getItem("sv-read"))||1.02;}catch(e){}
  applyTheme(theme);read=applyRead(read);
  buildSidebar();
  $("prev-btn").onclick=()=>gotoIdx(state.pageIdx-1);
  $("next-btn").onclick=()=>gotoIdx(state.pageIdx+1);
  $("star-filter").onclick=()=>{if(!state.doc)return;state.starredOnly=!state.starredOnly;state.pageIdx=0;
    $("star-filter").classList.toggle("active",state.starredOnly);renderPage();};
  $("theme-toggle").onclick=()=>applyTheme(document.documentElement.getAttribute("data-theme")==="paper"?"dark":"paper");
  $("read-dec").onclick=()=>{read=applyRead(read-0.06);};
  $("read-inc").onclick=()=>{read=applyRead(read+0.06);};
  $("menu-btn").onclick=()=>{
    if(window.innerWidth<=680)$("sidebar").classList.toggle("open");
    else $("app").classList.toggle("collapsed");
  };
  // lightbox
  $("slide-img").onclick=()=>{const lb=$("lightbox");$("lightbox-img").src=$("slide-img").src;lb.classList.add("on");};
  $("lightbox").onclick=()=>$("lightbox").classList.remove("on");
  document.addEventListener("keydown",e=>{
    if(e.target.tagName==="INPUT")return;
    if(e.key==="ArrowLeft")gotoIdx(state.pageIdx-1);
    if(e.key==="ArrowRight")gotoIdx(state.pageIdx+1);
    if(e.key==="Escape")$("lightbox").classList.remove("on");
  });
});
