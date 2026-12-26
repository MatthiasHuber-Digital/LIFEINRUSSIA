'use strict';

const { language, locale, t, article: localizeArticle, initialize: initializeLanguage } = window.SiteLanguage;
const onlineCatalog = ['http:', 'https:'].includes(location.protocol);
const catalogURL = `/api/article-index?lang=${language}`;
const initialCatalogRequest = onlineCatalog ? fetch(catalogURL).catch(()=>null) : null;
initializeLanguage(document);
const friendshipCategories=new Set(['dating','parties','gatherings']);
const isFriendshipArticle=article=>article.memberOnly===true||(article.categories??[article.category]).some(category=>friendshipCategories.has(category));
const events = (window.siteArticles || []).filter(article=>!isFriendshipArticle(article)).map(localizeArticle);
let friendshipMember=null;
let friendshipArticles=[];
let friendshipRequest=0;
let resumeMemberArticle=null;
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const storage = {
  get(key, fallback) { try { const value=localStorage.getItem(`life-in-russia-${key}`); return value===null?fallback:JSON.parse(value); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`life-in-russia-${key}`,JSON.stringify(value)); } catch { /* Storage can be unavailable. */ } }
};
const categoryNames={all:'Все материалы',news:'Новости',headlines:'Последние публикации',social:'Общественные события',parties:'Вечеринки',culture:'Культура',interviews:'Интервью',christianity:'Религия',russian:'Изучение русского',calendar:'Календарь',science:'Наука и образование',health:'Здоровье',cuisine:'Кухня',travel:'Путешествия','travel-top10':'Топ-10 направлений по России','historical-figures':'Топ-10 исторических личностей',sports:'Спорт',family:'Семья',gatherings:'Встречи',podcast:'Подкасты',education:'Образование',dating:'Дружба',games:'Игры',cartoons:'Мультфильмы',blog:'Блог'};
const categoryDescriptions={
  all:'Истории, объяснения и практические материалы о жизни в России; источники — внутри каждой статьи.',
  news:'Дипломатия, образование и культурные связи России с другими странами. Датированные сообщения о сотрудничестве и встречах.',
  social:'Присоединиться к общей инициативе, познакомиться с волонтёрством или проверить знания о стране.',
  parties:'Танго, джаз и блюз: идеи для встреч с друзьями и датированный анонс московского вечера.',
  culture:'Читаем городской пейзаж, выбираем музейный маршрут и слушаем музыку за пределами стереотипов.',
  interviews:'Интервью и обзоры опубликованных бесед. В каждом указаны оригинальное издание, дата и ссылка на полное интервью.',
  christianity:'Храмовая архитектура, история и календарные традиции христианских общин.',
  russian:'Головоломка, открытые курсы и вежливая переписка. Читайте, произносите, пробуйте сами.',
  calendar:'События и встречи с датами и подробностями. Условия посещения проверяйте перед визитом.',
  science:'Исследовательская жизнь Дубны: ускорители, прикладные эксперименты и радиобиология. Планы отделены от результатов.',
  health:'Движение, разнообразное питание и соль: общая информация по материалам Всемирной организации здравоохранения.',
  cuisine:'Блины, пельмени и чаепитие: знакомимся с едой через региональные традиции и историю повседневности.',
  travel:'Города, природа и культурное наследие России: идеи и полезный контекст для путешествий.',
  'travel-top10':'Десять направлений по России в выборе редакции: полные путеводители с фотографиями, маршрутными идеями и источниками.',
  'historical-figures':'Исторические личности России: биографии, идеи и поступки, повлиявшие на жизнь страны. Отдельная подборка для знакомства с людьми разных эпох.',
  sports:'Спорт в России: виды спорта, истории спортсменов, занятия и события для любителей активной жизни.',
  family:'Семейная жизнь, совместный досуг и идеи для времени с близкими.',
  gatherings:'Встречи, клубы по интересам и поводы познакомиться и пообщаться.',
  podcast:'Подкасты о России, людях и повседневной жизни: выпуски, авторы и темы для прослушивания.',
  education:'Образование и обучение: учебные возможности, полезные знания и истории о том, как учиться в России.',
  dating:'Общение, свидания, частные вечеринки и семейное будущее — выберите, с чего начать.',
  games:'Настольные игры и видеоигры: правила, игровые задачи и история.',
  cartoons:'Мультфильмы и анимационные истории для знакомства с языком, культурой и героями.',
  blog:'Личный блог о повседневной жизни в России.'
};
const categories=Object.keys(categoryNames).filter(key=>key!=='all'&&key!=='calendar'&&key!=='headlines');
const sectionlessCategories=new Set(['games','cartoons','parties','gatherings']);
const categorySectionSnapshots=new Map();
let categoryTaxonomy=null;
const taxonomyParents=new Map();
const originalCategoryNames={...categoryNames};

function matchesCategory(article,selected){return selected==='all'||(article.categories??[article.category]).includes(selected);}
function articleCategoryLabel(article){return (article.categories??[article.category]).map(category=>t(categoryNames[category]||category)).join(' · ');}
function mixArticles(){
  const byCategory=new Map(categories.map(category=>[category,[]]));
  for(const article of events)byCategory.get(article.category)?.push(article);
  const groups=[...byCategory.values()];
  const length=Math.max(0,...groups.map(group=>group.length));
  return Array.from({length},(_,round)=>groups.map(group=>group[round]).filter(Boolean)).flat();
}
const mixedArticles=mixArticles();
const savedIds=storage.get('favorites',[]);
const state={category:'all',friendshipView:'',date:'all',query:'',sort:'mixed',limit:14,favorites:new Set((Array.isArray(savedIds)?savedIds:[]).filter(id=>onlineCatalog||events.some(article=>article.id===id)))};
const baseDate=new Date();baseDate.setHours(12,0,0,0);
let calendarDate='all';
let toastTimer;
let activeArticle=null;
let articleRequest=0;
function escapeHTML(value){return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));}
function dateKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
function formatDate(value){return new Date(`${value}T12:00:00`).toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric'});}
function dateLabel(article){return article.eventStart?`${formatDate(article.eventStart)}${article.eventEnd!==article.eventStart?` — ${formatDate(article.eventEnd)}`:''}`:formatDate(article.date);}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),3500);}
function card(article, options){
  const historicalRank=options?.historicalRank;
  const saved=state.favorites.has(article.id);
  const title=escapeHTML(article.title),contentLanguage=article.language==='ru'?' lang="ru"':'';
  const readLabel=escapeHTML(t(article.video?'Смотреть видео: {title}':'Читать: {title}',{title:article.title}));
  const saveLabel=t(saved?'Убрать из избранного':'В избранное');
  const responsive=window.articleGallery.responsiveAttributes(article,'(max-width: 600px) 93vw, (max-width: 1000px) 45vw, 340px');
  return `<article class="event-card article-card" data-article-category="${article.category}">
    <div class="event-image${article.image?'':' event-image-empty'}">${article.image?`<a class="event-open${article.video?' article-video-link':''}" href="#article/${article.id}" data-event="${article.id}" aria-label="${readLabel}"><img class="${article.imageFit==='contain'?'image-contain':''}" src="${escapeHTML(article.image)}"${responsive} alt="${escapeHTML(article.imageAlt)}" loading="lazy" decoding="async"${contentLanguage}></a>`:''}${isFriendshipArticle(article)?'':`<button class="event-save ${saved?'saved':''}" data-save="${article.id}" aria-label="${saveLabel}: ${title}" aria-pressed="${saved}"><svg><use href="#heart"/></svg></button>`}</div>
    <p class="article-category">${historicalRank?`#${historicalRank} · `:''}${escapeHTML(articleCategoryLabel(article))}</p>
    <button class="event-title" data-event="${article.id}"${contentLanguage}>${title}</button>
    <p class="article-excerpt"${contentLanguage}>${escapeHTML(article.description)}</p>
    <p class="event-date">${dateLabel(article)} · ${t('{minutes} мин',{minutes:article.readingMinutes})}</p>
    <button class="article-read" data-event="${article.id}">${t(article.video?'Смотреть видео':'Читать статью')} <span aria-hidden="true">↗</span></button>
  </article>`;
}
function matchesDate(article,selectedDate){
  if(selectedDate==='all')return true;
  if(!article.eventStart)return false;
  let from,to;
  if(selectedDate==='today'||selectedDate==='tomorrow'){
    const date=new Date(baseDate);if(selectedDate==='tomorrow')date.setDate(date.getDate()+1);from=to=dateKey(date);
  }else if(selectedDate==='weekend'){
    const saturday=new Date(baseDate);const day=saturday.getDay();saturday.setDate(saturday.getDate()+(day===0?-1:(6-day+7)%7));
    const sunday=new Date(saturday);sunday.setDate(sunday.getDate()+1);from=dateKey(saturday);to=dateKey(sunday);
  }else from=to=selectedDate;
  return article.eventStart<=to && article.eventEnd>=from;
}
function renderCalendar(){
  const result=events.filter(article=>article.showInCalendar===true&&article.eventStart&&matchesDate(article,calendarDate));
  $('#calendar-grid').innerHTML=result.length?result.map(card).join(''):`<div class="empty-state"><strong>${t('На эту дату пока нет событий')}</strong><p>${t('Выберите другую дату или посмотрите весь календарь.')}</p><button class="primary" data-date="all">${t('Все даты')}</button></div>`;
  $('#calendar-status').textContent=t('Событий: {count}',{count:result.length});
  $$('.date-shortcut,.date-day').forEach(button=>{const active=button.dataset.date===calendarDate;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
  renderFavorites();
}
function filteredEvents(){
  const query=state.query.toLocaleLowerCase(locale);
  const result=mixedArticles.filter(article=>!query||(state.searchMatches?state.searchMatches.has(article.id):
      `${article.title} ${article.description} ${article.body?.join(' ')||''} ${articleCategoryLabel(article)} ${article.sources?.map(source=>source.publisher).join(' ')||''}`.toLocaleLowerCase(locale).includes(query)));
  if(state.sort==='newest')result.sort((a,b)=>b.date.localeCompare(a.date));
  if(state.sort==='title')result.sort((a,b)=>a.title.localeCompare(b.title,locale));
  return result;
}
function render(){
  const dating=Boolean(friendshipMember&&state.friendshipView==='dating');
  $('#friendships-gate').hidden=Boolean(friendshipMember);
  $('#friendships-view').hidden=!friendshipMember;
  $('#friendship-parties').hidden=!(friendshipMember&&state.friendshipView==='private-parties');
  $('#friendship-meetups').hidden=!(friendshipMember&&state.friendshipView==='meetups');
  $('#dating-panel').hidden=!dating;$('#friendships-back').hidden=!dating;
  $('#dating-view').hidden=!dating;
  if(dating)window.Dating?.render();
  $('#search-results').hidden=!state.query;
  if(state.query){
    const result=filteredEvents();
    $('#event-grid').innerHTML=state.searchPending?`<p role="status">${t('Поиск…')}</p>`:
      result.length?result.slice(0,state.limit).map(card).join(''):`<div class="empty-state"><strong>${t('По этим условиям ничего не найдено')}</strong><p>${t('Попробуйте другую поисковую фразу или формат.')}</p></div>`;
    $('#load-more').hidden=state.searchPending||result.length<=state.limit;
    $('#results-status').textContent=state.searchPending?'':`${t('Материалов: {count}',{count:result.length})} · ${t('Поиск: «{query}»',{query:state.query})}`;
  }
  $$('#main-nav [data-category]').forEach(link=>{
    const active=link.dataset.category===(taxonomyParents.get(state.category)||state.category);
    link.classList.toggle('active',active);
    if(active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');
  });
  renderFavorites();
}
function categorySectionId(category){
  return {all:'home',calendar:'calendar-section',social:'festivals-section',parties:'friendships-section',gatherings:'friendships-section','travel-top10':'top-ten-section',dating:'friendships-section',friendships:'friendships-section'}[category]||`section-${category}`;
}
function scrollToCategory(category){
  if(category==='all'){window.scrollTo({top:0,behavior:'instant'});return;}
  document.getElementById(categorySectionId(category))?.scrollIntoView({behavior:'instant',block:'start'});
}
function updateCategoryLocation(category){if(!activeArticle)history.replaceState(null,'',category==='dating'&&state.friendshipView?`#friendships/${state.friendshipView}`:`#${categorySectionId(category)}`);}
function setCategory(category,scroll=true){
  if(category==='friendships')category='dating';
  if(!Object.hasOwn(categoryNames,category))return;
  const parent=taxonomyParents.get(category);
  const friendshipView={parties:'private-parties',gatherings:'meetups'}[parent]||'';
  Object.assign(state,{category,friendshipView});
  updateCategoryLocation(category);
  render();
  if(scroll)scrollToCategory(friendshipCategories.has(parent)&&!friendshipMember?'dating':category);
}
function resetFilters(){Object.assign(state,{category:'all',friendshipView:'',date:'all',query:'',sort:'mixed',limit:14});cancelSearch();updateCategoryLocation('all');$('#search-input').value='';$('#sort-filter').value='mixed';render();}

function renderFavorites(){
  $('#favorites-count').textContent=state.favorites.size;$('#favorites-count').hidden=!state.favorites.size;
  $$('[data-save]').forEach(button=>{const saved=state.favorites.has(button.dataset.save);const article=events.find(item=>item.id===button.dataset.save);button.classList.toggle('saved',saved);button.setAttribute('aria-pressed',String(saved));button.setAttribute('aria-label',`${t(saved?'Убрать из избранного':'В избранное')}: ${article?.title||''}`);});
}
function toggleSave(id){if(!events.some(article=>article.id===id))return;if(state.favorites.has(id))state.favorites.delete(id);else state.favorites.add(id);storage.set('favorites',[...state.favorites]);renderFavorites();toast(t(state.favorites.has(id)?'Статья сохранена в избранном':'Статья удалена из избранного'));}
function showModal(content){const container=$('#modal-content');window.articleGallery.stopVideos(container);container.innerHTML=content;const title=$('#modal-content h2');if(title){title.id='modal-title';$('#modal').setAttribute('aria-labelledby','modal-title');}if(!$('#modal').open)$('#modal').showModal();$('#modal').scrollTop=0;}
async function openEvent(id,{reload=false}={}){
  const summary=[...events,...friendshipArticles].find(item=>item.id===id);
  if(!onlineCatalog&&!summary)return;
  const request=++articleRequest;
  activeArticle=id;
  history.replaceState(null,'',`#article/${id}`);
  let article=summary;
  if(onlineCatalog){
    if(!reload)showModal(`<div class="modal-body"><h2>${escapeHTML(summary?.title||t('Статья'))}</h2><p role="status">${t('Статья загружается…')}</p></div>`);
    try{
      const response=await fetch(`/api/article-index/${encodeURIComponent(id)}?lang=${language}`);
      if(request!==articleRequest||activeArticle!==id)return;
      if(response.status===401){
        resumeMemberArticle=id;
        showModal(`<div class="modal-body"><h2>${t('Дружба')}</h2><p>${t('Войдите, чтобы открыть раздел «Дружба».')}</p><button type="button" class="secondary" data-member-sign-in>${t('Войти или зарегистрироваться')}</button></div>`);
        return;
      }
      if(!response.ok)throw new Error('Article unavailable');
      ({article}=await response.json());
      if(!article||!Array.isArray(article.body))throw new Error('Invalid article response');
    }catch{
      if(request===articleRequest&&activeArticle===id&&!reload)showModal(`<div class="modal-body"><h2>${escapeHTML(summary?.title||t('Статья'))}</h2><p role="status">${t('Не удалось загрузить статью.')}</p><button class="secondary" data-event="${escapeHTML(id)}">${t('Повторить')}</button></div>`);
      return;
    }
    if(request!==articleRequest||activeArticle!==id)return;
  }
  const related=events.filter(item=>item.id!==id&&(article.categories??[article.category]).some(category=>matchesCategory(item,category)));
  const inRussian=article.language==='ru',contentLanguage=inRussian?' lang="ru"':'';
  const sources=article.sources.map(source=>`<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.publisher)} ↗</a>`);
  const attribution=sources.length?t('По материалам:'):t('Автор: {author}',{author:escapeHTML(article.author||'Life in Russia')});
  showModal(`<article class="article-detail">${window.articleGallery.render(article,{language})}<div class="modal-body">
    <span class="modal-kicker">${escapeHTML(articleCategoryLabel(article))}</span>
    <h2${contentLanguage}>${escapeHTML(article.title)}</h2>
    ${inRussian?`<p class="article-attribution">${t('Текст статьи доступен на русском языке.')}</p>`:''}
    <p class="article-dek"${contentLanguage}>${escapeHTML(article.description)}</p>
    <div class="article-meta"><span>${t(article.eventStart?'Даты события':'Контекст')}: ${dateLabel(article)}</span><span>${t('Подготовлено {date}',{date:formatDate(article.publishedAt)})} · ${t('{minutes} мин',{minutes:article.readingMinutes})}</span></div>
    ${article.venue?`<p class="article-venue"${contentLanguage}>${escapeHTML(article.venue)}</p>`:''}
    <p class="article-attribution">${attribution} ${sources.join(', ')}</p>
    <div class="article-body"${contentLanguage}>${article.body.map(paragraph=>`<p>${escapeHTML(paragraph)}</p>`).join('')}</div>
    ${article.exercise?`<details class="article-exercise"><summary>${t('Показать ответ и объяснение')}</summary><p${contentLanguage}>${escapeHTML(article.exercise.answer)}</p></details>`:''}
    ${sources.length?`<aside class="article-sources"><h3>${t('Источники и дата проверки')}</h3><ul>${sources.map(source=>`<li>${source}</li>`).join('')}</ul><p>${t('Проверено {date}.',{date:formatDate(article.verifiedAt)})} ${escapeHTML(article.author||t('Авторский пересказ и пояснения Life in Russia'))}.</p></aside>`:''}
    <div class="modal-actions">${isFriendshipArticle(article)?'':`<button class="secondary" data-modal-save="${article.id}">${t(state.favorites.has(article.id)?'В избранном ♥':'В избранное ♡')}</button>`}<button class="secondary" data-copy-article="${article.id}">${t('Скопировать ссылку ↗')}</button></div>
    <div class="article-related"><h3>${t('Ещё в этом разделе')}</h3>${related.map(item=>`<button data-event="${item.id}"${item.language==='ru'?' lang="ru"':''}>${escapeHTML(item.title)} <span>↗</span></button>`).join('')}</div></div></article>`);
  window.articleGallery.initialize($("#modal-content"));
}
function closeModal(){$('#modal').close();}
$('#modal').addEventListener('close',()=>{window.articleGallery.stopVideos($('#modal-content'));if(activeArticle){const restoreCategory=location.hash===`#article/${activeArticle}`;activeArticle=null;articleRequest++;if(restoreCategory)updateCategoryLocation(state.category);}});
function showFavorites(){showModal(`<div class="modal-body"><span class="modal-kicker">${t('ВАША ПОДБОРКА')}</span><h2>${t('Избранное')}</h2>${state.favorites.size?`<div class="dialog-event-list">${events.filter(article=>state.favorites.has(article.id)).map(article=>`<a class="dialog-event" href="#article/${article.id}" data-event="${article.id}">${article.image?`<img src="${article.image}" alt="">`:''}<span><strong${article.language==='ru'?' lang="ru"':''}>${escapeHTML(article.title)}</strong><small>${escapeHTML(articleCategoryLabel(article))} · ${t('{minutes} мин',{minutes:article.readingMinutes})}</small></span></a>`).join('')}</div>`:`<p>${t('Нажмите сердечко на статье, чтобы вернуться к ней позже. Подборка сохраняется в этом браузере.')}</p>`}</div>`);}
function renderDates(){
  $('.month-label').textContent=baseDate.toLocaleDateString(locale,{month:'short'}).replace('.','').toUpperCase();
  $('#date-strip').innerHTML=Array.from({length:56},(_,i)=>{const date=new Date(baseDate);date.setDate(date.getDate()+i);return `<button class="date-day ${[0,6].includes(date.getDay())?'weekend':''}" data-date="${dateKey(date)}" aria-label="${date.toLocaleDateString(locale,{day:'numeric',month:'long',weekday:'long'})}" aria-pressed="false"><span>${date.toLocaleDateString(locale,{weekday:'short'})}</span><strong>${date.getDate()}</strong></button>`;}).join('');
}
let carouselSettings=window.CarouselModel.landingConfig();
const carouselControllers=[];
const carouselTimingOrigin=performance.now();
const landingLayouts=window.CarouselModel.layouts;
const mobileViewport=window.matchMedia('(max-width: 700px), (max-width: 950px) and (max-height: 530px) and (pointer: coarse)');
function articlePublicationTime(article){return window.CarouselModel.publicationTime(article);}
function createCarouselPools(articles,config,count=4){return window.CarouselModel.createPools(articles,config,count);}
function carouselName({id,name}){
  return name===`Подборка ${id+1}`?t('Подборка {number}',{number:id+1}):name;
}
const carouselPools=createCarouselPools(mixedArticles,carouselSettings,landingLayouts[carouselSettings.layout]);
const carouselPositions=Array(Math.max(...Object.values(landingLayouts))).fill(0);
const carouselPromotions=Array(Math.max(...Object.values(landingLayouts))).fill(null);
function setCarouselSlide(carousel,index){
  const carouselIndex=Number(carousel.dataset.carousel);
  const pool=carouselPools[carouselIndex]||[];
  const mobile=carousel.dataset.mobile==='true';
  const image=carousel.querySelector('.feature-image');
  const imageLink=carousel.querySelector('.feature-image-link');
  const link=carousel.querySelector('.feature-link');
  const credit=carousel.querySelector('.feature-credit');
  carousel.querySelectorAll('.feature-controls button').forEach(button=>{button.disabled=pool.length<2;});
  const settings=window.CarouselModel.settingsFor(carouselIndex,carouselSettings);
  const topics=window.CarouselModel.topicsFor(carouselPools.length,carouselSettings)[carouselIndex];
  const topicLabel=topics?.map(category=>t(categoryNames[category]||originalCategoryNames[category])).join(' · ');
  const name=mobile?t('Избранные статьи'):carouselName(settings);
  carousel.setAttribute('aria-label',mobile?name:`${topicLabel||name}: ${t(pool.length?'своя коллекция статей':'пока нет статей')}`);
  const edition=carousel.querySelector('.feature-edition');if(edition)edition.textContent=name;
  const title=carousel.querySelector('.feature-title'),description=carousel.querySelector('.feature-description');
  const position=pool.length?((index%pool.length)+pool.length)%pool.length:0;
  const slide=pool[position];
  imageLink.classList.toggle('article-video-link',Boolean(slide?.video));
  for(const node of [title,description,image]){
    if(slide?.language==='ru')node.setAttribute('lang','ru');
    else node.removeAttribute('lang');
  }
  if(!slide){
    carouselPositions[carouselIndex]=0;
    delete carousel.dataset.articleId;
    image.hidden=true;image.removeAttribute('src');image.removeAttribute('srcset');image.alt='';
    imageLink.hidden=true;imageLink.removeAttribute('href');delete imageLink.dataset.event;
    carousel.querySelector('.feature-category').textContent=topicLabel||t('Скоро');
    title.textContent=t('Здесь скоро появятся статьи');
    description.textContent=t('Новые публикации автоматически пополнят эту подборку.');
    link.hidden=true;link.removeAttribute('href');delete link.dataset.event;
    credit.hidden=true;credit.textContent='';
    carousel.querySelector('.feature-count').textContent='00 / 0';
    carousel.querySelector('.feature-progress span').style.width='0%';
    return;
  }
  carouselPositions[carouselIndex]=position;
  carousel.dataset.articleId=slide.id;
  image.hidden=!slide.image;
  if(window.articleGallery){
    const sizes=catalogCarouselSizes(mobile?1:carouselPools.length);
    window.articleGallery.setResponsiveSource(image,slide,sizes);
  }else if(slide.image)image.src=slide.image;else image.removeAttribute('src');
  image.alt=slide.imageAlt;image.classList.toggle('image-contain',slide.imageFit==='contain');
  imageLink.hidden=!slide.image;imageLink.href=`#article/${slide.id}`;imageLink.dataset.event=slide.id;imageLink.setAttribute('aria-label',t(slide.video?'Смотреть видео: {title}':'Читать: {title}',{title:slide.title}));
  carousel.querySelector('.feature-category').textContent=mobile?articleCategoryLabel(slide):topicLabel;
  title.textContent=slide.title;
  description.textContent=slide.description;
  link.hidden=false;link.href=`#article/${slide.id}`;link.dataset.event=slide.id;
  if(link.firstChild)link.firstChild.nodeValue=`${t(slide.video?'Смотреть видео':'Читать статью')} `;
  credit.textContent=formatDate(slide.date);credit.hidden=false;
  carousel.querySelector('.feature-count').textContent=`${String(position+1).padStart(2,'0')} / ${pool.length}`;
  carousel.querySelector('.feature-progress span').style.width=`${(position+1)/pool.length*100}%`;
}
function catalogCarouselSizes(count){
  if(count===1)return '(max-width: 950px) and (max-height: 530px) and (pointer: coarse) 300px, (max-width: 460px) calc(100vw - 24px), 430px';
  return count===6?'(max-width: 720px) 84vw, 24vw':'(max-width: 720px) 92vw, 48vw';
}
function stepCarousel(carousel,direction,{manual=false}={}){
  if(carousel.hidden)return;
  const carouselIndex=Number(carousel.dataset.carousel);
  if(!carouselPools[carouselIndex]||carouselPools[carouselIndex].length<2)return;
  if(manual&&carousel.dataset.mobile==='true')carouselControllers[carouselIndex].pause();
  setCarouselSlide(carousel,carouselPositions[carouselIndex]+direction);
}
function carouselPromotionActive(carousel){
  const promotion=carouselPromotions[Number(carousel.dataset.carousel)];
  return Boolean(promotion&&promotion.id===carousel.dataset.articleId&&performance.now()<promotion.until);
}
function refreshCarouselPools(count=carouselPools.length,{mobile=false}={}){
  const carousels=$$('.feature-carousel');
  const displayedIds=carousels.map(carousel=>carousel.dataset.articleId);
  const previousLeaders=carouselPools.map(pool=>pool[0]);
  const wasMobile=carousels[0].dataset.mobile==='true';
  const desktopPools=createCarouselPools(mixedArticles,carouselSettings,count);
  const previousMobilePool=wasMobile?carouselPools[0]:[];
  const pools=mobile?[window.CarouselModel.mobilePool(desktopPools,previousMobilePool)]:desktopPools;
  const latestPublication=pool=>Math.max(0,...pool.map(articlePublicationTime));
  const previousMobileTime=latestPublication(previousMobilePool);
  const stage=$('.feature-stage');
  const firstRender=stage.hidden&&displayedIds.every(id=>id===undefined);
  carouselPools.splice(0,carouselPools.length,...pools);
  stage.hidden=!mixedArticles.length;
  carousels[0].dataset.mobile=String(mobile);
  carousels.forEach((carousel,index)=>{
    const carouselIndex=Number(carousel.dataset.carousel);
    const pool=carouselPools[carouselIndex]||[];
    carousel.hidden=carouselIndex>=pools.length;carousel.inert=carousel.hidden;
    const previousLeader=previousLeaders[carouselIndex];
    let promotionIndex=-1;
    if(mobile&&previousMobilePool.length){
      const latest=latestPublication(pool);
      if(latest>previousMobileTime)promotionIndex=pool.findIndex(article=>articlePublicationTime(article)===latest);
    }else if(!mobile&&!wasMobile&&!firstRender&&pool[0]&&(!previousLeader||articlePublicationTime(pool[0])>articlePublicationTime(previousLeader))){
      promotionIndex=0;
    }
    if(mobile!==wasMobile)carouselPromotions[carouselIndex]=null;
    if(promotionIndex>=0)carouselPromotions[carouselIndex]={id:pool[promotionIndex].id,until:performance.now()+5000};
    const position=promotionIndex>=0?promotionIndex:pool.findIndex(article=>article.id===displayedIds[index]);
    setCarouselSlide(carousel,position<0?0:position);
  });
}
function initializeCarousels() {
  $$('.feature-carousel').forEach(carousel=>{
    const carouselIndex=Number(carousel.dataset.carousel);
    const autoplayButton=carousel.querySelector('.feature-autoplay');
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let settings=window.CarouselModel.settingsFor(carouselIndex,carouselSettings);
    let paused=reducedMotion.matches||!settings.autoplay;
    let hovered=false;
    let visible=true;
    let timer;
    let active=!carousel.hidden;
    let intervalMs=settings.intervalSeconds*1000;
    const updateAutoplay=()=>{
      autoplayButton.textContent=paused?'▶':'Ⅱ';
      const name=carousel.dataset.mobile==='true'?t('Избранные статьи'):carouselName(settings);
      autoplayButton.setAttribute('aria-label',t(paused?'Запустить карусель «{name}»':'Приостановить карусель «{name}»',{name}));
      autoplayButton.setAttribute('aria-pressed',String(paused));
      carousel.querySelector('.feature-copy').setAttribute('aria-live',paused?'polite':'off');
    };
    if(carouselIndex===0&&'IntersectionObserver' in window){
      new IntersectionObserver(([entry])=>{visible=entry.intersectionRatio>=.2;},{threshold:.2}).observe(carousel);
    }
    autoplayButton.addEventListener('click',()=>{paused=!paused;updateAutoplay();});
    carousel.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')hovered=true;});
    carousel.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch')hovered=false;});
    carousel.addEventListener('focusin',event=>{
      if(event.target===autoplayButton||!event.target.matches(':focus-visible'))return;
      carouselControllers[carouselIndex].pause();
    });
    reducedMotion.addEventListener('change',event=>{if(event.matches){paused=true;updateAutoplay();}});
    updateAutoplay();
    // One stable origin keeps the carousel phases distinct in every landing view.
    const scheduleNext=()=>{
      if(carousel.hidden)return;
      const firstDue=carouselTimingOrigin+carouselIndex*1250+intervalMs;
      const now=performance.now();
      const due=now<firstDue?firstDue:firstDue+(Math.floor((now-firstDue)/intervalMs)+1)*intervalMs;
      timer=window.setTimeout(advance,Math.max(0,due-now));
    };
    const advance=()=>{
      timer=undefined;
      const inView=carousel.dataset.mobile!=='true'||(visible&&!$('#modal').open);
      if(inView&&!carousel.hidden&&!paused&&!hovered&&!document.hidden&&!carouselPromotionActive(carousel))stepCarousel(carousel,1);
      scheduleNext();
    };
    carouselControllers[carouselIndex]={updateAutoplay,pause(){paused=true;updateAutoplay();},setActive(next){
      if(active===next)return;active=next;window.clearTimeout(timer);timer=undefined;
      if(active){hovered=false;scheduleNext();}
    },applySettings(next){
      const intervalChanged=next.intervalSeconds!==settings.intervalSeconds;
      if(next.autoplay!==settings.autoplay)paused=reducedMotion.matches||!next.autoplay;
      settings=next;intervalMs=settings.intervalSeconds*1000;updateAutoplay();
      if(intervalChanged){window.clearTimeout(timer);scheduleNext();}
    }};
    scheduleNext();

    carousel.addEventListener('keydown',event=>{
      if(carousel.hidden)return;
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();
      if(event.key==='Home')setCarouselSlide(carousel,0);
      else if(event.key==='End')setCarouselSlide(carousel,carouselPools[carouselIndex].length-1);
      else stepCarousel(carousel,event.key==='ArrowLeft'?-1:1);
    });
    let touchStart,suppressImageClickUntil=0;
    carousel.addEventListener('click',event=>{if(performance.now()<suppressImageClickUntil&&event.target.closest('.feature-image-link, .feature-link')){event.preventDefault();event.stopPropagation();}},{capture:true});
    carousel.addEventListener('touchstart',event=>{
      suppressImageClickUntil=0;
      touchStart=event.touches.length===1?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null;
    },{passive:true});
    carousel.addEventListener('touchend',event=>{
      if(!touchStart)return;
      const dx=event.changedTouches[0].clientX-touchStart.x;
      const dy=event.changedTouches[0].clientY-touchStart.y;
      if(Math.abs(dx)>50 && Math.abs(dx)>Math.abs(dy)*1.5){
        suppressImageClickUntil=performance.now()+500;
        stepCarousel(carousel,dx<0?1:-1,{manual:true});
      }
      touchStart=null;
    },{passive:true});
    carousel.addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
  });
}
function setLandingLayout(layout){
  if(!Object.hasOwn(landingLayouts,layout))return;
  const stage=$('.feature-stage');
  const mobile=mobileViewport.matches;
  const displayLayout=mobile?'mobile':layout;
  const layoutChanged=stage.dataset.layout!==displayLayout;
  if(layoutChanged){stage.dataset.layout=displayLayout;stage.scrollLeft=0;}
  refreshCarouselPools(landingLayouts[layout],{mobile});
  carouselControllers.forEach((controller,index)=>{
    controller.setActive(index<carouselPools.length);
    if(layoutChanged)controller.updateAutoplay();
  });
}
function initializeLandingLayout(){
  setLandingLayout(carouselSettings.layout);
}

const categoryPageSizes=new Map();
document.addEventListener('click',async event=>{
  const target=event.target.closest('button,a');if(!target)return;
  if(target.tagName==='A'&&(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||target.target==='_blank'))return;
  if(target.matches?.('a.logo')){event.preventDefault();resetFilters();window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return;}
  if(Object.hasOwn(target.dataset,'memberSignIn')){window.Dating.openAccount();return;}
  if(target.dataset.save){toggleSave(target.dataset.save);return;}
  if(target.dataset.modalSave){toggleSave(target.dataset.modalSave);target.textContent=t(state.favorites.has(target.dataset.modalSave)?'В избранном ♥':'В избранное ♡');return;}
  if(target.dataset.event){event.preventDefault();openEvent(target.dataset.event);return;}
  if(target.dataset.catalogMore){
    const key=target.dataset.catalogMore;
    categoryPageSizes.set(key,(categoryPageSizes.get(key)||12)+12);
    if(friendshipCategories.has(key))renderFriendshipArticles();
    else if(key==='travel-top10')renderArticleCollections();
    else renderCategorySections();
    return;
  }
  if(target.dataset.category){if(target.tagName==='A')return;setCategory(target.dataset.category);return;}
  if(target.dataset.date){calendarDate=target.dataset.date;renderCalendar();return;}
  if(target.dataset.carouselStep){stepCarousel(target.closest('.feature-carousel'),Number(target.dataset.carouselStep),{manual:true});return;}
  if(target.dataset.rail){const rail=document.getElementById(target.dataset.rail);rail.scrollBy({left:Number(target.dataset.direction)*rail.clientWidth*.8,behavior:'smooth'});return;}
  if(target.dataset.copyArticle){
    const url=new URL(`#article/${target.dataset.copyArticle}`,location.href).href;
    try{await navigator.clipboard.writeText(url);toast(t('Ссылка скопирована'));}catch{toast(t('Ссылка на статью находится в адресной строке браузера'));}return;
  }
  if(target.dataset.info){
    showModal(`<div class="modal-body"><span class="modal-kicker">LIFE IN RUSSIA</span><h2>${t('О проекте и источниках')}</h2>
      <p>${t('{articles} материалов в {sections} разделах. Новости, обзоры и авторские статьи. Новые публикации добавляются через редактор администратора.',{articles:events.length,sections:categories.length})}</p>
      <p>${t('Интервью представлены как обзоры опубликованных бесед с указанием издания. Фотографии и иллюстрации сопровождаются подписями; они не выдаются за репортажные снимки. Пять иллюстраций добавлены из предоставленной владельцем сайта коллекции.')}</p>
      <p>${t('Сохраняйте статьи в избранном, ищите по тексту или выбирайте раздел. Избранное хранится в вашем браузере.')}</p></div>`);
    return;
  }
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  $('#search-panel').hidden=true;
  if(mobileViewport.matches&&header.dataset.menuOpen==='true'&&!$('#modal').open){
    setMobileMenu(false);
    mobileMenuToggle.focus();
  }
});
const mobileMenuToggle=$('#mobile-menu-toggle');
const header=$('.header');
function setMobileMenu(open){
  header.dataset.menuOpen=String(open);
  mobileMenuToggle.setAttribute('aria-expanded',String(open));
}
setMobileMenu(false);
mobileMenuToggle.hidden=false;
mobileMenuToggle.addEventListener('click',()=>{
  const open=header.dataset.menuOpen!=='true';
  if(open)$('#search-panel').hidden=true;
  setMobileMenu(open);
});
$('#header-menu').addEventListener('click',event=>{
  if(mobileViewport.matches&&event.target.closest('#main-nav a'))setMobileMenu(false);
});
$('#modal-close').addEventListener('click',closeModal);
$('#modal').addEventListener('click',event=>{if(event.target===$('#modal')){const rect=$('#modal').getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeModal();}});
$('#favorites-button').addEventListener('click',showFavorites);
$('#search-button').addEventListener('click',()=>{
  const panel=$('#search-panel');
  panel.hidden=!panel.hidden;
  if(!panel.hidden){if(mobileViewport.matches)setMobileMenu(false);$('#search-input').focus();}
});
function closeSearch(){
  state.query='';
  cancelSearch();
  $('#search-input').value='';
  $('#search-panel').hidden=true;
  render();
  $('#search-button').focus();
}
let searchTimer,searchRequest;
function cancelSearch(){
  clearTimeout(searchTimer);
  searchRequest?.abort();
  state.searchMatches=null;
  state.searchPending=false;
}
function searchArticles(){
  cancelSearch();
  if(!onlineCatalog||!state.query){render();return;}
  const request=new AbortController();
  const query=state.query;
  searchRequest=request;
  state.searchPending=true;
  render();
  searchTimer=setTimeout(async()=>{
    try{
      const response=await fetch(`${catalogURL}&q=${encodeURIComponent(query)}`,{signal:request.signal});
      if(!response.ok)throw new Error('Search unavailable');
      const {articles}=await response.json();
      if(request.signal.aborted||state.query!==query)return;
      state.searchMatches=new Set(articles.map(article=>article.id));
    }catch{/* The summaries provide a title and description fallback. */}
    finally{
      if(!request.signal.aborted&&state.query===query){state.searchPending=false;render();}
    }
  },180);
}
$('#close-search').addEventListener('click',closeSearch);
$('#close-results').addEventListener('click',closeSearch);
$('#search-input').addEventListener('input',event=>{state.query=event.target.value.trim();state.limit=14;searchArticles();});
$('#search-input').addEventListener('keydown',event=>{
  if(event.key!=='Enter'||!state.query)return;
  $('#search-panel').hidden=true;
  $('#search-results-title').focus({preventScroll:true});
  $('#search-results').scrollIntoView({block:'start'});
});
$('#sort-filter').addEventListener('change',event=>{state.sort=event.target.value;render();});
$('#reset-filters').addEventListener('click',()=>{
  Object.assign(state,{sort:'mixed',limit:14});
  $('#sort-filter').value='mixed';
  render();
});
$('#load-more').addEventListener('click',()=>{state.limit+=14;render();});
$('#calendar-next').addEventListener('click',()=>{const strip=$('#date-strip');strip.scrollBy({left:strip.clientWidth*.75,behavior:'smooth'});});
$('#date-strip').addEventListener('scroll',()=>{const strip=$('#date-strip');const first=[...strip.children].find(day=>day.getBoundingClientRect().right>strip.getBoundingClientRect().left+10);if(first)$('.month-label').textContent=new Date(`${first.dataset.date}T12:00:00`).toLocaleDateString(locale,{month:'short'}).replace('.','').toUpperCase();});
$('#benefit-button').addEventListener('click',()=>setCategory('russian'));
$('#login-button').addEventListener('click',()=>window.Dating.openAccount());
const newsletterForm=$('#newsletter-form');
const newsletterNote=$('#newsletter-note');
let newsletterConsentVersion;

async function loadNewsletterSettings(){
  try{
    const response=await fetch(`/api/newsletter/settings?lang=${language}`,{cache:'no-store'});
    if(!response.ok)throw new Error('Newsletter settings unavailable');
    const settings=await response.json();
    if(!settings.enabled)return;
    newsletterConsentVersion=settings.version;
    $('#newsletter-consent-text').textContent=settings.consent;
    $('#newsletter-advertising-text').textContent=settings.advertising;
    $('#newsletter-policy').href=settings.policyURL;
    const fields=$('#newsletter-fields');
    fields.hidden=false;
    fields.disabled=false;
    $('#newsletter-signup').hidden=false;
  }catch{/* Leave the form hidden when settings cannot load. */}
}
if(onlineCatalog)loadNewsletterSettings();
newsletterForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=newsletterForm.querySelector('button');
  if(!newsletterConsentVersion||button.disabled||!newsletterForm.reportValidity())return;
  button.disabled=true;
  newsletterNote.textContent=t('Подписываем…');
  try{
    const response=await fetch(newsletterForm.action,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:$('#email').value,language,consent:$('#newsletter-consent').checked,advertising:$('#newsletter-advertising').checked,version:newsletterConsentVersion})});
    if(response.status===400){
      const error=await response.json();
      newsletterNote.textContent=error.error==='Consent is required.'
        ? t('Обновите страницу и подтвердите согласие.') : t('Введите корректный адрес электронной почты.');
      return;
    }
    if(response.status===429){
      newsletterNote.textContent=t('Слишком много попыток. Попробуйте позже.');
      return;
    }
    if(!response.ok||!(await response.json()).pending)throw new Error('Subscription failed');
    newsletterForm.reset();
    newsletterNote.textContent=t('Если адрес ещё не подтверждён, проверьте почту и перейдите по ссылке из письма.');
  }catch{
    newsletterNote.textContent=t('Не удалось подписаться. Попробуйте ещё раз.');
  }finally{button.disabled=false;}
});
function updatePublicationCount(){
  $('#publication-count').textContent=t('Разделов: {sections} · Материалов: {articles}',{sections:categories.length,articles:events.length});
}
updatePublicationCount();renderDates();
$$('[data-carousel-step]').forEach(button=>button.setAttribute('aria-label',t(button.dataset.carouselStep==='1'?'Следующий слайд':'Предыдущий слайд')));
function recentHeadlines(articles){
  return [...articles].sort((a,b)=>articlePublicationTime(b)-articlePublicationTime(a)||a.id.localeCompare(b.id)).slice(0,12);
}
function renderHeadlines(){
  const rail=$('#headlines-rail');
  const headlines=recentHeadlines(events);
  const snapshot=JSON.stringify(headlines);
  if(categorySectionSnapshots.get('headlines')===snapshot)return;
  const previousFirst=rail.firstElementChild?.dataset.headline;
  rail.innerHTML=headlines.length?headlines.map(article=>`<div class="headline-item" data-headline="${escapeHTML(article.id)}">${card(article)}</div>`).join(''):
    `<p class="category-section-empty">${t('Новые материалы этого раздела скоро появятся.')}</p>`;
  if(previousFirst!==headlines[0]?.id)rail.scrollLeft=0;
  categorySectionSnapshots.set('headlines',snapshot);
}
function renderArticleCollections(){
$('#festival-rail').innerHTML=events.filter(article=>matchesCategory(article,'social')).map(card).join('');
const travelTopTen=events.filter(article=>matchesCategory(article,'travel-top10')&&Number.isInteger(article.topTenRank)&&article.topTenRank>=1&&article.topTenRank<=10).sort((a,b)=>a.topTenRank-b.topTenRank).slice(0,10);
$('#top-ten-section').hidden=!Object.hasOwn(categoryNames,'travel-top10');
$('#top-ten-list').innerHTML=travelTopTen.map(article=>`<li class="top-ten-item"><a class="top-ten-event" href="#article/${article.id}" data-event="${article.id}"><span class="top-ten-rank">${String(article.topTenRank).padStart(2,'0')}</span>${article.image?`<img class="top-ten-image" src="${article.image}" alt="" loading="lazy">`:''}<span class="top-ten-copy"><strong${article.language==='ru'?' lang="ru"':''}>${escapeHTML(article.title)}</strong><span class="top-ten-date">${escapeHTML(articleCategoryLabel(article))}</span><small>${t('{minutes} мин',{minutes:article.readingMinutes})}</small></span><span class="top-ten-arrow" aria-hidden="true">↗</span></a></li>`).join('');
const additionalTravel=events.filter(article=>matchesCategory(article,'travel-top10')&&!travelTopTen.includes(article));
const travelGrid=$('#top-ten-articles');
travelGrid.hidden=!additionalTravel.length;
renderCategoryGrid('travel-top10',travelGrid,additionalTravel);

}

function renderFriendshipArticles(){
  for(const [category,id] of [['dating','friendship-articles'],['parties','friendship-parties-articles'],['gatherings','friendship-meetups-articles']]){
    const grid=document.getElementById(id);
    const articles=friendshipArticles.filter(article=>{
      if(matchesCategory(article,category))return true;
      if(category!=='dating'||!article.memberOnly)return false;
      const assigned=article.categories??[article.category];
      return !assigned.some(id=>friendshipCategories.has(id)||friendshipCategories.has(taxonomyParents.get(id)));
    });
    if(!friendshipMember){
      grid.replaceChildren();
      categorySectionSnapshots.delete(category);
    }else renderCategoryGrid(category,grid,articles);
    grid.hidden=category==='dating'&&!articles.length;
    if(categoryTaxonomy){
      const section=grid.parentElement;
      if(friendshipMember)renderSubcategories(section,category,friendshipArticles);
      else section.querySelector(':scope > [data-subcategories]')?.remove();
    }
  }
}
async function refreshFriendshipArticles(){
  if(!friendshipMember||!onlineCatalog)return;
  const request=++friendshipRequest;
  try{
    const response=await fetch(`/api/friendships/articles?lang=${language}`,{cache:'no-store'});
    if(request!==friendshipRequest)return;
    if(response.status===401){await window.Dating.refreshSession();return;}
    if(!response.ok)return;
    const {articles}=await response.json();
    if(request!==friendshipRequest||!Array.isArray(articles))return;
    friendshipArticles=articles;
    renderFriendshipArticles();
    if(taxonomyParents.has(state.category)&&friendshipCategories.has(taxonomyParents.get(state.category)))scrollToCategory(state.category);
  }catch{/* Keep current results if the connection drops. */}
}
function updateFriendshipMember(user){
  friendshipMember=user;
  if(!user){
    friendshipRequest++;
    if(friendshipArticles.some(article=>article.id===activeArticle)&&$('#modal').open)closeModal();
    friendshipArticles=[];
    renderFriendshipArticles();
  }
  render();
  if(user){
    refreshFriendshipArticles();
    if(resumeMemberArticle){
      const id=resumeMemberArticle;resumeMemberArticle=null;
      if(location.hash===`#article/${id}`)openEvent(id);
    }
  }
}

function renderCategoryGrid(key,grid,articles){
  const limit=categoryPageSizes.get(key)||12;
  const visible=articles.slice(0,limit);
  const snapshot=JSON.stringify([articles.length,visible]);
  if(categorySectionSnapshots.get(key)===snapshot)return;
  grid.dataset.count=articles.length;
  const more=visible.length<articles.length?`<button class="load-more" data-catalog-more="${key}">${t('Показать ещё')} <span aria-hidden="true">↓</span></button>`:'';
  grid.innerHTML=articles.length?visible.map(article=>card(article,key==='historical-figures'?{historicalRank:article.historicalRank}:undefined)).join('')+more:`<p class="category-section-empty">${t('Новые материалы этого раздела скоро появятся.')}</p>`;
  categorySectionSnapshots.set(key,snapshot);
}

function renderCultureTopics(section){
  const {topics:cultureTopics,topicFor}=window.CultureTopics;
  const topics=section.querySelector('[data-section-links]');
  if(!topics.firstElementChild){
    const links=cultureTopics.map(({id,title,image})=>`<a class="friendships-link" href="#culture-${id}"><img src="${image}" alt="" width="200" height="200" loading="lazy" decoding="async"><span class="friendships-link-label">${escapeHTML(t(title))}</span></a>`).join('');
    const panels=cultureTopics.map(({id,title})=>`<section class="culture-topic" id="culture-${id}" aria-labelledby="culture-${id}-title"><h3 id="culture-${id}-title">${escapeHTML(t(title))}</h3><div class="category-section-grid"></div></section>`).join('');
    topics.innerHTML=`<nav class="friendships-links culture-links" aria-label="${escapeHTML(t('Подразделы культуры'))}">${links}</nav>${panels}`;
  }
  const byId=new Map(events.map(article=>[article.id,article]));
  for(const topic of cultureTopics){
    const grid=topics.querySelector(`#culture-${topic.id} .category-section-grid`);
    const articles=topic.articles.map(id=>byId.get(id)).filter(article=>article&&topicFor(article)===topic);
    renderCategoryGrid(`culture-${topic.id}`,grid,articles);
  }
}

function applyCategoryTaxonomy(config){
  if(!config?.categories||categoryTaxonomy?.revision===config.revision)return;
  categoryTaxonomy=config;
  const {categories:rows}=config;
  const activeIds=new Set(rows.map(row=>row.id));
  const memberHub=rows.some(row=>friendshipCategories.has(row.id));
  const extraViews=['all','calendar','headlines',...(memberHub?['dating']:[])];
  for(const id of Object.keys(categoryNames)){
    if(!activeIds.has(id)&&!extraViews.includes(id))delete categoryNames[id];
  }
  if(memberHub&&!activeIds.has('dating'))categoryNames.dating=originalCategoryNames.dating;
  taxonomyParents.clear();
  for(const {id,label,english,parent} of rows){
    categoryNames[id]=language==='en'?(english||t(label)):label;
    if(parent)taxonomyParents.set(id,parent);
  }
  categories.splice(0,categories.length,...rows.map(row=>row.id));
  const roots=rows.filter(({id,parent})=>!parent&&
    (!sectionlessCategories.has(id)||(!friendshipCategories.has(id)&&rows.some(row=>row.parent===id))));
  if(memberHub&&!activeIds.has('dating'))roots.push({id:'dating'});
  const rootIds=new Set(roots.map(row=>row.id));
  for(const container of $$('[data-subcategories]'))container.remove();
  for(const section of $$('[data-category-section]')){
    const id=section.dataset.categorySection;
    if(rootIds.has(id)||['calendar','headlines'].includes(id))continue;
    if(['social','travel-top10','dating'].includes(id))section.hidden=true;
    else section.remove();
  }
  for(const id of ['social','travel-top10','dating'])document.getElementById(categorySectionId(id)).hidden=!rootIds.has(id);
  $('#benefit-button').hidden=!activeIds.has('russian');
  $('.podcast-header').hidden=!activeIds.has('podcast');
  $('[data-friendship="private-parties"]').hidden=!activeIds.has('parties');
  $('[data-friendship="meetups"]').hidden=!activeIds.has('gatherings');
  const nav=$('#main-nav');
  const links=new Map([...nav.querySelectorAll('[data-category]')].map(link=>[link.dataset.category,link]));
  const sectionOrder=config.sectionOrder??['headlines','calendar',...roots.map(row=>row.id)];
  const order=['all',...sectionOrder.filter(id=>rootIds.has(id)||id==='headlines'||id==='calendar')];
  if(memberHub&&!activeIds.has('dating')&&!order.includes('dating'))order.push('dating');
  for(const id of order){
    const link=links.get(id)||document.createElement('a');
    link.classList.add('nav-item');
    link.dataset.category=id;
    link.href=`#${categorySectionId(id)}`;
    link.textContent=t(categoryNames[id]);
    nav.append(link);
    links.delete(id);
  }
  for(const link of links.values())link.remove();
  if(!Object.hasOwn(categoryNames,state.category)){
    Object.assign(state,{category:'all',friendshipView:''});
    updateCategoryLocation('all');
  }
  categorySectionSnapshots.clear();
}

function renderSubcategories(section,parent,articles){
  const children=categoryTaxonomy.categories.filter(row=>row.parent===parent);
  let container=section.querySelector(':scope > [data-subcategories]');
  if(!children.length){container?.remove();return;}
  if(!container){
    container=document.createElement('div');
    container.dataset.subcategories='';
    section.append(container);
  }
  const signature=JSON.stringify(children);
  if(container.dataset.layout!==signature){
    const originalImages=parent==='culture'?new Map(window.CultureTopics.topics.map(topic=>[`culture-${topic.id}`,topic.image])):null;
    const links=children.map(({id})=>{
      const label=escapeHTML(t(categoryNames[id]));
      const href=`#${categorySectionId(id)}`;
      const image=originalImages?.get(id);
      return image?`<a class="friendships-link" href="${href}"><img src="${image}" alt="" width="200" height="200" loading="lazy" decoding="async"><span class="friendships-link-label">${label}</span></a>`:
        `<a class="subcategory-link" href="${href}">${label}</a>`;
    }).join('');
    const panels=children.map(({id})=>`<section class="culture-topic" id="${categorySectionId(id)}" aria-labelledby="${categorySectionId(id)}-title"><h3 id="${categorySectionId(id)}-title">${escapeHTML(t(categoryNames[id]))}</h3><div class="category-section-grid"></div></section>`).join('');
    container.innerHTML=`<nav class="${originalImages?'friendships-links culture-links':'subcategory-links'}" aria-label="${escapeHTML(t('Подразделы'))}">${links}</nav>${panels}`;
    container.dataset.layout=signature;
    for(const {id} of children)categorySectionSnapshots.delete(id);
  }
  for(const {id} of children){
    const grid=container.querySelector(`#${categorySectionId(id)} .category-section-grid`);
    renderCategoryGrid(id,grid,articles.filter(article=>matchesCategory(article,id)));
  }
}

function renderCategorySections(){
  const marker=$('#category-sections'),parent=marker.parentElement;
  const existing=new Set(['social','travel-top10','dating']);
  const ordered=[];
  const order=$$('#main-nav [data-category]').map(link=>link.dataset.category).filter(category=>category!=='all');
  if(!categoryTaxonomy){
    for(const category of categories){
      if(!sectionlessCategories.has(category)&&!order.includes(category))order.push(category);
    }
  }
  for(const category of order){
    let section=document.getElementById(categorySectionId(category));
    if(category==='headlines'||category==='calendar'){
      ordered.push(section);
      continue;
    }
    if(!section){
      section=document.createElement('section');section.id=categorySectionId(category);section.className='wrap category-section';
      section.setAttribute('aria-labelledby',`${section.id}-title`);
      const otherTitle=category==='culture'?`<h3 class="culture-other-title" hidden>${escapeHTML(t('Другие материалы о культуре'))}</h3>`:'';
      const title=category==='blog'&&categoryNames.blog===originalCategoryNames.blog?'teenage girl in Russia':t(categoryNames[category]);
      section.innerHTML=`<div class="section-heading"><h2 id="${section.id}-title">${escapeHTML(title)}</h2></div>${categoryDescriptions[category]?'<p class="category-description">'+escapeHTML(t(categoryDescriptions[category]))+'</p>':''}<div data-section-links></div>${otherTitle}<div class="category-section-grid"></div>`;
    }
    section.dataset.categorySection=category;section.hidden=false;
    if(categoryTaxonomy&&!(category==='blog'&&categoryNames.blog===originalCategoryNames.blog)){
      const heading=section.querySelector('h2');
      const label=t(categoryNames[category]);
      if(heading&&heading.firstChild?.nodeType===3&&heading.firstChild.nodeValue!==label)heading.firstChild.nodeValue=label;
    }
    if(!existing.has(category)){
      let articles=events.filter(article=>matchesCategory(article,category));
      const grid=section.querySelector(':scope > .category-section-grid');
      const children=categoryTaxonomy?.categories.filter(row=>row.parent===category)||[];
      if(children.length)articles=articles.filter(article=>!children.some(row=>matchesCategory(article,row.id)));
      grid.hidden=children.length>0&&!articles.length;
      if(category==='culture'){
        if(!categoryTaxonomy){
          renderCultureTopics(section);
          articles=articles.filter(article=>!window.CultureTopics.topicFor(article));
        }else{
          const oldTopics=section.querySelector('[data-section-links]');
          if(oldTopics.firstElementChild)oldTopics.replaceChildren();
        }
        grid.hidden=!articles.length;
        const otherTitle=section.querySelector('.culture-other-title');
        otherTitle.hidden=(!children.length&&Boolean(categoryTaxonomy))||grid.hidden;
      }
      if(category==='historical-figures')articles.sort((a,b)=>(a.historicalRank??11)-(b.historicalRank??11));
      renderCategoryGrid(category,grid,articles);
    }
    if(categoryTaxonomy&&!friendshipCategories.has(category))renderSubcategories(section,category,events);
    ordered.push(section);
  }
  ordered.splice(2,0,$('#telegram-section'));
  for(let index=ordered.length-1;index>=0;index--){const next=ordered[index+1]||marker;if(ordered[index].nextElementSibling!==next)parent.insertBefore(ordered[index],next);}
}
renderArticleCollections();
renderHeadlines();
renderCategorySections();
// Header wrapping and font loading can change the space available to the grid.
function initializeFeatureViewport(){
  const header=$('.header');
  const featureStage=$('.feature-stage');
  const measure=()=>document.documentElement.style.setProperty('--site-header-height',`${header.getBoundingClientRect().height}px`);
  const updateBackToTop=()=>{
    if(!mobileViewport.matches)return;
    const pastFeature=featureStage.hidden?window.scrollY>=window.innerHeight:featureStage.getBoundingClientRect().bottom<=0;
    document.body.toggleAttribute('data-past-feature',pastFeature);
  };
  measure();
  window.addEventListener('scroll',updateBackToTop,{passive:true});
  mobileViewport.addEventListener('change',updateBackToTop);
  if('ResizeObserver' in window)new ResizeObserver(measure).observe(header);
  else window.addEventListener('resize',measure);
}
window.Dating.init({container:$('#dating-view'),openModal:showModal,closeModal,onUserChange:user=>{$('#login-button span').textContent=user?.name||user?.displayName||t('Знакомства');$('#login-button').setAttribute('aria-label',t(user?'Мой аккаунт':'Знакомства'));updateFriendshipMember(user);}});
window.Friendships.initialize($('#friendships-view'));
let initializedCatalogCarousels=false;
function startCatalogCarousels(){
  if(initializedCatalogCarousels)return;
  initializeLandingLayout();
  initializeCarousels();
  initializedCatalogCarousels=true;
}
mobileViewport.addEventListener('change',()=>{
  setMobileMenu(false);
  if(initializedCatalogCarousels)initializeLandingLayout();
});
render();renderCalendar();initializeFeatureViewport();
if(!onlineCatalog)startCatalogCarousels();
function openHashArticle(){
  const match=location.hash.match(/^#article\/([a-z0-9-]+)$/);if(match){openEvent(match[1]);return;}
  const oldFriendship={'#concerts-section':'private-parties','#section-parties':'private-parties','#section-gatherings':'meetups','#category/parties':'private-parties','#category/gatherings':'meetups'}[location.hash];
  if(oldFriendship)history.replaceState(null,'',`#friendships/${oldFriendship}`);
  const friendship=location.hash.match(/^#friendships\/(dating|public-chat|private-parties|meetups|marriages)$/);
  if(friendship){
    const id=friendship[1];if($('#modal').open)closeModal();
    Object.assign(state,{category:'dating',friendshipView:id});
    render();
    if(!friendshipMember){scrollToCategory('dating');return;}
    const panel={dating:'#dating-panel','private-parties':'#friendship-parties',meetups:'#friendship-meetups'}[id];
    if(panel)$(panel).scrollIntoView({behavior:'instant',block:'start'});
    else{
      setCategory('friendships');
      const title=$(`[data-friendship="${id}"] .friendships-link-label`).textContent;
      showModal(`<div class="modal-body friendships-pending"><h2>${escapeHTML(title)}</h2><p>${t('Ссылка скоро появится.')}</p><a class="friendships-back" href="#friendships-section">${t('Вернуться в раздел «Дружба»')}</a></div>`);
      $('#modal-content .friendships-back').addEventListener('click',closeModal);
    }
    return;
  }
  if(location.hash==='#home'){if($('#modal').open)closeModal();setCategory('all');return;}
  const legacyCulture=location.hash.slice(1);
  if(legacyCulture.startsWith('culture-')&&taxonomyParents.get(legacyCulture)==='culture'){
    if($('#modal').open)closeModal();
    setCategory(legacyCulture);
    return;
  }
  const section=location.hash.match(/^#(section-[a-z0-9-]+|calendar-section|festivals-section|concerts-section|top-ten-section|friendships-section)$/);
  if(section){const category=section[1]==='calendar-section'?'calendar':section[1]==='section-headlines'?'headlines':section[1]==='friendships-section'?'dating':categories.find(id=>categorySectionId(id)===section[1]);if(category){if($('#modal').open)closeModal();setCategory(category);}return;}
  const category=location.hash.match(/^#category\/([a-z0-9-]+)$/);if(category&&(category[1]==='friendships'||Object.hasOwn(categoryNames,category[1]))){if($('#modal').open)closeModal();setCategory(category[1]);}
}
window.addEventListener('hashchange',openHashArticle);openHashArticle();
// Count daily unique visitors only when the site is served over HTTP.
// Establish the visitor cookie before sending section observations.
async function initializeVisitorTracking() {
  if(window.self!==window.top||!onlineCatalog)return;
  const sections=[...document.querySelectorAll('[data-analytics-section]')];
  let trackedDay='';
  let starting=false;
  let observer;
  let seen=new Set();
  let pending=new Set();
  const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const record=async section=>{
    const response=await fetch('/api/analytics/visit',{method:'POST',credentials:'same-origin',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({section})});
    if(!response.ok)throw new Error('Visitor tracking unavailable');
  };
  const start=async()=>{
    if(document.visibilityState==='hidden'||starting||trackedDay===day())return;
    starting=true;
    try {
      await record('site');trackedDay=day();seen=new Set();pending=new Set();observer?.disconnect();
      if('IntersectionObserver' in window){
        observer=new IntersectionObserver(entries=>entries.forEach(async entry=>{
          const id=entry.target.dataset.analyticsSection;
          if(!entry.isIntersecting||entry.intersectionRatio<.1||seen.has(id)||pending.has(id))return;
          pending.add(id);
          try{await record(id);seen.add(id);observer.unobserve(entry.target);}catch{/* Tracking must not interrupt the website. */}finally{pending.delete(id);}
        }),{threshold:[.1]});
        sections.forEach(section=>observer.observe(section));
      }else{
        await record('home');
      }
    }catch{/* The public page remains usable if analytics is unavailable. */}
    finally{starting=false;}
  };
  document.addEventListener('visibilitychange',start);
  setInterval(start,60000);
  await start();
}
initializeVisitorTracking();

// Telegram previews link to the original public channel post.
async function refreshTelegramFeed(){
  if(!['http:','https:'].includes(location.protocol)||document.hidden)return;
  try{
    const response=await fetch('/api/telegram/posts');if(!response.ok)return;
    const feed=await response.json();
    if(!feed.configured){$('#telegram-section').hidden=true;return;}
    $('#telegram-section').hidden=false;
    const channelLink=$('#telegram-channel-link');
    const validLink=value=>{try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='t.me';}catch{return false;}};
    channelLink.hidden=!feed.channel||!validLink(feed.channel.url);
    if(!channelLink.hidden)channelLink.href=feed.channel.url;
    const posts=feed.posts.filter(post=>validLink(post.url));
    $('#telegram-feed-status').textContent=t(posts.length?'Новые публикации с прямыми ссылками на оригинал.':'Новые публикации канала появятся здесь.');
    $('#telegram-grid').innerHTML=posts.slice(0,12).map(post=>`<article class="telegram-card"><span class="section-kicker">TELEGRAM · ${escapeHTML(new Date(post.publishedAt).toLocaleDateString(locale))}</span><h3><a href="${escapeHTML(post.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(post.title)}</a></h3>${post.description?`<p>${escapeHTML(post.description)}</p>`:''}<a class="article-read" href="${escapeHTML(post.url)}" target="_blank" rel="noopener noreferrer">${t('Читать в Telegram ↗')}</a></article>`).join('');
  }catch{/* Keep the last successfully loaded feed when the network is unavailable. */}
}
refreshTelegramFeed();
setInterval(refreshTelegramFeed,30000);
document.addEventListener('visibilitychange',refreshTelegramFeed);

let publishedArticlesSnapshot;
let catalogETag;
let catalogRequestPending=false;
let catalogRefreshQueued=false;
async function refreshPublishedArticles({response:initial,force=false}={}){
  if(!onlineCatalog||document.hidden)return;
  if(catalogRequestPending){catalogRefreshQueued ||= force;return;}
  catalogRequestPending=true;
  try{
    const response=initial?await initial:await fetch(catalogURL,{cache:'no-store',headers:catalogETag?{'If-None-Match':catalogETag}:{}});
    if(!response?.ok)return;
    const data=await response.json();if(!Array.isArray(data.articles))return;
    catalogETag=response.headers.get('ETag');
    const snapshot=JSON.stringify([data.taxonomy?.revision,data.articles]);if(snapshot===publishedArticlesSnapshot)return;
    applyCategoryTaxonomy(data.taxonomy);
    const first=publishedArticlesSnapshot===undefined;
    const current=activeArticle&&events.find(article=>article.id===activeArticle);
    publishedArticlesSnapshot=snapshot;
    events.length=0;
    for(const article of data.articles)events.push(article);
    mixedArticles.length=0;
    for(const article of mixArticles())mixedArticles.push(article);
    updatePublicationCount();
    for(const id of state.favorites)if(!events.some(article=>article.id===id))state.favorites.delete(id);
    renderArticleCollections();renderHeadlines();renderCategorySections();renderCalendar();renderFriendshipArticles();
    if(state.query)searchArticles();else render();
    if(initializedCatalogCarousels)initializeLandingLayout();
    else {await initialCarouselConfig;startCatalogCarousels();}
    if(first&&!activeArticle&&!state.friendshipView){
      if(state.category!=='all')scrollToCategory(state.category);
      else if(location.hash.startsWith('#section-')||location.hash.startsWith('#category/')||location.hash.startsWith('#culture-'))openHashArticle();
    }
    const active=events.find(article=>article.id===activeArticle);
    if(current&&!active)closeModal();
    if(current&&active&&current.updatedAt!==active.updatedAt)openEvent(active.id,{reload:true});
  }catch{/* Keep the current articles if the server is temporarily unavailable. */}
  finally{
    catalogRequestPending=false;
    if(catalogRefreshQueued){
      catalogRefreshQueued=false;
      refreshPublishedArticles();
    }
  }
}
if(onlineCatalog){
  refreshPublishedArticles({response:initialCatalogRequest});
  setInterval(refreshPublishedArticles,120000);
  const retryInitial=setInterval(()=>{
    if(publishedArticlesSnapshot!==undefined){clearInterval(retryInitial);return;}
    refreshPublishedArticles();
  },10000);
  document.addEventListener('visibilitychange',()=>{refreshPublishedArticles();if(!document.hidden)window.Dating.refreshSession();});
  window.addEventListener('pageshow',event=>{if(event.persisted)refreshPublishedArticles();});
}

// New publications are pushed to open pages; polling remains a reconnection fallback.
if(onlineCatalog&&'EventSource' in window){
  let opened=false;
  const articleUpdates=new EventSource('/api/articles/stream');
  articleUpdates.addEventListener('open',()=>{
    if(opened){refreshPublishedArticles({force:true});refreshCarouselConfig();}
    opened=true;
  });
  articleUpdates.addEventListener('articles-changed',()=>{refreshPublishedArticles({force:true});refreshFriendshipArticles();});
  articleUpdates.addEventListener('carousel-config-changed',()=>refreshCarouselConfig());
}

let carouselConfigRequest=0;
async function refreshCarouselConfig(){
  if(!['http:','https:'].includes(location.protocol)||document.hidden)return;
  const request=++carouselConfigRequest;
  try{
    const response=await fetch('/api/carousels');if(!response.ok)return;
    const {config}=await response.json();
    if(request!==carouselConfigRequest||config?.version!==2||!Object.hasOwn(landingLayouts,config.layout)||config.layouts?.[config.layout]?.length!==landingLayouts[config.layout])return;
    if(JSON.stringify(config)===JSON.stringify(carouselSettings))return;
    carouselSettings=config;
    $('#podcast-live').hidden=config.podcastLive!==true;
    if(initializedCatalogCarousels){
      setLandingLayout(config.layout);
      carouselControllers.forEach((controller,id)=>controller.applySettings(window.CarouselModel.settingsFor(id,config)));
    }
  }catch{/* Keep the last settings while the connection is unavailable. */}
}
const initialCarouselConfig=refreshCarouselConfig();
setInterval(refreshCarouselConfig,120000);
document.addEventListener('visibilitychange',refreshCarouselConfig);
