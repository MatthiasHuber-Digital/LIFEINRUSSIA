'use strict';

const $ = selector => document.querySelector(selector);
const formatNumber = value => Number(value || 0).toLocaleString(adminLanguage === 'ru' ? 'ru-RU' : 'en-GB');
const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const formatDate = (date, options = {day:'numeric',month:'short'}) => new Date(`${date}T12:00:00Z`).toLocaleDateString(adminLanguage === 'ru' ? 'ru-RU' : 'en-GB',options);
const seriesColors = ['#0039a6','#d52b1e','#8c5a00','#6941a5','#087453','#b22967','#126c91','#736300','#8a458d','#27683c'];
const sectionLabels = adminEnglishLabels({home:'Главная',events:'Материалы и события',festivals:'Общественные события',top10:'ТОП-10',guides:'Гиды',concerts:'Вечеринки',theatre:'Культура',editors:'Выбор редакции',newsletter:'Рассылка'});
const state = {days:'all',loadedDays:null,data:null,hidden:new Set(),request:0,focusedDay:null};
const chartBounds = {left:58,right:1074,top:28,bottom:280};
let videoUpload;

async function api(path, options = {}) {
  let response;
  try {response=await fetch(path,{credentials:'same-origin',...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});}
  catch {const error=new Error('The local authentication server is not running or cannot be reached.');error.code='SERVER_UNAVAILABLE';throw error;}
  let data;
  try { data=await response.json(); } catch { const error=new Error('This page is not connected to the Life in Russia authentication server.');error.code='SERVER_UNAVAILABLE';throw error; }
  if(!response.ok){const error=new Error(data.error||'The request could not be completed.');error.status=response.status;throw error;}
  return data;
}

function showLogin(message='') {
  videoUpload?.abort();
  stopCategoryStatus();
  for(const id of ['unprotect-category-dialog','delete-subcategories-dialog']){
    const dialog=document.getElementById(id);
    if(dialog?.open)dialog.close();
  }
  $('#dashboard').hidden=true;$('#login-view').hidden=false;
  $('#login-form').hidden=false;$('#change-temporary-password').hidden=true;
  $('#login-title').textContent='Welcome back';
  $('#login-intro-text').textContent='Sign in to write articles and view your website statistics.';
  $('#login-error').textContent=message;$('#login-error').hidden=!message;
  state.data=null;state.loadedDays=null;state.focusedDay=null;
}

function showTemporaryPasswordChange(){
  showLogin();
  $('#login-title').textContent='Change your temporary password';
  $('#login-intro-text').textContent='Set your own password to open the administrator dashboard.';
  $('#login-form').hidden=true;
  const form=$('#change-temporary-password');
  form.reset();form.hidden=false;$('#first-login-error').hidden=true;
  $('#first-login-password').focus();
}

function showServerRequired(message) {
  showLogin();
  $('#login-form').hidden=true;
  $('#server-required').hidden=false;
  $('#server-required-message').textContent=message;
  $('#login-title').textContent='Start the website first';
  $('#login-intro-text').textContent='Administrator sign-in needs the local website server.';
  $('.login-card>.login-note').hidden=true;
}

async function showDashboard() {
  $('#login-view').hidden=true;$('#dashboard').hidden=false;
  document.querySelector('[data-admin-tab="articles"]').click();
  startCategoryStatus();
  await loadArticleManager();
  await loadCarouselSettings();
  await loadStats();
}

function series() {
  return [{id:'total',label:'All visitors',color:seriesColors[0]},...state.data.sections.map((section,index)=>({id:section.id,label:sectionLabels[section.id]||section.label,color:seriesColors[(index+1)%seriesColors.length]}))];
}

function dailyValue(day,id) { return id==='total'?day.total:(day.sections[id]||0); }

async function loadStats() {
  const request=++state.request;
  $('#dashboard-error').hidden=true;$('#refresh-button').disabled=true;$('#export-button').disabled=true;
  $('#dashboard').setAttribute('aria-busy','true');
  try {
    const data=await api(`/api/admin/stats?days=${state.days}`);
    if(request!==state.request)return;
    state.data=data;state.loadedDays=state.days;state.focusedDay=null;renderDashboard();
    $('#updated-at').textContent=`Updated ${new Date().toLocaleTimeString(adminLanguage === 'ru' ? 'ru-RU' : 'en-GB',{hour:'2-digit',minute:'2-digit'})} · Recorded traffic only`;
  } catch(error) {
    if(request!==state.request)return;
    if(error.status===401){showLogin('Your session has expired. Please sign in again.');return;}
    $('#dashboard-error').textContent=error.status===400&&state.days==='all'?'To enable Entire history, restart the website with Stop Site.command, then Start Site.command, and refresh this page.':error.message;$('#dashboard-error').hidden=false;
  } finally {
    if(request===state.request){$('#refresh-button').disabled=false;$('#export-button').disabled=!state.data||state.loadedDays!==state.days;$('#dashboard').setAttribute('aria-busy','false');}
  }
}

function renderDashboard() {
  const {daily,sections}=state.data;
  const last=daily[daily.length-1];
  const totals=Object.fromEntries(sections.map(section=>[section.id,daily.reduce((sum,day)=>sum+(day.sections[section.id]||0),0)]));
  const leader=[...sections].sort((a,b)=>totals[b.id]-totals[a.id])[0];
  $('#visitors-today').textContent=formatNumber(last?.total);
  $('#visitors-period').textContent=formatNumber(daily.reduce((sum,day)=>sum+day.total,0));
  $('#today-label').textContent=last?`${formatDate(last.date,{day:'numeric',month:'long'})} · unique visitors`:'Daily unique visitors';
  $('#leading-section').textContent=leader&&totals[leader.id]>0?(sectionLabels[leader.id]||leader.label):'No visits yet';
  $('#leading-section-count').textContent=leader&&totals[leader.id]>0?`${formatNumber(totals[leader.id])} daily visitors across the period`:'Waiting for recorded visits';
  $('#date-range').textContent=daily.length?`${formatDate(daily[0].date,state.days==='all'?{day:'numeric',month:'short',year:'numeric'}:undefined)} — ${formatDate(last.date,{day:'numeric',month:'short',year:'numeric'})}`:'';
  document.querySelectorAll('[data-days]').forEach(button=>{const active=button.dataset.days===String(state.days);button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
  $('#chart-legend').innerHTML=series().map(item=>`<button class="legend-item" data-series="${escapeHTML(item.id)}" type="button" aria-pressed="${!state.hidden.has(item.id)}"><span class="legend-swatch" style="background:${item.color};color:${item.color}" aria-hidden="true"></span>${escapeHTML(item.label)}</button>`).join('');
  renderChart();renderTable();
}

function renderChart() {
  const daily=state.data.daily;
  const visible=series().filter(item=>!state.hidden.has(item.id));
  const maxValue=daily.reduce((maximum,day)=>visible.reduce((value,item)=>Math.max(value,dailyValue(day,item.id)),maximum),0);
  const maxY=Math.max(4,Math.ceil(maxValue/4)*4);
  const x=index=>daily.length===1?(chartBounds.left+chartBounds.right)/2:chartBounds.left+index/(daily.length-1)*(chartBounds.right-chartBounds.left);
  const y=value=>chartBounds.bottom-value/maxY*(chartBounds.bottom-chartBounds.top);
  let content='<title id="chart-svg-title">Daily unique visitor counts</title><desc id="chart-svg-description">Daily total visitors and section visitors. The table below contains the exact values.</desc>';
  for(let tick=0;tick<=4;tick++){
    const value=maxY*tick/4,position=y(value);
    content+=`<line x1="${chartBounds.left}" x2="${chartBounds.right}" y1="${position}" y2="${position}" stroke="#dce3ee" stroke-dasharray="${tick?'3 5':'0'}"/><text x="43" y="${position+4}" text-anchor="end" font-size="11" fill="#56647b">${formatNumber(value)}</text>`;
  }
  const labelIndexes=[...new Set(Array.from({length:Math.min(7,daily.length)},(_,index)=>Math.round(index/Math.max(1,Math.min(7,daily.length)-1)*(daily.length-1))))];
  labelIndexes.forEach(index=>{content+=`<text x="${x(index)}" y="307" text-anchor="middle" font-size="11" fill="#56647b">${formatDate(daily[index].date,state.days==='all'?{day:'numeric',month:'short',year:'2-digit'}:undefined)}</text>`;});
  visible.filter(item=>item.id!=='total').concat(visible.filter(item=>item.id==='total')).forEach((item,index)=>{
    const path=daily.map((day,i)=>`${i?'L':'M'}${x(i).toFixed(2)},${y(dailyValue(day,item.id)).toFixed(2)}`).join(' ');
    content+=`<path d="${path}" fill="none" stroke="${item.color}" stroke-width="${item.id==='total'?3.5:1.8}" ${item.id!=='total'?`stroke-dasharray="${index%3===0?'6 4':index%3===1?'2 4':'0'}"`:''} stroke-linejoin="round" stroke-linecap="round"/>`;
    if(daily.length<=180)daily.forEach((day,i)=>{if(dailyValue(day,item.id)>0)content+=`<circle cx="${x(i)}" cy="${y(dailyValue(day,item.id))}" r="${item.id==='total'?3.5:2}" fill="${item.color}"/>`;});
  });
  content+='<g id="chart-cursor" visibility="hidden"><line id="chart-cursor-line" stroke="#56647b" stroke-dasharray="4 4" y1="28" y2="280"/></g>';
  $('#visitors-chart').innerHTML=content;$('#visitors-chart').setAttribute('tabindex','0');
  $('#chart-empty').hidden=daily.some(day=>day.total>0);
  $('#chart-tooltip').hidden=true;
}

function inspectDay(index) {
  const daily=state.data.daily;
  state.focusedDay=Math.max(0,Math.min(daily.length-1,index));
  const day=daily[state.focusedDay];
  const x=daily.length===1?(chartBounds.left+chartBounds.right)/2:chartBounds.left+state.focusedDay/(daily.length-1)*(chartBounds.right-chartBounds.left);
  $('#chart-cursor').setAttribute('visibility','visible');$('#chart-cursor-line').setAttribute('x1',x);$('#chart-cursor-line').setAttribute('x2',x);
  $('#chart-tooltip').innerHTML=`<strong>${formatDate(day.date,{weekday:'short',day:'numeric',month:'long'})}</strong>${series().filter(item=>!state.hidden.has(item.id)).map(item=>`<div class="tooltip-row"><span>${escapeHTML(item.label)}</span><b>${formatNumber(dailyValue(day,item.id))}</b></div>`).join('')}`;
  $('#chart-tooltip').hidden=false;
}

function renderTable() {
  const {daily,sections}=state.data;
  $('#stats-head').innerHTML=`<tr><th scope="col">Date</th><th scope="col">All visitors</th>${sections.map(section=>`<th scope="col">${escapeHTML(sectionLabels[section.id]||section.label)}</th>`).join('')}</tr>`;
  $('#stats-body').innerHTML=[...daily].reverse().map(day=>`<tr><th scope="row">${formatDate(day.date,{day:'2-digit',month:'short',year:'numeric'})}</th><td>${formatNumber(day.total)}</td>${sections.map(section=>`<td>${formatNumber(day.sections[section.id])}</td>`).join('')}</tr>`).join('');
  $('#stats-foot').innerHTML=`<tr><th scope="row">Period total</th><td>${formatNumber(daily.reduce((sum,day)=>sum+day.total,0))}</td>${sections.map(section=>`<td>${formatNumber(daily.reduce((sum,day)=>sum+(day.sections[section.id]||0),0))}</td>`).join('')}</tr>`;
}

$('#login-form').addEventListener('submit',async event=>{
  event.preventDefault();$('#login-error').hidden=true;$('#login-submit').disabled=true;
  try { const session=await api('/api/admin/login',{method:'POST',body:JSON.stringify({username:$('#username').value.trim(),password:$('#password').value})});$('#password').value='';if(session.mustChangePassword)showTemporaryPasswordChange();else await showDashboard(); }
  catch(error){if(error.code==='SERVER_UNAVAILABLE'){showServerRequired(error.message);return;}$('#login-error').textContent=error.status===401?'The username or password is incorrect.':error.message;$('#login-error').hidden=false;}
  finally{$('#login-submit').disabled=false;}
});
$('#change-temporary-password').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget, submit=$('#first-login-submit'), message=$('#first-login-error');
  const password=$('#first-login-password').value;
  message.hidden=true;
  if(password!==$('#confirm-first-login-password').value){message.textContent='The passwords must match.';message.hidden=false;return;}
  submit.disabled=true;
  try{await api('/api/admin/password',{method:'POST',body:JSON.stringify({password})});form.reset();await showDashboard();}
  catch(error){if(error.status===401)showLogin('Sign in with your temporary password again.');else{message.textContent=error.message;message.hidden=false;}}
  finally{submit.disabled=false;}
});
$('#toggle-password').addEventListener('click',()=>{const show=$('#password').type==='password';$('#password').type=show?'text':'password';$('#toggle-password').textContent=show?'Hide':'Show';$('#toggle-password').setAttribute('aria-label',show?'Hide password':'Show password');$('#toggle-password').setAttribute('aria-pressed',String(show));});
$('#logout-button').addEventListener('click',async()=>{try{await api('/api/admin/logout',{method:'POST',body:'{}'});showLogin();$('#password').focus();}catch(error){$('#dashboard-error').textContent=error.message;$('#dashboard-error').hidden=false;}});
document.querySelectorAll('[data-days]').forEach(button=>button.addEventListener('click',()=>{state.days=button.dataset.days==='all'?'all':Number(button.dataset.days);loadStats();}));
$('#refresh-button').addEventListener('click',loadStats);
$('#chart-legend').addEventListener('click',event=>{const button=event.target.closest('[data-series]');if(!button)return;const id=button.dataset.series;if(state.hidden.has(id))state.hidden.delete(id);else state.hidden.add(id);button.setAttribute('aria-pressed',String(!state.hidden.has(id)));renderChart();});
$('#visitors-chart').addEventListener('pointermove',event=>{if(!state.data)return;const bounds=$('#visitors-chart').getBoundingClientRect();const x=(event.clientX-bounds.left)*1100/bounds.width;inspectDay(Math.round((x-chartBounds.left)/(chartBounds.right-chartBounds.left)*(state.data.daily.length-1)));});
$('#visitors-chart').addEventListener('pointerleave',()=>{$('#chart-tooltip').hidden=true;$('#chart-cursor')?.setAttribute('visibility','hidden');});
$('#visitors-chart').addEventListener('keydown',event=>{if(!state.data||!['ArrowLeft','ArrowRight','Home','End','Escape'].includes(event.key))return;event.preventDefault();if(event.key==='Escape'){$('#chart-tooltip').hidden=true;$('#chart-cursor')?.setAttribute('visibility','hidden');return;}const last=state.data.daily.length-1;inspectDay(event.key==='Home'?0:event.key==='End'?last:(state.focusedDay??last)+(event.key==='ArrowLeft'?-1:1));});
$('#visitors-chart').addEventListener('blur',()=>{$('#chart-tooltip').hidden=true;$('#chart-cursor')?.setAttribute('visibility','hidden');});
$('#export-button').addEventListener('click',()=>{
  if(!state.data||state.loadedDays!==state.days)return;
  const {daily,sections}=state.data;
  const rows=[['Date','All visitors',...sections.map(section=>sectionLabels[section.id]||section.label)],...daily.map(day=>[day.date,day.total,...sections.map(section=>day.sections[section.id]||0)])];
  if(adminLanguage==='ru')rows[0]=rows[0].map(translateAdminText);
  const csv='\uFEFF'+rows.map(row=>row.map(value=>`"${String(value).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
  const link=document.createElement('a');link.href=url;link.download=`life-in-russia-visitors-${state.days==='all'?'entire-history':`${state.days}-days`}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});

const BACKUP_CATEGORY='category-backup';
const articleEditor={articles:[],categories:{},taxonomy:null,selectedCategories:[],current:null,images:[],selectedImage:0,video:null,dirty:false,busy:false,loaded:false};
let videoSettings={limitMB:500,maxLimitMB:10240};
const editorFields={title:'title',date:'date',description:'summary',author:'author',eventStart:'event-start',eventEnd:'event-end',venue:'venue'};
const photoFields={imageAlt:'image-alt',imageCaption:'image-caption',imageFit:'image-fit'};
function saveSelectedPhoto(){const photo=articleEditor.images[articleEditor.selectedImage];if(photo)for(const [key,suffix]of Object.entries(photoFields))photo[key]=$(`#article-${suffix}`).value;}
function updatePhotoButtons(){
 const count=articleEditor.images.length;
 $('#article-image-file').disabled=articleEditor.busy||count>=5;
 $('#move-article-image-up').disabled=articleEditor.busy||articleEditor.selectedImage===0;
 $('#move-article-image-down').disabled=articleEditor.busy||articleEditor.selectedImage>=articleEditor.images.length-1;
 $('#remove-article-image').disabled=articleEditor.busy||count===0;
 $('#article-image-limit').textContent=`${count} / 5 pictures · JPEG, PNG or WebP · up to 5 MB each`;
}
function renderEditorPhotos(){
 $('#article-image-list').innerHTML=articleEditor.images.map((photo,index)=>`<button type="button" class="editor-photo-choice" data-editor-photo="${index}" aria-label="Edit picture ${index+1}${index===0?', cover':''}" aria-current="${index===articleEditor.selectedImage}"><img translate="no" src="${escapeHTML(photo.image)}" alt="${escapeHTML(photo.imageAlt)}"><span>${index===0?'1 · Cover':index+1}</span></button>`).join('');
 const photo=articleEditor.images[articleEditor.selectedImage];for(const [key,suffix]of Object.entries(photoFields))$(`#article-${suffix}`).value=photo?.[key]||'';
 $('#article-image-selected').textContent=photo?`Editing picture ${articleEditor.selectedImage+1} of ${articleEditor.images.length}`:'No pictures';
 updatePhotoButtons();
}
function renderEditorVideo(){
 const videoMode=$('#article-media-type').value==='video';
 const video=articleEditor.video;
 $('#article-pictures').hidden=videoMode;
 $('#article-video-fields').hidden=!videoMode;
 $('#article-video-file-label').textContent=video?'Replace video':'Upload a video';
 $('#article-video-thumbnail').hidden=!video;
 $('#remove-article-video').hidden=!video;
 $('#reset-video-thumbnail').hidden=!video?.thumbnail;
 const image=$('#article-video-thumbnail-image');
 if(video&&videoMode)image.src=video.thumbnail||video.poster;
 else image.removeAttribute('src');
}
function applyVideoSettings(settings){
 videoSettings=settings;
 $('#article-video-limit').textContent=`One MP4, MOV or WebM video · up to ${settings.limitMB} MB`;
 const input=$('#video-limit-mb');
 input.value=settings.limitMB;
 input.max=settings.maxLimitMB;
}
function editorMessage(message,error=false){const element=$('#editor-message');element.textContent=message;element.hidden=!message;element.classList.toggle('is-error',error);}
function articleCategoryLabels(article){
 return (article.categories??[article.category]).map(id=>id===BACKUP_CATEGORY?'Category backup':articleEditor.categories[id]||id).join(' · ');
}
const topTenFields={'travel-top10':'topTenRank','historical-figures':'historicalRank'};
const topTenDraftArticles=new Map();
const topTenMoves=[];

function draftRank(article,field){
 return (topTenDraftArticles.get(article.id)??article)[field];
}

function topTenOccupant(category,field,rank){
 const article=articleEditor.articles.find(article=>article.status==='published'&&draftRank(article,field)===rank&&(article.categories??[article.category]).includes(category));
 return article&&(topTenDraftArticles.get(article.id)??article);
}
function topTenPlaces(category,field,sourceId){
 return Array.from({length:10},(_,index)=>{
  const article=topTenOccupant(category,field,index+1);
  return article?.id===sourceId?undefined:article;
 });
}
const topTenBox=$('#article-top-ten');
let topTenMove;
let topTenDrag;
function renderTopTenChoices(){
 const selections=new Map([...topTenBox.querySelectorAll('input')].map(input=>[input.name,input.value]));
 topTenBox.innerHTML=Object.entries(topTenFields).filter(([category])=>articleEditor.selectedCategories.includes(category)).map(([category,field])=>{
  const selected=Number(selections.get(field)??(articleEditor.current&&draftRank(articleEditor.current,field))??0);
  const tiles=Array.from({length:10},(_,index)=>{
   const rank=index+1;
   const occupant=topTenOccupant(category,field,rank);
   const moving=topTenMove?.category===category&&topTenMove.from===rank;
   return `<div class="top-ten-tile" data-top-ten-place="${rank}" ${occupant?'draggable="true"':''}>
     <button type="button" class="top-ten-place" data-top-ten-select aria-pressed="${rank===selected}"><span class="top-ten-tile-header"><strong>#${rank}</strong>${occupant?'<span class="top-ten-grip" aria-hidden="true"></span>':''}</span><span class="top-ten-tile-title" ${occupant?'translate="no"':''}>${escapeHTML(occupant?.title||'Empty')}</span></button>
     ${occupant?`<button type="button" class="top-ten-move" data-top-ten-move aria-pressed="${moving}">${moving?'Cancel move':'Move'}</button>`:''}
    </div>`;
  }).join('');
  return `<fieldset class="top-ten-board" data-top-ten-category="${category}" aria-describedby="top-ten-instruction-${field}">
    <legend>${escapeHTML(articleEditor.categories[category])}</legend>
    <div class="top-ten-instruction">
      <strong id="top-ten-instruction-${field}">Select a tile to rank this article.</strong>
      <span class="top-ten-required">Required</span>
   <p>Drag an entry or use Move to reorder the list. Changes take effect when you save the article.</p>
    </div>
    <p class="top-ten-selection-error" role="alert" hidden>Choose a Top 10 tile before submitting.</p>
    <input type="hidden" id="article-${field}" name="${field}" value="${selected||''}">
    <div class="top-ten-tiles">${tiles}</div>
   </fieldset>`;
 }).join('');
 topTenBox.hidden=!topTenBox.hasChildNodes();
}
function chooseTopTenPlacement(category,rank,sourceId){
 const field=topTenFields[category];
 const places=topTenPlaces(category,field,sourceId);
 const occupant=places[rank-1];
 if(!occupant)return Promise.resolve({strategy:'replace',expected:[]});
 const dialog=$('#top-ten-placement');
 $('#top-ten-placement-rank').textContent=`${articleEditor.categories[category]} · #${rank}`;
 $('#top-ten-placement-occupant').textContent=occupant.title;
 const options=[
  ['down','Shift down','Move entries toward #10 until the first empty place or the end of the ranking.'],
  ['up','Shift up','Move entries toward #1 until the first empty place or the end of the ranking.'],
  ['replace','Replace','Remove the current occupant from this ranking.']
 ].map(([strategy,label,description])=>{
  const changes=window.topTenModel.placementChanges(places,rank,strategy);
  return {strategy,label,description,expected:window.topTenModel.revisions(changes),removed:changes.find(change=>change.rank===null)?.article};
 });
 $('#top-ten-placement-actions').innerHTML=options.map(({strategy,label,description,removed})=>`
  <section class="top-ten-placement-option">
   <button class="button button-outline" value="${strategy}">${label}</button>
   <p>${description}</p>
   ${removed?`<p class="top-ten-placement-warning"><strong>Leaves the Top 10:</strong> #${removed[field]} · <span translate="no">${escapeHTML(removed.title)}</span></p>`:''}
  </section>`).join('');
 dialog.returnValue='cancel';
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{
   const option=options.find(({strategy})=>strategy===dialog.returnValue);
   resolve(option?{strategy:option.strategy,expected:option.expected}:null);
  },{once:true});
  dialog.showModal();
 });
}
function topTenTile(target){
 const tile=target.closest('[data-top-ten-place]');
 if(!tile)return null;
 return {category:tile.closest('[data-top-ten-category]').dataset.topTenCategory,rank:Number(tile.dataset.topTenPlace),tile};
}
function topTenSource({category,rank}){
 const source=topTenOccupant(category,topTenFields[category],rank);
 return source&&{category,from:rank,articleId:source.id,updatedAt:source.updatedAt};
}
function setTopTenMove(move){
 topTenMove=move;
 for(const button of topTenBox.querySelectorAll('[data-top-ten-move]')){
  const {category,rank}=topTenTile(button);
  const active=move?.category===category&&move.from===rank;
  button.textContent=active?'Cancel move':'Move';
  button.setAttribute('aria-pressed',String(active));
 }
}
async function moveTopTenEntry(source,destination){
 if(articleEditor.busy||source.category!==destination.category||source.from===destination.rank)return;
 const {category}=source;
 const field=topTenFields[category];
 const placement=await chooseTopTenPlacement(category,destination.rank,source.articleId);
 if(!placement)return;
 setTopTenMove(null);
 const entry=topTenOccupant(category,field,source.from);
 const places=topTenPlaces(category,field,source.articleId);
 const changes=window.topTenModel.placementChanges(places,destination.rank,placement.strategy);
 for(const {article,rank} of [{article:entry,rank:destination.rank},...changes]){
  const rankInput=$(`#article-${field}`);
  if(articleEditor.current?.id===article.id&&Number(rankInput.value||0)===(article[field]??0))rankInput.value=rank??'';
  topTenDraftArticles.set(article.id,window.topTenModel.withRank(article,field,rank));
 }
 topTenMoves.push({...source,to:destination.rank,placement});
 articleEditor.dirty=true;
 editorMessage('Top 10 changes are ready to save.');
 renderTopTenChoices();
 topTenBox.querySelector(`[data-top-ten-category="${category}"] [data-top-ten-place="${destination.rank}"] [data-top-ten-select]`)?.focus();
}

topTenBox.addEventListener('click',event=>{
 if(articleEditor.busy)return;
 const button=event.target.closest('button');
 const board=button?.closest('[data-top-ten-category]');
 if(!board)return;
 const {topTenCategory:category}=board.dataset;
 const place=topTenTile(button);
 if(button.hasAttribute('data-top-ten-move')){
  const source=topTenSource(place);
  const cancel=topTenMove?.category===category&&topTenMove.from===place.rank;
  setTopTenMove(cancel?null:source);
  if(!cancel)editorMessage('Choose a destination tile.');
  else editorMessage('');
  return;
 }
 if(topTenMove?.category===category&&place){
  moveTopTenEntry(topTenMove,place);
  return;
 }
 setTopTenMove(null);
 const input=board.querySelector('input');
 if(input.value!==String(place.rank))articleEditor.dirty=true;
 input.value=place.rank;
 board.querySelector('.top-ten-selection-error').hidden=true;
 for(const choice of board.querySelectorAll('[data-top-ten-select]'))choice.setAttribute('aria-pressed',String(choice===button));
});
topTenBox.addEventListener('dragstart',event=>{
 const place=topTenTile(event.target);
 topTenDrag=place&&!articleEditor.busy?topTenSource(place):null;
 if(!topTenDrag){event.preventDefault();return;}
 event.dataTransfer.effectAllowed='move';
 event.dataTransfer.setData('text/plain',topTenDrag.articleId);
});
topTenBox.addEventListener('dragover',event=>{
 const place=topTenTile(event.target);
 if(!topTenDrag||place?.category!==topTenDrag.category||place.rank===topTenDrag.from)return;
 event.preventDefault();
 event.dataTransfer.dropEffect='move';
 place.tile.classList.add('top-ten-drop');
});
topTenBox.addEventListener('dragleave',event=>{
 const place=topTenTile(event.target);
 if(place&&!place.tile.contains(event.relatedTarget))place.tile.classList.remove('top-ten-drop');
});
topTenBox.addEventListener('drop',event=>{
 const destination=topTenTile(event.target);
 if(!topTenDrag||destination?.category!==topTenDrag.category)return;
 event.preventDefault();
 destination.tile.classList.remove('top-ten-drop');
 moveTopTenEntry(topTenDrag,destination);
 topTenDrag=null;
});
topTenBox.addEventListener('dragend',()=>{
 topTenDrag=null;
 for(const tile of topTenBox.querySelectorAll('.top-ten-drop'))tile.classList.remove('top-ten-drop');
});
topTenBox.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&topTenMove){setTopTenMove(null);editorMessage('');}
});
function showPrimaryArticleCategory(){
 const label=articleEditor.categories[articleEditor.selectedCategories[0]];
 $('#article-category-primary').textContent=label?`Primary category · ${label}`:articleEditor.current?'With no category, this article goes to the private category backup.':'Select at least one category.';
}
function renderArticleCategoryChoices(selected){
 articleEditor.selectedCategories=selected.filter(id=>Object.hasOwn(articleEditor.categories,id));
 const rows=articleEditor.taxonomy?.categories;
 const ordered=rows?orderedCategoryRows(rows,articleEditor.taxonomy.sectionOrder):Object.keys(articleEditor.categories).map(id=>({id}));
 $('#article-category-options').innerHTML=ordered.map(({id,parent})=>{
  const label=articleEditor.categories[id];
  const parentLabel=parent?articleEditor.categories[parent]:'';
  const accessibleName=parentLabel?`${parentLabel} / ${label}`:label;
  return `<label${parent?' class="article-subcategory"':''}><input type="checkbox" value="${escapeHTML(id)}" ${articleEditor.selectedCategories.includes(id)?'checked':''} aria-label="${escapeHTML(accessibleName)}"> <span>${escapeHTML(accessibleName)}</span></label>`;
 }).join('');
 showPrimaryArticleCategory();
 renderTopTenChoices();
}
function renderArticleLibrary(){
 const query=$('#article-search').value.trim().toLowerCase();const status=$('#article-status-filter').value;
 const articles=articleEditor.articles.filter(article=>(status==='all'||(status==='backup'?article.category===BACKUP_CATEGORY:article.status===status&&article.category!==BACKUP_CATEGORY))&&article.title.toLowerCase().includes(query));
 $('#article-list-count').textContent=`${articles.length} articles`;
 $('#article-library-details').hidden=true;
 $('#article-list').innerHTML=articles.length?articles.map(article=>`<div class="library-article-row" data-library-article="${escapeHTML(article.id)}"><button type="button" data-edit-article="${escapeHTML(article.id)}" class="library-article ${articleEditor.current?.id===article.id?'selected':''}" aria-current="${articleEditor.current?.id===article.id}"><strong${article.title?' translate="no"':''}>${escapeHTML(article.title||'Untitled draft')}</strong><span>${escapeHTML(articleCategoryLabels(article))} · <b>${article.category===BACKUP_CATEGORY?'Category backup':article.status==='published'?'Published':'Draft'}</b> · ${article.video?'Video':window.articleGallery.photos(article).length?'Pictures':'Text only'}</span></button><button class="library-details-button" type="button" aria-controls="article-library-details" aria-expanded="false" aria-label="Details for ${escapeHTML(article.title||'untitled draft')}">Details</button></div>`).join(''):'<p class="editor-help">No matching articles.</p>';
}
function showLibraryDetails(row){
 const article=articleEditor.articles.find(item=>item.id===row.dataset.libraryArticle);
 if(!article)return;
 const panel=$('#article-library-details');
 if(!panel.hidden&&panel.dataset.articleId===article.id)return;
 const photos=window.articleGallery.photos(article);
 const fields=[
  ['Status',article.category===BACKUP_CATEGORY?'Category backup':article.status==='published'?'Published':'Draft'],
  ['Categories',articleCategoryLabels(article)],
  ['Author',article.author],['Article date',article.date],
  ['Published',article.status==='published'?(article.publishedTimestamp||article.publishedAt):''],
  ['Last updated',article.updatedAt],['Created by',article.createdByAdmin?.name],['Edited by',article.updatedByAdmin?.name],
  ['Calendar',article.showInCalendar?[article.eventStart,article.eventEnd===article.eventStart?'':article.eventEnd,article.venue].filter(Boolean).join(' · ')||'Enabled':'Hidden'],
  ['Media',article.video?`Video · ${article.video.width} × ${article.video.height} · ${article.video.thumbnail?'Custom thumbnail':'Generated thumbnail'}`:photos.length?`${photos.length} picture(s)`:'Text only']
 ];
 panel.innerHTML=`<h3${article.title?' translate="no"':''}>${escapeHTML(article.title||'Untitled draft')}</h3><dl>${fields.filter(([,value])=>value).map(([label,value])=>`<dt>${label}</dt><dd>${escapeHTML(value)}</dd>`).join('')}</dl>
  ${article.image?`<img src="${escapeHTML(article.image)}" alt="${escapeHTML(article.imageAlt||'Article cover')}">`:''}
  ${photos.map(photo=>`<p translate="no">${escapeHTML([photo.imageAlt,photo.imageCaption].filter(Boolean).join(' · '))}</p>`).join('')}
  ${article.description?`<p><strong>Summary</strong> <span translate="no">${escapeHTML(article.description)}</span></p>`:''}
  ${(article.body||[]).map(paragraph=>`<p translate="no">${escapeHTML(paragraph)}</p>`).join('')}
  ${(article.sources||[]).map(source=>`<p><strong translate="no">${escapeHTML(source.publisher)}</strong> ${escapeHTML(source.url)}</p>`).join('')}`;
 panel.dataset.articleId=article.id;
 panel.hidden=false;
 panel.scrollTop=0;
 document.querySelectorAll('.library-details-button[aria-expanded="true"]').forEach(button=>button.setAttribute('aria-expanded','false'));
 row.querySelector('.library-details-button').setAttribute('aria-expanded','true');
}
for(const eventName of ['pointerover','focusin']){
 $('#article-list').addEventListener(eventName,event=>{
  if(event.pointerType==='touch'||event.target.closest('.library-details-button')&&eventName==='focusin')return;
  const row=event.target.closest('[data-library-article]');
  if(row)showLibraryDetails(row);
 });
}

function canLeaveEditor(){return !articleEditor.dirty||adminConfirm('Discard your unsaved changes?');}
function openArticleEditor(article=null){
 articleEditor.current=article;articleEditor.images=window.articleGallery.photos(article||{});articleEditor.selectedImage=0;$('#article-form').reset();topTenMove=null;topTenBox.replaceChildren();
 topTenDrag=null;topTenDraftArticles.clear();topTenMoves.length=0;
 articleEditor.video=article?.video?{...article.video}:null;
 $('#article-media-type').value=articleEditor.video?'video':'pictures';
 const today=new Date().toLocaleDateString('en-CA');
 const defaults={date:today,author:'Life in Russia',imageFit:'cover'};
 for(const [key,suffix] of Object.entries(editorFields))$(`#article-${suffix}`).value=article?.[key]??defaults[key]??'';
 const defaultCategory=Object.hasOwn(articleEditor.categories,'news')?'news':articleEditor.taxonomy?.categories.find(row=>!row.parent)?.id;
 const primary=article?.category??defaultCategory;
 renderArticleCategoryChoices([...new Set([primary,...(article?.categories??[])])]);
 $('#article-content').value=article?.body.join('\n\n')||'';
 $('#article-source-name').value=article?.sources?.[0]?.publisher||'';$('#article-source-url').value=article?.sources?.[0]?.url||'';
 renderEditorPhotos();
 renderEditorVideo();
 $('#editor-title').textContent=article?'Edit article':'New article';$('#editor-badge').textContent=article?.category===BACKUP_CATEGORY?'Category backup':article?.status==='published'?'Published':'Draft';
 const draftButton=$('#save-draft'),publishButton=$('#publish-article');
 draftButton.textContent=article?.status==='published'?'Save as draft':article?'Save changes':'Save draft';
 publishButton.textContent=article?.status==='published'?'Save changes':'Save and publish ↗';
 if(article?.status==='published')draftButton.before(publishButton);
 else publishButton.before(draftButton);
 const attribution=$('#article-attribution');
 attribution.hidden=!article;
 attribution.textContent=article?`Written by ${article.createdByAdmin?.name||'an unrecorded administrator'}${article.updatedByAdmin?` · Last edited by ${article.updatedByAdmin.name}`:''}`:'';
 $('#delete-article').hidden=!article;$('#view-published-article').hidden=article?.status!=='published'||article.category===BACKUP_CATEGORY;if(article)$('#view-published-article').href=`/#article/${article.id}`;
 $('#article-show-in-calendar').checked=article?.showInCalendar===true;
 updateArticleCalendarFields();
 const preview=$('#article-editor-preview');
 window.articleGallery.stopVideos(preview);preview.hidden=true;preview.replaceChildren();
 articleEditor.dirty=false;editorMessage('');renderArticleLibrary();
}
async function loadArticleManager(){
 try{const preserve=articleEditor.loaded&&articleEditor.dirty;const data=await api('/api/admin/articles');articleEditor.articles=data.articles;articleEditor.taxonomy=data.taxonomy;updateArticleCategoryLabels(data.categories);setCategoryBackupCount(data.backupCount);articleEditor.loaded=true;applyVideoSettings(data.videoSettings);if(preserve){renderArticleCategoryChoices(articleEditor.selectedCategories);renderArticleLibrary();}else openArticleEditor();}
 catch(error){if(error.status===401){showLogin('Please sign in again.');return;}editorMessage(error.message,true);}
}
const categoryEditor={working:null,savedSubcategories:[],protectedIds:new Set(),originalIds:new Set(),dirty:false,busy:false};
const homepageSectionLabels=new Map([['headlines','Headlines'],['calendar','Calendar']]);
let categoryStatusStream;
let categoryStatusRequest=0;

function orderedCategoryRows(rows,sectionOrder,includeHomepageSections=false){
 const roots=new Map(rows.filter(row=>!row.parent).map(row=>[row.id,row]));
 return [...(sectionOrder??roots.keys())].flatMap(id=>{
  if(roots.has(id))return [roots.get(id),...rows.filter(child=>child.parent===id)];
  return includeHomepageSections&&homepageSectionLabels.has(id)?[{id,sectionLabel:homepageSectionLabels.get(id)}]:[];
 });
}

function updateArticleCategoryLabels(fallback=articleEditor.categories){
 const rows=articleEditor.taxonomy?.categories;
 articleEditor.categories=rows?Object.fromEntries(rows.map(({id,label,english})=>[id,adminLanguage==='en'?(english||adminEnglishLabels({[id]:label})[id]):label])):adminEnglishLabels(fallback);
}

function setCategoryBackupCount(count){
 if(!Number.isInteger(count))return;
 $('#category-backup-warning').hidden=count===0;
 $('#category-backup-count').textContent=String(count);
}

async function refreshCategoryStatus(){
 if($('#dashboard').hidden)return;
 const request=++categoryStatusRequest;
 try{
  const result=await api('/api/admin/categories');
  if(request===categoryStatusRequest)setCategoryBackupCount(result.backupCount);
 }catch(error){if(error.status===401&&request===categoryStatusRequest)showLogin('Please sign in again.');}
}

function startCategoryStatus(){
 stopCategoryStatus();
 if('EventSource'in window){
  categoryStatusStream=new EventSource('/api/articles/stream');
  categoryStatusStream.addEventListener('articles-changed',refreshCategoryStatus);
  categoryStatusStream.addEventListener('open',refreshCategoryStatus);
 }
 refreshCategoryStatus();
}

function stopCategoryStatus(){
 categoryStatusStream?.close();
 categoryStatusStream=null;
 categoryStatusRequest++;
 setCategoryBackupCount(0);
}

function categoryMessage(message,error=false){
 const note=$('#category-manager-message');
 note.textContent=message;
 note.classList.toggle('error',error);
 note.hidden=!message;
}

function categoryParentOptions(rows,selected,excluded){
 return '<option value="">Main category</option>'+rows.filter(row=>!row.parent&&row.id!==excluded).map(row=>
  `<option value="${row.id}" ${row.id===selected?'selected':''} translate="no">${escapeHTML(row.label)}</option>`).join('');
}

function updateCategoryCreateButton(){
 $('#add-category').textContent=$('#new-category-parent').value?'Add subcategory':'Add category';
}

function markCategoryChanges(){
 if(!categoryEditor.dirty||$('#category-manager-message').classList.contains('error'))categoryMessage('Unsaved category changes.');
 categoryEditor.dirty=true;
 $('#save-categories').disabled=false;
}

function renderCategoryManager(focus){
 const {categories:rows,sectionOrder}=categoryEditor.working;
 const parent=$('#new-category-parent');
 const selected=parent.value;
 parent.innerHTML=categoryParentOptions(rows,selected);
 updateCategoryCreateButton();
 $('#category-manager-list').innerHTML=orderedCategoryRows(rows,sectionOrder,true).map(row=>{
  const siblings=row.parent?rows.filter(item=>item.parent===row.parent).map(item=>item.id):sectionOrder;
  const index=siblings.indexOf(row.id);
  const moveButtons=`<button class="button button-outline" type="button" data-category-action="up" aria-label="Move up" ${index<=0?'disabled':''}>↑</button>
      <button class="button button-outline" type="button" data-category-action="down" aria-label="Move down" ${index===siblings.length-1?'disabled':''}>↓</button>`;
  if(row.sectionLabel)return `<div class="category-manager-row category-manager-protected category-system-section" data-category-row="${row.id}">
    <h3>${row.sectionLabel}</h3>
    <span class="protected-category">Permanently locked section</span>
    <div class="category-row-actions">${moveButtons}</div>
   </div>`;
  const protectedRoot=categoryEditor.protectedIds.has(row.id);
  const originalRoot=categoryEditor.originalIds.has(row.id);
  return `<div class="category-manager-row${row.parent?' category-manager-child':''}${protectedRoot?' category-manager-protected':''}" data-category-row="${row.id}">
    <label><span>Category name in Russian</span><input data-category-field="label" maxlength="80" required value="${escapeHTML(row.label)}"></label>
    <label><span>English name (optional)</span><input data-category-field="english" maxlength="80" value="${escapeHTML(row.english||'')}"></label>
    ${originalRoot?`<span class="${protectedRoot?'protected-category':'original-category'}">${protectedRoot?'Protected main category':'Original main category'}</span>`:`<label><span>Parent category</span><select data-category-field="parent">${categoryParentOptions(rows,row.parent,row.id)}</select></label>`}
    <div class="category-row-actions">
      ${moveButtons}
      ${row.parent?'':'<button class="button button-outline" type="button" data-category-action="add-child">Add subcategory</button>'}
      ${protectedRoot?'<button class="button category-unprotect-button" type="button" data-category-action="unprotect">Unprotect category</button>':`<button class="button button-outline" type="button" data-category-action="delete">${row.parent?'Delete subcategory':'Delete category'}</button>`}
    </div>
   </div>`;
 }).join('');
 const panel=$('#categories-view');
 panel.querySelector('#category-create').inert=categoryEditor.busy;
 panel.querySelector('#category-manager-list').inert=categoryEditor.busy;
 $('#save-categories').disabled=categoryEditor.busy||!categoryEditor.dirty;
 $('#reload-categories').disabled=categoryEditor.busy;
 if(focus){
  const row=panel.querySelector(`[data-category-row="${focus.id}"]`);
  (row?.querySelector(`[data-category-action="${focus.action}"]:not(:disabled)`)||row?.querySelector('input, button:not(:disabled)'))?.focus();
 }
}

async function loadCategories(){
 categoryMessage('');
 try{
  const data=await api('/api/admin/categories');
  setSavedCategoryTaxonomy(data.taxonomy);
  categoryEditor.protectedIds=new Set(data.protectedCategories);
  categoryEditor.originalIds=new Set(data.originalCategories);
  categoryEditor.dirty=false;
  setCategoryBackupCount(data.backupCount);
  renderCategoryManager();
 }catch(error){if(error.status===401)showLogin('Please sign in again.');else categoryMessage(error.message,true);}
}

function setSavedCategoryTaxonomy(taxonomy){
 categoryEditor.working=taxonomy;
 categoryEditor.savedSubcategories=taxonomy.categories.filter(row=>row.parent).map(row=>({...row}));
}

$('#new-category-parent').addEventListener('change',updateCategoryCreateButton);
$('#category-create').addEventListener('submit',event=>{
 event.preventDefault();
 if(!categoryEditor.working||categoryEditor.busy)return;
 const label=$('#new-category-label').value.trim();
 if(!label)return;
 const english=$('#new-category-english').value.trim();
 const parent=$('#new-category-parent').value||null;
 const slug=(english||label).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);
 const suffix=Array.from(crypto.getRandomValues(new Uint8Array(4)),byte=>byte.toString(16).padStart(2,'0')).join('');
 const id=`custom-${slug?slug+'-':''}${suffix}`;
 categoryEditor.working.categories.push({id,label,english,parent});
 if(!parent)categoryEditor.working.sectionOrder.push(id);
 markCategoryChanges();
 event.currentTarget.reset();
 renderCategoryManager({id});
});

$('#category-manager-list').addEventListener('input',event=>{
 const field=event.target.dataset.categoryField;
 if(!field||field==='parent')return;
 const id=event.target.closest('[data-category-row]').dataset.categoryRow;
 categoryEditor.working.categories.find(row=>row.id===id)[field]=event.target.value;
 markCategoryChanges();
});

$('#category-manager-list').addEventListener('change',event=>{
 const field=event.target.dataset.categoryField;
 if(!field)return;
 const id=event.target.closest('[data-category-row]').dataset.categoryRow;
 const rows=categoryEditor.working.categories;
 if(field==='parent'){
  const row=rows.find(item=>item.id===id);
  if(event.target.value&&rows.some(item=>item.parent===id)){
   event.target.value=row.parent||'';
   categoryMessage('Move or delete this category’s subcategories before changing its parent.',true);
   return;
  }
  const parent=event.target.value||null;
  const order=categoryEditor.working.sectionOrder;
  if(!parent&&row.parent)order.push(id);
  if(parent&&!row.parent)order.splice(order.indexOf(id),1);
  row.parent=parent;
  markCategoryChanges();
  renderCategoryManager({id});
 }else if(field==='label'){
  // Keep the other parent selectors current without taking focus from the label.
  for(const select of $('#category-manager-list').querySelectorAll('select')){
   const option=[...select.options].find(item=>item.value===id);
   if(option)option.textContent=event.target.value;
  }
  const option=[...$('#new-category-parent').options].find(item=>item.value===id);
  if(option)option.textContent=event.target.value;
 }
});

$('#category-manager-list').addEventListener('click',event=>{
 const button=event.target.closest('[data-category-action]');
 if(!button||categoryEditor.busy)return;
 const {categoryRow:id}=button.closest('[data-category-row]').dataset;
 const {categories:rows,sectionOrder}=categoryEditor.working;
 const index=rows.findIndex(row=>row.id===id);
 const row=rows[index];
 const action=button.dataset.categoryAction;
 if(action==='add-child'){
  if(!row||row.parent)return;
  $('#new-category-parent').value=id;
  updateCategoryCreateButton();
  $('#new-category-label').focus();
  return;
 }
 if(action==='unprotect'){if(row&&categoryEditor.protectedIds.has(id))openCategoryProtection(row);return;}
 let focusId=id;
 if(action==='delete'){
  if(!row||categoryEditor.protectedIds.has(id))return;
  const siblings=row.parent?rows.filter(item=>item.parent===row.parent).map(item=>item.id):sectionOrder;
  const siblingIndex=siblings.indexOf(id);
  focusId=siblings[siblingIndex+1]||siblings[siblingIndex-1];
  if(!row.parent)sectionOrder.splice(siblingIndex,1);
  categoryEditor.working.categories=rows.filter(item=>item.id!==id&&item.parent!==id);
 }else{
  const step=action==='up'?-1:1;
  if(row?.parent){
   const siblings=rows.filter(item=>item.parent===row.parent);
   const to=rows.indexOf(siblings[siblings.indexOf(row)+step]);
   if(to<0)return;
   [rows[index],rows[to]]=[rows[to],rows[index]];
  }else{
   const from=sectionOrder.indexOf(id),to=from+step;
   if(from<0||to<0||to>=sectionOrder.length)return;
   [sectionOrder[from],sectionOrder[to]]=[sectionOrder[to],sectionOrder[from]];
  }
 }
 markCategoryChanges();
 renderCategoryManager(focusId?{id:focusId,action}:undefined);
 if(!focusId)$('#new-category-label').focus();
});

const subcategoryDeletionDialog=$('#delete-subcategories-dialog');
const subcategoryDeletionForm=$('#delete-subcategories-form');
const subcategoryDeletionPassword=$('#delete-subcategories-password');
const subcategoryDeletionError=$('#delete-subcategories-error');

$('#save-categories').addEventListener('click',()=>{
 if(categoryEditor.busy||!categoryEditor.dirty)return;
 if(categoryEditor.working.categories.some(row=>!row.label.trim())){
  categoryMessage('Enter a name for every category.',true);
  $('#category-manager-list').querySelector('input:invalid')?.focus();
  return;
 }
 const ids=new Set(categoryEditor.working.categories.map(row=>row.id));
 const deleted=categoryEditor.savedSubcategories.filter(row=>!ids.has(row.id));
 if(deleted.length){
  $('#delete-subcategories-list').innerHTML=deleted.map(row=>`<li>${escapeHTML(adminLanguage==='en'?(row.english||row.label):row.label)}</li>`).join('');
  subcategoryDeletionError.hidden=true;
  subcategoryDeletionDialog.showModal();
  return;
 }
 saveCategoryChanges();
});

$('#cancel-subcategory-deletion').addEventListener('click',()=>subcategoryDeletionDialog.close());
subcategoryDeletionDialog.addEventListener('cancel',event=>{
 if(categoryEditor.busy)event.preventDefault();
});
subcategoryDeletionDialog.addEventListener('close',()=>subcategoryDeletionForm.reset());

subcategoryDeletionForm.addEventListener('submit',async event=>{
 event.preventDefault();
 if(categoryEditor.busy||!subcategoryDeletionForm.reportValidity())return;
 const password=subcategoryDeletionPassword.value;
 subcategoryDeletionPassword.value='';
 subcategoryDeletionError.hidden=true;
 const controls=[...subcategoryDeletionForm.querySelectorAll('input,button')];
 controls.forEach(control=>control.disabled=true);
 try{await saveCategoryChanges(password);}
 finally{
  controls.forEach(control=>control.disabled=false);
  if(subcategoryDeletionDialog.open)subcategoryDeletionPassword.focus();
 }
});

async function saveCategoryChanges(password){
 categoryEditor.busy=true;
 renderCategoryManager();
 categoryMessage('Saving category changes…');
 try{
  const result=await api('/api/admin/categories',{method:'PUT',body:JSON.stringify({...categoryEditor.working,password})});
  setSavedCategoryTaxonomy(result.taxonomy);
  categoryEditor.protectedIds=new Set(result.protectedCategories);
  categoryEditor.dirty=false;
  setCategoryBackupCount(result.backupCount);
  if(subcategoryDeletionDialog.open)subcategoryDeletionDialog.close();
  await loadArticleManager();
  categoryMessage('Categories saved. The website has been updated.');
 }catch(error){
  if(error.status===401)showLogin('Please sign in again.');
  else if(subcategoryDeletionDialog.open){
   subcategoryDeletionError.textContent=error.message;
   subcategoryDeletionError.hidden=false;
   categoryMessage('Unsaved category changes.');
  }else categoryMessage(error.message,true);
 }
 finally{categoryEditor.busy=false;renderCategoryManager();}
}

const categoryProtectionDialog=$('#unprotect-category-dialog');
const categoryProtectionForm=$('#unprotect-category-form');
const categoryProtectionPassword=$('#unprotect-category-password');

function openCategoryProtection(row){
 categoryProtectionDialog.dataset.categoryId=row.id;
 $('#unprotect-category-name').textContent=adminLanguage==='en'?(row.english||row.label):row.label;
 $('#unprotect-category-error').hidden=true;
 categoryProtectionForm.reset();
 categoryProtectionDialog.showModal();
 categoryProtectionPassword.focus();
}

$('#cancel-category-unprotect').addEventListener('click',()=>categoryProtectionDialog.close());
categoryProtectionDialog.addEventListener('cancel',event=>{
 if(categoryEditor.busy)event.preventDefault();
});
categoryProtectionDialog.addEventListener('close',()=>categoryProtectionForm.reset());

categoryProtectionForm.addEventListener('submit',async event=>{
 event.preventDefault();
 if(categoryEditor.busy||!categoryProtectionForm.reportValidity())return;
 const id=categoryProtectionDialog.dataset.categoryId;
 const password=categoryProtectionPassword.value;
 const errorBox=$('#unprotect-category-error');
 categoryProtectionPassword.value='';
 errorBox.hidden=true;
 categoryEditor.busy=true;
 const controls=[...categoryProtectionForm.querySelectorAll('input,button')];
 controls.forEach(control=>control.disabled=true);
 try{
  const result=await api('/api/admin/categories/unprotect',{method:'POST',body:JSON.stringify({id,revision:categoryEditor.working.revision,password})});
  categoryEditor.working.revision=result.taxonomy.revision;
  categoryEditor.protectedIds=new Set(result.protectedCategories);
  categoryProtectionDialog.close();
  categoryMessage('Category unprotected. It can now be deleted.');
 }catch(error){
  if(error.status===401)showLogin('Please sign in again.');
  else{errorBox.textContent=error.message;errorBox.hidden=false;}
 }finally{
  controls.forEach(control=>control.disabled=false);
  categoryEditor.busy=false;
  if(categoryProtectionDialog.open)categoryProtectionPassword.focus();
  else if(!$('#dashboard').hidden)renderCategoryManager({id,action:'delete'});
 }
});

$('#reload-categories').addEventListener('click',()=>{
 if(categoryEditor.dirty&&!adminConfirm('Discard unsaved category changes?'))return;
 loadCategories();
});

$('#review-category-backup').addEventListener('click',async()=>{
 const tab=$('[data-admin-tab="articles"]');
 tab.click();
 if(tab.getAttribute('aria-pressed')!=='true')return;
 $('#article-search').value='';
 $('#article-status-filter').value='backup';
 renderArticleLibrary();
 await loadArticleManager();
 $('#article-status-filter').focus();
});

document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCategoryStatus();});
setInterval(refreshCategoryStatus,15000);

function articleFormData(status){
 saveSelectedPhoto();
 const videoMode=$('#article-media-type').value==='video';
 const data={status,images:videoMode?[]:structuredClone(articleEditor.images),video:videoMode?articleEditor.video:null,content:$('#article-content').value,sourcePublisher:$('#article-source-name').value.trim(),sourceUrl:$('#article-source-url').value.trim(),updatedAt:articleEditor.current?.updatedAt};
 for(const [key,suffix] of Object.entries(editorFields))data[key]=$(`#article-${suffix}`).value;
 data.categories=[...articleEditor.selectedCategories];
 data.category=data.categories[0];
 data.showInCalendar=$('#article-show-in-calendar').checked;
 return data;
}
function setEditorBusy(busy){articleEditor.busy=busy;$('#article-form').querySelectorAll('button,input,select,textarea').forEach(element=>element.disabled=busy);$('#new-article').disabled=busy;$('#article-list').inert=busy;updatePhotoButtons();}
document.querySelectorAll('[data-admin-tab]').forEach(button=>button.addEventListener('click',()=>{
 const selected=button.dataset.adminTab;
 const workspace=$('#article-workspace');
 const changingArticleTab=['articles','new-article'].includes(selected)&&workspace.parentElement.id!==`${selected}-view`;
 if(changingArticleTab&&(articleEditor.busy||!canLeaveEditor()))return;
 if(changingArticleTab){
  $(`#${selected}-view`).append(workspace);
  openArticleEditor();
  workspace.hidden=selected==='articles';
 }
 for(const section of ['articles','new-article','categories','carousels','statistics','accounts','storage','newsletter','website'])$(`#${section}-view`).hidden=section!==selected;
 document.querySelectorAll('[data-admin-tab]').forEach(tab=>{const active=tab===button;tab.classList.toggle('active',active);tab.setAttribute('aria-pressed',String(active));});
 if(selected==='new-article'&&changingArticleTab)$('#article-title').focus();
 if(selected==='statistics')loadStats();
 if(selected==='accounts')loadAdminAccounts();
 if(selected==='storage'){loadDiskUsage();loadVideoSettings();}
 if(selected!=='articles')$('#article-editor-preview video')?.pause();
 if(selected==='website'&&!$('#website-preview').hasAttribute('src'))reloadWebsitePreview();
 if(selected==='carousels'&&!carouselSettings.loaded)loadCarouselSettings();
 if(selected==='categories'&&!categoryEditor.dirty)loadCategories();
}));
$('#article-list').addEventListener('click',event=>{
 const row=event.target.closest('[data-library-article]');
 if(!row)return;
 if(event.target.closest('.library-details-button')){
  showLibraryDetails(row);
  $('#article-library-details').focus();
  return;
 }
 if(canLeaveEditor()){
  openArticleEditor(articleEditor.articles.find(article=>article.id===row.dataset.libraryArticle));
  $('#article-workspace').hidden=false;
  $('#article-title').focus();
 }
});
$('#article-search').addEventListener('input',renderArticleLibrary);$('#article-status-filter').addEventListener('change',renderArticleLibrary);
$('#article-form').addEventListener('input',event=>{if(event.target.type!=='file')articleEditor.dirty=true;});
$('#discard-article-changes').addEventListener('click',()=>{
 if(articleEditor.busy||!articleEditor.dirty||!canLeaveEditor())return;
 openArticleEditor(articleEditor.articles.find(article=>article.id===articleEditor.current?.id));
 editorMessage('Unsaved changes were thrown away.');
});
$('#article-media-type').addEventListener('change',renderEditorVideo);
$('#article-category-options').addEventListener('change',event=>{
 const {value,checked}=event.target;
 articleEditor.selectedCategories=articleEditor.selectedCategories.filter(id=>id!==value);
 if(checked)articleEditor.selectedCategories.push(value);
 showPrimaryArticleCategory();
 renderTopTenChoices();
});
function updateArticleCalendarFields(){
 $('#article-event-fields').hidden=!$('#article-show-in-calendar').checked;
}
$('#article-show-in-calendar').addEventListener('change',updateArticleCalendarFields);
$('#article-form').addEventListener('submit',async event=>{
 event.preventDefault();if(articleEditor.busy)return;
 if(!articleEditor.selectedCategories.length&&!articleEditor.current){editorMessage('Select at least one category.',true);$('#article-category-options input')?.focus();return;}
 const status=event.submitter?.value||'draft';const data=articleFormData(status);
 const rankBoards=[...topTenBox.querySelectorAll('.top-ten-board')];
 for(const board of rankBoards){
  const rankInput=board.querySelector('input');
  if(!rankInput.value){
   const current=articleEditor.current;
   if(current&&(current.categories??[current.category]).includes(board.dataset.topTenCategory)&&draftRank(current,rankInput.name)==null){
    data[rankInput.name]=null;
    continue;
   }
   board.querySelector('.top-ten-selection-error').hidden=false;
   board.querySelector('[data-top-ten-select]').focus();
   return;
  }
  data[rankInput.name]=Number(rankInput.value);
 }
 if(topTenMoves.length)data.topTenMoves=topTenMoves;
 if(status==='published'&&$('#article-media-type').value==='video'&&!data.video){editorMessage('Upload a video before publishing.',true);$('#article-video-file').focus();return;}
 if(status==='published'){
  for(const board of rankBoards){
   const {topTenCategory:category}=board.dataset;
   const field=topTenFields[category];
   if(data[field]==null)continue;
   const placement=await chooseTopTenPlacement(category,data[field],articleEditor.current?.id);
   if(!placement)return;
   (data.topTenPlacements??={})[field]=placement;
  }
 }
 setEditorBusy(true);editorMessage('Saving…');
 try{
  const current=articleEditor.current;const response=await api(`/api/admin/articles${current?`/${current.id}`:''}`,{method:current?'PUT':'POST',body:JSON.stringify(data)});
  for(const replaced of response.replaced??[]){
   const index=articleEditor.articles.findIndex(article=>article.id===replaced.id);
   if(index>=0)articleEditor.articles[index]=replaced;
  }
  const index=articleEditor.articles.findIndex(article=>article.id===response.article.id);if(index<0)articleEditor.articles.unshift(response.article);else articleEditor.articles[index]=response.article;
  if($('#article-workspace').parentElement.id==='new-article-view'){
   articleEditor.dirty=false;
   setEditorBusy(false);
   $('[data-admin-tab="articles"]').click();
   $('#article-workspace').hidden=false;
  }
  openArticleEditor(response.article);refreshCategoryStatus();editorMessage(response.article.category===BACKUP_CATEGORY?'Moved to the private category backup.':status==='published'?'Published. Your article is now on the website.':'Draft saved. It is visible only in the administrator section.');
 }catch(error){if(error.status===401)showLogin('Your session expired. Sign in again; your unsaved text is still in the editor.');else{
  if(error.status===409&&error.message.startsWith('This Top 10 place')){
   try{
    articleEditor.articles=(await api('/api/admin/articles')).articles;
    renderTopTenChoices();renderArticleLibrary();
   }catch{}
  }
  editorMessage(error.message,true);
 }}finally{setEditorBusy(false);}
});
$('#article-image-file').addEventListener('change',async event=>{
 const files=[...event.target.files];if(!files.length)return;
 const remaining=5-articleEditor.images.length;
 if(files.length>remaining){editorMessage(`You can add ${remaining} more picture${remaining===1?'':'s'} (5 maximum).`,true);event.target.value='';return;}
 if(files.some(file=>file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))){editorMessage('Choose JPEG, PNG or WebP pictures smaller than 5 MB each.',true);event.target.value='';return;}
 saveSelectedPhoto();setEditorBusy(true);const uploaded=[];let failure;
 try{for(const [index,file]of files.entries()){editorMessage(`Uploading picture ${index+1} of ${files.length}…`);const result=await api('/api/admin/uploads',{method:'POST',headers:{'Content-Type':file.type},body:file});uploaded.push({image:result.image,imageAlt:'',imageCaption:'',imageFit:'cover'});}}
 catch(error){failure=error;}
 finally{
  if(uploaded.length){articleEditor.selectedImage=articleEditor.images.length;articleEditor.images.push(...uploaded);articleEditor.dirty=true;renderEditorPhotos();}
  event.target.value='';setEditorBusy(false);editorMessage(failure?`${uploaded.length?`${uploaded.length} picture(s) uploaded. `:''}${failure.message}`:'Pictures uploaded. Save or publish the article to use them.',Boolean(failure));
 }
});
$('#article-image-list').addEventListener('click',event=>{const button=event.target.closest('[data-editor-photo]');if(!button||articleEditor.busy)return;saveSelectedPhoto();articleEditor.selectedImage=Number(button.dataset.editorPhoto);renderEditorPhotos();});
for(const suffix of Object.values(photoFields))$(`#article-${suffix}`).addEventListener('input',saveSelectedPhoto);
function moveEditorPhoto(direction){saveSelectedPhoto();const from=articleEditor.selectedImage,to=from+direction;if(to<0||to>=articleEditor.images.length)return;[articleEditor.images[from],articleEditor.images[to]]=[articleEditor.images[to],articleEditor.images[from]];articleEditor.selectedImage=to;articleEditor.dirty=true;renderEditorPhotos();}
$('#move-article-image-up').addEventListener('click',()=>moveEditorPhoto(-1));
$('#move-article-image-down').addEventListener('click',()=>moveEditorPhoto(1));
$('#remove-article-image').addEventListener('click',()=>{saveSelectedPhoto();articleEditor.images.splice(articleEditor.selectedImage,1);articleEditor.selectedImage=Math.max(0,Math.min(articleEditor.selectedImage,articleEditor.images.length-1));$('#article-image-file').value='';articleEditor.dirty=true;renderEditorPhotos();});
function uploadArticleVideo(file){
 return new Promise((resolve,reject)=>{
  const request=new XMLHttpRequest();
  videoUpload=request;
  request.open('POST','/api/admin/videos');
  request.responseType='json';
  request.setRequestHeader('Content-Type',file.type||'application/octet-stream');
  request.upload.onprogress=event=>{if(event.lengthComputable)editorMessage(`Uploading video… ${Math.floor(event.loaded/event.total*100)}%`);};
  request.upload.onload=()=>editorMessage('Upload received. Preparing the video and thumbnail…');
  request.onload=()=>{
   if(request.status===201&&request.response?.video)return resolve(request.response.video);
   reject(Object.assign(new Error(request.response?.error||'The video upload failed. Try again.'),{status:request.status}));
  };
  request.onerror=()=>reject(new Error('The upload connection was interrupted. Try again.'));
  request.onabort=()=>reject(new Error('Video upload canceled.'));
  request.send(file);
 });
}
$('#article-video-file').addEventListener('change',async event=>{
 const file=event.target.files[0];if(!file)return;
 if(file.size>videoSettings.limitMB*1024**2){editorMessage(`Choose a video no larger than ${videoSettings.limitMB} MB.`,true);event.target.value='';return;}
 setEditorBusy(true);
 const cancel=$('#cancel-video-upload');cancel.hidden=false;cancel.disabled=false;
 editorMessage('Uploading video…');
 try{
  articleEditor.video=await uploadArticleVideo(file);
  articleEditor.dirty=true;renderEditorVideo();
  editorMessage('Video ready. Save or publish the article to use it.');
 }catch(error){adminRequestError(error,message=>editorMessage(message,true));}
 finally{videoUpload=null;cancel.hidden=true;event.target.value='';setEditorBusy(false);}
});
$('#cancel-video-upload').addEventListener('click',()=>videoUpload?.abort());
$('#remove-article-video').addEventListener('click',()=>{
 articleEditor.video=null;articleEditor.dirty=true;renderEditorVideo();
});
$('#article-video-thumbnail-file').addEventListener('change',async event=>{
 const file=event.target.files[0];if(!file)return;
 if(file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)){
  editorMessage('Choose a JPEG, PNG or WebP thumbnail up to 5 MB.',true);event.target.value='';return;
 }
 setEditorBusy(true);editorMessage('Uploading thumbnail…');
 try{
  const {image}=await api('/api/admin/uploads?purpose=video-thumbnail',{method:'POST',headers:{'Content-Type':file.type},body:file});
  articleEditor.video.thumbnail=image;articleEditor.dirty=true;renderEditorVideo();
  editorMessage('Thumbnail ready. Save or publish the article to use it.');
 }catch(error){adminRequestError(error,message=>editorMessage(message,true));}
 finally{event.target.value='';setEditorBusy(false);}
});
$('#reset-video-thumbnail').addEventListener('click',()=>{
 articleEditor.video.thumbnail='';articleEditor.dirty=true;renderEditorVideo();
});
function renderArticlePreview(){
 const data=articleFormData('draft');const preview=$('#article-editor-preview');
 if(data.video)data.image=data.video.thumbnail||data.video.poster;
 window.articleGallery.stopVideos(preview);
 preview.innerHTML=`<span class="eyebrow">PREVIEW · ${escapeHTML(articleCategoryLabels(data))}</span>${window.articleGallery.render(data,{language:adminLanguage})}<h2${data.title?' translate="no"':''}>${escapeHTML(data.title||'Untitled article')}</h2><p class="editor-preview-summary" translate="no">${escapeHTML(data.description)}</p><p class="editor-help" translate="no">${escapeHTML(data.author)} · ${escapeHTML(data.date)}</p>${data.content.split(/\n\s*\n/).filter(Boolean).map(p=>`<p translate="no">${escapeHTML(p)}</p>`).join('')}`;
 preview.hidden=false;window.articleGallery.initialize(preview);
}
$('#preview-article').addEventListener('click',()=>{
 renderArticlePreview();$('#article-editor-preview').scrollIntoView({behavior:'smooth',block:'start'});
});
$('#delete-article').addEventListener('click',async()=>{
 const article=articleEditor.current;if(!article||!adminConfirm(`Delete “${article.title}”? This removes it from the website.`))return;
 setEditorBusy(true);try{await api(`/api/admin/articles/${article.id}`,{method:'DELETE'});articleEditor.articles=articleEditor.articles.filter(item=>item.id!==article.id);openArticleEditor();refreshCategoryStatus();editorMessage('Article deleted.');}catch(error){editorMessage(error.message,true);}finally{setEditorBusy(false);}
});
const accountEditor={accounts:[],id:null,currentId:null,busy:false};
function accountMessage(message,error=false){
 const element=$('#admin-account-message');
 element.textContent=message;
 element.hidden=!message;
 element.classList.toggle('is-error',error);
}
function openAccountEditor(account){
 if(!account)return;
 accountEditor.id=account.id;
 for(const button of $('#admin-account-list').querySelectorAll('[data-admin-id]')){
  const selected=button.dataset.adminId===accountEditor.id;
  button.classList.toggle('selected',selected);
  button.setAttribute('aria-pressed',String(selected));
 }
 $('#admin-account-name').value=account.name;
 $('#admin-account-email').value=account.email;
 $('#admin-account-password').value='';
 $('#admin-account-form').hidden=false;
 accountMessage('');
}
function setAccountBusy(busy){
 accountEditor.busy=busy;
 $('#admin-account-list').inert=busy;
 $('#admin-account-form').querySelectorAll('input,button').forEach(element=>element.disabled=busy);
}
function adminRequestError(error,showError){
 if(error.status===401)showLogin('Your session has expired. Please sign in again.');
 else showError(error.message);
}
async function loadAdminAccounts(id=accountEditor.id){
 if(accountEditor.busy)return;
 setAccountBusy(true);
 try{
  const {accounts,currentId}=await api('/api/admin/accounts');
  Object.assign(accountEditor,{accounts,currentId});
  $('#admin-account-list').innerHTML=accounts.map(account=>`<button type="button" class="library-article" data-admin-id="${escapeHTML(account.id)}"><strong><span translate="no">${escapeHTML(account.name)}</span>${account.id===currentId?' (you)':''}</strong><span>${escapeHTML(account.email)}</span></button>`).join('');
  openAccountEditor(accounts.find(account=>account.id===id)??accounts.find(account=>account.id===currentId));
  return true;
 }catch(error){adminRequestError(error,message=>accountMessage(message,true));}
 finally{setAccountBusy(false);}
}
$('#admin-account-list').addEventListener('click',event=>{
 const button=event.target.closest('[data-admin-id]');
 if(button)openAccountEditor(accountEditor.accounts.find(account=>account.id===button.dataset.adminId));
});
$('#admin-account-form').addEventListener('submit',async event=>{
 event.preventDefault();
 if(accountEditor.busy)return;
 const {id,currentId}=accountEditor;
 const previous=accountEditor.accounts.find(account=>account.id===id);
 if(!previous)return;
 const body={name:$('#admin-account-name').value,email:$('#admin-account-email').value,password:$('#admin-account-password').value};
 setAccountBusy(true);
 try{
  const {account}=await api(`/api/admin/accounts/${id}`,{method:'PUT',body:JSON.stringify(body)});
  if(id===currentId&&(body.password||account.email!==previous.email)){
   $('#username').value=account.email;
   showLogin('Your credentials changed. Sign in again.');
   return;
  }
  setAccountBusy(false);
  if(await loadAdminAccounts(account.id))accountMessage('Administrator saved.');
 }catch(error){adminRequestError(error,message=>accountMessage(message,true));}
 finally{$('#admin-account-password').value='';setAccountBusy(false);}
});
async function loadDiskUsage(){
 const button=$('#refresh-storage');
 const results=$('#admin-storage-results');
 if(button.disabled)return;
 button.disabled=true;
 results.textContent='Reading disk usage…';
 const size=bytes=>`${new Intl.NumberFormat(adminLanguage === 'ru' ? 'ru-RU' : 'en-GB',{maximumFractionDigits:2}).format(bytes/1024**3)} GiB`;
 try{
  const {filesystems}=await api('/api/admin/storage');
  results.innerHTML=filesystems.map(({locations,totalBytes,usedBytes,availableBytes})=>`<section><h3>${escapeHTML(locations.join(' · '))}</h3><p>${size(usedBytes)} used · ${size(availableBytes)} available · ${size(totalBytes)} total</p></section>`).join('');
 }catch(error){adminRequestError(error,message=>{results.textContent=message;});}
 finally{button.disabled=false;}
}
$('#refresh-storage').addEventListener('click',loadDiskUsage);

function videoLimitMessage(message,error=false){
 const element=$('#video-limit-message');
 element.textContent=message;element.hidden=!message;element.classList.toggle('is-error',error);
}
async function loadVideoSettings(){
 const button=$('#video-limit-form button');
 if(button.disabled)return;
 button.disabled=true;
 try{applyVideoSettings(await api('/api/admin/video-settings'));videoLimitMessage('');}
 catch(error){adminRequestError(error,message=>videoLimitMessage(message,true));}
 finally{button.disabled=false;}
}
$('#video-limit-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const button=$('#video-limit-form button');
 if(button.disabled)return;
 button.disabled=true;
 try{
  const settings=await api('/api/admin/video-settings',{method:'PUT',body:JSON.stringify({limitMB:$('#video-limit-mb').valueAsNumber})});
  applyVideoSettings(settings);videoLimitMessage('Video upload limit saved.');
 }catch(error){adminRequestError(error,message=>videoLimitMessage(message,true));}
 finally{button.disabled=false;}
});

function reloadWebsitePreview(){
 $('#website-preview').src='/';
}
$('#reload-website-preview').addEventListener('click',reloadWebsitePreview);

const carouselSettings={config:null,availability:{},categories:{},loaded:false,dirty:false,busy:false};
function carouselSettingsMessage(message,error=false){const element=$('#carousel-settings-message');element.textContent=message;element.hidden=!message;element.classList.toggle('is-error',error);}
function renderCarouselSettings({config,availability,categories}){
 Object.assign(carouselSettings,{config,availability,categories:adminEnglishLabels(categories),loaded:true,dirty:false});
 $('#carousel-landing-layout').value=config.layout;
 $('#podcast-live-setting').checked=config.podcastLive===true;
 renderCarouselFields();
}
function renderCarouselFields(){
 const {config,categories}=carouselSettings;
 $('#carousel-settings-fields').innerHTML=config.layouts[config.layout].map(({id,name,intervalSeconds,maxArticles,autoplay,topics})=>`
  <fieldset class="carousel-setting-card" data-carousel-settings="${id}">
    <legend>Carousel ${id+1}</legend>
    <label class="editor-label" for="carousel-name-${id}">Name</label>
    <input id="carousel-name-${id}" maxlength="60" required value="${escapeHTML(name)}">
    <details class="category-picker">
      <summary>Topics <span data-topic-count></span></summary>
      <div class="category-picker-options">
        ${Object.entries(categories).map(([key,label])=>`<label><input type="checkbox" data-topic value="${escapeHTML(key)}" ${topics.includes(key)?'checked':''}> <span>${escapeHTML(label)}</span></label>`).join('')}
      </div>
    </details>
    <div class="editor-fields">
      <div><label class="editor-label" for="carousel-interval-${id}">Rotation interval (seconds)</label><input id="carousel-interval-${id}" type="number" min="2" max="60" step="1" required value="${intervalSeconds}"></div>
      <div><label class="editor-label" for="carousel-count-${id}">Maximum articles</label><input id="carousel-count-${id}" type="number" min="1" max="50" step="1" required value="${maxArticles}"></div>
    </div>
    <p class="carousel-availability" id="carousel-availability-${id}"></p>
    <label class="carousel-autoplay-label"><input type="checkbox" id="carousel-autoplay-${id}" ${autoplay?'checked':''}> Rotate automatically</label>
  </fieldset>`).join('');
 updateCarouselTopics();
 updateCarouselAvailability();
}
function selectedCarouselTopics(id){
 return Array.from(document.querySelectorAll(`[data-carousel-settings="${id}"] [data-topic]:checked`),input=>input.value);
}
function updateCarouselTopics(){
 const checked=Array.from(document.querySelectorAll('#carousel-settings-fields [data-topic]:checked'),input=>input.value);
 for(const field of document.querySelectorAll('[data-carousel-settings]')){
  const selected=selectedCarouselTopics(field.dataset.carouselSettings);
  field.querySelector('[data-topic-count]').textContent=selected.map(topic=>carouselSettings.categories[topic]).join(' · ')||'Choose at least one';
  for(const input of field.querySelectorAll('[data-topic]'))input.disabled=carouselSettings.busy||(!input.checked&&checked.includes(input.value));
 }
}
function recordCarouselFields(){
 const {config}=carouselSettings;
 config.layouts[config.layout]=config.layouts[config.layout].map(({id})=>({
  id,name:$(`#carousel-name-${id}`).value.trim(),topics:selectedCarouselTopics(id),
  intervalSeconds:$(`#carousel-interval-${id}`).valueAsNumber,maxArticles:$(`#carousel-count-${id}`).valueAsNumber,
  autoplay:$(`#carousel-autoplay-${id}`).checked
 }));
}
function setCarouselSettingsBusy(busy){
 carouselSettings.busy=busy;
 $('#carousel-settings-form').querySelectorAll('input,button,select').forEach(element=>element.disabled=busy);
 if(carouselSettings.loaded)updateCarouselTopics();
}
function updateCarouselAvailability(){
 for(const {id,available,topics}of carouselSettings.availability[carouselSettings.config.layout]){
  const current=selectedCarouselTopics(id);
  const limit=$(`#carousel-count-${id}`).valueAsNumber;
  const unchanged=current.length===topics.length&&current.every(topic=>topics.includes(topic));
  $(`#carousel-availability-${id}`).textContent=unchanged?`Available recent articles: ${available} · Will show: ${Number.isInteger(limit)&&limit>=1?Math.min(limit,available):'—'}`:'Save settings to update the article count.';
 }
}
async function loadCarouselSettings(){
 if(carouselSettings.busy)return;
 if(carouselSettings.loaded&&carouselSettings.dirty)return;
 setCarouselSettingsBusy(true);
 try{const data=await api('/api/admin/carousels');renderCarouselSettings(data);carouselSettingsMessage('');}
 catch(error){if(error.status===401)showLogin('Please sign in again.');else carouselSettingsMessage(error.message,true);}
 finally{setCarouselSettingsBusy(false);}
}
$('#carousel-settings-form').addEventListener('input',event=>{
 if(!carouselSettings.loaded)return;
 if(event.target.id==='carousel-landing-layout'){
  recordCarouselFields();
  carouselSettings.config.layout=event.target.value;
  renderCarouselFields();
 }else{
  updateCarouselTopics();
  updateCarouselAvailability();
 }
 carouselSettings.dirty=true;
 carouselSettingsMessage('You have unsaved carousel settings.');
});
$('#carousel-settings-form').addEventListener('submit',async event=>{
 event.preventDefault();if(carouselSettings.busy||!carouselSettings.loaded)return;
 recordCarouselFields();
 const {config}=carouselSettings;
 config.podcastLive=$('#podcast-live-setting').checked;
 const invalid=Object.entries(config.layouts).find(([,items])=>items.some(item=>!item.topics.length||!item.name||!Number.isInteger(item.intervalSeconds)||item.intervalSeconds<2||item.intervalSeconds>60||!Number.isInteger(item.maxArticles)||item.maxArticles<1||item.maxArticles>50));
 if(invalid){
  const [layout]=invalid;
  carouselSettingsMessage(`Check the name, topics, interval and article limit for each carousel in the ${{row:'6 × 1',four:'2 × 2',squares:'4 × 2'}[layout]} layout.`,true);
  return;
 }
 setCarouselSettingsBusy(true);carouselSettingsMessage('Saving carousel settings…');
 try{const response=await api('/api/admin/carousels',{method:'PUT',body:JSON.stringify(config)});renderCarouselSettings(response);carouselSettingsMessage('Carousel settings saved. The website has been updated.');}
 catch(error){if(error.status===401)showLogin('Your session expired. Sign in again to save your settings.');else carouselSettingsMessage(error.message,true);}
 finally{setCarouselSettingsBusy(false);}
});
$('#reload-carousel-settings').addEventListener('click',()=>{if(carouselSettings.dirty&&!adminConfirm('Discard unsaved carousel changes and reload the saved settings?'))return;carouselSettings.dirty=false;loadCarouselSettings();});
$('#reset-carousel-settings').addEventListener('click',async()=>{
 if(carouselSettings.busy||!adminConfirm('Restore the defaults for all layouts?'))return;
 setCarouselSettingsBusy(true);
 try{const response=await api('/api/admin/carousels/reset',{method:'POST',body:'{}'});renderCarouselSettings(response);carouselSettingsMessage('Default carousel settings restored. The website has been updated.');}
 catch(error){if(error.status===401)showLogin('Please sign in again.');else carouselSettingsMessage(error.message,true);}
 finally{setCarouselSettingsBusy(false);}
});
window.addEventListener('beforeunload',event=>{if(articleEditor.dirty||carouselSettings.dirty||categoryEditor.dirty){event.preventDefault();event.returnValue='';}});

(async()=>{
  if(!['http:','https:'].includes(location.protocol)){showServerRequired('You opened a file preview. This address cannot authenticate users or record visits.');document.querySelectorAll('.brand,.back-link').forEach(link=>link.href='index.html');return;}
  try {const session=await api('/api/admin/session');if(session.mustChangePassword)showTemporaryPasswordChange();else if(session.authenticated)await showDashboard();}
  catch(error){if(error.code==='SERVER_UNAVAILABLE')showServerRequired(error.message);else showLogin(error.message);}
})();

document.addEventListener('admin-language-change', () => {
  if (state.data) renderDashboard();
  if(articleEditor.loaded){updateArticleCategoryLabels();renderArticleCategoryChoices(articleEditor.selectedCategories);renderArticleLibrary();}
  if (!$('#article-editor-preview').hidden) renderArticlePreview();
});
