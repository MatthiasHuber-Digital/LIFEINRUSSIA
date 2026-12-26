'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {BACKUP_CATEGORY,CATEGORIES,DEFAULT_TAXONOMY,ROOT_ORDER,prefillEnglish,defaultSectionOrder,normalizeSectionOrder,MEMBER_CATEGORIES,normalizeTaxonomy,legacySubcategory,memberCategory}=require('./category-taxonomy.cjs');
const {placementChanges,revisions,withRank}=require('./assets/top-ten.js');
const {previousPictures,savedOnlyCovers}=require('./article-illustrations.cjs');
const TOP_TEN_FIELDS = {'travel-top10':'topTenRank','historical-figures':'historicalRank'};
function isFriendshipArticle(article){return article.memberOnly===true||(article.categories??[article.category]).some(category=>MEMBER_CATEGORIES.has(category));}
const formerCalendarCategories=new Map([
 ['science-day-calendar','science'],
 ['bookfair-december','culture'],
 ['arbat-composers','culture']
]);
const originalCategoryCovers=new Map([
 ['games-chess-checkmate-stalemate','assets/museum.jpg'],
 ['games-russian-draughts-captures','assets/art.jpg'],
 ['games-tetris-moscow-origins','assets/editorial/historic-moscow.jpg'],
 ['historical-figures-shukhov-engineer','assets/city.jpg'],
 ['historical-figures-kollontai-diplomacy','assets/editorial/historic-moscow.jpg'],
 ['sports-orienteering-route-choice','assets/editorial/illustrated-map.jpg'],
 ['sports-figure-skating-protocol','assets/festival.jpg'],
 ['family-recording-oral-history','assets/restaurant.jpg'],
 ['family-reading-together','assets/theatre.jpg'],
 ['gatherings-urban-sketching-meetup','assets/city.jpg'],
 ['gatherings-choir-first-rehearsal','assets/concert.jpg'],
 ['podcasts-zakat-imperii-listening','assets/editorial/historic-moscow.jpg'],
 ['podcasts-rozental-gildenstern-listening','assets/jazz.jpg'],
 ['education-spo-college-open-day','assets/city.jpg'],
 ['education-neb-search-student-project','assets/theatre.jpg'],
 ['cartoons-hedgehog-fog-close-reading','assets/cinema.jpg'],
 ['cartoons-tatarsky-clay-animation','assets/art.jpg']
]);
const sharedEditorialCovers=new Map(Object.entries({
 'assets/city.jpg':['india-moscow-dialogue','key-rate-october','inflation-explained','sbp-everyday','daily-movement'],
 'assets/concert.jpg':['vietnam-cultural-days'],
 'assets/museum.jpg':['mmoma-art-night','hermitage-volunteers','tretyakov-first-visit','petrova-museum','bookfair-december','education-learning-paths'],
 'assets/art.jpg':['digital-ruble-start','polite-russian','science-day-calendar','ariadna-applied','nica-commissioning','space-radiobiology'],
 'assets/festival.jpg':['sports-gto-first-orientation'],
 'assets/editorial/illustrated-map.jpg':['baikal-reading','kazan-dialogue'],
 'assets/jazz.jpg':['arbat-composers','podcasts-listening-russia','gatherings-library-club-first-visit'],
 'assets/editorial/historic-moscow.jpg':['vladimir-suzdal','historical-figures-editorial-ten'],
 'assets/editorial/russian-puzzle.jpg':['zgirovskaya-language','pushkin-online'],
 'assets/cathedral-generated.png':['kizhi-wood','sergius-lavra'],
 'assets/restaurant.jpg':['salt-awareness','blini-regional','pelmeni-history','samovar-table','dating-museum-conversation']
}).flatMap(([image,ids])=>ids.map(id=>[id,image])));
function fail(message,status=400){const error=new Error(message);error.status=status;throw error;}
function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;}
function text(value,max,name){if(typeof value!=='string'||value.length>max)fail(`${name} is too long or invalid.`);return value.trim();}
function articlePictures(article){
 if(article.video&&!article.video.thumbnail)return [];
 return Array.isArray(article.images)&&article.images.length?article.images:article.image?[{
  image:article.image,imageAlt:article.imageAlt,imageCaption:article.imageCaption,imageFit:article.imageFit,
  ...(article.video?.thumbnail?{imageChecksum:article.imageChecksum,width:article.width,height:article.height,variants:article.variants,imageId:article.imageId}:{})
 }]:[];
}
function createArticleStore({dataDirectory,rootDirectory=__dirname,now=()=>new Date(),onPublishedChange=()=>{},persistence,mediaStore,videoStore}={}){
 const directory=dataDirectory||path.join(__dirname,'.data');const file=path.join(directory,'articles.json');
 const seed=JSON.parse(fs.readFileSync(path.join(rootDirectory,'assets/articles.js'),'utf8').match(/window\.siteArticles\s*=\s*(\[[\s\S]*\]);?\s*$/)[1]);
 const saved=persistence?persistence.initial:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
 let taxonomy=saved?.taxonomy?prefillEnglish(saved.taxonomy):DEFAULT_TAXONOMY;
 if(!taxonomy.sectionOrder)taxonomy={...taxonomy,sectionOrder:defaultSectionOrder(taxonomy.categories)};
 const publishSeed=article=>({...article,status:'published',author:article.author||'Life in Russia',updatedAt:`${article.publishedAt}T00:00:00.000Z`});
 let articles=saved?saved.articles:seed.map(publishSeed);
 if(!Array.isArray(articles))throw new Error('Invalid article storage');
 // Add the new collection once without replacing editor changes or restoring later deletions.
 const importedCollections=new Set(Array.isArray(saved?.importedCollections)?saved.importedCollections:[]);
 const travelCollection='travel-top10-2026-11-14';
 let importedTravelCollection=false;
 if(!importedCollections.has(travelCollection)){
  if(saved){
   const existingIds=new Set(articles.map(article=>article.id));
   articles=[...articles,...seed.filter(article=>Number.isInteger(article.topTenRank)&&!existingIds.has(article.id)).map(publishSeed)];
   importedTravelCollection=true;
  }
  importedCollections.add(travelCollection);
 }
 // Populate existing destination popups once; retain editor galleries and removals.
 const galleryCollection='travel-top10-galleries-2026-11-14';
 let importedPhotoGalleries=false;
 if(!importedCollections.has(galleryCollection)){
  const destinationGalleries=new Map(seed.filter(article=>article.topTenRank&&article.images?.length>1).map(article=>[article.id,article]));
  articles=articles.map(article=>{
   const original=destinationGalleries.get(article.id);
   if(!original||Array.isArray(article.images)||![original.image,previousPictures[article.id]?.[0]].includes(article.image))return article;
   const cover={image:article.image,imageAlt:article.imageAlt||article.title,imageCaption:article.imageCaption||'',imageFit:article.imageFit||'cover'};
   return {...article,images:[cover,...original.images.slice(1)]};
  });
  importedCollections.add(galleryCollection);
  importedPhotoGalleries=Boolean(saved);
 }
 // Older editor publications had only a day. Infer their instant once, then freeze it.
 let inferredPublication=false;
 let migrated=articles.map(article=>{
  if(article.status!=='published'||typeof article.id!=='string'||!article.id.startsWith('article-')||Object.hasOwn(article,'publishedTimestamp')||!validDate(article.publishedAt))return article;
  const editedAt=typeof article.updatedAt==='string'?Date.parse(article.updatedAt):NaN;
  const compatible=Number.isFinite(editedAt)&&new Date(editedAt).toISOString().slice(0,10)===article.publishedAt;
  inferredPublication=true;
  return {...article,publishedTimestamp:compatible?new Date(editedAt).toISOString():`${article.publishedAt}T00:00:00.000Z`,publishedTimestampInferred:true};
 });
 // Retired categories keep their articles and publication history in News.
 const economyCollection='economy-to-news-2026-11-14';
 let retiredEconomy=false;
 if(!importedCollections.has(economyCollection)){
  migrated=migrated.map(article=>{
   if(article.category!=='economy')return article;
   const previousRevision=Date.parse(article.updatedAt);
   const updatedAt=new Date(Math.max(now().getTime(),Number.isFinite(previousRevision)?previousRevision+1:0)).toISOString();
   return {...article,category:'news',updatedAt};
  });
  importedCollections.add(economyCollection);
  retiredEconomy=Boolean(saved);
 }
 // Ranked destination guides have their own category, distinct from Travel.
 const travelCategoryCollection='travel-top10-category-2026-11-14';
 let movedTravelCategory=false;
 if(!importedCollections.has(travelCategoryCollection)){
  migrated=migrated.map(article=>{
   if(article.category!=='travel'||!Number.isInteger(article.topTenRank))return article;
   const previousRevision=Date.parse(article.updatedAt);
   const updatedAt=new Date(Math.max(now().getTime(),Number.isFinite(previousRevision)?previousRevision+1:0)).toISOString();
   return {...article,category:'travel-top10',updatedAt};
  });
  importedCollections.add(travelCategoryCollection);
  movedTravelCategory=Boolean(saved);
 }
 // Import each category edition once, preserving existing editorial work.
 let importedCategoryContent=false;
 for(const contentCollection of ['category-content-2026-11-14','category-article-minimum-2026','travel-guides-2026-12-05']){
  if(importedCollections.has(contentCollection))continue;
  const categoryContent=seed.filter(article=>article.collection===contentCollection);
  if(!categoryContent.length)continue;
  if(saved){const existingIds=new Set(migrated.map(article=>article.id));migrated=[...migrated,...categoryContent.filter(article=>!existingIds.has(article.id)).map(publishSeed)];}
  importedCollections.add(contentCollection);
  importedCategoryContent=Boolean(saved);
 }
 // Replace the known edition's pictures in both JSON and PostgreSQL libraries.
 const illustrationCollection='original-article-illustrations';
 let replacedArticlePictures=false;
 if(!importedCollections.has(illustrationCollection)){
  const editions=new Map(seed.map(article=>[article.id,articlePictures(article)]));
  for(const [id,picture] of Object.entries(savedOnlyCovers))editions.set(id,[picture]);
  migrated=migrated.map(article=>{
   const illustrations=editions.get(article.id);
   const originals=previousPictures[article.id];
   if(!illustrations||!originals||article.video)return article;
   const replacements=new Map(originals.map((image,index)=>[image,illustrations[index]]));
   const previousStock=originalCategoryCovers.get(article.id)||sharedEditorialCovers.get(article.id);
   const importedUpload=originals[0].match(/^\/api\/uploads\/([a-f0-9-]{36})\./);
   const priorCovers=[originals[0]];
   if(previousStock)priorCovers.push(previousStock);
   if(importedUpload)priorCovers.push(`/media/${importedUpload[1]}/1280.webp`);
   for(const image of priorCovers)replacements.set(image,illustrations[0]);
   const photos=articlePictures(article);
   const images=photos.map(photo=>replacements.get(photo.image)||photo);
   if(images.every((photo,index)=>photo===photos[index]))return article;

   const replacedCover=photos[0]!==images[0];
   const tookOutCover=photos.some(photo=>priorCovers.includes(photo.image));
   const tookOutGallery=photos.some(photo=>originals.slice(1).includes(photo.image));
   const sources=(article.sources||[]).filter(({publisher})=>
    !(tookOutCover&&/^(?:Фото(?: обложки)?|Лицензия (?:обложки|фотографии)) · /.test(publisher))&&
    !(tookOutGallery&&/^(?:Фото|Лицензия) галереи · /.test(publisher)));
   const previousRevision=Date.parse(article.updatedAt);
   const updatedAt=new Date(Math.max(now().getTime(),Number.isFinite(previousRevision)?previousRevision+1:0)).toISOString();
   const updated={...article,...(article.images?.length?{images}:{}),sources,updatedAt};
   if(replacedCover){
    for(const field of ['imageChecksum','imageId','width','height','variants'])delete updated[field];
    Object.assign(updated,images[0]);
   }
   return updated;
  });
  importedCollections.add(illustrationCollection);
  replacedArticlePictures=Boolean(saved);
 }
 let movedCalendarArticles=false;
 migrated=migrated.map(article=>{
  if(article.category!=='calendar')return article;
  const previousRevision=Date.parse(article.updatedAt);
  const updatedAt=new Date(Math.max(now().getTime(),Number.isFinite(previousRevision)?previousRevision+1:0)).toISOString();
  movedCalendarArticles=true;
  return {...article,category:formerCalendarCategories.get(article.id)||'social',showInCalendar:true,updatedAt};
 });
 let movedHeadlineArticles=false;
 migrated=migrated.map(article=>{
  if(article.category!=='headlines'&&!article.categories?.includes('headlines'))return article;
  const toNews=category=>category==='headlines'?'news':category;
  const category=toNews(article.category);
  const categories=article.categories?[...new Set([category,...article.categories.map(toNews)])]:undefined;
  const previousRevision=Date.parse(article.updatedAt);
  const updatedAt=new Date(Math.max(now().getTime(),Number.isFinite(previousRevision)?previousRevision+1:0)).toISOString();
  movedHeadlineArticles=true;
  return {...article,category,...(categories?{categories}:{}),updatedAt};
 });
 if(!saved?.taxonomy){
  migrated=migrated.map(article=>{
   const child=legacySubcategory(article);
   return child?{...article,categories:[...new Set([...(article.categories??[article.category]),child])]}:article;
  });
 }
 let pending=Promise.resolve();
 let publicMedia,memberMedia;
 function setArticles(next){
  articles=next;publicMedia=new Set();memberMedia=new Set();
  for(const article of articles){
   if(article.status!=='published'||article.category===BACKUP_CATEGORY)continue;
   const media=isFriendshipArticle(article)?memberMedia:publicMedia;
   if(article.image)media.add(article.image);
   if(article.video)media.add(article.video.src);
   for(const photo of articlePictures(article)){
    media.add(photo.image);
    for(const variant of photo.variants||[])media.add(variant.image);
   }
  }
 }
 setArticles(migrated);
 if(!persistence&&(inferredPublication||importedTravelCollection||importedPhotoGalleries||retiredEconomy||movedTravelCategory||importedCategoryContent||replacedArticlePictures||movedCalendarArticles||movedHeadlineArticles||(saved&&!saved.taxonomy)))persist(migrated);
 function snapshot(next=articles,nextTaxonomy=taxonomy){return structuredClone({version:1,importedCollections:[...importedCollections],articles:next,taxonomy:nextTaxonomy});}
 function persist(next,change,nextTaxonomy=taxonomy){
  const apply=()=>{taxonomy=nextTaxonomy;setArticles(next);};
  if(persistence)return persistence.commit(change).then(apply);
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const temp=path.join(directory,`.articles-${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(temp,JSON.stringify(snapshot(next,nextTaxonomy)),{mode:0o600});fs.renameSync(temp,file);apply();
 }
 function runWrite(operation){
  if(!persistence)return operation();
  const result=pending.then(operation);
  pending=result.catch(()=>{});
  return result;
 }
 function isPublicMedia(url){return publicMedia.has(url);}
 function notifyPublishedChange(){try{onPublishedChange();}catch{/* A disconnected update listener must not invalidate a saved article. */}}
 function list(admin=false){
  return articles.filter(article=>admin||(article.status==='published'&&article.category!==BACKUP_CATEGORY)).map(article=>{
   const copy=structuredClone(article);
   if(!admin){delete copy.createdByAdmin;delete copy.updatedByAdmin;}
   return copy;
  });
 }
 function getTaxonomy(){const {revision,categories,sectionOrder}=taxonomy;return structuredClone({revision,categories,sectionOrder});}
 function categorySettings(){return {taxonomy:getTaxonomy(),protectedCategories:[...(taxonomy.protectedIds??ROOT_ORDER)],originalCategories:[...ROOT_ORDER],backupCount:backupCount()};}
 function checkTaxonomyRevision(input){
  if(input?.revision!==taxonomy.revision)fail('Categories changed in another window. Reload them before saving.',409);
 }
 function unprotectCategory(input,authorize){return runWrite(()=>{
  if(!authorize())fail('Authentication required',401);
  checkTaxonomyRevision(input);
  const protectedIds=taxonomy.protectedIds??ROOT_ORDER;
  if(!protectedIds.includes(input.id))fail('This category is already unprotected.',409);
  const nextTaxonomy={...taxonomy,revision:taxonomy.revision+1,protectedIds:protectedIds.filter(id=>id!==input.id)};
  const result=persist(articles,{taxonomy:nextTaxonomy,categoryChanges:[]},nextTaxonomy);
  const finish=()=>{notifyPublishedChange();return categorySettings();};
  return persistence?result.then(finish):finish();
 });}

 function categoryLabels(){return Object.fromEntries(taxonomy.categories.map(({id,label})=>[id,label]));}
 function backupCount(){return articles.filter(article=>article.category===BACKUP_CATEGORY).length;}
 function saveTaxonomy(input,confirmSubcategoryDeletion=()=>fail('Enter your current password.')){return runWrite(()=>{
  checkTaxonomyRevision(input);
  const categories=normalizeTaxonomy(input.categories,taxonomy.protectedIds??ROOT_ORDER);
  const sectionOrder=normalizeSectionOrder(input.sectionOrder,categories,taxonomy.sectionOrder);
  const previous=new Map(taxonomy.categories.map(item=>[item.id,item]));
  const validIds=new Set(categories.map(item=>item.id));
  if(taxonomy.categories.some(item=>item.parent!==null&&!validIds.has(item.id)))confirmSubcategoryDeletion();
  const roots=new Map(categories.filter(item=>item.parent===null).map(item=>[item.id,item]));
  const orderedRoots=sectionOrder.filter(id=>roots.has(id)).map(id=>roots.get(id)).values();
  const orderedCategories=categories.map(item=>item.parent===null?orderedRoots.next().value:item);
  const nextTaxonomy={...taxonomy,revision:taxonomy.revision+1,categories:orderedCategories,sectionOrder};
  const removed=new Set([...previous.keys()].filter(id=>!validIds.has(id)));
  const categoryChanges=[];
  const next=articles.map(article=>{
   const assigned=article.categories??[article.category];
   const remaining=assigned.filter(id=>!removed.has(id));
   const inherited=remaining.some(id=>memberCategory(categories,id)&&!MEMBER_CATEGORIES.has(id));
   if(remaining.length===assigned.length&&(!inherited||isFriendshipArticle(article)))return article;
   const revised=[...new Set(remaining.length?remaining:[BACKUP_CATEGORY])];
   const revision=Date.parse(article.updatedAt);
   const updatedAt=new Date(Math.max(now().getTime(),Number.isFinite(revision)?revision+1:0)).toISOString();
   const updated={...article,category:revised[0],categories:revised,updatedAt};
   if(isFriendshipArticle(article)||inherited)updated.memberOnly=true;
   categoryChanges.push(updated);
   return updated;
  });
  const result=persist(next,{taxonomy:nextTaxonomy,categoryChanges},nextTaxonomy);
  const finish=()=>{notifyPublishedChange();return categorySettings();};
  return persistence?result.then(finish):finish();
 });}
 function rankedArticle(category,field,rank,except,records){
  return records.find(item=>item.id!==except&&item.status==='published'&&item[field]===rank&&(item.categories??[item.category]).includes(category));
 }
 function withRankRevision(article){
  const updatedAt=new Date(Math.max(now().getTime(),Date.parse(article.updatedAt||0)+1)).toISOString();
  return {...article,updatedAt};
 }
 function confirmRankingChange(records,category,field,rank,sourceId,placement,replaceId,replaceUpdatedAt){
  const places=Array.from({length:10},(_,index)=>rankedArticle(category,field,index+1,sourceId,records));
  const occupant=places[rank-1];
  if(placement!=null){
   if(!['up','down','replace'].includes(placement.strategy))fail('Choose how to handle the occupied place.');
   const changes=placementChanges(places,rank,placement.strategy);
   if(JSON.stringify(revisions(changes))===JSON.stringify(placement.expected))return changes;
  }else if((occupant?.id??null)===(replaceId??null)&&(replaceUpdatedAt===undefined||occupant?.updatedAt===replaceUpdatedAt)){
   return placementChanges(places,rank,'replace');
  }
  fail('This Top 10 place has changed. Review the current places and try again.',409);
 }
 function prepareTopTenMove(records,{category,from,to,articleId,replaceId,updatedAt,replaceUpdatedAt,placement}={}){
  const field=Object.hasOwn(TOP_TEN_FIELDS,category)?TOP_TEN_FIELDS[category]:null;
  if(!field||![from,to].every(rank=>Number.isInteger(rank)&&rank>=1&&rank<=10)||from===to||typeof articleId!=='string')fail('Choose two different Top 10 places.');
  const source=rankedArticle(category,field,from,undefined,records);
  if(source?.id!==articleId||source.updatedAt!==updatedAt)fail('This Top 10 place has changed. Review the current places and try again.',409);
  const affected=confirmRankingChange(records,category,field,to,articleId,placement,replaceId,replaceUpdatedAt);
  return [withRank(source,field,to),...affected.map(({article,rank})=>withRank(article,field,rank))];
 }
 function save(input,id,administrator){return runWrite(()=>saveArticle(input,id,administrator));}
 function saveArticle(input,id,administrator){
  const previous=id?articles.find(article=>article.id===id):null;if(id&&!previous)fail('Article not found.',404);
  if(previous&&input.updatedAt!==previous.updatedAt)fail('This article changed in another window. Reload it before saving.',409);
  const title=text(input.title??'',180,'Title');
  let selected=Object.hasOwn(input,'categories')?input.categories:previous?.categories?.slice(1)??[];
  let category=input.category??(Array.isArray(input.categories)?input.categories[0]:undefined)??previous?.category;
  const toBackup=Boolean(previous&&Array.isArray(input.categories)&&!input.categories.length&&!input.category);
  const validIds=new Set(taxonomy.categories.map(item=>item.id));
  if(toBackup){category=BACKUP_CATEGORY;selected=[];}
  else if(!validIds.has(category))fail('Choose a primary category.');
  if(!Array.isArray(selected)||selected.length>validIds.size||selected.some(value=>!validIds.has(value)))fail('Choose valid article categories.');
  const categories=[...new Set([category,...selected])];
  const status=input.status;if(!['draft','published'].includes(status))fail('Choose draft or published.');
  const ranks={};
  const moves=input.topTenMoves??[];
  if(!Array.isArray(moves))fail('Choose two different Top 10 places.');
  let rankingArticles=articles;
  const rankEdits=new Map();
  for(const move of moves){
   if(!move||typeof move!=='object')fail('Choose two different Top 10 places.');
   for(const changed of prepareTopTenMove(rankingArticles,move))rankEdits.set(changed.id,changed);
   rankingArticles=articles.map(item=>rankEdits.get(item.id)??item);
  }
  const projectedArticle=rankEdits.get(id)??previous;
  for(const [rankCategory,field] of Object.entries(TOP_TEN_FIELDS)){
   const rank=Object.hasOwn(input,field)?input[field]:projectedArticle?.[field];
   if(!categories.includes(rankCategory))continue;
   if(rank==null&&projectedArticle?.[field]==null&&(previous?.categories??[previous?.category]).includes(rankCategory))continue;
   if(!Number.isInteger(rank)||rank<1||rank>10)fail('Choose a Top 10 place from 1 to 10.');
   ranks[field]=rank;
   if(status!=='published')continue;
   const affected=confirmRankingChange(rankingArticles,rankCategory,field,rank,id,input.topTenPlacements?.[field],input.replaceTopTen?.[field]);
   for(const {article,rank} of affected){
    rankEdits.set(article.id,withRank(rankEdits.get(article.id)??article,field,rank));
   }
  }
  const body=text(input.content??'',60000,'Article text').split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean);
  if(status==='published'&&(title.length<3||body.join(' ').length<20))fail('Add a title and article text before publishing.');
  const description=text(input.description??'',600,'Summary')||Array.from(body[0]||'').slice(0,180).join('');
  const author=text(input.author??'Life in Russia',100,'Author')||'Life in Russia';
  const requestedVideo=Object.hasOwn(input,'video')?input.video:previous?.video;
  let video;
  if(requestedVideo!=null){
   if(typeof requestedVideo!=='object'||Array.isArray(requestedVideo)||typeof requestedVideo.src!=='string')fail('Choose one uploaded video.');
   const uploaded=videoStore?.lookup(requestedVideo.src);
   if(!uploaded)fail('Choose one uploaded video.');
   if(articles.some(article=>article.id!==id&&article.video?.src===uploaded.src))fail('This video is already used by another article.',409);
   const thumbnail=Object.hasOwn(requestedVideo,'thumbnail')?requestedVideo.thumbnail:(previous?.video?.src===uploaded.src?previous.video.thumbnail:'');
   if(thumbnail!=null&&typeof thumbnail!=='string')fail('Choose a valid video thumbnail.');
   video={...uploaded,...(thumbnail?{thumbnail}:{})};
  }
  const previousPhoto=previous?.video?null:previous;
  const legacyImage={image:input.image||previousPhoto?.image,imageAlt:input.imageAlt??previousPhoto?.imageAlt??title,imageCaption:input.imageCaption??previousPhoto?.imageCaption??'',imageFit:input.imageFit??previousPhoto?.imageFit};
  const suppliedImages=Object.hasOwn(input,'images')?input.images:!video&&legacyImage.image?[legacyImage,...(previousPhoto?.images?.slice(1)||[])]:[];
  if(!Array.isArray(suppliedImages)||suppliedImages.length>5)fail('Choose up to five article pictures.');
  if(video&&(suppliedImages.length||input.image))fail('Choose a video or article pictures.');
  const normalizePhoto=photo=>{
   if(!photo||typeof photo!=='object'||Array.isArray(photo))fail('Choose a valid article picture.');
   const image=photo.image;
   if(typeof image!=='string')fail('Choose an uploaded image.');
   const managed=image.startsWith('/media/')?mediaStore?.lookup(image):null;
   const legacy=/^assets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/.test(image)||/^\/api\/uploads\/[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(image);
   if(!legacy&&(!managed||managed.image!==image))fail('Choose an uploaded image.');
   const metadata=managed?{imageChecksum:managed.imageChecksum,width:managed.width,height:managed.height,variants:managed.variants,imageId:managed.imageId}:{};
   return {image,imageAlt:text(photo.imageAlt||title,300,'Image description'),imageCaption:text(photo.imageCaption??'',600,'Image caption'),imageFit:photo.imageFit==='contain'?'contain':'cover',...metadata};
  };
  const images=suppliedImages.map(normalizePhoto);
  const customThumbnail=video?.thumbnail?normalizePhoto({image:video.thumbnail}):null;
  if(customThumbnail&&!customThumbnail.imageId&&!hashLegacyPicture(customThumbnail.image,{dataDirectory:directory,rootDirectory}))fail('Choose an uploaded video thumbnail.');
  const pictures=customThumbnail?[customThumbnail]:images;
  if(pictures.length){
   const keys=new Set(pictures.map(pictureKey));
   if(keys.size!==pictures.length)fail('Choose a different file for each article picture.');
   if(!persistence)for(const article of articles){
    if(article.id===id)continue;
    if(articlePictures(article).some(photo=>keys.has(pictureKey(photo))))fail('This picture is already used by another article. Choose a different picture.',409);
   }
  }
  const cover=customThumbnail||images[0]||{image:video?.poster||'',imageAlt:video?title:'',imageCaption:'',imageFit:'cover'};
  const date=input.date||now().toISOString().slice(0,10);if(!validDate(date))fail('Choose a valid date.');
  const sources=structuredClone(Object.hasOwn(input,'sourceUrl')?(previous?.sources?.slice(1)||[]):(previous?.sources||[]));
  if(input.sourceUrl){let url;try{url=new URL(input.sourceUrl);}catch{fail('Enter a valid source URL.');}if(url.protocol!=='https:')fail('Source links must use HTTPS.');sources.unshift({url:url.href,publisher:text(input.sourcePublisher||url.hostname,180,'Source name')});}
  const showInCalendar=Object.hasOwn(input,'showInCalendar')?input.showInCalendar:previous?.showInCalendar===true;
  if(typeof showInCalendar!=='boolean')fail('Choose whether to show the article in Calendar.');
  const calendar={showInCalendar};
  if(showInCalendar){
   const eventStart=input.eventStart??previous?.eventStart??'';
   const eventEnd=(input.eventEnd??previous?.eventEnd)||eventStart;
   if((status==='published'||eventStart||eventEnd)&&(!validDate(eventStart)||!validDate(eventEnd)||eventEnd<eventStart))fail('Set a valid event date range.');
   if(eventStart)Object.assign(calendar,{eventStart,eventEnd,venue:text(input.venue??previous?.venue??'',200,'Location')});
  }else if(previous?.eventStart){
   const {eventStart,eventEnd,venue}=previous;
   Object.assign(calendar,{eventStart,eventEnd,venue});
  }
  const updatedAt=new Date(Math.max(now().getTime(),Date.parse(previous?.updatedAt||0)+1)).toISOString();
  const article={...(previous?.exercise?{exercise:previous.exercise}:{}),...ranks,id:previous?.id||`article-${crypto.randomUUID()}`,title,description,category,categories,body,author,...cover,...(video?{video}:{images}),format:text(input.format??previous?.format??'Статья',50,'Format'),date,publishedAt:previous?.publishedAt||date,verifiedAt:date,sources,readingMinutes:Math.max(1,Math.ceil(body.join(' ').split(/\s+/).length/180)),status,updatedAt,...calendar};
  const previousCategories=previous?.categories??(previous?[previous.category]:[]);
  const sameCategories=categories.length===previousCategories.length&&categories.every(id=>previousCategories.includes(id));
  if(categories.some(id=>memberCategory(taxonomy.categories,id)&&!MEMBER_CATEGORIES.has(id))||(previous?.memberOnly&&sameCategories))article.memberOnly=true;
  const creator=previous?previous.createdByAdmin:administrator;
  const editor=administrator??previous?.updatedByAdmin;
  if(creator)article.createdByAdmin=creator;
  if(editor)article.updatedByAdmin=editor;
  if(previous?.publishedTimestamp)article.publishedTimestamp=previous.publishedTimestamp;
  if(previous?.publishedTimestampInferred)article.publishedTimestampInferred=true;
  if(status==='published'&&previous?.status!=='published'){
    const publicationTimes=articles.map(item=>Date.parse(item.publishedTimestamp||(item.status==='published'?item.publishedAt:''))).filter(Number.isFinite);
    const latestPublication=Math.max(0,...publicationTimes);
    article.publishedTimestamp=new Date(Math.max(Date.parse(updatedAt),latestPublication+1)).toISOString();
    article.publishedAt=article.publishedTimestamp.slice(0,10);
    delete article.publishedTimestampInferred;
  }
  const rankChanges=[];
  const next=articles.map(item=>{
   if(item.id===id)return article;
   const edited=rankEdits.get(item.id);
   if(!edited||Object.values(TOP_TEN_FIELDS).every(field=>item[field]===edited[field]))return item;
   const revised=withRankRevision(edited);
   rankChanges.push(revised);
   return revised;
  });
  if(!previous)next.unshift(article);
  const saved=persist(next,{article,...(rankChanges.length?{rankChanges}:{})});
  const finish=()=>{
   if(status==='published'||previous?.status==='published'||category===BACKUP_CATEGORY||previous?.category===BACKUP_CATEGORY||rankChanges.length)notifyPublishedChange();
   return structuredClone(article);
  };
  return persistence?saved.then(finish):finish();
 }
 function remove(id){return runWrite(()=>{
  const previous=articles.find(article=>article.id===id);
  if(!previous)fail('Article not found.',404);
  const saved=persist(articles.filter(article=>article.id!==id),{id});
  const finish=()=>{if(previous.status==='published'||previous.category===BACKUP_CATEGORY)notifyPublishedChange();};
  return persistence?saved.then(finish):finish();
 });}
 function pictureKey(photo){
  return photo.imageChecksum||mediaStore?.lookup(photo.image)?.imageChecksum||persistence?.pictureChecksum?.(photo.image)||hashLegacyPicture(photo.image,{dataDirectory:directory,rootDirectory})||photo.image;
 }
 async function upload(req){
  const chunks=[];let size=0;for await(const chunk of req){const buffer=Buffer.from(chunk);size+=buffer.length;if(size>5*1024*1024)fail('Choose an image smaller than 5 MB.',413);chunks.push(buffer);}
  const buffer=Buffer.concat(chunks);let extension;
  if(buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))extension='png';
  else if(buffer.length>3&&buffer[0]===255&&buffer[1]===216&&buffer[2]===255)extension='jpg';
  else if(buffer.length>=12&&buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP')extension='webp';
  else fail('Choose a JPEG, PNG or WebP image.');
  const name=`${crypto.randomUUID()}.${extension}`;const uploads=path.join(directory,'uploads');fs.mkdirSync(uploads,{recursive:true,mode:0o700});fs.writeFileSync(path.join(uploads,name),buffer,{mode:0o600});return {image:`/api/uploads/${name}`};
 }
 function uploadedFile(name){if(!/^[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(name))return null;const file=path.join(directory,'uploads',name);return fs.existsSync(file)?{file,type:{png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[name.split('.').pop()]}:null;}
 const isMemberMedia=url=>memberMedia.has(url);
 return {list,save,remove,upload,uploadedFile,snapshot,getTaxonomy,categorySettings,unprotectCategory,saveTaxonomy,categoryLabels,backupCount,isPublicImage:isPublicMedia,isMemberImage:isMemberMedia,isPublicMedia,isMemberMedia};
}
function hashLegacyPicture(image,{dataDirectory,rootDirectory}){
 let file;
 if(/^\/api\/uploads\/[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(image))file=path.join(dataDirectory,'uploads',path.basename(image));
 else if(/^assets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/.test(image))file=path.join(rootDirectory,image);
 if(!file)return null;
 try{return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
}
module.exports={isFriendshipArticle,createArticleStore,articlePictures,hashLegacyPicture,CATEGORIES};
