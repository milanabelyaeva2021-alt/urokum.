const $=id=>document.getElementById(id);
const BOOK="history11-gisem-stand";
const SAVE="urokum:ebook-reading:"+BOOK, DONE="urokum:ebook-finished:"+BOOK,
 REVIEW_DONE="urokum:ebook-reviews:"+BOOK, SKIPPED="urokum:ebook-skipped:"+BOOK,
 QUIZ_CACHE="urokum:ebook-quiz-cache:v2:"+BOOK,
 ATTEMPTS="urokum:ebook-attempts:"+BOOK, FONT_SIZE="urokum:ebook-font-size:"+BOOK,
 REVIEW_QUIZ_CACHE="urokum:ebook-prepared-reviews:v2:"+BOOK;
let lessons=[],points={},current=null,lessonIndex=0,pointIndex=0,loadToken=0;
let completed=new Set(),reviews=new Set(),skipped=new Set(),quizState=null,quizRun=0;
let locallySavedQuestions={},locallySavedReviews={},pointAttempts={},readerFontSize=19;
let lastReviewAttempt=null,practiceReturnMode="point";
const textCache=new Map(),summaryCache=new Map();
const RETELL_KEY="urokum:retell-submitted:"+BOOK;
let retellDone=fromStore(RETELL_KEY,{});
const TEACHER_CHAT_KEY="urokum:teacher-history:"+BOOK;
const TEACHER_OPEN_KEY="urokum:teacher-panel-open:"+BOOK;
let teacherChats=fromStore(TEACHER_CHAT_KEY,{});
let activeTeacherQuizContext=null,teacherBusy=false;

function fromStore(key,fallback){try{return JSON.parse(localStorage.getItem(key)||"null")??fallback}catch{return fallback}}
function toStore(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
function lessonQuizKey(){
 let n=5381,text=String(current?.text||"");
 for(let i=0;i<text.length;i++)n=(((n<<5)+n)^text.charCodeAt(i))>>>0;
 return lessons[lessonIndex].id+":"+(pointIndex+1)+":"+n.toString(16)+":"+text.length;
}
function pointId(i=lessonIndex,j=pointIndex){return lessons[i]?.id+":"+(j+1)}
function clampFont(v){return Math.max(15,Math.min(26,Number(v)||19))}
function applyFontSize(v){
 readerFontSize=clampFont(v);
 document.documentElement.style.setProperty("--reader-font-size",readerFontSize+"px");
 toStore(FONT_SIZE,readerFontSize);
 $("fontSmaller").disabled=readerFontSize<=15;
 $("fontLarger").disabled=readerFontSize>=26;
}
$("fontSmaller").onclick=()=>applyFontSize(readerFontSize-1);
$("fontReset").onclick=()=>applyFontSize(19);
$("fontLarger").onclick=()=>applyFontSize(readerFontSize+1);
function restartParagraph(){
 const lesson=lessons[lessonIndex];if(!lesson)return;
 if(!window.confirm("Пройти весь параграф ще раз? Позначки про завершення його пунктів буде скинуто."))return;
 $("evidenceView").hidden=true;$("readerArticle").hidden=false;
 for(let j=0;j<(points[lesson.id]||[]).length;j++){
  completed.delete(lesson.id+":"+(j+1));skipped.delete(lesson.id+":"+(j+1));
 }
 toStore(DONE,[...completed]);toStore(SKIPPED,[...skipped]);
 $("paragraphSummary").hidden=true;
 loadPoint(lessonIndex,0);
}
$("restartParagraphBtn").onclick=restartParagraph;
const PREPARED_KEY_EVENTS={
 p1:[
  {date:"1945 р.",event:"Завершення Другої світової війни та початок другого періоду Новітньої історії України."},
  {date:"1946–1947 рр.",event:"Масовий штучний голод в УРСР у роки післявоєнної відбудови."},
  {date:"Середина 1950-х рр.",event:"Десталінізація, реабілітація незаконно засуджених і певна лібералізація режиму за Микити Хрущова."},
  {date:"1959 р.",event:"Перепис населення УРСР: 41,9 млн жителів; українці становили 76,8 % населення."},
  {date:"1985–1991 рр.",event:"Період «перебудови», «гласності» та активізації українського національно-визвольного руху."},
  {date:"24 серпня 1991 р.",event:"Проголошення незалежності України."}
 ],
 p2:[
  {date:"6 травня 1945 р.",event:"Українська делегація прибула на установчу конференцію Організації Об’єднаних Націй у Сан-Франциско."},
  {date:"16 серпня 1945 р.",event:"Радянсько-польський договір юридично закріпив державний кордон."},
  {date:"22 січня 1946 р.",event:"Утворено Закарпатську область у складі УРСР."},
  {date:"10 лютого 1947 р.",event:"Підписано радянсько-румунський договір, який закріпив післявоєнні кордони."},
  {date:"1947 р.",event:"Примусова депортаційна операція «Вісла» проти українського населення в Польщі."},
  {date:"1990 р.",event:"Сенат Республіки Польща засудив операцію «Вісла»."}
 ]
};
async function keyDatesAndEvents(i){
 const lesson=lessons[i],key=lesson.id;
 if(PREPARED_KEY_EVENTS[key])return {events:PREPARED_KEY_EVENTS[key],prepared:true};
 if(summaryCache.has(key))return summaryCache.get(key);
 const events=[],seen=new Set(),length=(points[key]||[]).length;
 for(let j=0;j<Math.min(length,8)&&events.length<8;j++){
  const part=await fetchPoint(i,j);
  const paragraphs=(part.blocks||[]).filter(x=>["text","list","source"].includes(x.type))
   .flatMap(x=>x.type==="list"?x.items||[]:[x.text||""]);
  if(!paragraphs.length)paragraphs.push(...(part.paragraphs||[]));
  for(const paragraph of paragraphs){
   for(const sentence of textbookSentenceRanges(paragraph)){
    const date=sentence.text.match(/(?:18|19|20)\d{2}(?:\s*[—–-]\s*(?:18|19|20)?\d{2})?\s*рр?\./u);
    if(!date||sentence.text.length<35||sentence.text.length>300)continue;
    if(!/(відбув|підпис|поча|утвор|створ|проголос|заверш|обра|заснув|вступ|ліквід|віднов|ухвал|пров[еі]л|пересел|здійсн|запровад|відкр|увійш|започат|загин|було|стала|прийня)/iu.test(sentence.text))continue;
    const fingerprint=sentence.text.toLocaleLowerCase("uk");
    if(seen.has(fingerprint))continue;
    seen.add(fingerprint);
    events.push({date:date[0],event:sentence.text});
    if(events.length>=8)break;
   }
   if(events.length>=8)break;
  }
 }
 const result={events,prepared:false};summaryCache.set(key,result);return result;
}
async function showParagraphSummary(){
 const host=$("paragraphSummary"),lesson=lessons[lessonIndex];
 if(!lesson)return;
 const length=(points[lesson.id]||[]).length;
 if(pointIndex!==length-1){host.hidden=true;return}
 const version=loadToken,lessonAtStart=lessonIndex;
 host.hidden=false;host.replaceChildren();
 const recap=make("div","recap-flow");
 recap.append(make("h2","recap-title","🧠 Закріпити знання"));
 recap.append(make("p","recap-intro","Спочатку переказуй матеріал своїми словами. Потім за бажанням відкрий найважливіші дати й події для повторення."));
 const retell=make("button","secondary recap-retell","✍️ Переказати своїми словами");
 retell.onclick=openRetelling;recap.append(retell);
 const expand=make("details","synopsis-toggle");
  expand.hidden=!retellDone[lesson.id];
 expand.append(make("summary",null,"📅 Основні дати і події"));
 const body=make("div","synopsis-content");
 body.append(make("p","small","Готую перелік дат і подій…"));
 expand.append(body);recap.append(expand);host.append(recap);
 try{
  const data=await keyDatesAndEvents(lessonAtStart);
  if(version!==loadToken||lessonAtStart!==lessonIndex)return;
  body.replaceChildren();
  if(!data.events.length){
   body.append(make("p","small","Для цього параграфа ще немає підготовленого переліку дат і подій."));
   return;
  }
  const list=make("ol","key-events-list");
  for(const item of data.events){
   const li=make("li","key-event");
   li.append(make("strong","key-event-date",bookTypography(item.date)),
    make("span","key-event-description",bookTypography(item.event)));
   list.append(li);
  }
  body.append(list);
  if(!data.prepared)body.append(make("p","summary-footnote",
   "Ці речення з датами автоматично вибрано з електронного тексту. Перевір їх за підручником."));
 }catch(error){
  if(version!==loadToken)return;
  body.replaceChildren(make("p","small","Не вдалося відкрити перелік дат і подій."));
 }
}
// Progress belongs to the learner; transfer via local JSON rather than insecure shared server files.
const TRANSFER_KEYS=[SAVE,DONE,REVIEW_DONE,SKIPPED,QUIZ_CACHE,ATTEMPTS,FONT_SIZE,REVIEW_QUIZ_CACHE,RETELL_KEY];
$("exportProgress").onclick=()=>{
 const values={};
 for(const key of TRANSFER_KEYS){
  const value=localStorage.getItem(key);
  if(value!=null)values[key]=value;
 }
 const doc={format:"urokum-progress",version:1,book:BOOK,createdAt:new Date().toISOString(),values};
 const file=new Blob([JSON.stringify(doc,null,2)],{type:"application/json"});
 const address=URL.createObjectURL(file);
 const link=document.createElement("a");
 link.href=address;link.download="urokum-progres.json";
 document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(address),5000);
 $("progressTransferStatus").textContent="Прогрес збережено у файл. На іншому пристрої відкрий його в Урокумі.";
};
$("importProgress").onclick=()=>$("importProgressFile").click();
$("importProgressFile").onchange=async()=>{
 const input=$("importProgressFile"),file=input.files?.[0];
 if(!file)return;
 const status=$("progressTransferStatus");
 try{
  if(file.size>1_000_000)throw Error("Файл занадто великий.");
  const parsed=JSON.parse(await file.text());
  if(parsed?.format!=="urokum-progress"||parsed?.version!==1||parsed?.book!==BOOK||
     !parsed.values||typeof parsed.values!=="object"||Array.isArray(parsed.values))
   throw Error("Це не файл прогресу цього підручника.");
  const items=Object.entries(parsed.values);
  if(items.some(([key,value])=>!TRANSFER_KEYS.includes(key)||typeof value!=="string"||value.length>450_000))
   throw Error("У файлі є некоректні дані.");
  for(const [key,value] of items)JSON.parse(value);
  if(!confirm("Відновлення замінить прогрес цього підручника на поточному пристрої. Продовжити?"))return;
  for(const [key,value] of items)localStorage.setItem(key,value);
  status.textContent="Прогрес відновлено. Оновлюю сторінку…";
  location.reload();
 }catch(error){status.textContent=error.message||"Не вдалося відкрити файл."}
 finally{input.value=""}
};

// Presentation-only typography: textbook JSON and source evidence stay intact.
function bookTypography(value){
 return String(value||"")
   .replace(/(\b\d{1,4})\s+(рр?\.|ст\.|тис\.)(?=\s|[),;.!?]|$)/gu,"$1\u00a0$2")
   .replace(/(\d+(?:[,.]\d+)?)\s+(%)(?=\s|[),;.!?]|$)/gu,"$1\u00a0$2")
   .replace(/(\b\d{4})\s*[—–-]\s*(\d{4}\b)/gu,"$1\u2060—\u2060$2");
}

const safeText=value=>String(value||"").replace(/[\u00ad\u200b\ufeff]/g,"").replace(/\s+/g," ").trim();
function showConciseMatchingExplanations(root,wrong,raw){
 root.replaceChildren();
 const input=String(raw||"").trim();
 // Accept numbered model responses, but bound every explanation to one short point.
 const sections=input.split(/(?=\b\d{1,2}[.)]\s)/u)
  .map(p=>p.trim()).filter(Boolean);
 const list=make("div","matching-explanation-list");
 wrong.forEach((item,i)=>{
  const row=make("div","matching-explanation-item");
  const name=make("strong",null,item.number+". ");
  const matching=sections.find(part=>new RegExp("^"+item.number+"[.)]\\s","u").test(part));
  let detail=matching?matching.replace(/^\d{1,2}[.)]\s*/u,"").trim():"";
  // Never print sprawling paragraphs: a single short explanation per error.
  if(detail.length>190){
   const sentences=detail.match(/[^.!?]+[.!?]?/gu)||[];
   detail=sentences[0]?.trim()||detail.slice(0,190);
   if(detail.length>190)detail=detail.slice(0,187).trimEnd()+"…";
  }
  if(!detail)detail=item.term+" — "+item.correctChoice+".";
  row.append(name,document.createTextNode(detail));list.append(row);
 });
 root.append(list);
}
function explainMarkup(root,text){
 root.replaceChildren();
 for(const [i,line] of String(text||"").split(/\n/).entries()){
  if(i)root.append(document.createElement("br"));
  const pieces=line.split(/(\*\*[^*]+\*\*)/);
  for(const piece of pieces){
   if(piece.startsWith("**")&&piece.endsWith("**")){
    const el=document.createElement("strong");el.textContent=piece.slice(2,-2);root.append(el);
   }else root.append(document.createTextNode(piece));
  }
 }
}
function make(tag,classes,text){
 const node=document.createElement(tag);
 if(classes)node.className=classes;
 if(text!=null)node.textContent=text;
 return node;
}
function renderEbookBlocks(host,blocks){
 host.replaceChildren();
 for(const block of blocks||[]){
  if(!block||typeof block.type!=="string")continue;
  if(block.type==="heading"){
   host.append(make("h2","point-heading",bookTypography(block.text)));continue;
  }
  if(block.type==="text"){
   host.append(make("p",null,bookTypography(block.text)));continue;
  }
  if(block.type==="table"){
   const wrap=make("div","ebook-table-wrap");
   const table=make("table","ebook-table");
   table.append(make("caption",null,block.title));
   const thead=make("thead");
   for(const headerRow of block.headerRows||[]){
    const tr=make("tr");
    for(const cellData of headerRow){
     const cell=make("th",null,typeof cellData==="string"?cellData:cellData.text);
     if(typeof cellData==="object"){
      cell.colSpan=Math.max(1,Number(cellData.colSpan)||1);
      cell.rowSpan=Math.max(1,Number(cellData.rowSpan)||1);
     }
     cell.scope="col";tr.append(cell);
    }
    thead.append(tr);
   }
   table.append(thead);
   const tbody=make("tbody");
   for(const rowData of block.rows||[]){
    const tr=make("tr");
    for(const value of rowData)tr.append(make("td",null,value));
    tbody.append(tr);
   }
   table.append(tbody);wrap.append(table);host.append(wrap);
   continue;
  }
  if(block.type==="list"){
   const ul=make("ul","ebook-bullets");
   for(const item of block.items||[])ul.append(make("li",null,bookTypography(item)));
   host.append(ul);continue;
  }
  if(block.type==="terms"){
   const details=make("details","ebook-vocab");
   details.open=true;
   details.append(make("summary",null,"📖 "+(block.title||"Словничок")));
   const dl=make("dl");
   for(const item of block.entries||[]){
    dl.append(make("dt",null,item.term),make("dd",null,bookTypography(item.definition)));
   }
   details.append(dl);host.append(details);continue;
  }
  if(block.type==="note"){
   const details=make("details","ebook-fact");
   details.open=true;
   details.append(make("summary",null,"✨ "+(block.title||"Цікавий факт")));
   details.append(make("p",null,bookTypography(block.text||"")));
   host.append(details);continue;
  }
  if(block.type==="source"){
   const details=make("details","ebook-source");
   details.open=true;
   details.append(make("summary",null,"📜 "+(block.title||"Історичне джерело")));
   details.append(make("p","source-caption",block.caption||""));
   details.append(make("blockquote",null,bookTypography(block.text||"")));
   host.append(details);continue;
  }
  if(block.type==="chart"){
   const figure=make("figure","ebook-chart");
   figure.append(make("figcaption",null,block.title||"Діаграма"));
   const body=make("div","ebook-chart-body");
   const pie=make("div","ebook-pie");
   pie.setAttribute("role","img");
   const colors=["#7953b7","#c0a5e5","#e9dff5","#a38cc5"];
   let sum=0;
   const segments=[];
   const items=make("ul");
   for(let i=0;i<(block.series||[]).length;i++){
    const part=block.series[i];
    const percent=Math.min(100,Math.max(0,Number(part.percent)||0));
    const from=sum;sum=Math.min(100,sum+percent);
    segments.push(colors[i%colors.length]+" "+from+"% "+sum+"%");
    const li=make("li");
    const chip=make("span","swatch");
    chip.style.background=colors[i%colors.length];
    li.append(chip,make("span",null,part.name+" — "+String(percent).replace(".",",")+" %"));
    items.append(li);
   }
   pie.style.background="conic-gradient("+segments.join(",")+")";
   pie.setAttribute("aria-label",(block.series||[]).map(x=>x.name+" "+x.percent+" відсотків").join(", "));
   body.append(pie,items);
   figure.append(body);
   if(block.caption)figure.append(make("p","chart-note",block.caption));
   host.append(figure);continue;
  }
  if(block.type==="conclusion"){
   const aside=make("aside","ebook-conclusion");
   aside.append(make("h3",null,block.title||"Висновки"));
   aside.append(make("p",null,block.text||""));
   host.append(aside);
  }
 }
}

function go(node){node?.scrollIntoView({behavior:"smooth",block:"start"})}
function flatten(list){
 for(const item of list||[]){
  if(item.type==="paragraph")lessons.push(item);
  if(item.children)flatten(item.children);
 }
}
function setTheme(){
 const next=document.documentElement.dataset.theme==="dark"?"light":"dark";
 document.documentElement.dataset.theme=next;
 toStore("urokum:ebook-theme",next);
 $("themeBtn").textContent=next==="dark"?"☀":"☾";
}
$("themeBtn").onclick=setTheme;
const theme=fromStore("urokum:ebook-theme",null);
if(theme){document.documentElement.dataset.theme=theme;$("themeBtn").textContent=theme==="dark"?"☀":"☾"}
$("contentsBtn").onclick=()=>{$("tocPanel").hidden=false;$("closeToc").focus()};
$("closeToc").onclick=()=>{$("tocPanel").hidden=true;$("contentsBtn").focus()};
$("tocPanel").addEventListener("click",event=>{if(event.target===$("tocPanel"))$("tocPanel").hidden=true});
document.addEventListener("keydown",event=>{if(event.key==="Escape")$("tocPanel").hidden=true});
function renderContents(nodes){
 const root=$("tocList");root.replaceChildren();
 function add(items){
  for(const item of items||[]){
   if(item.type==="chapter"){
    root.append(make("div","tocChapter",item.title));
   }else if(item.type==="paragraph"){
    const i=lessons.findIndex(x=>x.id===item.id);
    const button=make("button","tocItem",item.title);
    button.dataset.lesson=String(i);
    button.onclick=()=>{loadPoint(i,0);$("tocPanel").hidden=true};
    root.append(button);
   }
   if(item.children)add(item.children);
  }
 }
 add(nodes);
}
function showError(error){
 $("bookShell").hidden=true;
 $("loading").hidden=false;
 $("loading").replaceChildren();
 $("loading").append(make("p",null,"Не вдалося відкрити електронний текст: "+error.message));
 const retry=make("button","primary","Спробувати ще раз");
 retry.onclick=()=>loadPoint(lessonIndex,pointIndex);
 $("loading").append(retry);
}
function progress(){
 const lesson=lessons[lessonIndex],length=(points[lesson.id]||[]).length;
 $("progressName").textContent=lesson.title;
 $("progressStep").textContent="Пункт "+(pointIndex+1)+" / "+length;
 const n=(completed.has(lesson.id+":"+(pointIndex+1))||skipped.has(lesson.id+":"+(pointIndex+1)))?pointIndex+1:pointIndex;
 $("progressFill").style.width=(100*n/Math.max(1,length))+"%";
 document.querySelectorAll(".tocItem").forEach(button=>
  button.classList.toggle("current",Number(button.dataset.lesson)===lessonIndex));
}
function storeLocation(){
 toStore(SAVE,{lessonIndex,pointIndex});
 toStore("urokum:last-selection",{grade:11,subject:"Історія України",screen:"books"});
}
async function fetchPoint(i,j){
 const key=i+":"+j;
 if(textCache.has(key))return textCache.get(key);
 // Editorially prepared §3 points override PDF extraction, which can
 // accidentally join unrelated lines and paragraphs.
 if((lessons[i]?.id==="p3"&&j>=0&&j<=4)||(lessons[i]?.id==="p4"&&j>=0&&j<=1)){
  const url="/books/h11/paragraph-"+(lessons[i].id==="p4"?"4":"3")+"-point-"+(j+1)+".json";
  const response=await fetch(url,{cache:"no-store"});
  if(!response.ok)throw Error("Не вдалося завантажити оновлений текст пункту. Онови сторінку.");
  const data=await response.json();
  if(data.lessonId!==lessons[i].id||data.point!==j+1||!Array.isArray(data.blocks)||!data.blocks.length)
   throw Error("Отримано неправильну версію тексту пункту.");
  const paragraphs=data.blocks.filter(b=>b.type==="text").map(b=>b.text);
  if(!paragraphs.length)throw Error("У цьому пункті відсутній текст.");
  const source=data.blocks.flatMap(b=>b.type==="terms"?(b.entries||[]).map(e=>e.term+": "+e.definition):b.text?[b.text]:[]);
  const result={id:lessons[i].id,title:lessons[i].title,point:j+1,pointCount:(points[lessons[i].id]||[]).length,
   pages:data.pages,paragraphs,blocks:data.blocks,text:source.join("\n\n")};
  textCache.set(key,result);
  return result;
 }
 const req=await fetch("/api/ebook/"+BOOK+"/"+(i+1)+"/"+(j+1));
 let result;try{result=await req.json()}catch{throw Error("Сервер не повернув електронний текст")}
 if(!req.ok)throw Error(result.error||"Помилка читання");
 if(!result.paragraphs?.length)throw Error("Для цього пункту не знайдено тексту");
 textCache.set(key,result);
 return result;
}
async function loadPoint(i,j){
 if(!lessons[i])return;
 const length=(points[lessons[i].id]||[]).length;
 if(j<0||j>=length)return;
 const token=++loadToken;quizRun++;
 lessonIndex=i;pointIndex=j;current=null;quizState=null;
 storeLocation();
 $("bookShell").hidden=true;$("loading").hidden=false;
 $("loading").textContent="Готую електронний текст пункту "+(j+1)+"…";
 $("quiz").hidden=true;$("finished").hidden=true;$("review").hidden=true;$("paragraphSummary").hidden=true;
 activeTeacherQuizContext=[...currentTeacherThread()].reverse().find(m=>m.role==="user")?.context||null;
 renderTeacherMessages();
 refreshTeacherContext();
 $("evidenceView").hidden=true;$("readerArticle").hidden=false;
 try{
  const data=await fetchPoint(i,j);
  if(token!==loadToken)return;
  current=data;
  const lesson=lessons[i];
  $("lessonEyebrow").textContent="Історія України · 11 клас · "+lesson.title.split(".")[0];
  $("lessonTitle").textContent=lesson.title;
  const host=$("ebookText");
  if(Array.isArray(data.blocks)&&data.blocks.length)renderEbookBlocks(host,data.blocks);
  else{host.replaceChildren();data.paragraphs.forEach(part=>host.append(make("p",null,part)))}
  $("loading").hidden=true;$("bookShell").hidden=false;
  // An exam opens an exact source excerpt in a separate tab without losing the exam.
  const requested=new URLSearchParams(location.search).get("find");
  if(requested&&requested.length<400)
   setTimeout(()=>{if(token===loadToken)revealEvidenceInText(requested)},120);
  progress();
  const done=completed.has(lesson.id+":"+(j+1));
  const passed=skipped.has(lesson.id+":"+(j+1));
  $("readEnd").hidden=done||passed;
  if(done||passed)showCompletion(true);
  const url=new URL(location.href);url.searchParams.set("id",BOOK);
  url.searchParams.set("paragraph",String(i+1));url.searchParams.set("point",String(j+1));
  history.replaceState(null,"",url.pathname+url.search);
  window.scrollTo({top:0,behavior:"instant"});
 }catch(e){if(token===loadToken)showError(e)}
}
// Cache only reusable explanations, never a learner's free-form writing or chat.
// The cache key includes the exact task inputs and source text, so a different
// mistake or a revised paragraph gets its own explanation.
const EXPLANATION_STORE="urokum:ai-explanations:v4:"+BOOK;
const EXPLANATION_TASKS=new Set(["explain-wrong-matches","explain-false-statements","explain-wrong-answer"]);
const EXPLANATION_TTL=30*24*60*60*1000;
let explanationCache=fromStore(EXPLANATION_STORE,{});
const explanationInFlight=new Map();
function explanationKey(task,body){
 const payload=JSON.stringify({task,body});
 let a=2166136261,b=5381;
 for(let i=0;i<payload.length;i++){
  a=Math.imul(a^payload.charCodeAt(i),16777619)>>>0;
  b=(Math.imul(b,33)^payload.charCodeAt(i))>>>0;
 }
 return task+":"+a.toString(16)+":"+b.toString(16)+":"+payload.length;
}
function saveExplanation(key,answer){
 const now=Date.now();
 explanationCache[key]={answer,at:now};
 const valid=Object.entries(explanationCache).filter(([,v])=>v&&
  typeof v.answer==="string"&&v.at>now-EXPLANATION_TTL)
  .sort((x,y)=>y[1].at-x[1].at).slice(0,100);
 explanationCache=Object.fromEntries(valid);
 toStore(EXPLANATION_STORE,explanationCache);
}
async function aiCall(task,body,timeout=30000){
 const reusable=EXPLANATION_TASKS.has(task);
 const key=reusable?explanationKey(task,body):null;
 if(key){
  const entry=explanationCache[key];
  if(entry&&typeof entry.answer==="string"&&entry.at>Date.now()-EXPLANATION_TTL)
   return {answer:entry.answer,cached:true};
  if(explanationInFlight.has(key))return explanationInFlight.get(key);
 }
 const request=(async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  try{
   const response=await fetch("/api/tutor",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({task,...body}),signal:controller.signal});
   let data;try{data=await response.json()}catch{throw Error("ШІ повернув незрозумілу відповідь")}
   if(!response.ok)throw Error(data.error||"ШІ тимчасово не відповідає");
   if(key&&typeof data.answer==="string"&&data.answer.trim())
    saveExplanation(key,data.answer.trim());
   return data;
  }finally{clearTimeout(timer)}
 })();
 if(!key)return request;
 explanationInFlight.set(key,request);
 try{return await request}finally{explanationInFlight.delete(key)}
}
// Editor-provided questions for §1, point 1; keys are deterministic.
const PREPARED_P1_POINT1=[
 {type:"choice",question:"Які хронологічні межі має другий період Новітньої історії України?",
  options:["Кінець XVIII ст. — 1914 р.","1914—1945 рр.","1945 р. — початок XXI ст.","XVI—XVIII ст."],
  correct:2,explanation:"Другий період Новітньої історії України починається 1945 р. і триває до початку XXI ст.",
  sourceHint:"Таблиця «Періодизація історії України».",evidenceQuotes:["1945 р. — початок XXI ст."],exactEvidence:true},
 {type:"match",question:"Встановіть відповідність між хронологічними межами та назвою періоду.",
  rows:["1945 р. — перша половина 1950-х рр.","Друга половина 1950-х — середина 1960-х рр.","1985—1991 рр.","1991—2005 рр."],
  options:["Україна в умовах десталінізації","Становлення України як незалежної держави","Відновлення незалежності України","Україна в перші післявоєнні роки","Творення нової України"],
  answers:[3,0,2,1],sourceHint:"Таблиця «Структура другого періоду».",evidenceQuotes:["1945 р. — перша половина 1950-х рр.","Україна в перші післявоєнні роки","1985—1991 рр."],exactEvidence:true},
 {type:"multi",question:"Оберіть правильні твердження.",
  options:[
   "Нове радянське керівництво на чолі з Хрущовим дещо лібералізувало тоталітарний режим.",
   "Учасники національно-визвольного руху в період «шістдесятництва» зосередилися на збройній боротьбі.",
   "Чорнобильська катастрофа сталася в перші роки «перебудови».",
   "Другий період Новітньої історії України розпочався 1914 р.",
   "У період загострення кризи радянської системи влада послабила ідеологічний тиск на суспільство.",
   "Відкритий опір системі чинили дисиденти («незгодні»)."
  ],evidenceQuotes:["Нове радянське керівництво на чолі з Микитою Хрущовим дещо лібералізувало тоталітарний режим","У перші її роки Україні довелося пережити ще одну трагедію — Чорнобильську катастрофу","Відкритий опір системі чинили лише дисиденти"],exactEvidence:true,
   answers:[0,2,5],
   falseExplanations:{
    1:"Учасники національно-визвольного руху відмовилися від збройної боротьби й перейшли до критики радянської системи та морального опору.",
    3:"Другий період Новітньої історії України починається 1945 року, а не 1914-го.",
    4:"Під час загострення кризи радянської системи ідеологічний тиск посилився, а не послабився."
   },
   explanation:"Хибними є твердження 2, 4 і 5."},
 {type:"short",question:"Впізнайте історичних діячів за описом.",
  prompts:[
   "Очолював радянське керівництво, коли режим було дещо лібералізовано, а мільйони незаконно засуджених реабілітовано.",
   "Очолював партійне керівництво, яке започаткувало політику «перебудови»."
  ],answers:["Микита Хрущов","Михайло Горбачов"],
  evidenceQuotes:["Микитою Хрущовим","Горбачов","політику «перебудови»"],exactEvidence:true,
  aliases:[["хрущов","микита хрущов","м с хрущов","м хрущов"],["горбачов","михайло горбачов","м с горбачов","м горбачов"]]},
 {type:"open",question:"Як змінилися форми національно-визвольного руху в Україні порівняно з першими повоєнними роками? Опиши своїми словами.",
  referenceAnswer:"У перші повоєнні роки на західноукраїнських землях тривало збройне протистояння. Пізніше учасники руху відмовилися від збройних форм боротьби й зосередилися на критиці радянської системи та моральному опорі.",
  evidenceQuotes:["відмовилися від збройних форм боротьби й зосередилися на критиці радянської системи та моральному опорі","тривале збройне протистояння на західноукраїнських землях"],exactEvidence:true,
  explanation:"Порівняй збройне протистояння повоєнних років із подальшим ненасильницьким опором."}
];


/* Verified, editor-provided exercises for §1, point 2, textbook pp. 7–8. */
const PREPARED_P1_POINT2=[
 {type:"choice",question:"Між якими двома державами розгорнулося головне політичне протистояння, що поклало початок біполярній моделі світу після Другої світової війни?",
  options:["Велика Британія та Франція","США та СРСР","Німеччина та Японія","Китай та Індія"],
  correct:1,
  explanation:"Після Другої світової війни розгорнулося протистояння США та СРСР, унаслідок чого світ став біполярним.",
  evidenceQuotes:["Розгорнулося протистояння США та СРСР","протистояння США та СРСР"],
  sourceHint:"Сторінка 7. Речення про протистояння США та СРСР.",exactEvidence:true},
 {type:"match",question:"Установіть відповідність між поняттям та його визначенням.",
  rows:["Постіндустріальне суспільство","Права і свободи людини","НТР (науково-технічна революція)","Глобальні проблеми людства"],
  options:[
   "Якісний стрибок у розвитку продуктивних сил, перетворення науки на провідний чинник виробництва",
   "Суспільство, в економіці якого переважає інноваційний напрям розвитку та сфера послуг",
   "Поняття в міжнародному праві, що об’єднує групу серйозних порушень правил ведення бойових дій",
   "Соціальні можливості людини, обумовлені економічними й культурними чинниками",
   "Комплекс проблем і ситуацій, що зачіпають життєві інтереси всіх народів світу"
  ],
  answers:[1,3,0,4],
  explanation:"Правильна відповідність: 1-Б, 2-Г, 3-А, 4-Ґ. Зайвий варіант В стосується воєнного злочину.",
  sourceHint:"Сторінки 7–8. Визначення понять у блакитних рамках."},
 {type:"multi",question:"Оберіть правильні твердження.",
  options:[
   "Після Другої світової війни у політичній сфері світ став біполярним.",
   "Головними цінностями західного світу стали розвиток демократичних традицій та формування «держави добробуту».",
   "Наприкінці 1980-х — на початку 1990-х рр. країни соціалістичного табору досягли найвищого економічного розвитку.",
   "Характерною рисою розвитку світу було згортання НТР та зменшення глобалізації.",
   "За результатами Нюрнберзького та Токійського процесів воєнні злочинці були покарані.",
   "Війна стала єдиним способом вирішення глобальних проблем людства."
  ],
  answers:[0,1,4],
  falseExplanations:{
   2:"Наприкінці 1980-х — на початку 1990-х років країни соціалістичного табору переживали кризу та падіння комуністичних режимів, а не пік економічного розвитку.",
   3:"Науково-технічна революція і глобалізація поширювалися та прискорювали розвиток світу, а не згорталися.",
   5:"Глобальні проблеми людства потребують міжнародної співпраці; війна не є єдиним або належним способом їх розв’язання."
  },
  explanation:"Твердження 3, 4 і 6 хибні."},
 {type:"short",question:"Впізнайте поняття за описом.",
  prompts:["Поняття в міжнародному праві, яке об'єднує групу серйозних порушень правил ведення бойових дій та норм і принципів міжнародного гуманітарного права, що вчиняються умисно або через грубу необережність."],
  answers:["Воєнний злочин"],
  aliases:[["воєнний злочин","воєнні злочини"]],
  explanation:"Це воєнний злочин — серйозне порушення правил ведення бойових дій та міжнародного гуманітарного права.",
  sourceHint:"Сторінка 8. Блакитна рамка з визначенням воєнного злочину."},
 {type:"open",question:"Схарактеризуйте основні тенденції світового розвитку в другій половині XX — на початку XXI ст.",
  referenceAnswer:"Перехід до постіндустріального суспільства, біполярний світ і «холодна війна» (протистояння США і СРСР), утвердження демократії та «держави добробуту» на Заході, розгортання НТР, а також загострення глобальних проблем людства.",
  explanation:"Зверни увагу на зміни в суспільстві й економіці, міжнародні відносини, демократію, НТР і глобальні проблеми."}
];
const PREPARED_P1_POINT3=[
  {
    "type": "choice",
    "question": "Яка головна причина того, що український національний рух у роки війни не зміг реалізувати мету побудови незалежної держави?",
    "options": [
      "Відсутність підтримки з боку країн антигітлерівської коаліції",
      "Панування тоталітарного режиму та переслідування учасників руху",
      "Відмова лідерів ОУН та УПА від ідеї соборної України",
      "Нестача зброї та військового досвіду в учасників руху"
    ],
    "correct": 1,
    "explanation": "Тоталітарна влада придушувала український національний рух та переслідувала його учасників, що заважало реалізувати ідею незалежної держави.",
    "evidenceQuotes": [
      "тоталітарного режиму",
      "український національний рух"
    ],
    "sourceHint": "§ 1, пункт 3. Уроки Другої світової війни.",
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Історична пам'ять",
      "Політична нація"
    ],
    "options": [
      "Суверенна спільнота громадян певної держави незалежно від етнічного походження",
      "Сукупність історичних повідомлень, міфів та вражень про минуле, що передаються поколіннями",
      "Поняття міжнародного права про порушення правил ведення війни"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "Історична пам’ять передає уявлення про минуле між поколіннями. Політична нація об’єднує громадян держави незалежно від походження. Варіант В зайвий.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження щодо уроків Другої світової війни.",
    "options": [
      "Для перемоги народу необхідна спільна політична мета, яка перетворює його на політичну націю.",
      "Сподівання гарантувати безпеку лише собі за рахунок інших країн є цілком виправданими.",
      "Демократичні держави мають вживати заходів, щоб ідеї крайнього націоналізму не стали державною політикою.",
      "Україна посідає перше місце у світі за кількістю людських втрат у Другій світовій війні.",
      "Політика має відповідати загальнолюдським моральним принципам."
    ],
    "answers": [
      0,
      2,
      4
    ],
    "falseExplanations": {
      "1": "Безпека, побудована за рахунок інших країн, ненадійна. Для тривалого миру потрібні спільні зусилля та взаємна повага.",
      "3": "За наведеними в цьому завданні даними Україна посідає друге місце після Німеччини за кількістю людських втрат, а не перше."
    },
    "explanation": "Хибні твердження 2 та 4.",
    "prepared": true
  },
  {
    "type": "choice",
    "question": "Спираючись на уривок з виступу В. Зеленського, вкажіть, як він називає 9 травня та що вважає найбільшою подякою для сучасників.",
    "options": [
      "День скорботи; подяка за відбудову зруйнованих міст",
      "День Подяки; можливість народитися і жити",
      "День Перемоги; подяка за міжнародну допомогу",
      "День примирення; подяка за військову техніку"
    ],
    "correct": 1,
    "explanation": "У виступі 9 травня названо Днем Подяки, а найбільшою подякою для сучасників — можливість народитися й жити.",
    "evidenceQuotes": [
      "День Подяки",
      "можливість народитися і жити"
    ],
    "sourceHint": "§ 1, пункт 3. Історичне джерело — виступ В. Зеленського 9 травня 2019 року.",
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "open",
    "question": "Як сучасне українське суспільство вшановує пам'ять загиблих у Другій світовій війні? Наведіть два конкретні приклади.",
    "referenceAnswer": "Два конкретні приклади: 1) щорічні вшанування пам'яті загиблих представниками різних поколінь; 2) дбайлива турбота про меморіали й місця поховань, а також пошук загонами добровольців останків воїнів. Приймай дві різні конкретні дії з наведеного переліку.",
    "explanation": "Слід назвати два конкретні способи вшанування загиблих.",
    "prepared": true
  }
];
const PREPARED_P1_POINT4=[
  {
    "type": "choice",
    "question": "Яка особливість темпів зростання населення УРСР спостерігалася в різних регіонах за даними перепису 1959 року?",
    "options": [
      "Рівномірне зростання в усіх регіонах республіки",
      "Найвищий приріст у західних областях, спад у східних",
      "Найвищий приріст у Києві та на сході, а на заході — зменшення",
      "Зменшення населення в Києві через післявоєнну відбудову"
    ],
    "correct": 2,
    "explanation": "У різних регіонах населення змінювалося нерівномірно: найвищі темпи приросту спостерігалися в Києві та східних областях, тоді як у західних чисельність зменшувалася.",
    "evidenceQuotes": [
      "найвищі темпи приросту",
      "Києві",
      "західних областях"
    ],
    "sourceHint": "§ 1, пункт 4. Дані перепису населення 1959 року.",
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "choice",
    "question": "Про що свідчило те, що на початок 1960-х років кількість міського населення в УРСР вперше перевищила кількість сільського?",
    "options": [
      "Про занепад сільського господарства та голод",
      "Про те, що Україна стала індустріально-аграрною державою",
      "Про масове повернення населення з евакуації",
      "Про завершення суцільної колективізації"
    ],
    "correct": 1,
    "explanation": "Переважання міського населення засвідчувало зростання ролі промисловості й міст та перетворення України на індустріально-аграрну державу.",
    "evidenceQuotes": [
      "індустріально-аграрною",
      "кількість міського населення"
    ],
    "sourceHint": "§ 1, пункт 4. Абзац про урбанізацію.",
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про населення УРСР.",
    "options": [
      "Втрати населення за роки війни становили 16,7% довоєнних показників.",
      "Довоєнної чисельності населення вдалося досягти вже на початку 1950-х років.",
      "На початок 1960-х років кількість міського населення вперше перевищила сільське.",
      "У 1959 році найбільшою національною меншиною були росіяни (близько 17%).",
      "Територія УРСР після приєднання Криму в 1954 році продовжувала змінюватися."
    ],
    "answers": [
      0,
      2,
      3
    ],
    "falseExplanations": {
      "1": "Довоєнної чисельності населення вдалося досягти лише наприкінці 1950-х років, а не на початку.",
      "4": "Після приєднання Криму 1954 року територія УРСР залишалася незмінною."
    },
    "explanation": "Хибні твердження 2 і 5.",
    "prepared": true
  },
  {
    "type": "choice",
    "question": "Користуючись діаграмою «Національний склад населення УРСР (за переписом 1959 р.)», визначте частку українців та росіян відповідно.",
    "options": [
      "16,9% та 76,8%",
      "76,8% та 16,9%",
      "45% та 17%",
      "76,8% та 6,3%"
    ],
    "correct": 1,
    "explanation": "За даними діаграми українці становили 76,8% населення, а росіяни — 16,9%.",
    "evidenceQuotes": [
      "76,8",
      "16,9"
    ],
    "sourceHint": "§ 1, пункт 4. Діаграма «Національний склад населення УРСР (за переписом 1959 р.)».",
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "open",
    "question": "Які головні зміни відбулися в суспільстві та на території УРСР у повоєнний період? Назвіть дві ключові зміни.",
    "referenceAnswer": "ПРАВИЛО ПЕРЕВІРКИ: для правильної відповіді достатньо БУДЬ-ЯКИХ ДВОХ РІЗНИХ змін із трьох нижче. Не вимагай усі три, точних формулювань чи дат, якщо зміст переданий правильно. 1) Відновлення довоєнної чисельності населення після втрат Другої світової війни. 2) Перетворення України на індустріально-аграрну державу через зростання міст (урбанізацію). 3) Остаточне формування території УРСР після приєднання Криму в 1954 році. Якщо названо лише одну правильну зміну — відповідь неповна. Інші два змістовно різні правильні приклади теж зараховуй.",
    "explanation": "Зараховуються будь-які дві різні зміни: відновлення населення, урбанізація й індустріально-аграрний розвиток або завершення територіального формування УРСР.",
    "prepared": true
  }
];
const PREPARED_P2_POINT1=[
  {
    "type": "choice",
    "question": "Яка подія стала першим кроком на шляху до остаточного визначення кордону між УРСР та Польщею?",
    "options": [
      "Договір про радянсько-польський державний кордон від 16 серпня 1945 р.",
      "Люблінська угода від 9 вересня 1944 р.",
      "Тегеранська конференція 1943 р.",
      "Обмін прикордонними ділянками 1951 р."
    ],
    "correct": 1,
    "explanation": "Люблінська угода 9 вересня 1944 року започаткувала врегулювання питання кордону між УРСР та Польщею.",
    "sourceHint": "§ 2, пункт 1. Люблінська угода від 9 вересня 1944 р.",
    "evidenceQuotes": [
      "Люблінської угоди",
      "9 вересня 1944 р."
    ],
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Репатріація",
      "Обмін населенням"
    ],
    "options": [
      "Взаємне добровільне переселення на територію іншої держави представників певних груп населення відповідно до міждержавних домовленостей",
      "Повернення на батьківщину військовополонених і цивільних осіб та поновлення в громадянських правах",
      "Процес передачі частини українських етнічних земель Польщі"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "Репатріація — повернення на батьківщину. Обмін населенням — взаємне переселення за міждержавними домовленостями.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про адміністративно-територіальні зміни.",
    "options": [
      "Люблінська угода передбачала обмін населенням: українці переселялися на територію УРСР, а поляки — на територію майбутньої Польщі.",
      "Переселення населення від самого початку мало виключно добровільний характер і завершилося вчасно.",
      "Договір від 16 серпня 1945 р. встановлював кордон по «лінії Керзона» з відхиленням на схід на користь Польщі.",
      "Закарпатська Україна увійшла до складу УРСР одразу після підписання договору з Чехословаччиною у 1943 році.",
      "За радянсько-румунським договором 1947 р. до УРСР відходили Північна Буковина, Хотинщина та Ізмаїльщина."
    ],
    "answers": [
      0,
      2,
      4
    ],
    "falseExplanations": {
      "1": "Згодом переселення набуло примусового характеру та не завершилося у встановлені строки.",
      "3": "Договір із Чехословаччиною підписали в червні 1945 року, а Закарпатську область утворили в січні 1946-го."
    },
    "explanation": "Хибні твердження — 2 і 4.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте подію за описом.",
    "prompts": [
      "На завершальному етапі війни 26 листопада 1944 р. у Мукачеві З’їзд Народних комітетів ухвалив Маніфест. Який процес це започаткувало?"
    ],
    "answers": [
      "Приєднання Закарпатської України до УРСР"
    ],
    "aliases": [
      [
        "приєднання закарпатської україни до урср",
        "возз'єднання закарпатської україни з урср",
        "возз’єднання закарпаття з україною",
        "приєднання закарпаття до урср",
        "возз'єднання закарпаття",
        "приєднання закарпаття",
        "возз'єднання закарпатської україни",
        "приєднання закарпатської україни"
      ]
    ],
    "explanation": "Маніфест у Мукачеві був пов’язаний із приєднанням Закарпатської України до УРСР.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Назвіть два наслідки врегулювання територіальних питань для України.",
    "referenceAnswer": "Зараховуй будь-які ДВА різні змістовно правильні наслідки: 1) остаточне встановлення і юридичне закріплення кордонів УРСР; 2) збільшення території УРСР; 3) демографічні зміни у складі населення; 4) приєднання деяких давніх українських етнічних земель (при цьому частина залишилася поза УРСР). Дві різні правильні зміни = повна відповідь. Не вимагай усіх чотирьох або дослівних формулювань; одна правильна зміна = неповна відповідь.",
    "explanation": "Достатньо двох різних наслідків територіальних змін.",
    "prepared": true
  }
];
// Compare short factual answers without penalizing capitalization,
// punctuation, whitespace or a single typo in a sufficiently long word.
const PREPARED_P2_POINT2=[
  {
    "type": "choice",
    "question": "Яку мету переслідувала польська влада, проводячи операцію «Вісла»?",
    "options": [
      "Примусове повернення українців до УРСР",
      "Полонізація українських етнічних земель та остаточне усунення УПА",
      "Створення спільної польсько-української адміністрації на Закерзонні",
      "Захист українського населення від репресій радянської влади"
    ],
    "correct": 1,
    "explanation": "Операцію провели для полонізації українських етнічних земель та ліквідації опори УПА в Закерзонні.",
    "sourceHint": "§ 2, пункт 2. Перший абзац про мету операції «Вісла».",
    "evidenceQuotes": [
      "полонізувати ці землі й остаточно прибрати УПА",
      "остаточно прибрати УПА"
    ],
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Операція «Вісла»",
      "Етнічна чистка"
    ],
    "options": [
      "Політика, спрямована на насильницьке вигнання з певної території осіб іншої етнічної групи (зокрема через переселення, примусову еміграцію, депортацію чи геноцид)",
      "Військово-адміністративна операція, яка по суті була етнічною чисткою та здійснювалася в 1947 р. за домовленістю керівництва Польщі, СРСР та Чехословаччини",
      "Процес добровільного переселення українців на західні землі Польщі"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "Операція «Вісла» — конкретна депортаційна акція 1947 року. Етнічна чистка — загальне поняття насильницького вигнання етнічної групи.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про перебіг та наслідки операції «Вісла».",
    "options": [
      "Для тих, хто ухилявся від переселення або повертався додому, було створено концентраційний табір на околицях польського міста Явожно.",
      "Операція «Вісла» передбачала переселення українців виключно на територію УРСР.",
      "Унаслідок депортаційних акцій заселені українцями землі на території Польщі були полонізовані.",
      "Після операції «Вісла» загони УПА в Закерзонні активізували збройну боротьбу та збільшили свою чисельність.",
      "У 1990 р. Сенат Республіки Польща засудив операцію «Вісла»."
    ],
    "answers": [
      0,
      2,
      4
    ],
    "falseExplanations": {
      "1": "Українців переселяли на захід і північ Польщі, на так звані «повернуті землі», а не виключно до УРСР.",
      "3": "Втративши підтримку населення, підрозділи УПА припинили боротьбу в Закерзонні за наказом Романа Шухевича."
    },
    "explanation": "Хибними є твердження 2 та 4.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте табір за описом.",
    "prompts": [
      "Який табір створили для тих, хто намагався уникнути переселення або повертався додому під час операції «Вісла», і де утримували близько 3800 осіб?"
    ],
    "answers": [
      "Концентраційний табір Явожно"
    ],
    "aliases": [
      [
        "табір явожно",
        "явожно",
        "концентраційний табір явожно",
        "концтабір явожно",
        "концентраційний табір на околицях польського міста явожно",
        "табір у явожно",
        "табір в явожно",
        "концентраційний табір у явожно",
        "концентраційний табір в явожно"
      ]
    ],
    "explanation": "У таборі Явожно поблизу однойменного польського міста утримували близько 3800 осіб.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Яке значення мали рейди близько 300 членів УПА через Угорщину, Польщу та Чехословаччину до Західної Німеччини після операції «Вісла»?",
    "referenceAnswer": "Рейди мали велике пропагандистське значення: вони прорвали інформаційну блокаду та донесли до широких кіл світової громадськості відомості про боротьбу українців проти комуністичного режиму. Зараховуй відповідь, яка правильно передає обидві ключові ідеї — прорив інформаційної блокади та інформування світу про український визвольний рух; не вимагай дослівного збігу чи переліку всіх країн маршруту.",
    "explanation": "Рейди допомогли прорвати інформаційну блокаду й розповісти світові про українську боротьбу.",
    "prepared": true
  }
];
const PREPARED_P2_POINT3=[
  {
    "type": "choice",
    "question": "З якою метою сталінське керівництво ухвалило рішення про розширення прав союзних республік у сфері міжнародних відносин у 1944 році?",
    "options": [
      "Щоб надати УРСР можливість проводити самостійну зовнішню політику",
      "Щоб подати приєднання західних областей як возз’єднання та збільшити кількість представників СРСР в ООН",
      "Щоб створити Народний комісаріат оборони УРСР",
      "Щоб підтримати вступ до ООН Цейлону та Лаосу"
    ],
    "correct": 1,
    "explanation": "Сталінське керівництво прагнуло представити територіальні зміни як возз’єднання та отримати додаткові голоси в ООН.",
    "sourceHint": "§ 2, пункт 3. Абзац про мету розширення прав союзних республік.",
    "evidenceQuotes": [
      "подати приєднання західних областей України та Білорусії як акт возз’єднання територій",
      "збільшити кількість своїх представників в ООН"
    ],
    "exactEvidence": true,
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між посадою та особою, яка її обіймала.",
    "rows": [
      "Перший керівник Народного комісаріату закордонних справ УРСР",
      "Керівник Народного комісаріату оборони УРСР"
    ],
    "options": [
      "В. Герасименко",
      "О. Корнійчук",
      "Д. Мануїльський"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "О. Корнійчук першим очолив наркомат закордонних справ УРСР, а В. Герасименко — наркомат оборони.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про діяльність УРСР на міжнародній арені.",
    "options": [
      "УРСР була обрана непостійним членом Ради Безпеки ООН у 1948—1949 рр.",
      "УРСР мала право самостійно, без узгодження з СРСР, підписувати міжнародні договори.",
      "Представник УРСР відіграв важливу роль у прийнятті рішення про поділ Палестини та створення Держави Ізраїль.",
      "У 1947 році УРСР встановила прямі дипломатичні відносини з Великою Британією.",
      "У лютому 1947 року УРСР підписала мирні договори з Італією, Румунією, Угорщиною, Болгарією та Фінляндією."
    ],
    "answers": [
      0,
      2,
      4
    ],
    "falseExplanations": {
      "1": "Зовнішньополітичні рішення УРСР підпорядковувалися радянському керівництву.",
      "3": "Пропозиція Великої Британії 1947 року про прямі дипломатичні відносини залишилася без відповіді."
    },
    "explanation": "Хибні твердження — 2 і 4.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте конференцію за описом.",
    "prompts": [
      "Яка конференція відбулася в 1948 році та вирішувала питання режиму торгового судноплавства на Дунаї за активної участі української делегації?"
    ],
    "answers": [
      "Дунайська конференція 1948 р."
    ],
    "aliases": [
      [
        "дунайська конференція",
        "дунайська конференція 1948 р",
        "дунайська конференція 1948 року",
        "конференція на дунаї",
        "дунайська конференція 1948",
        "дунайська"
      ]
    ],
    "explanation": "У 1948 році Дунайська конференція розглядала режим торгового судноплавства на річці Дунай.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Чому, незважаючи на активну зовнішньополітичну діяльність, УРСР не могла проводити самостійну зовнішню політику? Наведіть два факти.",
    "referenceAnswer": "Для повної відповіді учень має назвати два факти: (1) УРСР входила до складу Радянського Союзу й не могла самостійно визначати зовнішню політику; (2) УРСР діяла в межах політики, яку диктувало союзне керівництво; конкретний приклад — угоди щодо кордонів із Польщею та Чехословаччиною підписували представники союзного Наркомату закордонних справ. Зараховуй змістовно правильні формулювання. Якщо учень лише двічі перефразував загальну тезу про відсутність незалежності без окремого факту чи прикладу — відповідь неповна.",
    "explanation": "Зовнішньополітичні повноваження УРСР залишалися під контролем союзного керівництва.",
    "prepared": true
  }
];
const PREPARED_P3_POINT1=[
  {
    "type": "choice",
    "question": "Яке твердження найточніше характеризує масштаб руйнувань, завданих господарству УРСР унаслідок війни?",
    "options": [
      "Збитки були співмірні з витратами на нове будівництво в 1920–1941 рр.",
      "Загальні збитки були в 5 разів більші за суму, витрачену на нове будівництво в 1920–1941 рр.",
      "Найбільших втрат зазнала легка промисловість, а сільське господарство майже не постраждало.",
      "Збитки були незначними, оскільки бойові дії не торкнулися промислових регіонів."
    ],
    "correct": 1,
    "sourceQuote": "Загальні збитки, завдані господарству УРСР, були в 5 разів більші за суму, витрачену Україною на нове будівництво в 1920—1941 рр.",
    "evidenceQuotes": [
      "Загальні збитки, завдані господарству УРСР, були в 5 разів більші за суму, витрачену Україною на нове будівництво в 1920—1941 рр."
    ],
    "exactEvidence": true,
    "explanation": "Війна завдала господарству УРСР збитків, що вп’ятеро перевищували витрати на будівництво за 1920–1941 роки.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Відбудова",
      "Репресії (як кампанія)"
    ],
    "options": [
      "Відновлення зруйнованого господарства",
      "Переслідування та покарання осіб, ініційовані владою (зокрема, за «антирадянські зв’язки»)",
      "Перейменування Ради Народних Комісарів на Раду Міністрів УРСР"
    ],
    "answers": [
      0,
      1
    ],
    "explanation": "Відбудова — відновлення господарства. Репресії — переслідування та покарання людей за рішенням влади.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про повоєнну відбудову в УРСР.",
    "options": [
      "Відбудова здійснювалася переважно за рахунок населення та зменшення видатків на його потреби.",
      "Сільське господарство в 1945 році вже досягло довоєнного рівня врожаю.",
      "До кінця 1945 року було відновлено 44% довоєнних потужностей машинобудівної промисловості.",
      "У 1946 році Раду Народних Комісарів було перейменовано на Раду Міністрів УРСР.",
      "На підприємствах у повоєнний час скасували восьмигодинний робочий день і відпустки."
    ],
    "answers": [
      0,
      2,
      3
    ],
    "falseExplanations": {
      "1": "У 1945 році сільське господарство дало лише третину довоєнного врожаю.",
      "4": "Після війни восьмигодинний робочий день і відпустки, навпаки, відновили."
    },
    "explanation": "Хибні твердження — 2 і 5.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте захід радянської влади за описом.",
    "prompts": [
      "У лютому 1947 р. відбулися вибори до Верховної Ради, у грудні 1947 р. — до місцевих Рад, а органи управління воєнного часу ліквідували. Який процес описано?"
    ],
    "answers": [
      "Відновлення діяльності органів радянської влади"
    ],
    "aliases": [
      [
        "відновлення діяльності органів радянської влади",
        "відновлення органів радянської влади",
        "відновлення радянської влади",
        "відновлення діяльності радянських органів влади",
        "відновлення роботи радянських органів влади",
        "відновлення діяльності рад"
      ]
    ],
    "explanation": "Після війни відновили роботу органів радянської влади та провели вибори до Рад.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Назвіть два прояви репресивних кампаній радянської влади в післявоєнний період, згадані в тексті.",
    "referenceAnswer": "Для повної відповіді учень має назвати будь-які ДВА РІЗНІ прояви: 1) репресії проти військових (звинувачення у зловживанні владою, бездіяльності чи неналежному виконанні обов'язків); 2) повторне заслання вже звільнених осіб через звинувачення в «антирадянських зв'язках»; 3) арешт і розстріл у 1952 році групи «інженерів-шкідників» металургійного комбінату міста Сталіно. Приймай правильні перекази своїми словами; за один правильний приклад оцінюй як частково правильну відповідь, за два — як повністю правильну.",
    "explanation": "Приклади репресій: переслідування військових, заслання раніше звільнених осіб, арешт і розстріл групи інженерів у Сталіно.",
    "prepared": true
  }
];
const PREPARED_P3_POINT2=[
  {
    "type": "choice",
    "question": "Як змінилася кількість політичних в’язнів-українців у таборах ГУТАБу в післявоєнний період?",
    "options": [
      "Зменшилася вдвічі через масові амністії",
      "Зросла у 2,4 разу й досягла 20 % усіх ув’язнених",
      "Залишилася незмінною порівняно з довоєнним часом",
      "Зросла в 5 разів і становила половину всіх в’язнів"
    ],
    "correct": 1,
    "sourceQuote": "зросла у 2,4 разу й досягла 20 % усіх ув’язнених",
    "evidenceQuotes": [
      "У післявоєнний період кількість політичних в’язнів-українців, більшість із яких становили представники національно-визвольного руху, у таборах ГУТАБу, за підрахунками дослідників, зросла у 2,4 разу й досягла 20 % усіх ув’язнених."
    ],
    "exactEvidence": true,
    "explanation": "Кількість політичних в’язнів-українців у повоєнний час зросла у 2,4 разу й становила 20 % усіх ув’язнених.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "ГУТАБ",
      "Повстання в таборах"
    ],
    "options": [
      "Активні дії в’язнів із висуванням вимог полегшити режим утримання та політичних вимог",
      "Головне управління виправно-трудових таборів, трудових поселень і місць утримання, що існувало в СРСР у 1934–1956 рр.",
      "Підпільний комітет із підготовки втечі з табору"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "ГУТАБ — система виправно-трудових таборів. Повстання — організований спротив в’язнів із вимогами змін.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про українців у таборах ГУТАБу.",
    "options": [
      "Більшість політичних в’язнів-українців становили представники національно-визвольного руху.",
      "У 1946–1956 рр. у таборах ГУТАБу відбулося 47 повстань, у яких українці взяли найактивнішу участь.",
      "Повстанці висували виключно вимоги полегшити режим утримання, не висуваючи політичних вимог.",
      "Українські підпільні повстанські структури існували в таборах «Озерлаг» та «Речлаг».",
      "Усі повстання в таборах ГУТАБу завершилися перемогою в’язнів і ліквідацією таборів."
    ],
    "answers": [
      0,
      1,
      3
    ],
    "falseExplanations": {
      "2": "Крім побутових, повстанці висували політичні вимоги: перегляд справ, звільнення невинно засуджених і припинення репресій.",
      "4": "Повстання закінчилися поразками, однак сприяли наближенню кінця системи ГУТАБу."
    },
    "explanation": "Хибні твердження — 3 та 5.",
    "prepared": true
  },
  {
    "type": "choice",
    "question": "Чому в лютому 1950 року не відбулося підготовлене українськими в’язнями повстання в таборі № 1 на Інті?",
    "options": [
      "Через втручання міжнародних спостерігачів",
      "Через зраду провокатора",
      "Через масову амністію політичних в’язнів",
      "Через переведення всіх українців до іншого табору"
    ],
    "correct": 1,
    "sourceQuote": "У лютому 1950 р. через зраду провокатора підготовка повстання припинилася.",
    "evidenceQuotes": [
      "У лютому 1950 р. через зраду провокатора підготовка повстання припинилася."
    ],
    "exactEvidence": true,
    "explanation": "Підготовку повстання в таборі № 1 на Інті зупинили після зради провокатора.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Яке значення мали повстання в таборах ГУТАБу, незважаючи на те, що вони закінчилися поразками? Дайте коротку відповідь.",
    "referenceAnswer": "Повстання, хоч і закінчилися поразками, відіграли важливу роль у наближенні кінця системи ГУТАБу. Для повної правильної відповіді достатньо зазначити, що вони послаблювали табірну систему й наближали її кінець. Не вимагай докладного переказу, додаткових фактів або дослівного формулювання.",
    "explanation": "Повстання наблизили кінець системи ГУТАБу.",
    "prepared": true
  }
];
const PREPARED_P3_POINT3=[
  {
    "type": "choice",
    "question": "Яка особливість відбудови економіки УРСР у повоєнний період згадується в тексті?",
    "options": [
      "Республіка отримала значну фінансову допомогу від країн Заходу",
      "Основна увага приділялася розвитку важкої промисловості та енергетики (80 % капіталовкладень)",
      "Економіка України розбудовувалася як самостійний і самодостатній комплекс",
      "Відбудова відбувалася виключно на основі новітніх технологій та модернізації"
    ],
    "correct": 1,
    "sourceQuote": "під час відбудови основна увага приділялася розвитку важкої промисловості та енергетики (80 % капіталовкладень)",
    "evidenceQuotes": [
      "під час відбудови основна увага приділялася розвитку важкої промисловості та енергетики (80 % капіталовкладень)"
    ],
    "explanation": "На важку промисловість та енергетику спрямовували 80 % капіталовкладень.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Екстенсивний шлях розвитку",
      "Модернізація"
    ],
    "options": [
      "Оновлення, узгодження чогось із сучасними вимогами з метою досягнення нового якісного стану",
      "Спосіб збільшення обсягів виробництва завдяки кількісному приросту всіх елементів продуктивних сил за незмінного рівня технічної основи виробництва",
      "Система управління економікою, за якої влада зосереджується в руках вищого бюрократичного апарату"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "Екстенсивний шлях передбачає збільшення кількості ресурсів без зміни технічної основи; модернізація — оновлення відповідно до сучасних вимог.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про відбудову в УРСР.",
    "options": [
      "З евакуації на схід СРСР повернулося лише 15 % підприємств.",
      "Республіка отримала повне відшкодування за втрачене під час війни майно.",
      "На сільське господарство виділяли лише 7 % капіталовкладень.",
      "У 1947 р. у вугільній і металургійній промисловості жінки становили 35 % від усіх працюючих.",
      "П'ятирічний план на 1946–1950 рр. на перше місце висував задоволення потреб легкої промисловості."
    ],
    "answers": [
      0,
      2,
      3
    ],
    "falseExplanations": {
      "1": "Жодного відшкодування за втрачене майно УРСР не отримала.",
      "4": "П’ятирічний план висував на перше місце військові потреби СРСР, а не легку промисловість."
    },
    "explanation": "Правильні твердження — 1, 3 та 4.",
    "prepared": true
  },
  {
    "type": "choice",
    "question": "Чому, незважаючи на надзвичайні зусилля селянства, у сільському господарстві до кінця п'ятирічки так і не вдалося досягти показників довоєнного розвитку?",
    "options": [
      "Через відмову селян працювати в колгоспах",
      "Через занедбаність земель за роки війни, відсутність техніки та тягла, а також репресивні методи влади",
      "Через те, що всі кошти були спрямовані на легку промисловість",
      "Через масову механізацію сільського господарства"
    ],
    "correct": 1,
    "evidenceQuotes": [
      "Ситуацію в сільському господарстві ускладнювали занедбаність земель за роки війни і відсутність придатних для роботи тракторів, комбайнів, автомобілів і навіть найпростіших землеробських знарядь, тягла."
    ],
    "sourceQuote": "Ситуацію в сільському господарстві ускладнювали занедбаність земель за роки війни і відсутність придатних для роботи тракторів, комбайнів, автомобілів і навіть найпростіших землеробських знарядь, тягла.",
    "explanation": "Занедбаність земель, нестача техніки та тягла й репресивні методи влади ускладнювали відбудову села.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Які результати відбудови промисловості УРСР у 1946–1950 рр. наводяться в тексті? Назвіть два факти.",
    "referenceAnswer": "Зараховуй будь-які ДВА РІЗНІ факти з наведених користувачем: (1) обсяг промислового виробництва у 1946–1950 роках зріс у 4,4 разу та/або перевищив довоєнний рівень 1940 року на 15 %; (2) обсяг виробництва легкої промисловості 1950 року був на 20 % нижчим за довоєнний; (3) у сільському господарстві не досягли довоєнного рівня, зокрема валовий збір зернових 1950 року становив лише 85 % довоєнного. Хоча третій факт стосується сільського господарства, приймай його як один з допустимих фактів за умовою автора завдання. Якщо учень чітко називає зростання промисловості в 4,4 разу та перевищення рівня 1940 року на 15 %, це дві окремі точні статистичні характеристики й теж може зараховуватися як повна відповідь. Не вимагай дослівного збігу, допускай стислий переказ.",
    "explanation": "Промислове виробництво зросло в 4,4 разу й перевищило рівень 1940 року на 15 %, але легка промисловість відставала на 20 %; збір зернових становив 85 % довоєнного.",
    "prepared": true
  }
];
const PREPARED_P3_POINT4=[
  {
    "type": "choice",
    "question": "Як сталінське керівництво реагувало на прохання керівників областей зменшити планові завдання хлібозаготівлі в липні 1946 року?",
    "options": [
      "Погодилося зменшити плани та надати продовольчу допомогу селам",
      "Відповіло репресивними заходами проти керівників колгоспів і комуністів",
      "Дозволило селянам залишати собі частину врожаю",
      "Звернулося по міжнародну допомогу до країн Заходу"
    ],
    "correct": 1,
    "sourceQuote": "Відповіддю на звернення про допомогу стали репресивні заходи.",
    "evidenceQuotes": [
      "Відповіддю на звернення про допомогу стали репресивні заходи."
    ],
    "explanation": "На прохання зменшити плани влада відповіла репресіями, зокрема судовим переслідуванням голів колгоспів і дисциплінарними покараннями.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Голод 1946–1947 рр.",
      "Масовий штучний голод"
    ],
    "options": [
      "Масова загибель людей від голоду на території УРСР, спричинена умисними діями сталінської влади",
      "Масовий штучний голод, організований керівництвом ВКП(б) та урядом СРСР",
      "Тимчасове явище, викликане виключно посухою"
    ],
    "answers": [
      1,
      0
    ],
    "explanation": "Обидва визначення стосуються штучного голоду; варіант В хибний, адже причини не обмежувалися посухою.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про голод 1946–1947 рр.",
    "options": [
      "Навесні-влітку 1946 р. 16 областей України уразила посуха, урожайність зернових склала 2–3 ц/га.",
      "Через голод селяни тікали в більш благополучні райони, але каральні органи їх повертали.",
      "У 1946–1947 рр. СРСР припинив експорт зерна до країн Європи, щоб допомогти голодуючим.",
      "За неповними даними, від голоду в 1946–1947 рр. у містах і селах УРСР померло понад 1 млн осіб.",
      "М. Хрущов отримав від Й. Сталіна повну підтримку та ресурси для подолання голоду."
    ],
    "answers": [
      0,
      1,
      3
    ],
    "falseExplanations": {
      "2": "СРСР продовжував експортувати зерно до країн Європи: за 1946—1947 рр. — 2,5 млн т.",
      "4": "Й. Сталін відкинув прохання М. Хрущова про допомогу."
    },
    "explanation": "Правильні твердження — 1, 2 та 4.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте подію за описом.",
    "prompts": [
      "У березні 1947 року М. Хрущова на посаді першого секретаря ЦК КП(б)У змінив Л. Каганович, а для посівної кампанії надали позику насіння. Про яку подію або реакцію влади йдеться?"
    ],
    "answers": [
      "Зміна керівництва УРСР через голод 1946–1947 рр."
    ],
    "aliases": [
      [
        "зміна керівництва урср через голод 1946–1947 рр",
        "зміна керівництва урср",
        "зміна керівництва через голод",
        "зміна керівництва",
        "реакція влади на голод",
        "реакція влади на голод 1946–1947",
        "заміна хрущова кагановичем",
        "заміна хрущова на кагановича",
        "призначення кагановича",
        "зміна першого секретаря цк кпбу",
        "голод 1946–1947 років"
      ]
    ],
    "explanation": "У березні 1947 р. Л. Каганович змінив М. Хрущова на посаді першого секретаря ЦК КП(б)У.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Назвіть дві причини масового штучного голоду 1946–1947 рр. в УРСР, спираючись на текст.",
    "referenceAnswer": "Зараховуй будь-які ДВІ РІЗНІ правильні причини: (1) посуха 1946 року, неврожай; (2) сталінська політика використання ресурсів села для відбудови промисловості та відмова від необхідних реформ; (3) збільшення примусових планів хлібозаготівлі з 340 до 360 млн пудів і вилучення зерна, навіть насіннєвого фонду; (4) експорт СРСР 2,5 млн т зерна під час голоду; (5) відмова центрального керівництва надати допомогу УРСР. Оцінюй зміст, а не дослівний збіг; одна причина — частково правильно, дві різні — повністю правильно.",
    "explanation": "Причинами були посуха та державна політика: примусові хлібозаготівлі, експорт зерна й недостатня допомога голодуючим.",
    "prepared": true
  }
];
const PREPARED_P3_POINT5=[
  {
    "type": "choice",
    "question": "Як змінилася чисельність населення УРСР у 1951 році порівняно з довоєнним 1940 роком?",
    "options": [
      "Зросла на 2,5 млн осіб",
      "Зменшилася на 4,1 млн осіб (становила 37,2 млн)",
      "Залишилася на тому самому рівні",
      "Зменшилася на 10 млн осіб"
    ],
    "correct": 1,
    "sourceQuote": "населення республіки в 1951 р. становило 37,2 млн осіб, що на 4,1 млн менше, ніж у довоєнному 1940 р.",
    "evidenceQuotes": [
      "населення республіки в 1951 р. становило 37,2 млн осіб, що на 4,1 млн менше, ніж у довоєнному 1940 р."
    ],
    "explanation": "У 1951 році населення УРСР становило 37,2 млн осіб — на 4,1 млн менше, ніж у 1940 році.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Грошова реформа",
      "Скасування карткової системи"
    ],
    "options": [
      "Захід, що мав на меті впорядкувати фінансову систему",
      "Перехід до продажу товарів у відкритій торгівлі за єдиними державними роздрібними цінами",
      "Процес прискореної урбанізації"
    ],
    "answers": [
      0,
      1
    ],
    "explanation": "Грошова реформа впорядковувала фінансову систему, а скасування карток означало перехід до відкритої торгівлі за єдиними цінами.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть правильні твердження про демографічну ситуацію та рівень життя.",
    "options": [
      "За роки війни понад 3 млн громадян республіки загинуло на фронтах.",
      "Після 1947 р. заробітна плата зросла лише в 1,5 разу, а державні ціни майже втричі перевищували довоєнний рівень.",
      "Грошова реформа 1947 року найбільше допомогла селянам, які зберігали гроші вдома.",
      "За вкладами в ощадних касах понад 10 тис. руб. заощадження зменшувалися на дві третини.",
      "Скасування карткової системи викликало ажіотажний попит на товари в магазинах."
    ],
    "answers": [
      0,
      1,
      3
    ],
    "falseExplanations": {
      "2": "Обмін готівки, що зберігалася вдома, відбувався у співвідношенні 1:10, тому селяни зазнали великих втрат.",
      "4": "У підручнику зазначено, що полиці були заповнені товарами, але попиту на них не було через високі ціни."
    },
    "explanation": "Правильні твердження — 1, 2 і 4.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте подію за описом.",
    "prompts": [
      "У грудні 1947 року скасували картки на продовольчі й промислові товари, запровадили відкриту торгівлю за єдиними цінами та одночасно провели грошову реформу. Назвіть ці зміни."
    ],
    "answers": [
      "Скасування карткової системи та грошова реформа 1947 року"
    ],
    "aliases": [
      [
        "скасування карткової системи та грошова реформа 1947 року",
        "скасування карткової системи і грошова реформа",
        "скасування карток і грошова реформа",
        "скасування карток та грошова реформа",
        "скасування карткової системи та грошова реформа",
        "грошова реформа і скасування карткової системи",
        "грошова реформа та скасування карткової системи",
        "грошова реформа 1947 року і скасування карток",
        "скасування продуктових карток і грошова реформа",
        "скасування карток та реформа грошей"
      ]
    ],
    "explanation": "У грудні 1947 року скасували карткову систему та провели грошову реформу.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Назвіть два негативні наслідки грошової реформи 1947 року для населення, згадані в тексті.",
    "referenceAnswer": "Приймай будь-які ДВА РІЗНІ змістовно правильні наслідки: (1) зменшення заощаджень у вкладах (від 3 до 10 тисяч рублів — на третину; понад 10 тисяч — на дві третини); (2) втрати селян та інших людей, які зберігали готівку вдома, через обмін у співвідношенні 1:10; (3) загалом реформа не забезпечила суттєвого підвищення життєвого рівня населення. Не вимагай дослівності та обов'язкового відтворення всіх цифр. Один факт — частково правильно. Не рахуй двічі один і той самий наслідок, просто перефразований.",
    "explanation": "Реформа знецінила частину заощаджень, особливо готівку селян, і не принесла суттєвого поліпшення рівня життя.",
    "prepared": true
  }
];
const PREPARED_P4_POINT1=[
  {
    "type": "choice",
    "question": "Який термін використовувався в СРСР для позначення політики примусового об’єднання одноосібних селянських господарств у колективні?",
    "options": [
      "Десталінізація",
      "Колективізація",
      "Радянізація",
      "Індустріалізація"
    ],
    "correct": 1,
    "explanation": "Примусове об’єднання одноосібних селянських господарств у колективні називається колективізацією.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між поняттям та його визначенням.",
    "rows": [
      "Операція «Захід»",
      "Депортація",
      "Радянізація",
      "Націоналізація"
    ],
    "options": [
      "Передача державі промисловості, банків, транспорту та іншого майна.",
      "Примусове виселення з місця постійного проживання осіб, яких влада вважала соціально небезпечними.",
      "Примусове переселення населення західних областей України (зокрема родин учасників ОУН та УПА) у віддалені регіони СРСР.",
      "Процес переходу від аграрного до індустріального суспільства.",
      "Політика встановлення радянської влади й запровадження радянських порядків на певній території."
    ],
    "answers": [
      2,
      1,
      4,
      0
    ],
    "explanation": "Операція «Захід» — примусове переселення; депортація — примусове виселення; радянізація — встановлення радянських порядків; націоналізація — передача власності державі. Г — зайвий варіант.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть три правильні твердження щодо політики радянізації в західних областях УРСР.",
    "options": [
      "Політика радянізації розпочалася лише після 1947 року.",
      "Для прискорення радянізації влада використовувала репресії, зокрема депортації населення.",
      "Операція «Захід» передбачала виселення переважно родин учасників ОУН та УПА.",
      "У результаті депортацій 1944–1946 рр. західні області покинуло близько 500 тисяч осіб.",
      "Радянізація супроводжувалася націоналізацією промисловості та конфіскацією землі.",
      "Політика радянізації не торкнулася релігійного життя в регіоні."
    ],
    "answers": [
      1,
      2,
      4
    ],
    "falseExplanations": {
      "0": "Радянізація західноукраїнських земель розпочалася ще в 1939—1940 роках, а після війни її поновили.",
      "3": "У тексті за 1944—1946 роки зазначено 36 609 депортованих осіб із семи областей, а не 500 тисяч.",
      "5": "Радянізація торкнулася й релігійного життя; населення боялося переслідувань на релігійному ґрунті."
    },
    "explanation": "Правильні твердження — 2, 3 і 5.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Впізнайте подію за описом.",
    "prompts": [
      "Вона розпочалася 21 жовтня 1947 р. і передбачала виселення до Сибіру понад 76 тисяч осіб, зокрема родин учасників українського визвольного руху. Назвіть операцію."
    ],
    "answers": [
      "Операція «Захід»"
    ],
    "aliases": [
      [
        "операція захід",
        "операція «захід»",
        "операції захід",
        "захід",
        "операція захід 1947 року",
        "операція захід 1947"
      ]
    ],
    "explanation": "Це операція «Захід», яка розпочалася 21 жовтня 1947 року.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Охарактеризуйте основні методи, якими радянська влада здійснювала політику радянізації в західних областях УРСР у 1944–1946 рр.",
    "referenceAnswer": "Оцінюй відповідь за змістом. Правильні методи, що згадані в тексті: встановлення та контроль місцевих радянських органів влади, прибуття управлінців і спеціалістів зі східних областей, націоналізація підприємств, банків, транспорту та інших об'єктів, конфіскація маєтків і перерозподіл землі, адміністративний тиск, репресії та масові депортації у 1944–1946 рр., проведення колективізації як складової радянізації. Зараховуй змістовний перелік кількох різних методів із короткою характеристикою; не вимагай дослівності. Операція «Захід» відбулася у 1947 році, тому її не можна представляти як подію 1944–1946 років, хоча як пізніший приклад радянських депортацій її можна згадати окремо.",
    "displayAnswer": "Радянська влада встановлювала контроль над місцевими органами управління, проводила націоналізацію й конфіскацію майна, запроваджувала колективізацію, застосовувала адміністративний тиск, репресії та депортації населення.",
    "explanation": "Радянізацію здійснювали через встановлення радянської влади, перетворення економіки й примусові заходи проти населення.",
    "prepared": true
  }
];
const PREPARED_P4_POINT2=[
  {
    "type": "choice",
    "question": "Кого радянська влада вважала головним натхненником та організатором опору УГКЦ?",
    "options": [
      "Патріарха Йосифа Сліпого",
      "Митрополита Андрея Шептицького",
      "Папу Римського Івана Павла ІІ",
      "Отця Василя Зеньківського"
    ],
    "correct": 1,
    "sourceQuote": "Смерть митрополита А. Шептицького 1 листопада 1944 р. стала сигналом до початку кампанії проти УГКЦ.",
    "evidenceQuotes": [
      "Смерть митрополита А. Шептицького 1 листопада 1944 р. стала сигналом до початку кампанії проти УГКЦ."
    ],
    "contextOnlyEvidence": true,
    "explanation": "У підручнику згадано митрополита Андрея Шептицького, але дослівного твердження про «головного натхненника та організатора опору» в цьому пункті немає.",
    "prepared": true
  },
  {
    "type": "match",
    "question": "Установіть відповідність між подією та датою.",
    "rows": [
      "Смерть митрополита Андрея Шептицького",
      "Арешт єпископату УГКЦ на чолі з Йосифом Сліпим",
      "Неканонічний Львівський собор",
      "Замах на єпископа Теодора Ромжу"
    ],
    "options": [
      "1945 р.",
      "1946 р.",
      "1947 р.",
      "1949 р.",
      "1944 р."
    ],
    "answers": [
      4,
      0,
      1,
      2
    ],
    "explanation": "А. Шептицький помер 1944 року; єпископат заарештували 1945-го; Львівський собор відбувся 1946-го; замах на Т. Ромжу стався 1947-го. 1949 рік зайвий.",
    "prepared": true
  },
  {
    "type": "multi",
    "question": "Оберіть три правильні твердження щодо ліквідації УГКЦ.",
    "options": [
      "Радянська влада звинувачувала греко-католицьке духовенство у співпраці з нацистами.",
      "Львівський собор 1946 року ухвалив рішення про скасування Берестейської унії та підпорядкування греко-католиків РПЦ.",
      "Митрополит Йосиф Сліпий добровільно погодився на перехід у православ’я.",
      "Після 1946 року УГКЦ повністю припинила існування на території України.",
      "Радянська влада заарештовувала священнослужителів УГКЦ й висилала їх до Сибіру.",
      "У 1949 році відбулося офіційне проголошення незалежності УГКЦ."
    ],
    "answers": [
      0,
      1,
      4
    ],
    "falseExplanations": {
      "2": "У квітні 1945 року Йосифа Сліпого та інших ієрархів заарештували, а возз’єднання пропонували під тиском.",
      "3": "УГКЦ була змушена перейти в підпілля, а не припинила існування.",
      "5": "1949 року проголосили «возз’єднання» Мукачівської єпархії з РПЦ, а не незалежність УГКЦ."
    },
    "explanation": "Правильні твердження — 1, 2 і 5.",
    "prepared": true
  },
  {
    "type": "short",
    "question": "Про кого йдеться в описі? Назвіть історичного діяча.",
    "prompts": [
      "Він очолював УГКЦ після смерті митрополита Андрея Шептицького, був заарештований у квітні 1945 року й засуджений радянською владою. Його ім’я стало символом опору переслідуванню УГКЦ. Хто це?"
    ],
    "answers": [
      "Йосиф Сліпий"
    ],
    "aliases": [
      [
        "йосиф сліпий",
        "митрополит йосиф сліпий",
        "йосип сліпий",
        "митрополит йосип сліпий",
        "й сліпий",
        "сліпий"
      ]
    ],
    "explanation": "Це митрополит Йосиф (Йосип) Сліпий, заарештований у квітні 1945 року.",
    "prepared": true
  },
  {
    "type": "open",
    "question": "Якими методами радянська влада ліквідувала Українську греко-католицьку церкву? Наведіть конкретні приклади з тексту.",
    "referenceAnswer": "Оцінюй за змістом і приймай кілька різних прикладів: (1) звинувачення греко-католиків у співпраці з нацистами та пропаганда; (2) арешт єпископату й митрополита Йосифа Сліпого у квітні 1945 року, арешти близько 2 тисяч священиків, монахів і монахинь; (3) заслання діячів церкви до Сибіру; (4) закриття церковних навчальних закладів, руйнування церковного управління; (5) нав’язане «добровільне» возз’єднання з РПЦ через неканонічний Львівський собор 1946 року; (6) примусове закриття церков, переслідування духовенства Закарпаття та замах на Т. Ромжу в 1947 році; (7) примусове підпорядкування Мукачівської єпархії РПЦ у 1949 році. Не вимагай перерахування всього чи дослівності. Не зараховуй твердження про вбивство «радянського агента в катакомбах» як факт із тексту: цього там немає. Не приписуй арешт Й. Сліпого 1947 року або його смерть у засланні — текст цього не підтверджує.",
    "displayAnswer": "Влада звинувачувала греко-католиків у співпраці з нацистами, заарештовувала й висилала священнослужителів, закривала церковні установи та через неканонічний Львівський собор 1946 року намагалася примусово підпорядкувати УГКЦ Російській православній церкві.",
    "explanation": "Ліквідацію здійснювали через репресії проти духовенства, закриття церковних установ і примусове підпорядкування РПЦ.",
    "prepared": true
  }
];
function shortAnswerMatches(value,candidates){
 const normalize=x=>String(x||"").toLocaleLowerCase("uk")
  .normalize("NFC").replace(/[’ʼ`]/gu,"'")
  .replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/gu," ");
 const candidate=normalize(value);
 if(!candidate)return false;
 const distanceOne=(a,b)=>{
  if(a===b)return true;
  if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;
  let i=0,j=0,changes=0;
  while(i<a.length&&j<b.length){
   if(a[i]===b[j]){i++;j++;continue}
   if(++changes>1)return false;
   if(a.length>b.length)i++;
   else if(b.length>a.length)j++;
   else{i++;j++}
  }
  return changes+(a.length-i)+(b.length-j)<=1;
 };
 return candidates.some(raw=>{
  const expected=normalize(raw);
  if(expected===candidate)return true;
  const left=candidate.split(" "),right=expected.split(" ");
  return left.length===right.length&&left.every((token,i)=>distanceOne(token,right[i]));
 });
}
function validQuestion(q,index,mode="point"){
 if(!q||typeof q.question!=="string"||!q.question.trim())return false;
 if(mode==="review"){
  if(q.type==="open")return typeof q.referenceAnswer==="string"&&q.referenceAnswer.trim().length>5;
  if(q.type==="short")return Array.isArray(q.prompts)&&q.prompts.length>0&&
   Array.isArray(q.answers)&&q.answers.length===q.prompts.length&&
   q.answers.every(v=>typeof v==="string"&&v.trim())&&
   Array.isArray(q.aliases)&&q.aliases.length===q.answers.length;
  if(q.type==="multi")return Array.isArray(q.options)&&q.options.length>=3&&q.options.length<=8&&
   Array.isArray(q.answers)&&q.answers.length>0&&
   q.answers.every(i=>Number.isInteger(i)&&i>=0&&i<q.options.length)&&
   new Set(q.answers).size===q.answers.length;
  if(q.type==="match"||q.type==="order")return Array.isArray(q.rows)&&q.rows.length>=2&&q.rows.length<=5&&
   Array.isArray(q.options)&&q.options.length>=q.rows.length&&q.options.length<=5&&
   Array.isArray(q.answers)&&q.answers.length===q.rows.length&&
   q.answers.every(i=>Number.isInteger(i)&&i>=0&&i<q.options.length)&&
   new Set(q.answers).size===q.answers.length;
 }
 if((mode==="point"&&index>=4)||(mode==="review"&&index>=9))
  return q.type==="open"&&typeof q.referenceAnswer==="string"&&q.referenceAnswer.trim().length>5;
 return (q.type==="choice"||!q.type)&&Array.isArray(q.options)&&q.options.length===4&&
   q.options.every(x=>typeof x==="string")&&Number.isInteger(q.correct)&&q.correct>=0&&q.correct<4;
}
// Attach the exact textbook sentence to each question before it is saved.
// Older cached quizzes are repaired locally, without spending AI requests.
function anchorPointQuestions(questions,part){
 return questions.map(q=>{
  // Old cached automatic anchors can be wrong. Re-evaluate the answer from
  // scratch first, then consider an exact AI-provided source as a fallback.
  const {sourceSentence,...freshQuestion}=q;
  const found=bestMatchingEvidence(freshQuestion,part)||bestMatchingEvidence(q,part);
  return found?{...q,sourceSentence:found.quote}:q;
 });
}
$("beginQuiz").onclick=()=>startQuiz();
$("skipAllQuiz").onclick=()=>skipCheckpoint();
function skipCheckpoint(){
 if(!current)return;
 const key=lessons[lessonIndex].id+":"+(pointIndex+1);
 if(!completed.has(key)){skipped.add(key);toStore(SKIPPED,[...skipped]);}
 quizState=null;quizRun++;
 $("quiz").hidden=true;$("review").hidden=true;
 showCompletion(false);progress();
}
async function startQuiz(){
 if(!current)return;
 if((lessonIndex===0&&pointIndex>=0&&pointIndex<=3)||(lessons[lessonIndex]?.id==="p2"&&pointIndex<=2)||(lessons[lessonIndex]?.id==="p3"&&pointIndex<=4)||(lessons[lessonIndex]?.id==="p4"&&pointIndex<=1)){
  $("readEnd").hidden=true;$("finished").hidden=true;$("paragraphSummary").hidden=true;
  const prepared=(lessons[lessonIndex].id==="p4"?[PREPARED_P4_POINT1,PREPARED_P4_POINT2][pointIndex]:lessons[lessonIndex].id==="p3"?[PREPARED_P3_POINT1,PREPARED_P3_POINT2,PREPARED_P3_POINT3,PREPARED_P3_POINT4,PREPARED_P3_POINT5][pointIndex]:lessons[lessonIndex].id==="p2"?[PREPARED_P2_POINT1,PREPARED_P2_POINT2,PREPARED_P2_POINT3][pointIndex]:[PREPARED_P1_POINT1,PREPARED_P1_POINT2,PREPARED_P1_POINT3,PREPARED_P1_POINT4][pointIndex]).map(q=>({...q}));
  quizState={questions:prepared,index:0,mode:"point",done:0,results:[],loadVersion:loadToken};
  $("quiz").hidden=false;showQuestion();go($("quiz"));return;
 }
 const cacheKey=lessonQuizKey(),cached=locallySavedQuestions[cacheKey];
 if(Array.isArray(cached)&&cached.length===5&&cached.every((q,i)=>validQuestion(q,i,"point"))){
  $("readEnd").hidden=true;$("finished").hidden=true;$("paragraphSummary").hidden=true;$("quiz").hidden=false;
  const anchored=anchorPointQuestions(cached,current);
  locallySavedQuestions[cacheKey]=anchored;
  toStore(QUIZ_CACHE,locallySavedQuestions);
  quizState={questions:anchored,index:0,mode:"point",done:0,results:[],loadVersion:loadToken};
  showQuestion();go($("quiz"));return;
 }
 $("readEnd").hidden=true;$("finished").hidden=true;$("paragraphSummary").hidden=true;
 const card=$("quiz");card.hidden=false;card.replaceChildren();
 card.append(make("h2",null,"Перевіримо, що ти зрозумів(ла)"));
 const status=make("p","small","Завантаження запитань…");
 const skip=make("button","secondary quiz-skip","Пропустити перевірку →");skip.onclick=skipCheckpoint;
 card.append(status,skip);go(card);
 const version=loadToken,attempt=++quizRun;
 try{
  const response=await aiCall("multi-checkpoint",{text:current.text.slice(0,14700)});
  if(version!==loadToken||attempt!==quizRun)return;
  if(!Array.isArray(response.questions)||response.questions.length!==5||
     !response.questions.every((q,i)=>validQuestion(q,i,"point")))
   throw Error("Отримано некоректний формат запитань");
  const anchored=anchorPointQuestions(response.questions,current);
  quizState={questions:anchored,index:0,mode:"point",done:0,results:[],loadVersion:loadToken};
  locallySavedQuestions[cacheKey]=anchored;
  const entries=Object.entries(locallySavedQuestions);
  if(entries.length>140)locallySavedQuestions=Object.fromEntries(entries.slice(-140));
  toStore(QUIZ_CACHE,locallySavedQuestions);
  showQuestion();
 }catch(error){
  if(version!==loadToken||attempt!==quizRun)return;
  card.replaceChildren();
  card.append(make("h2",null,"ШІ зараз недоступний"),
    make("p","small",error.message));
  const retry=make("button","primary","Спробувати знову");retry.onclick=startQuiz;
  const back=make("button","secondary","Повернутися до тексту");
  back.onclick=()=>{card.hidden=true;$("readEnd").hidden=false};
  const skip=make("button","secondary","Пропустити перевірку →");skip.onclick=skipCheckpoint;
  card.append(retry,back,skip);
 }
}
function quizStepBar(state){
 const steps=make("ol","quizSteps");steps.style.gridTemplateColumns="repeat("+Math.min(6,state.questions.length)+",minmax(0,1fr))";
 steps.setAttribute("aria-label","Прогрес перевірки");
 for(let i=0;i<state.questions.length;i++){
  const result=state.results?.[i];
  const kind=result?.status==="correct"?"correct":result?.status==="partial"?"partial":result?.status==="wrong"?"wrong":
    result?.status==="skipped"||result?.status==="ungraded"?"skipped":i===state.index?"current":"pending";
  const step=make("li","quizStep "+kind);
  step.append(make("span","bar"),make("span","step-label",(i+1)+(result?.status==="correct"?" ✓":result?.status==="partial"?" ◐":result?.status==="wrong"?" ✕":"")));
  steps.append(step);
 }
 return steps;
}

/* Text evidence must be an actual, sufficiently long verbatim excerpt.
   Normalize punctuation and whitespace, but never invent a source location. */
function evidenceIndex(text){
 const raw=String(text||"");let value="",offsets=[];
 for(let i=0;i<raw.length;i++){
  const lower=raw[i].toLocaleLowerCase("uk");
  if(/[\p{L}\p{N}]/u.test(lower)){value+=lower;offsets.push(i)}
  else if(value&&!value.endsWith(" ")){value+=" ";offsets.push(i)}
 }
 if(value.endsWith(" ")){value=value.slice(0,-1);offsets.pop()}
 return {value,offsets};
}
function evidenceBounds(haystack,quote,{shortExact=false}={}){
 const searched=evidenceIndex(haystack),expected=evidenceIndex(quote).value;
 // For teacher-checked short dates and table cells, permit an exact
 // multi-token phrase; automatic AI evidence still requires long citations.
 if(shortExact ? expected.length<8 : expected.length<24||expected.split(" ").length<4)return null;
 const at=searched.value.indexOf(expected);
 if(at<0)return null;
 return {start:searched.offsets[at],end:searched.offsets[at+expected.length-1]+1};
}
function availableEvidenceQuote(q){
 const text=String(q?.sourceQuote||"").trim();
 if(text&&text.length>=24)return text;
 // For older, cached questions, accept only an explanation that is itself an exact excerpt.
 const old=String(q?.explanation||q?.referenceAnswer||"").trim();
 return old.length>=30?old:"";
}
// Treat evidence as a complete textbook sentence, never an arbitrary window of words.
function textbookSentenceRanges(text){
 const source=String(text||""),ranges=[];let start=0;
 for(let i=0;i<source.length;i++){
  if(!/[.!?]/u.test(source[i]))continue;
  // Do not break after common Ukrainian abbreviations or years ("1945 р.").
  // Do not treat an initial followed by a surname as a sentence boundary.
  // E.g. "Смерть митрополита А. Шептицького ..." is one sentence.
  if(source[i]==="."&&/(?:^|[\s(])[А-ЯІЇЄҐA-Z]\.$/u.test(source.slice(Math.max(0,i-3),i+1))&&
     /^\s+[А-ЯІЇЄҐA-Z][а-яіїєґa-z'-]{2,}/u.test(source.slice(i+1)))continue;
  const word=source.slice(Math.max(start,i-12),i+1);
  if(/(?:^|[\s(])(?:р|рр|ст|тис|млн|млрд|ім|н|пор|див|рис|табл)\.$/iu.test(word)&&!/^\s+(?:Згодом|Проте|Однак|Натомість|Пізніше|Тоді|Водночас|Відтак|Отже)(?=\s|[,.;])/u.test(source.slice(i+1)))continue;
  if(/\d\.\d/u.test(source.slice(Math.max(0,i-1),i+2)))continue;
  let after=i+1;
  while(after<source.length&&/[»”’"')\]]/u.test(source[after]))after++;
  const next=source.slice(after).match(/^\s+/u);
  if(!next)continue;
  const nextStart=after+next[0].length;
  if(nextStart>=source.length||/[А-ЯІЇЄҐA-Z«„“"0-9]/u.test(source[nextStart])){
   if(source.slice(start,after).trim())ranges.push({start,end:after,text:source.slice(start,after).trim()});
   start=nextStart;
  }
 }
 if(source.slice(start).trim()){
  const trimmed=source.slice(start);
  const trailing=trimmed.length-trimmed.trimEnd().length;
  ranges.push({start,end:source.length-trailing,text:trimmed.trim()});
 }
 return ranges;
}
function fullSentenceContaining(text,quote,{shortExact=false}={}){
 const bounds=evidenceBounds(text,quote,{shortExact});
 if(!bounds)return null;
 const sentences=textbookSentenceRanges(text);
 if(!sentences.length)return null;
 // If a quote straddles two sentences, select the one with the biggest overlap.
 let chosen=null,bestOverlap=0;
 for(const sentence of sentences){
  const overlap=Math.max(0,Math.min(sentence.end,bounds.end)-Math.max(sentence.start,bounds.start));
  if(overlap>bestOverlap){chosen=sentence;bestOverlap=overlap}
 }
 return chosen&&bestOverlap>=Math.min(15,bounds.end-bounds.start)?chosen:null;
}

function revealEvidenceInText(quote,area=$("ebookText"),onBack=()=>go($("quiz")),exact=false){
 if(!quote)return false;
 for(const previous of area.querySelectorAll("mark.ebook-source-highlight")){
  previous.replaceWith(...Array.from(previous.childNodes));
 }
 for(const previous of area.querySelectorAll(".source-inline-return"))previous.remove();
 // Search within rendered blocks rather than requiring an element to have no
 // nested markup. The latter silently skipped quotes inside emphasis/links.
 const selectors="p, li, td, th, dd, dt, blockquote, figcaption, .ebook-fact, .ebook-source";
 const nodes=Array.from(area.querySelectorAll(selectors)).filter(el=>
   !el.querySelector("p, li, td, th, dd, dt, blockquote, figcaption"));
 for(const el of nodes){
  const full=el.textContent||"";
  // Highlight the FULL sentence in ordinary prose, even when an editorial
  // anchor is a short phrase. Preserve exact snippets only for table cells.
  const tabular=el.matches("td, th");
  const sentence=tabular&&exact?
   evidenceBounds(full,quote,{shortExact:true}):
   fullSentenceContaining(full,quote,{shortExact:exact});
  if(!sentence)continue;
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  const segments=[];let cursor=0,node;
  while((node=walker.nextNode())){
   if(node.parentElement?.closest("button,script,style"))continue;
   const next=cursor+node.textContent.length;
   segments.push({node,start:cursor,end:next});cursor=next;
  }
  const first=segments.find(x=>x.end>sentence.start);
  const last=segments.find(x=>x.end>=sentence.end);
  if(!first||!last)continue;
  const range=document.createRange();
  range.setStart(first.node,sentence.start-first.start);
  range.setEnd(last.node,sentence.end-last.start);
  const mark=make("mark","ebook-source-highlight");
  mark.append(range.extractContents());
  range.insertNode(mark);
  const back=make("span","source-inline-return");
  const button=make("button","secondary","← Повернутися до запитання");
  button.onclick=onBack;back.append(button);
  // Exactly one return button, directly after the highlighted answer.
  mark.after(back);
  const details=mark.closest("details");if(details){details.hidden=false;details.open=true;}
  // Wait for the highlighted element to be laid out before scrolling.
  // The evidence viewer must not subsequently scroll to its own heading.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   if(mark.isConnected&&!mark.closest("[hidden]"))
    mark.scrollIntoView({behavior:"auto",block:"center",inline:"nearest"});
  }));
  return true;
 }
 return false;
}
function findEvidencePoint(quote){
 if(!quote)return null;
 const length=(points[lessons[lessonIndex]?.id]||[]).length;
 for(let i=0;i<length;i++){
  const part=textCache.get(lessonIndex+":"+i);
  if(part?.text&&evidenceBounds(part.text,quote))return i;
 }
 return null;
}
// Recover a textbook location even for questions cached before sourceQuote was added.
// We score individual text passages using the question AND its correct answer.
// If confidence is too low, jump to the reading passage without a false highlight.
const evidenceStopWords=new Set(("який яка які яке коли куди чому для через після перед було були була буде років року роках час чим що хто як це цей цих при між через про свою своєї своїх до від над під із та або але не на у в за по його їх вона вони має мала підручник текст параграф пункт якій котрий тієї часів вкажи назви поясни правильну відповідь відповідний історії історичний період періоду друга світова війна").split(/\s+/u));
// Numeric answers may be written in the textbook as words: 6 = «шість».
// Canonical numbers prevent accidentally treating digits inside a date as an answer.
function evidenceNumber(token){
 const w=String(token||"").toLocaleLowerCase("uk").replace(/[ʼ’']/gu,"");
 if(/^\d+(?:[,.]\d+)?$/u.test(w))return w.replace(",",".");
 const words=[
 ["0",/^(нуль|нуля|нулю)$/u],
 ["1",/^(один|одна|одне|однієї|одного|одну|одним|одні|однією)$/u],
 ["2",/^(два|дві|двох|двома|двом)$/u],
 ["3",/^(три|трьох|трьома|трьом)$/u],
 ["4",/^(чотири|чотирьох|чотирма|чотирьом)$/u],
 ["5",/^(пять|пяти|пятьох|пятьма)$/u],
 ["6",/^(шість|шести|шістьох|шістьма|шестеро)$/u],
 ["7",/^(сім|семи|сімох|сімома|семеро)$/u],
 ["8",/^(вісім|восьми|вісьмох|вісьмома|восьмеро)$/u],
 ["9",/^(девять|девяти|девятьох|девятьма)$/u],
 ["10",/^(десять|десяти|десятьох|десятьма)$/u],
 ["11",/^(одинадцять|одинадцяти)$/u],
 ["12",/^(дванадцять|дванадцяти)$/u],
 ["13",/^(тринадцять|тринадцяти)$/u],
 ["14",/^(чотирнадцять|чотирнадцяти)$/u],
 ["15",/^(пятнадцять|пятнадцяти)$/u],
 ["16",/^(шістнадцять|шістнадцяти)$/u],
 ["17",/^(сімнадцять|сімнадцяти)$/u],
 ["18",/^(вісімнадцять|вісімнадцяти)$/u],
 ["19",/^(девятнадцять|девятнадцяти)$/u],
 ["20",/^(двадцять|двадцяти)$/u],
 ["30",/^(тридцять|тридцяти)$/u],
 ["40",/^(сорок|сорока)$/u],
 ["50",/^(пятдесят|пятдесяти)$/u],
 ["60",/^(шістдесят|шістдесяти)$/u],
 ["70",/^(сімдесят|сімдесяти)$/u],
 ["80",/^(вісімдесят|вісімдесяти)$/u],
 ["90",/^(девяносто|девяноста)$/u],
 ["100",/^(сто|ста)$/u]
 ];
 return words.find(([,pattern])=>pattern.test(w))?.[0]||null;
}
function evidenceTerms(text){
 const result=new Set();
 for(const raw of String(text||"").toLocaleLowerCase("uk").match(/[\p{L}\p{N}]+(?:[ʼ’'][\p{L}]+|[,.][0-9]+)?/gu)||[]){
  const token=raw.replace(",",".");
  const number=evidenceNumber(token);
  if(number!==null){result.add(number);continue}
  if(token.length<4&&!["сша","упа","оон","оун"].includes(token))continue;
  if(evidenceStopWords.has(token))continue;
  result.add(token.slice(0,token.length>=6?5:token.length));
 }
 return [...result];
}
function normalizedSourceText(text){return evidenceIndex(text).value}
function evidencePassages(part){
 const blocks=part?.blocks||[];
 const collected=[];
 for(const b of blocks){
  if(["text","source","note","conclusion"].includes(b.type))collected.push(b.text||"");
  if(b.type==="list")collected.push(...(b.items||[]));
  if(b.type==="table")collected.push(...(b.rows||[]).flat().map(String));
  if(b.type==="terms")collected.push(...(b.entries||[]).map(x=>x.term+" "+x.definition));
  if(b.type==="chart"&&b.caption)collected.push(b.caption);
 }
 if(!collected.length)collected.push(...(part?.paragraphs||[]));
 return collected.filter(x=>String(x).trim().length>25);
}
function candidateEvidenceSentences(q,part){
 const answer=String(q.type==="open"?q.referenceAnswer:q.options?.[q.correct]||"").trim();
 const answerTerms=evidenceTerms(answer),questionTerms=evidenceTerms(q.question||"");
 const extraTerms=evidenceTerms(q.explanation||"");
 const quote=String(q.sourceQuote||q.sourceSentence||"").trim();
 const normQuote=normalizedSourceText(quote),normAnswer=normalizedSourceText(answer);
 const choices=[];
 for(const passage of evidencePassages(part)){
  const quoteIsHere=normQuote.length>=20&&normalizedSourceText(passage).includes(normQuote);
  const linked=quoteIsHere?fullSentenceContaining(passage,quote):null;
  for(const sentence of textbookSentenceRanges(passage)){
   if(sentence.text.split(/\s+/u).length<3)continue;
   const normalized=normalizedSourceText(sentence.text),tokens=new Set(evidenceTerms(sentence.text));
   const answerHits=answerTerms.filter(t=>tokens.has(t)).length;
   const questionHits=questionTerms.filter(t=>tokens.has(t)).length;
   const extraHits=extraTerms.filter(t=>tokens.has(t)).length;
   const phraseMatch=normAnswer.length>=5&&normalized.includes(normAnswer);
   const fromQuote=Boolean(linked&&linked.text===sentence.text);
   const score=answerHits*7+questionHits*2+Math.min(3,extraHits)+
     (phraseMatch?40:0)+(fromQuote?35:0);
   // A verbatim AI source quote is stronger than lexical similarity alone.
   // For older questions without an anchor, require several thematic hits.
   const credible=phraseMatch||fromQuote||
     (answerHits>=1&&(questionHits>=1||answerHits>=2))||
     (questionHits>=2&&extraHits>=1);
   if(credible)choices.push({quote:sentence.text,score,answerHits,questionHits,fromQuote});
  }
 }
 return choices.sort((a,b)=>b.score-a.score||a.quote.length-b.quote.length);
}
function bestMatchingEvidence(q,part){return candidateEvidenceSentences(q,part)[0]||null}
function determineEvidence(q,mode){
 const length=(points[lessons[lessonIndex]?.id]||[]).length;
 const indices=mode==="review"&&Number.isInteger(q.sourcePoint)&&q.sourcePoint>=1&&q.sourcePoint<=length?
  [q.sourcePoint-1]:[pointIndex];
 if(mode==="review"&&!Number.isInteger(q.sourcePoint))
  for(let i=0;i<length;i++)if(i!==pointIndex)indices.push(i);
 let best=null;
 for(const index of indices){
  const part=textCache.get(lessonIndex+":"+index)||(index===pointIndex?current:null);
  if(!part)continue;
  const found=bestMatchingEvidence(q,part);
  if(found&&(!best||found.score>best.score))best={...found,point:index};
 }
 return best;
}
// Keep the quiz DOM and answers intact while showing a source from another point.
function returnToQuizFromEvidence(){
 $("evidenceView").hidden=true;
 $("readerArticle").hidden=false;
 const quiz=$("quiz");
 if(quizState)quiz.hidden=false;
 // Scroll to the actual navigation control rather than relying on
 // document coordinates: hiding the evidence view changes page height and
 // can cause the browser to restore an earlier scroll position.
 const revealNext=()=>{
  if(quiz.hidden)return;
  const next=quiz.querySelector('[data-quiz-next="true"]');
  if(!next){quiz.scrollIntoView({behavior:"instant",block:"start"});return}
  next.scrollIntoView({behavior:"instant",block:"end",inline:"nearest"});
  // Keep the button above the lower viewport edge, with room to click.
  const extra=next.getBoundingClientRect().bottom-(window.innerHeight-85);
  if(extra>0)window.scrollBy({top:extra,behavior:"instant"});
 };
 requestAnimationFrame(()=>requestAnimationFrame(revealNext));
 // The browser may run scroll anchoring once the hidden textbook is
 // restored. Correct the position once more after layout has settled.
 setTimeout(revealNext,140);
}
function focusEvidenceQuote(value,q){
 return String(value||"").trim();
}
// Diagram answers are chart data, not prose sentences. Match both percentages
// against the actual textbook chart and reveal that exact chart on screen.
function revealPreparedChartEvidence(q,part,host){
 if(!q.question?.includes("Національний склад населення УРСР"))return false;
 const chart=(part.blocks||[]).find(block=>block.type==="chart"&&
  block.title?.includes("Національний склад населення УРСР"));
 if(!chart)return false;
 const uk=chart.series?.find(x=>x.name==="Українці");
 const ru=chart.series?.find(x=>x.name==="Росіяни");
 if(!uk||!ru||Number(uk.percent)!==76.8||Number(ru.percent)!==16.9)return false;
 const figure=[...host.querySelectorAll("figure.ebook-chart")]
  .find(x=>x.querySelector("figcaption")?.textContent===chart.title);
 if(!figure)return false;
 const names=new Set(["Українці","Росіяни"]);
 const marks=[];
 for(const li of figure.querySelectorAll("li")){
  const span=li.querySelector("span:last-child");
  if(!span)continue;
  const matched=[...names].find(name=>span.textContent?.startsWith(name+" — "));
  if(!matched)continue;
  const mark=make("mark","ebook-source-highlight",span.textContent);
  span.replaceWith(mark);marks.push(mark);names.delete(matched);
 }
 if(names.size||marks.length!==2)return false;
 for(const old of host.querySelectorAll(".source-inline-return"))old.remove();
 const back=make("span","source-inline-return");
 const button=make("button","secondary","← Повернутися до запитання");
 button.onclick=returnToQuizFromEvidence;back.append(button);
 figure.after(back);
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(marks[0].isConnected&&!marks[0].closest("[hidden]"))
   marks[0].scrollIntoView({behavior:"auto",block:"center",inline:"nearest"});
 }));
 return true;
}
async function showPreparedEvidenceForQuestion(q){
 const savedState=quizState,version=loadToken,book=lessons[lessonIndex];
 const length=(points[book?.id]||[]).length;
 const box=$("evidenceView"),host=$("evidenceText");
 box.hidden=false;$("quiz").hidden=true;$("readerArticle").hidden=true;
 host.replaceChildren(make("p","source-note","Шукаю точне підтвердження в підручнику…"));
 const quotes=Array.isArray(q.evidenceQuotes)?q.evidenceQuotes.filter(Boolean):[];
 let matched=false;
 try{
  for(let i=0;i<length&&!matched;i++){
   const part=await fetchPoint(lessonIndex,i);
   if(version!==loadToken||savedState!==quizState)return;
   if(Array.isArray(part.blocks)&&part.blocks.length)renderEbookBlocks(host,part.blocks);
   else{host.replaceChildren();(part.paragraphs||[]).forEach(p=>host.append(make("p",null,bookTypography(p))))}
   if(revealPreparedChartEvidence(q,part,host)){
    $("evidenceTitle").textContent="Пункт "+(i+1)+" · "+book.title;
    matched=true;break;
   }
   for(const quote of quotes){
    if(revealEvidenceInText(quote,host,returnToQuizFromEvidence,true)){
     $("evidenceTitle").textContent="Пункт "+(i+1)+" · "+book.title;
     matched=true;break;
    }
   }
  }
  if(!matched && q.type==="choice" && Number.isInteger(q.correct)){
   // A teacher-supplied source quote may not occur verbatim in the
   // electronic edition. Show a contextual mention, clearly distinguished
   // from a sentence that actually proves the answer.
   const target=lessons[lessonIndex]?.id==="p4"&&q.question.includes("натхненником та організатором опору УГКЦ")
    ?pointIndex:null;
   const indices=target===null?[pointIndex]:[target];
   const answerTerms=evidenceTerms(q.options?.[q.correct]||"");
   for(const i of indices){
    const part=await fetchPoint(lessonIndex,i);
    if(version!==loadToken||savedState!==quizState)return;
    const candidates=candidateEvidenceSentences(q,part)
     .filter(candidate=>{
      const tokens=new Set(evidenceTerms(candidate.quote));
      return answerTerms.filter(t=>tokens.has(t)).length>=2;
     });
    for(const candidate of candidates){
     if(Array.isArray(part.blocks)&&part.blocks.length)renderEbookBlocks(host,part.blocks);
     else{host.replaceChildren();(part.paragraphs||[]).forEach(p=>host.append(make("p",null,bookTypography(p))))}
     if(revealEvidenceInText(candidate.quote,host,returnToQuizFromEvidence,true)){
      const note=make("p","source-note","Знайдено пов’язаний уривок із підручника, але він не є дослівним підтвердженням відповіді на це запитання.");
      host.prepend(note);
      $("evidenceTitle").textContent="Пункт "+(i+1)+" · "+book.title;
      matched=true;break;
     }
    }
    if(matched)break;
   }
  }
  if(matched && q.contextOnlyEvidence){
   host.prepend(make("p","source-note","Це уривок про названого діяча, а не дослівне підтвердження формулювання тесту. У цьому пункті підручника немає твердження про «головного натхненника та організатора опору»."));
  }
  if(!matched){
   // Some PDFs export table cells as graphical glyphs rather than text.
   // The first answer was editor-supplied verbatim with a table reference.
   // Render ONLY the supplied cell as an explicitly labeled fallback,
   // never a guessed paragraph or an unrelated matched sentence.
   if(q===PREPARED_P1_POINT1[0]||
      (q.question===PREPARED_P1_POINT1[0].question&&q.exactEvidence)){
    const table=make("table","ebook-table");
    table.append(make("caption",null,"Періодизація історії України"));
    const tr=make("tr");
    tr.append(make("th",null,"Другий період Новітньої історії України"),
     make("td",null,"1945 р. — початок XXI ст."));
    table.append(tr);
    host.replaceChildren(make("p","small","Фрагмент таблиці за перевіреним завданням. У витягнутому тексті PDF відповідну комірку не знайдено."),table);
    revealEvidenceInText("1945 р. — початок XXI ст.",host,returnToQuizFromEvidence,true);
    $("evidenceTitle").textContent="Таблиця «Періодизація історії України»";
   }else{
    host.replaceChildren(make("p","source-note","Дослівний уривок у доступному електронному тексті не знайдено. Перевір відповідну таблицю або речення в підручнику."));
    if(q.sourceHint)host.append(make("p","small","Джерело: "+q.sourceHint));
    const back=make("button","secondary","← Повернутися до запитання");
    back.onclick=returnToQuizFromEvidence;host.append(back);
   }
  }
 }catch(error){
  host.replaceChildren(make("p","source-note","Не вдалося завантажити текст підручника."));
  const back=make("button","secondary","← Повернутися до запитання");back.onclick=returnToQuizFromEvidence;host.append(back);
 }
 // When a quote is found, revealEvidenceInText handles precise scrolling.
 // Calling go(box) here previously overrode it and jumped to the beginning.
 if(!host.querySelector("mark.ebook-source-highlight"))go(box);
}
async function showEvidenceForQuestion(q,feedback,mode){
 if(Array.isArray(q.evidenceQuotes))return showPreparedEvidenceForQuestion(q);
 const savedState=quizState,version=loadToken;
 const length=(points[lessons[lessonIndex]?.id]||[]).length;
 const isReview=mode==="review";
 let found=determineEvidence(q,mode);
 let index=isReview && Number.isInteger(q.sourcePoint) && q.sourcePoint>=1 &&
   q.sourcePoint<=length ?q.sourcePoint-1:found?.point??pointIndex;
 if(index<0||index>=length)index=pointIndex;
 const box=$("evidenceView"),host=$("evidenceText");
 host.replaceChildren(make("p","source-note","Відкриваю відповідний пункт підручника…"));
 $("evidenceTitle").textContent="Пункт "+(index+1)+" · "+lessons[lessonIndex].title;
 box.hidden=false;$("quiz").hidden=true;$("readerArticle").hidden=true;
 go(box);
 try{
  const part=await fetchPoint(lessonIndex,index);
  if(version!==loadToken||quizState!==savedState)return;
  if(Array.isArray(part.blocks)&&part.blocks.length)renderEbookBlocks(host,part.blocks);
  else{host.replaceChildren();(part.paragraphs||[]).forEach(p=>host.append(make("p",null,bookTypography(p))))}
  // Exact quotes come from the textbook; old quizzes use the closest passage.
  const candidate=bestMatchingEvidence(q,part);
  // If the best-scored answer cannot be rendered, try the verified AI quote
  // and the remaining candidates before reporting an actual missing source.
  const candidates=[candidate?.quote,q.sourceQuote,q.sourceSentence,
    ...candidateEvidenceSentences(q,part).slice(0,8).map(x=>x.quote)]
    .filter((v,i,a)=>v&&a.indexOf(v)===i);
  if(!candidates.some(quote=>revealEvidenceInText(quote,host,returnToQuizFromEvidence))){
   const info=make("p","source-note","Не вдалося надійно знайти речення, яке підтверджує правильну відповідь. Відповідь у тесті збережена.");
   const back=make("div","source-inline-return");
   const btn=make("button","secondary","← Повернутися до запитання");
   btn.onclick=returnToQuizFromEvidence;back.append(btn);
   host.prepend(back);host.prepend(info);go(box);
  }
 }catch(error){
  if(version!==loadToken)return;
  host.replaceChildren(make("p","source-note","Не вдалося відкрити текст: "+error.message));
 }
}
function showQuestion(){
 const state=quizState;
 if(!state || state.index>=state.questions.length)return;
 if(!Array.isArray(state.results))state.results=[];
 const index=state.index,q=state.questions[index],card=$("quiz");
 card.hidden=false;card.replaceChildren();
 card.append(quizStepBar(state));
 if(state.mode!=="point")card.append(make("span","pill",
  state.mode==="practice"?"Повторення складного":"Самостійна робота"));
 card.append(make("p","qNo","Запитання "+(index+1)+" із "+state.questions.length),
  make("h2","questionText",q.question));
 const feedback=make("div","quizFeedback");feedback.hidden=true;
 let verified=false,verifyButton=null,skipButton=null;
 activeTeacherQuizContext=questionContextFromQuiz(q,state.results[index]);
 refreshTeacherContext();
 const current=()=>quizState===state&&state.index===index&&loadToken===state.loadVersion;
 const next=make("button","primary",index===state.questions.length-1?
   "Завершити перевірку":"Наступне запитання →");
 next.dataset.quizNext="true";
 next.onclick=()=>{
  if(!verified||!current())return;
  next.disabled=true;state.index++;
  if(state.index===state.questions.length){finishQuiz(state.mode);return}
  showQuestion();go($("quiz"));
 };
 const record=(result,message)=>{
  if(verified||!current())return;
  verified=true;state.results[index]={question:q.question,type:q.type||"choice",...result};
  verifyButton?.remove();skipButton?.remove();
  activeTeacherQuizContext=questionContextFromQuiz(q,result);
  refreshTeacherContext();
  if(result.status==="correct")state.done=(state.done||0)+1;
  feedback.hidden=false;
  feedback.className="quiz-feedback-box "+(result.status==="correct"?"is-correct":
    result.status==="wrong"?"is-wrong":"is-neutral");
  explainMarkup(feedback,message);
  if((q.type==="choice"||q.type==="short")&&
    (result.status==="wrong"||result.status==="partial")&&!q.prepared){
   const panel=make("div","wrong-answer-explanation");
   panel.append(make("strong",null,"Пояснення від Учителя-ШІ"));
   const detail=make("p","small","Учитель-ШІ пояснює помилку…");
   panel.append(detail);feedback.append(panel);
   const fallback=q.explanation||"Правильна відповідь: "+String(result.correctAnswer||"")+".";
   const version=loadToken;
   aiCall("explain-wrong-answer",{
    text:String(globalLessonText()).slice(0,14000),
    wrongAnswer:{
     question:q.type==="short"?(q.prompts||[]).map((v,i)=>(i+1)+". "+v).join("\n"):q.question,
     studentAnswer:String(result.userAnswer||""),
     correctAnswer:String(result.correctAnswer||""),
     explanation:String(q.explanation||"")
    }
   },40000).then(data=>{
    if(!feedback.isConnected||version!==loadToken)return;
    const answer=String(data?.answer||"").trim()||fallback;
    explainMarkup(detail,answer);
    if(state.results[index])state.results[index].explanation=answer;
   }).catch(()=>{
    if(!feedback.isConnected||version!==loadToken)return;
    explainMarkup(detail,fallback);
    if(state.results[index])state.results[index].explanation=fallback;
   });
  }
  if(q.type==="choice"&&result.status!=="ungraded"){
   const find=make("button","secondary","📖 Показати в тексті");
   find.onclick=()=>showEvidenceForQuestion(q,feedback,state.mode);
   const row=make("div","source-back-link");row.append(find);card.append(row);
  }
  // After checking, bring the "Next question" button into view just
  // enough to be usable. Keep the answer visible; never jump to the button.
  card.append(next);
  requestAnimationFrame(()=>{
   if(!current()||!next.isConnected)return;
   const bottom=next.getBoundingClientRect().bottom;
   const safeBottom=window.innerHeight-32;
   if(bottom>safeBottom){
    window.scrollBy({top:Math.min(bottom-safeBottom,240),behavior:"smooth"});
   }
  });
 };
 const skipOne=make("button","secondary quiz-skip",q.type==="open"?"Пропустити письмову відповідь →":"Пропустити запитання →");skipButton=skipOne;
 skipOne.onclick=()=>{
  if(verified||!current())return;
  verified=true;state.skipped=(state.skipped||0)+1;
  state.results[index]={status:"skipped",question:q.question,type:q.type||"choice",correctAnswer:
    q.type==="open"?(q.displayAnswer||"Відповідь перевіряється за змістом."):q.type==="short"?q.answers.join("; "):(q.type==="match"||q.type==="order")?q.answers.map((x,i)=>(i+1)+"-"+("АБВГҐ"[x])).join(", "):q.type==="multi"?q.answers.map(x=>x+1).join(", "):q.options?.[q.correct]||""};
  state.index++;
  if(state.index===state.questions.length)finishQuiz(state.mode);
  else{showQuestion();go($("quiz"))}
 };

 // Fixed, teacher-provided question types: no AI answer key is needed.
 if(q.type==="order"){
  // An ordered, movable list: arrows stay at the RIGHT of each event.
  // q.options is the initial sequence, q.answers lists option indices
  // in the correct earliest-to-latest sequence.
  const rows=make("div","chronology-list");
  rows.setAttribute("aria-label","Розташуй події від найранішої до найпізнішої");
  const sequence=q.options.map((_,i)=>i);
  const letter=i=>"АБВГҐ"[i]||String(i+1);
  const renderRows=()=>{
   rows.replaceChildren();
   sequence.forEach((optionIndex,position)=>{
    const item=make("div","chronology-row");
    item.dataset.optionIndex=String(optionIndex);
    const name=make("span","chronology-name",letter(optionIndex)+". "+q.options[optionIndex]);
    const arrows=make("div","chronology-arrows");
    const up=make("button","chronology-arrow","↑"),down=make("button","chronology-arrow","↓");
    up.type="button";down.type="button";
    up.setAttribute("aria-label","Перемістити «"+q.options[optionIndex]+"» вище");
    down.setAttribute("aria-label","Перемістити «"+q.options[optionIndex]+"» нижче");
    up.title="Вище";down.title="Нижче";
    up.disabled=verified||position===0;
    down.disabled=verified||position===sequence.length-1;
    const swap=(offset)=>{
     if(verified||!current())return;
     const destination=position+offset;
     if(destination<0||destination>=sequence.length)return;
     [sequence[position],sequence[destination]]=[sequence[destination],sequence[position]];
     renderRows();
     const updated=rows.children[destination];
     updated?.querySelector(offset<0?".chronology-up":".chronology-down")?.focus();
    };
    up.classList.add("chronology-up");down.classList.add("chronology-down");
    up.onclick=()=>swap(-1);down.onclick=()=>swap(1);
    arrows.append(up,down);item.append(name,arrows);rows.append(item);
   });
  };
  renderRows();
  const check=make("button","primary","Перевірити послідовність");verifyButton=check;
  check.onclick=()=>{
   if(!current()||verified)return;
   const count=sequence.filter((item,i)=>item===q.answers[i]).length;
   const status=count===sequence.length?"correct":count>0?"partial":"wrong";
   for(const [i,item] of [...rows.children].entries())
    item.classList.add(sequence[i]===q.answers[i]?"answer-correct":"answer-wrong");
   const key=q.answers.map((optionIndex,i)=>(i+1)+"-"+letter(optionIndex)).join(", ");
   const response=sequence.map((optionIndex,i)=>(i+1)+"-"+letter(optionIndex)).join(", ");
   record({status,userAnswer:response,correctAnswer:key,explanation:q.explanation||""},
    count===sequence.length?"✓ Послідовність правильна.":"Правильний порядок: "+key+".");
   if(count!==sequence.length&&q.explanation){
    const detail=make("p","small",q.explanation);feedback.append(detail);
   }
  };
  card.append(rows,check,skipOne,feedback);return;
 }
 if(q.type==="match"){
  const rows=make("div","fixed-question-rows"),selects=[];
  q.rows.forEach((name,i)=>{
   const label=make("label","fixed-question-row");label.append(make("strong",null,(i+1)+". "+name));
   const select=make("select");select.setAttribute("aria-label","Назва періоду "+(i+1));
   const blank=make("option",null,"Обери назву періоду");blank.value="";select.append(blank);
   q.options.forEach((value,j)=>{const option=make("option",null,"АБВГҐ"[j]+". "+value);option.value=String(j);select.append(option)});
   label.append(select);rows.append(label);selects.push(select);
  });
  const check=make("button","primary",q.type==="order"?"Перевірити послідовність":"Перевірити відповідність");verifyButton=check;
  check.onclick=()=>{
   if(!current()||verified)return;
   const values=selects.map(x=>x.value===""?-1:Number(x.value));
   if(values.includes(-1)){feedback.hidden=false;feedback.textContent=q.type==="order"?"Розташуй усі події за порядком.":"Заповни всі "+q.rows.length+" відповідності.";return}
   if(q.type==="order"&&new Set(values).size!==values.length){
    feedback.hidden=false;feedback.textContent="Кожну подію можна вибрати лише один раз.";return;
   }
   const n=values.filter((x,i)=>x===q.answers[i]).length;
   selects.forEach((el,i)=>{el.disabled=true;el.classList.add(values[i]===q.answers[i]?"field-correct":"field-wrong");el.closest(".fixed-question-row")?.classList.add(values[i]===q.answers[i]?"answer-correct":"answer-wrong")});
   const key=q.answers.map((x,i)=>(i+1)+"-"+("АБВГҐ"[x])).join(", ");
   const status=n===q.answers.length?"correct":n>0?"partial":"wrong";
   record({status,userAnswer:values.map((x,i)=>(i+1)+"-"+("АБВГҐ"[x])).join(", "),
    correctAnswer:key,explanation:q.explanation||key},
    (n===q.answers.length?"✓ Усі відповідності правильні. ":"Правильно "+n+" із "+q.answers.length+". ")+
    "Правильний ключ: "+key+".");
   if(n!==q.answers.length){
    const wrong=q.rows.flatMap((term,i)=>values[i]===q.answers[i]?[]:[{
     number:i+1,term,
     studentChoice:"АБВГҐ"[values[i]]+". "+q.options[values[i]],
     correctChoice:"АБВГҐ"[q.answers[i]]+". "+q.options[q.answers[i]]
    }]);
    const explanation=make("div","wrong-match-explanation");
    explanation.append(make("strong",null,"Пояснення помилок"));
    const detail=make("div","matching-explanations");
    explanation.append(detail);feedback.append(explanation);
    const shortFallback=wrong.map(item=>item.number+". "+item.term+" — "+item.correctChoice+".").join("\n");
    if(q.prepared){
     // Prepared assessments have editorially verified keys. A predictable,
     // concise answer is more useful here than a lengthy generated one.
     showConciseMatchingExplanations(detail,wrong,shortFallback);
     if(state.results[index])state.results[index].explanation=shortFallback;
    }else{
     detail.textContent="Готується пояснення…";
     const version=loadToken;
     aiCall("explain-wrong-matches",{
      text:String(current?.text||globalLessonText()).slice(0,14000),
      wrongMatches:wrong
     },40000).then(data=>{
      if(!feedback.isConnected||version!==loadToken)return;
      showConciseMatchingExplanations(detail,wrong,String(data?.answer||"")||shortFallback);
      if(state.results[index])state.results[index].explanation=detail.textContent;
     }).catch(()=>{
      if(!feedback.isConnected||version!==loadToken)return;
      showConciseMatchingExplanations(detail,wrong,shortFallback);
      if(state.results[index])state.results[index].explanation=shortFallback;
     });
    }
   }
  };
  card.append(rows,check,skipOne,feedback);return;
 }
 if(q.type==="multi"){
  const rows=make("div","fixed-question-rows"),boxes=[];
  q.options.forEach((value,i)=>{
   const label=make("label","fixed-statement"),box=document.createElement("input");box.type="checkbox";
   label.append(box,make("span",null,(i+1)+". "+value));rows.append(label);boxes.push(box);
  });
  const check=make("button","primary","Перевірити твердження");verifyButton=check;
  check.onclick=()=>{
   if(!current()||verified)return;
   const values=boxes.flatMap((box,i)=>box.checked?[i]:[]);
   if(values.length===0){
    feedback.hidden=false;feedback.className="quiz-feedback-box is-neutral";
    feedback.textContent="Спочатку обери хоча б одне твердження.";
    return;
   }
   const selectedCorrect=values.filter(x=>q.answers.includes(x)).length;
   const allCorrect=selectedCorrect===q.answers.length&&values.length===q.answers.length;
   const status=allCorrect?"correct":selectedCorrect>0?"partial":"wrong";
   // Highlight what THIS student selected, not every true/false fact.
   // A checked correct option is green; a checked incorrect option is red.
   // Correct but unchecked options remain neutral and are listed in feedback.
   boxes.forEach((box,i)=>{
    box.disabled=true;
    if(box.checked)box.closest(".fixed-statement")?.classList.add(q.answers.includes(i)?"answer-correct":"answer-wrong");
   });
   const key=q.answers.map(x=>x+1).join(", ");
   const heading=(allCorrect?"✓ Усі відповіді правильні! ":selectedCorrect>0?
    "Частково правильно: "+selectedCorrect+" правильних із "+q.answers.length+". ":
    "✕ Правильних відповідей не вибрано. ")+"Правильні номери: "+key+".";
   record({status,userAnswer:values.map(x=>x+1).join(", "),
    correctAnswer:key,explanation:"Хибні твердження: "+q.options.map((_,i)=>i).filter(i=>!q.answers.includes(i)).map(i=>i+1).join(", ")},heading);
   const falseItems=q.options.map((statement,i)=>({number:i+1,statement,
    correction:String(q.falseExplanations?.[i]||"")})).filter((item,i)=>!q.answers.includes(i));
   const panel=make("div","false-statement-explanation");
   const title=make("strong",null,"Чому хибні твердження?");
   const content=make("p","small","Учитель-ШІ пояснює хибні твердження…");
   panel.append(title,content);feedback.append(panel);
   const fallback=falseItems.map(item=>item.number+". "+(item.correction||
    "Це твердження суперечить матеріалу підручника.")).join("\n");
   if(q.prepared){
    explainMarkup(content,fallback);
    if(state.results[index])state.results[index].explanation=fallback;
   }else{
   const version=loadToken;
   aiCall("explain-false-statements",{
    text:String(current?.text||globalLessonText()).slice(0,14000),
    falseStatements:falseItems
   },40000).then(data=>{
    if(!feedback.isConnected||version!==loadToken||!data?.answer?.trim())return;
    explainMarkup(content,data.answer.trim());
    if(state.results[index])state.results[index].explanation=data.answer.trim();
   }).catch(()=>{
    if(!feedback.isConnected||version!==loadToken)return;
    explainMarkup(content,fallback);
    if(state.results[index])state.results[index].explanation=fallback;
   });
   }
  };
  card.append(rows,check,skipOne,feedback);return;
 }
 if(q.type==="short"){
  const rows=make("div","fixed-question-rows"),inputs=[];
  q.prompts.forEach((value,i)=>{
   const label=make("label","fixed-question-row");label.append(make("strong",null,(i+1)+". "+value));
   const input=make("input");input.type="text";input.placeholder=Array.isArray(q.requiredTerms)?"Назви обидва процеси":q.prompts.length===1?"Назва поняття або скорочення":"Ім’я або прізвище";input.autocomplete="off";
   label.append(input);rows.append(label);inputs.push(input);
  });
  const normalize=x=>String(x||"").toLocaleLowerCase("uk").replace(/[’ʼ']/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const check=make("button","primary",Array.isArray(q.requiredTerms)?"Перевірити відповідь":q.prompts.length===1?"Перевірити поняття":"Перевірити імена");verifyButton=check;
  check.onclick=()=>{
   if(!current()||verified)return;
   const values=inputs.map(x=>normalize(x.value));
   if(values.some(x=>!x)){feedback.hidden=false;feedback.textContent=q.prompts.length===1?"Введи відповідь.":"Заповни обидві відповіді.";return}
   // Accept either the correct given name OR the correct surname OR both.
   // Reject an unrelated name; comparison ignores case and extra whitespace.
   const good=values.map((v,i)=>{
    if(q.prompts.length===1&&Array.isArray(q.requiredTerms))
     return q.requiredTerms.every(term=>v.includes(normalize(term)));
    if(q.prompts.length===1&&Array.isArray(q.aliases?.[i]))
     return shortAnswerMatches(inputs[i].value,[q.answers[i],...q.aliases[i]]);
    const expected=normalize(q.answers[i]).split(/\s+/u).filter(x=>x.length>=3);
    const supplied=v.split(/\s+/u).filter(Boolean);
    return expected.some(token=>supplied.includes(token));
   });
   inputs.forEach((el,i)=>{el.disabled=true;el.classList.add(good[i]?"field-correct":"field-wrong");el.closest(".fixed-question-row")?.classList.add(good[i]?"answer-correct":"answer-wrong")});
   record({status:good.every(Boolean)?"correct":good.some(Boolean)?"partial":"wrong",userAnswer:inputs.map(x=>x.value).join("; "),
    correctAnswer:q.answers.join("; "),explanation:q.answers.join("; ")},
    (good.every(Boolean)?"✓ Правильно! ":"✕ Є помилка. ")+"Правильні відповіді: "+q.answers.map((x,i)=>(i+1)+". "+x).join("; ")+".");
  };
  card.append(rows,check,skipOne,feedback);return;
 }
 if(q.type==="open"){

  const input=make("textarea","written");input.rows=5;input.maxLength=1800;
  input.placeholder="Моя відповідь…";
  const check=make("button","primary","Перевірити письмову відповідь");verifyButton=check;
  check.onclick=async()=>{
   if(verified||!current())return;
   const answer=input.value.trim();
   if(answer.length<5){feedback.hidden=false;feedback.textContent="Напиши хоча б одне речення.";return}
   check.disabled=true;input.readOnly=true;
   feedback.hidden=false;feedback.className="quiz-feedback-box is-neutral";
   feedback.textContent="ШІ перевіряє твою відповідь…";
   try{
    const data=await aiCall("check-open",{
     text:window.currentLessonText||globalLessonText(),question:q.question,
     studentAnswer:answer,referenceAnswer:q.referenceAnswer
    });
    if(!current()||verified)return;
    const status=data.passed===true?"correct":data.passed===false?"wrong":"ungraded";
    record({status,userAnswer:answer,correctAnswer:q.displayAnswer||"Відповідь перевіряється за змістом.",explanation:data.answer||""},
      (status==="correct"?"✓ Правильно. ":status==="wrong"?"✕ Відповідь неправильна або неповна. ":"Перевірка без оцінки. ")+
      (data.answer||"Відповідь перевірено."));
   }catch(error){
    if(!current()||verified)return;
    record({status:"ungraded",userAnswer:answer,correctAnswer:q.displayAnswer||"Відповідь перевіряється за змістом.",
      explanation:"ШІ зараз не відповідає."},
      "ШІ зараз недоступний, тому не зараховую відповідь як правильну."+(q.displayAnswer?" Орієнтовна відповідь: "+q.displayAnswer:""));
   }
  };
  card.append(input,check,skipOne,feedback);return;
 }
 let chosen=-1;
 const answers=make("div","answers");
 const buttons=q.options.map((option,i)=>{
  const button=make("button","choice");button.type="button";
  button.append(make("b",null,"АБВГ"[i]),make("span","answer-text",option),make("span","choice-mark"));
  button.onclick=()=>{
   if(verified||!current())return;
   chosen=i;buttons.forEach(b=>b.classList.remove("selected"));button.classList.add("selected");
  };
  return button;
 });
 buttons.forEach(b=>answers.append(b));
 const check=make("button","primary","Перевірити відповідь");verifyButton=check;
 check.onclick=()=>{
  if(verified||!current())return;
  if(chosen<0){feedback.hidden=false;feedback.textContent="Спочатку вибери відповідь.";return}
  buttons[q.correct].classList.add("correct");
  buttons[q.correct].querySelector(".choice-mark").textContent="✓";
  if(chosen!==q.correct){
   buttons[chosen].classList.add("wrong");
   buttons[chosen].querySelector(".choice-mark").textContent="✕";
  }
  buttons.forEach(b=>b.disabled=true);
  check.disabled=true;
  record({status:chosen===q.correct?"correct":"wrong",userAnswer:q.options[chosen],
   correctAnswer:q.options[q.correct],explanation:q.explanation||""},
   chosen===q.correct?"✓ Правильно!":
    "✕ Неправильна відповідь. Правильна: "+q.options[q.correct]+
    (/[.!?…]\s*$/u.test(q.options[q.correct])?"":"."));

 };
 card.append(answers,check,skipOne,feedback);
}
function globalLessonText(){
 if(quizState?.mode==="review")return quizState.sourceText||current?.text||"";
 return current?.text?.slice(0,14700)||"";
}
function finishQuiz(mode){
 const state=quizState;
 if(!state)return;
 const lesson=lessons[lessonIndex],results=state.results||[];
 const score=results.filter(r=>r?.status==="correct").length;
 const hasSkipped=results.some(r=>r?.status==="skipped");
 $("quiz").hidden=true;
 if(mode==="point"){
  const key=pointId();
  pointAttempts[key]={score,total:state.questions.length,results:results.slice(),
    questions:state.questions,at:Date.now()};
  toStore(ATTEMPTS,pointAttempts);
  if(hasSkipped){completed.delete(key);skipped.add(key)}
  else{skipped.delete(key);completed.add(key)}
  toStore(DONE,[...completed]);toStore(SKIPPED,[...skipped]);
  showCompletion(false);progress();
  return;
 }
 if(mode==="practice"){
  const host=$("finished");host.replaceChildren();host.hidden=false;
  host.append(make("span","finish-badge","ПОВТОРЕННЯ ЗАВЕРШЕНО"),
   make("h2",null,"Тренування завершено"),
   make("div","score-big",score+" із "+state.questions.length),
   make("p","small","Це тренування не змінює результат основної перевірки."));
  const back=make("button","primary",practiceReturnMode==="review"?"До результату самостійної":"До результату пункту");
  back.onclick=()=>practiceReturnMode==="review"?
   showReviewCompleted(lastReviewAttempt?.skipped||false,lastReviewAttempt?.score||0,lastReviewAttempt?.total||0):
   showCompletion(true);
  host.append(back);go(host);return;
 }
 if(!hasSkipped){reviews.add(lesson.id);toStore(REVIEW_DONE,[...reviews])}
 lastReviewAttempt={score,total:state.questions.length,results:results.slice(),questions:state.questions,
  sourceText:state.sourceText||"",skipped:hasSkipped};
 showReviewCompleted(hasSkipped,score,state.questions.length);
}
function addMistakeReview(host,attempt){
 const box=make("div","review-errors");box.hidden=true;
 box.append(make("h3",null,"Розбір запитань"));
 const results=attempt?.results||[];
 let misses=0;
 results.forEach((r,i)=>{
  if(!r||r.status==="correct")return;
  misses++;
  const item=make("div","review-item");
  item.append(make("strong",null,(i+1)+". "+r.question),
    make("p",null,"Твоя відповідь: "+(r.status==="skipped"?"пропущено":r.userAnswer||"без відповіді")));
  if(r.correctAnswer)item.append(make("p",null,"Орієнтовна правильна відповідь: "+r.correctAnswer));
  if(r.explanation)item.append(make("p",null,"Пояснення: "+r.explanation));
  if(r.status==="ungraded")item.append(make("p",null,"ШІ не зміг підтвердити правильність відповіді."));
  box.append(item);
 });
 if(!misses)box.append(make("p",null,"Помилок немає!"));
 host.append(box);return box;
}
function showCompletion(already){
 $("readEnd").hidden=true;$("review").hidden=true;
 const host=$("finished");host.hidden=false;host.replaceChildren();
 const lesson=lessons[lessonIndex],key=pointId();
 const incomplete=skipped.has(key)&&!completed.has(key);
 const attempt=pointAttempts[key]||null;
 const length=(points[lesson.id]||[]).length,finalPoint=pointIndex===length-1;
 host.append(make("span","finish-badge",incomplete?"ПРОПУЩЕНО":"ЗАВЕРШЕНО"),
  make("h2",null,incomplete?"Перевірку можна пройти пізніше":"Пункт завершено!"));
 if(attempt){
  const result=make("div","compact-score");
  result.append(make("strong",null,attempt.score+" із "+attempt.total),
   make("span",null,"правильних відповідей"));
  host.append(result);
  const misses=attempt.results.filter(x=>x.status!=="correct");
  host.append(make("p","repeat-note",misses.length
   ?"Є "+misses.length+" запитань із помилками."
   :"Усі відповіді правильні!"));
 }else host.append(make("p","small","Можна продовжити читання та повернутися до перевірки пізніше."));
 const primary=make("div","completion-main-actions");
 if(finalPoint){
  const test=make("button","primary","Далі: самостійна робота →");
  test.onclick=startParagraphReview;primary.append(test);
 }
 const goNext=make("button",finalPoint?"secondary":"primary",
  finalPoint?(lessonIndex<lessons.length-1?"Наступний параграф →":"Книгу пройдено ✓"):
   "Наступний пункт →");
 goNext.onclick=()=>nextPoint();if(!finalPoint)primary.append(goNext);
 host.append(primary);
 const directActions=false; // Point quizzes keep extras collapsed; self-study shows them at the end.
 const extra=make("details","completion-more");
 extra.append(make("summary",null,"Додаткові дії"));
 const secondary=make("div","actions");
  if(finalPoint){
   secondary.append(goNext);
  }
 if(attempt){
  const mistakes=addMistakeReview(directActions?host:extra,attempt);
  const reviewButton=make("button","secondary","Переглянути помилки");
  reviewButton.onclick=()=>{
   mistakes.hidden=!mistakes.hidden;
   reviewButton.textContent=mistakes.hidden?"Переглянути помилки":"Сховати помилки";
   if(!mistakes.hidden)go(mistakes);
  };
  secondary.append(reviewButton);
  const missedIndices=attempt.results.map((r,i)=>r.status==="correct"?-1:i).filter(i=>i>=0);
  if(missedIndices.length&&missedIndices.every(i=>attempt.questions?.[i])){
   const practice=make("button","secondary","Повторити складне");
   practice.onclick=()=>{
    practiceReturnMode="point";
    quizState={questions:missedIndices.map(i=>attempt.questions[i]),index:0,
     mode:"practice",done:0,results:[],loadVersion:loadToken};
    host.hidden=true;$("paragraphSummary").hidden=true;$("quiz").hidden=false;
    showQuestion();go($("quiz"));
   };
   secondary.append(practice);
  }
 }
 const again=make("button","secondary",attempt?"↻ Пройти ще раз":"Пройти 5 запитань");
 again.onclick=startQuiz;secondary.append(again);
 if(finalPoint){

 }
 if(directActions)host.append(secondary);
 else{extra.append(secondary);host.append(extra)}
 if(finalPoint)showParagraphSummary();
 else $("paragraphSummary").hidden=true;
 if(!already)go(host);
}

// Self-checked structured exercises use verified event/date pairs, not an AI key.
async function startStructuredPractice(){
 const lesson=lessons[lessonIndex],host=$("review");
 $("finished").hidden=true;$("paragraphSummary").hidden=true;host.hidden=false;
 host.replaceChildren(make("h2",null,"Практика без ШІ"),
  make("p","small","Хронологія та відповідність — з дат і подій підручника."));
 const data=await keyDatesAndEvents(lessonIndex);
 const rows=data.events.map(x=>({...x,year:Number(x.date.match(/(?:18|19|20)\d{2}/)?.[0])}))
  .filter(x=>Number.isFinite(x.year));
 const distinct=[...new Map(rows.map(x=>[x.year,x])).values()].slice(0,4);
 if(distinct.length<3){
  host.append(make("p","small","Потрібно хоча б три різні роки з підтвердженими подіями."));
  const back=make("button","secondary","Повернутися");back.onclick=()=>showCompletion(true);host.append(back);return;
 }
 const shuffle=arr=>arr.map(x=>({x,r:Math.random()})).sort((a,b)=>a.r-b.r).map(a=>a.x);
 const heading=make("h3",null,"1. Розташуй події від найдавнішої до найновішої");
 const order=shuffle(distinct);
 const list=make("ol","structured-order");
 const render=()=>{
  list.replaceChildren();
  order.forEach((event,i)=>{
   const li=make("li","structured-item");
   li.append(make("span",null,event.event));
   const up=make("button","secondary","↑"),down=make("button","secondary","↓");
   up.disabled=i===0;down.disabled=i===order.length-1;
   up.onclick=()=>{[order[i-1],order[i]]=[order[i],order[i-1]];render()};
   down.onclick=()=>{[order[i],order[i+1]]=[order[i+1],order[i]];render()};
   li.append(up,down);list.append(li);
  });
 };
 render();
 const feedback=make("p","small");
 const check=make("button","primary","Перевірити порядок");
 check.onclick=()=>{
  const pass=order.every((x,i)=>i===0||order[i-1].year<x.year);
  feedback.textContent=pass?"✓ Правильно!":"Поки ні. Порівняй роки й перестав події.";
 };
 const heading2=make("h3",null,"2. З'єднай дату з подією");
 const matching=make("div","structured-match"),answers=shuffle(distinct);
 const selects=[];
 for(const row of distinct){
  const label=make("label","structured-row",row.date+" — ");
  const select=make("select");select.append(make("option",null,"Обери подію"));
  for(const item of answers){const option=make("option",null,item.event);option.value=item.date;select.append(option)}
  label.append(select);matching.append(label);selects.push({row,select});
 }
 const matchingFeedback=make("p","small");
 const matchingCheck=make("button","primary","Перевірити відповідність");
 matchingCheck.onclick=()=>{const n=selects.filter(x=>x.select.value===x.row.date).length;
  matchingFeedback.textContent=n+" з "+distinct.length+" правильних.";
 };
 host.append(heading,list,check,feedback,heading2,matching,matchingCheck,matchingFeedback);
 if(lesson.id==="p2"){
  host.append(make("h3",null,"3. Визнач наслідок"));
  const task=make("p",null,"Який наслідок радянсько-польського договору від 16 серпня 1945 р.?");
  const options=["Юридичне закріплення державного кордону","Проголошення незалежності України","Утворення Закарпатської області"];
  const choice=make("select");const placeholder=make("option",null,"Обери наслідок");placeholder.value="";choice.append(placeholder);
  options.forEach((v,i)=>{const o=make("option",null,v);o.value=String(i);choice.append(o)});
  const response=make("p","small"),checkCause=make("button","primary","Перевірити наслідок");
  checkCause.onclick=()=>response.textContent=choice.value==="0"?"✓ Правильно!":"Ні. Перечитай матеріал про кордони УРСР.";
  host.append(task,choice,checkCause,response);
 }
 const back=make("button","secondary","Повернутися до результату");
 back.onclick=()=>{host.hidden=true;showCompletion(true)};
 host.append(back);go(host);
}

function nextPoint(){
 const lesson=lessons[lessonIndex],length=(points[lesson.id]||[]).length;
 if(pointIndex<length-1)return loadPoint(lessonIndex,pointIndex+1);
 if(lessonIndex<lessons.length-1)return loadPoint(lessonIndex+1,0);
 $("finished").append(make("p",null,"Ти пройшов(ла) всі доступні параграфи!"));
}
async function fullParagraphText(){
 const lesson=lessons[lessonIndex],length=(points[lesson.id]||[]).length;
 const result=[],maxPerPoint=Math.max(650,Math.floor(14000/Math.max(length,1))-40);
 for(let i=0;i<length;i++){
  const source=String((await fetchPoint(lessonIndex,i)).text||"");
  let sample=source;
  if(source.length>maxPerPoint){
   const head=Math.round(maxPerPoint*.76),tail=maxPerPoint-head;
   sample=source.slice(0,head).replace(/\s+\S*$/,"").trim()+
     "\n[... продовження пункту ...]\n"+
     source.slice(-tail).replace(/^\S*\s/,"").trim();
  }
  result.push("Пункт "+(i+1)+":\n"+sample);
 }
 return result.join("\n\n").slice(0,14700);
}
async function preparedReviewQuestions(lesson,text){
 const key=lesson.id;
 // The first three lessons have editor-checked, already-written exam sheets.
 if(key==="p1"||key==="p2"||key==="p3"){
  try{
   const response=await fetch("/books/h11/review-"+key+".json",{cache:"no-store"});
   if(response.ok){
    const data=await response.json();
    if(data.lessonId===key&&Array.isArray(data.questions)&&data.questions.length===12&&
      data.questions.every((q,i)=>validQuestion(q,i,"review")))return data.questions;
   }
  }catch(error){console.warn("Prepared review load failed",error.message)}
 }
 // For other lessons, reuse the first valid generation instead of spending free tokens again.
 const fromMemory=locallySavedReviews[key];
 if(Array.isArray(fromMemory)&&fromMemory.length===12&&
    fromMemory.every((q,i)=>validQuestion(q,i,"review")))return fromMemory;
 const fresh=await aiCall("paragraph-review",{text},60000);
 if(!Array.isArray(fresh.questions)||fresh.questions.length!==12||
    !fresh.questions.every((q,i)=>validQuestion(q,i,"review")))throw Error("Некоректні запитання");
 locallySavedReviews[key]=fresh.questions;
 const entries=Object.entries(locallySavedReviews);
 if(entries.length>30)locallySavedReviews=Object.fromEntries(entries.slice(-30));
 toStore(REVIEW_QUIZ_CACHE,locallySavedReviews);
 return fresh.questions;
}
async function startParagraphReview(){
 $("finished").hidden=true;$("review").hidden=false;
 const host=$("review");host.replaceChildren();
 host.append(make("h2",null,"Самостійна робота"),
  make("p","small","Завантажую 12 підготовлених запитань…"));
 go(host);const version=loadToken;
 try{
  const lesson=lessons[lessonIndex];
  const text=await fullParagraphText();if(version!==loadToken)return;
  const questions=await preparedReviewQuestions(lesson,text);
  if(version!==loadToken)return;
  quizState={questions,index:0,mode:"review",done:0,results:[],loadVersion:loadToken,sourceText:text};
  host.hidden=true;$("quiz").hidden=false;showQuestion();go($("quiz"));
 }catch(error){
  if(version!==loadToken)return;
  host.replaceChildren();
  host.append(make("h2",null,"Самостійна поки недоступна"),make("p","small",error.message));
  const back=make("button","secondary","Повернутися");back.onclick=()=>{host.hidden=true;showCompletion(true)};
  host.append(back);
 }
}
function showReviewCompleted(partial=false,score=null,total=6){
 const host=$("review");$("quiz").hidden=true;$("finished").hidden=true;
 host.hidden=false;host.replaceChildren();
 host.append(make("h2",null,partial?"Самостійна робота завершена з пропусками":"Самостійну роботу завершено!"));
 if(typeof score==="number")host.append(make("div","score-big",score+" із "+total));
 const attempt=lastReviewAttempt;
 const mistakes=attempt?addMistakeReview(host,attempt):null;
 host.append(make("h3",null,"Робота над помилками"));
 const actions=make("div","actions");
 if(attempt){
  const reviewButton=make("button","secondary","Переглянути помилки");
  reviewButton.onclick=()=>{
   mistakes.hidden=!mistakes.hidden;
   reviewButton.textContent=mistakes.hidden?"Переглянути помилки":"Сховати помилки";
   if(!mistakes.hidden)go(mistakes);
  };
  actions.append(reviewButton);
  const missedIndices=attempt.results.map((r,i)=>r?.status==="correct"?-1:i)
   .filter(i=>i>=0&&attempt.questions[i]);
  if(missedIndices.length){
   const practice=make("button","secondary","Повторити складне");
   practice.onclick=()=>{
    practiceReturnMode="review";
    quizState={questions:missedIndices.map(i=>attempt.questions[i]),index:0,
     mode:"practice",done:0,results:[],loadVersion:loadToken,sourceText:attempt.sourceText};
    host.hidden=true;$("quiz").hidden=false;showQuestion();go($("quiz"));
   };
   actions.append(practice);
  }
 }
 const again=make("button","secondary","↻ Пройти ще раз");
 again.onclick=startParagraphReview;actions.append(again);
 const next=make("button","primary","Продовжити читання →");next.onclick=nextPoint;
 host.append(actions,next);go(host);
}
function openRetelling(){
 const host=$("review");$("finished").hidden=true;host.hidden=false;host.replaceChildren();
 host.append(make("h2",null,"Переказ своїми словами"),
  make("p","small","Спробуй пригадати головні події, дати та їхні причини. Потім звір відповідь зі списком основних дат і подій."));
 const input=make("textarea","written");input.maxLength=2500;input.rows=8;
 input.placeholder="Я зрозумів(ла), що…";
 const responseHost=make("div","reviewText");responseHost.hidden=true;
 const check=make("button","primary","Отримати відгук ШІ");
 check.onclick=async()=>{
  if(input.value.trim().length<30){responseHost.hidden=false;responseHost.textContent="Напиши хоча б кілька речень.";return}
  check.disabled=true;responseHost.hidden=false;responseHost.textContent="ШІ читає переказ…";
  const version=loadToken;
  try{
   const text=await fullParagraphText();if(version!==loadToken)return;
   retellDone[lessons[lessonIndex].id]=true;toStore(RETELL_KEY,retellDone);compare.hidden=false;
   const result=await aiCall("assess-retelling",{text,retelling:input.value.trim()});
   if(version!==loadToken)return;
   explainMarkup(responseHost,result.answer||"Відгук недоступний.");
  }catch(error){if(version===loadToken)responseHost.textContent=error.message}
  finally{check.disabled=false}
 };
 const compare=make("button","secondary","📅 Переглянути основні дати і події");
  compare.hidden=!retellDone[lessons[lessonIndex].id];
 compare.onclick=()=>{
  host.hidden=true;showCompletion(true);
  const summary=$("paragraphSummary");
  const details=summary.querySelector(".synopsis-toggle");
  if(details){details.hidden=false;details.open=true;}
  go(summary);
 };
 const back=make("button","secondary","Повернутися до пункту");
 back.onclick=()=>{host.hidden=true;showCompletion(true)};
 const actions=make("div","actions");actions.append(compare,back);
 host.append(input,check,responseHost,actions);go(host);
}
function teacherThreadKey(){return lessons[lessonIndex]?.id||"general"}
function currentTeacherThread(){
 const thread=teacherChats[teacherThreadKey()];
 return Array.isArray(thread)?thread:[];
}
function saveTeacherThread(thread,key=teacherThreadKey()){
 teacherChats[key]=thread.slice(-32).map(m=>({
  role:m.role==="assistant"?"assistant":"user",
  content:String(m.content||"").slice(0,2500),
  ...(m.context?{context:m.context}:{})
 }));
 const keys=Object.keys(teacherChats);
 if(keys.length>30)for(const keyToRemove of keys.slice(0,keys.length-30))delete teacherChats[keyToRemove];
 toStore(TEACHER_CHAT_KEY,teacherChats);
}
async function copyTeacherText(value,button){
 try{
  if(!navigator.clipboard?.writeText)throw Error("Clipboard unavailable");
  await navigator.clipboard.writeText(String(value||""));
  const old=button.textContent;button.textContent="✓ Скопійовано";
  setTimeout(()=>{if(button.isConnected)button.textContent=old},1600);
 }catch(error){
  button.textContent="Не вдалося скопіювати";
 }
}
function renderTeacherMessages(){
 const host=$("teacherMessages"),messages=currentTeacherThread();
 host.replaceChildren();
 if(!messages.length){
  host.append(make("p","teacher-empty","Привіт! Запитай про події з підручника або про відповідь у тесті. Я запам’ятаю нашу розмову, і ти зможеш продовжити її пізніше."));
 }else messages.forEach((message,index)=>{
  const card=make("div","teacher-message "+(message.role==="user"?"user":"assistant"));
  const body=make("div","message-body");
  explainMarkup(body,String(message.content||""));
  card.append(body);
  const actions=make("div","teacher-message-actions");
  const copy=make("button","teacher-message-action","Копіювати");
  copy.type="button";copy.title="Скопіювати текст повідомлення";
  copy.onclick=()=>copyTeacherText(message.content,copy);
  actions.append(copy);
  if(message.role==="user"){
   const edit=make("button","teacher-message-action","Редагувати");
   edit.type="button";
   edit.onclick=()=>{
    if(teacherBusy)return;
    actions.hidden=true;body.hidden=true;
    const editor=make("textarea","teacher-edit-input");
    editor.value=String(message.content||"");editor.maxLength=500;editor.rows=3;
    const controls=make("div","teacher-edit-controls");
    const cancel=make("button","teacher-message-action","Скасувати");
    cancel.onclick=()=>{editor.remove();controls.remove();actions.hidden=false;body.hidden=false};
    const save=make("button","primary","Зберегти й надіслати");
    save.onclick=()=>{
     if(teacherBusy)return;
     const updated=editor.value.trim();if(updated.length<3)return;
     const history=currentTeacherThread();
     saveTeacherThread(history.slice(0,index));
     activeTeacherQuizContext=message.context||null;
     refreshTeacherContext();
     $("studentQuestion").value=updated;
     sendTeacherMessage();
    };
    controls.append(cancel,save);card.insertBefore(editor,actions);
    card.insertBefore(controls,actions);editor.focus();
   };
   actions.append(edit);
  }else{
   const regenerate=make("button","teacher-message-action","Повторити відповідь");
   regenerate.type="button";
   regenerate.onclick=()=>{
    if(teacherBusy)return;
    const history=currentTeacherThread();
    let userIndex=index-1;
    while(userIndex>=0&&history[userIndex]?.role!=="user")userIndex--;
    if(userIndex<0)return;
    const previous=history[userIndex];
    saveTeacherThread(history.slice(0,userIndex));
    activeTeacherQuizContext=previous.context||null;
    refreshTeacherContext();
    $("studentQuestion").value=previous.content;
    sendTeacherMessage();
   };
   actions.append(regenerate);
  }
  const remove=make("button","teacher-message-action teacher-action-danger","Видалити");
  remove.type="button";
  remove.onclick=()=>{
   if(teacherBusy)return;
   const history=currentTeacherThread();
   history.splice(index,1);saveTeacherThread(history);renderTeacherMessages();
  };
  actions.append(remove);card.append(actions);host.append(card);
 });
 host.scrollTop=host.scrollHeight;
}
function refreshTeacherContext(){
 const box=$("teacherContext");
 box.hidden=!activeTeacherQuizContext;
 if(activeTeacherQuizContext){
  $("teacherContextText").textContent="Обговорюємо запитання: "+activeTeacherQuizContext.question;
 }
}
function setTeacherOpen(visible){
 const panel=$("teacherPanel");
 panel.hidden=!visible;
 $("teacherToggle").setAttribute("aria-expanded",String(Boolean(visible)));
 $("teacherToggle").hidden=Boolean(visible);
 document.body.classList.toggle("teacher-open",Boolean(visible));
 toStore(TEACHER_OPEN_KEY,Boolean(visible));
 if(visible){renderTeacherMessages();refreshTeacherContext()}
}
function questionContextFromQuiz(q,result){
 const kind=q.type||"choice",answered=Boolean(result&&result.status);
 const context={
  question:String(q.question||"").slice(0,450),questionType:kind,
  sourcePoint:Number.isInteger(q.sourcePoint)?q.sourcePoint:(pointIndex+1),
  answerSubmitted:answered
 };
 if(kind==="match"||kind==="order"){
  context.answerOptions=(q.options||[]).map((v,i)=>("АБВГҐ"[i]+". "+v)).slice(0,5);
  context.questionRows=(q.rows||[]).map((v,i)=>(i+1)+". "+v).slice(0,5);
  if(answered)context.correctMapping=(q.answers||[]).map((n,i)=>({
   row:i+1,letter:"АБВГҐ"[n],answer:q.options[n]
  }));
 }else if(kind==="multi"){
  context.answerOptions=(q.options||[]).map((v,i)=>(i+1)+". "+v).slice(0,6);
  if(answered)context.correctStatements=(q.answers||[]).map(i=>i+1);
 }else if(kind==="short"){
  context.questionRows=(q.prompts||[]).map((v,i)=>(i+1)+". "+v).slice(0,4);
  if(answered)context.correctNames=(q.answers||[]).slice(0,4);
 }else if(kind==="choice"){
  context.answerOptions=(q.options||[]).map((v,i)=>("АБВГ"[i]+". "+v)).slice(0,4);
  if(answered)context.correctOption="АБВГ"[q.correct]+". "+q.options?.[q.correct];
 }else if(kind==="open"&&answered){
  context.referenceAnswer=String(q.referenceAnswer||"").slice(0,700);
 }
 if(answered){
  if(result?.userAnswer)context.chosenAnswer=String(result.userAnswer).slice(0,350);
  if(result?.correctAnswer)context.correctAnswer=String(result.correctAnswer).slice(0,650);
  if(result?.explanation)context.explanation=String(result.explanation).slice(0,700);
  else if(q.explanation)context.explanation=String(q.explanation).slice(0,450);
  if(q.sourceQuote)context.sourceQuote=String(q.sourceQuote).slice(0,280);
 }
 return context;
}
function openTeacherForQuestion(q,result){
 activeTeacherQuizContext=questionContextFromQuiz(q,result);
 setTeacherOpen(true);
 $("studentQuestion").focus();
}
$("teacherToggle").onclick=()=>{
 if(quizState?.questions?.[quizState.index]&&quizState?.results?.[quizState.index]&&
    !activeTeacherQuizContext){
  const q=quizState.questions[quizState.index];
  activeTeacherQuizContext=questionContextFromQuiz(q,quizState.results[quizState.index]);
 }
 setTeacherOpen(true);
 $("studentQuestion").focus();
};
$("teacherClose").onclick=()=>setTeacherOpen(false);
$("teacherClearContext").onclick=()=>{activeTeacherQuizContext=null;refreshTeacherContext()};
$("teacherClearHistory").onclick=()=>{
 if(!window.confirm("Очистити історію листування для цього параграфа?"))return;
 saveTeacherThread([]);
 activeTeacherQuizContext=null;
 renderTeacherMessages();refreshTeacherContext();
};
$("studentQuestion").addEventListener("keydown",event=>{
 if(event.key==="Enter"&&!event.shiftKey&&!event.isComposing){
  event.preventDefault();
  if(!teacherBusy)sendTeacherMessage();
 }
});
function isQuizSpecificQuestion(request,context){
 if(!context)return false;
 const msg=String(request||"").toLocaleLowerCase("uk").trim();
 // An explicit mention of a letter/numbered answer or the test itself.
 // Ordinary history questions, e.g. "Чому дисиденти чинили опір?",
 // must NOT inherit an unrelated quiz question.
 return /(?:^|\s)(?:[1-6]\s*[-–—]\s*[абвгґ]|[абвгґ]\s*(?:і|та|чи|або)\s*[абвгґ])(?:\s|$|[?.!,])/iu.test(msg)
  || /(?:відповідн|варіант|літер|букв|у\s+(?:пункті|завданні|тесті|питанн)|позначив|обрав|вибрав|правильн.*(?:відповід|варіант))/iu.test(msg)
  || /(?:чому|поясни)\s+(?:[1-6]\b|[абвгґ]\b)/iu.test(msg);
}
function preciseMatchingTutorAnswer(context,request){
 if(context?.questionType!=="match"||!context.answerSubmitted||
   !Array.isArray(context.correctMapping)||!context.correctMapping.length||
   !isQuizSpecificQuestion(request,context))return null;
 const nums=String(request).match(/(?:^|[^\d])([1-4])(?=\s|[.,:;!?\-–—]|$)/gu)||[];
 const requested=new Set(nums.map(x=>Number(x.match(/[1-4]/u)?.[0])));
 const rows=requested.size?context.correctMapping.filter(x=>requested.has(x.row)):context.correctMapping;
 const lines=rows.map(x=>(context.questionRows?.[x.row-1]||("Пункт "+x.row))+" — "+x.letter+". "+x.answer);
 const aboutChronology=/хронологічн|період|1985|1991/u.test(context.question||"");
 const explanation=aboutChronology?
  (requested.has(3)||requested.has(4)?
   "1985–1991 рр. — час відновлення незалежності України, а 1991–2005 рр. — становлення вже незалежної держави. Це різні послідовні етапи.":
   "Зіставляй часові межі з назвою кожного періоду в підручнику."):
  "Кожному поняттю відповідає одне точне визначення. Порівняй ключові слова поняття та визначення; один варіант залишається зайвим.";
 return (requested.size?"Пояснення для вибраних пунктів:":"Правильна відповідність:")+"\n"+
  lines.join("\n")+"\n"+explanation+
  (context.chosenAnswer?" Твоя відповідь: "+context.chosenAnswer+".":"");
}
async function sendTeacherMessage(){
 const field=$("studentQuestion"),text=field.value.trim();
 if(text.length<3){field.focus();return}
 if(teacherBusy)return;
 const key=teacherThreadKey(),context=activeTeacherQuizContext?
  {...activeTeacherQuizContext}:null;
 const wholeThread=currentTeacherThread();
 const previous=wholeThread.slice(-10);
 const nextMessage={role:"user",content:text,...(context?{context}:{})};
 saveTeacherThread([...wholeThread,nextMessage],key);
 field.value="";
 teacherBusy=true;$("sendQuestion").disabled=true;
 renderTeacherMessages();
 const host=$("teacherMessages"),waiting=make("div","teacher-message assistant","Учитель-ШІ думає…");
 host.append(waiting);host.scrollTop=host.scrollHeight;
 try{
  let source=current?.text||"";
  if(context&&Number.isInteger(context.sourcePoint)){
   try{source=(await fetchPoint(lessonIndex,context.sourcePoint-1)).text||source}catch{}
  }else if(quizState?.mode==="review")source=quizState.sourceText||source;
  const history=previous.map(m=>({role:m.role,content:m.content.slice(0,650)}));
  const pendingQuiz=Boolean(quizState?.questions?.[quizState.index]&&
   !quizState?.results?.[quizState.index]);
  const aboutQuiz=isQuizSpecificQuestion(text,context);
  const appliedContext=aboutQuiz?context:null;
  // When the student starts a new historical topic, detach the old quiz:
  // a stale matching exercise must not steer the next explanation.
  const historyForTutor=context&&!aboutQuiz?[]:history;
  if(context&&!aboutQuiz){
   activeTeacherQuizContext=null;
   refreshTeacherContext();
  }
  const exactAnswer=!pendingQuiz?preciseMatchingTutorAnswer(appliedContext,text):null;
  if(exactAnswer){
   saveTeacherThread([...currentTeacherThread(),{role:"assistant",content:exactAnswer}],key);
  }else{
  const data=await aiCall("ask-question",{
   text:String(source).slice(0,14500),question:text,chatHistory:historyForTutor,
   hintOnly:pendingQuiz&&aboutQuiz,
   ...(appliedContext?{quizContext:pendingQuiz?
    {question:appliedContext.question,questionType:appliedContext.questionType,sourcePoint:appliedContext.sourcePoint,questionRows:appliedContext.questionRows,answerOptions:appliedContext.answerOptions}:appliedContext}:{})
  },40000);
  saveTeacherThread([...currentTeacherThread(),{role:"assistant",content:data.answer||"Не вдалося отримати пояснення."}],key);
  }
 }catch(error){
  saveTeacherThread([...currentTeacherThread(),{role:"assistant",content:"ШІ тимчасово не відповідає: "+error.message}],key);
 }finally{
  teacherBusy=false;$("sendQuestion").disabled=false;
  if(key===teacherThreadKey())renderTeacherMessages();
 }
}
$("sendQuestion").onclick=sendTeacherMessage;
const savedPanel=fromStore(TEACHER_OPEN_KEY,null);
const largeScreen=typeof window.matchMedia==="function"&&window.matchMedia("(min-width:1400px)").matches;
setTeacherOpen(savedPanel===null?largeScreen:Boolean(savedPanel));

async function init(){
 completed=new Set(fromStore(DONE,[]));reviews=new Set(fromStore(REVIEW_DONE,[]));skipped=new Set(fromStore(SKIPPED,[]));
 locallySavedQuestions=fromStore(QUIZ_CACHE,{});pointAttempts=fromStore(ATTEMPTS,{});locallySavedReviews=fromStore(REVIEW_QUIZ_CACHE,{});
 applyFontSize(fromStore(FONT_SIZE,19));
 try{
  const [a,b]=await Promise.all([
   fetch("/books/h11/outline.json",{cache:"no-store"}),
   fetch("/books/h11/points.json",{cache:"no-store"})
  ]);
  if(!a.ok||!b.ok)throw Error("Не знайдено змісту підручника");
  const outline=await a.json(),mapping=await b.json();
  points=mapping.paragraphs||{};flatten(outline.contents);
  if(!lessons.length||!points[lessons[0].id])throw Error("Зміст підручника порожній");
  renderContents(outline.contents);
  const params=new URLSearchParams(location.search),old=fromStore(SAVE,{lessonIndex:0,pointIndex:0});
  const i=params.has("paragraph")?Number(params.get("paragraph"))-1:Number(old.lessonIndex||0);
  const j=params.has("point")?Number(params.get("point"))-1:Number(old.pointIndex||0);
  await loadPoint(Math.max(0,Math.min(lessons.length-1,i)),
   Math.max(0,Math.min((points[lessons[Math.max(0,Math.min(lessons.length-1,i))].id]||[]).length-1,j)));
 }catch(error){showError(error)}
}
init();
