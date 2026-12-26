'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
const model=require('../assets/carousel-model.js');
const {topicFor}=require('../assets/culture-topics.js');
const {CATEGORIES:categoryNames}=require('../articles.cjs');
const context={window:{CarouselModel:model}};
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/articles.js'),'utf8'),context);
vm.runInNewContext(source.slice(source.indexOf('function articlePublicationTime('),source.indexOf('const carouselPools=')),context);
const partition=context.createCarouselPools;
const articles=JSON.parse(JSON.stringify(context.window.siteArticles));
const featured=['podcast','science','social','culture','christianity','cuisine','sports','health'].flatMap(category=>
 articles.filter(article=>article.category===category)
  .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.id.localeCompare(b.id)).slice(0,3)
);
const membership=pools=>new Map(Array.from(pools,(pool,index)=>Array.from(pool,article=>[article.id,index])).flat());
function assertDisjointCoverage(pools,expected){
 assert.equal(pools.length,4);
 const ids=Array.from(pools,pool=>Array.from(pool,article=>article.id)).flat();
 assert.equal(ids.length,new Set(ids).size,'Every article must belong to one carousel only');
 assert.deepEqual([...ids].sort(),[...new Set(expected.map(article=>article.id))].sort(),'All eligible recent articles must be assigned');
}
test('the seeded catalog fills each 2×2 carousel with eligible disjoint articles',()=>{
 const pools=partition(articles);assertDisjointCoverage(pools,featured);
});
test('Culture subsections contribute articles to carousels assigned to Culture',()=>{
 const art=articles.find(article=>article.id==='moscow-in-painting');
 const event=articles.find(article=>article.id==='bookfair-december');
 assert.equal(topicFor(art).id,'art-architecture');
 assert.equal(topicFor(event).id,'literature');
 assert.equal(topicFor({...art,category:'travel'}),undefined,'A recategorized article exits its Culture subsection');
 assert.equal(topicFor(articles.find(article=>article.id==='kazan-dialogue')),undefined,'Travel articles keep their own section');
 for(const count of [4,6,8]){
  const pools=partition(articles,model.defaultConfig(),count);
  const culture=pools.flat().filter(article=>article.category==='culture');
  assert.equal(culture.length,count===6?0:3);
  assert.ok(culture.every(topicFor));
 }
});
test('publishing, editing, removing or reordering articles preserves ownership of all remaining articles',()=>{
 const original=membership(partition(articles));
 const removed=featured.find(article=>article.category==='science');
 const added={...removed,id:'article-newly-published',title:'New publication'};
 const edited={...featured.find(article=>article.id==='pelmeni-history'),title:'Updated title',image:'assets/museum.jpg'};
 const changed=[added,...articles.filter(article=>article.id!==removed.id).map(article=>article.id===edited.id?edited:article)].reverse();
 const expected=[added,...featured.filter(article=>article.id!==removed.id)];
 const updated=partition(changed);assertDisjointCoverage(updated,expected);
 const owners=membership(updated);
 assert.equal(owners.get(added.id),original.get(removed.id));
 for(const article of expected.filter(article=>article.id!==added.id))assert.equal(owners.get(article.id),original.get(article.id),article.id);
 assert.equal(updated[owners.get(edited.id)].find(article=>article.id===edited.id).title,'Updated title');
});
test('small catalogs, duplicate records and an empty catalog never duplicate articles between carousels',()=>{
 for(const count of [0,1,2,3]){
  const selected=featured.slice(0,count);const pools=partition([...selected,...selected]);assertDisjointCoverage(pools,selected);
  assert.ok(pools.some(pool=>pool.length===0));
 }
});
function element(){return {hidden:false,textContent:'',dataset:{},style:{},classList:{toggle(){}},setAttribute(name,value){this[name]=value;},removeAttribute(name){delete this[name];}};}
function carousel(){
 const nodes=Object.fromEntries(['.feature-image','.feature-image-link','.feature-link','.feature-credit','.feature-category','.feature-title','.feature-description','.feature-count','.feature-progress span'].map(selector=>[selector,element()]));
 nodes['.feature-image'].src='old-image.jpg';nodes['.feature-link'].dataset.event='old-id';
 const controls=[element(),element(),element()];
 return {dataset:{carousel:'0',articleId:'old-id'},attributes:{},nodes,controls,querySelector(selector){return nodes[selector];},querySelectorAll(){return controls;},setAttribute(name,value){this.attributes[name]=value;}};
}
test('empty pools clear stale articles and disable navigation; repopulated pools restore valid links and own counters',()=>{
 const articles=featured.filter(article=>article.category==='science');
 const scope={t:value=>value,locale:'ru-RU',carouselName:settings=>settings.name,carouselSettings:model.defaultConfig(),window:{CarouselModel:model},carouselPools:[[],[],[],[]],carouselPositions:[3,0,0,0],categoryNames,formatDate:value=>value};
 vm.createContext(scope);
 vm.runInContext(source.slice(source.indexOf('function setCarouselSlide('),source.indexOf('function stepCarousel(')),scope);
 const card=carousel();scope.setCarouselSlide(card,99);
 assert.equal(card.nodes['.feature-image'].hidden,true);assert.equal(card.nodes['.feature-image'].src,undefined);
 assert.equal(card.nodes['.feature-link'].hidden,true);assert.equal(card.nodes['.feature-link'].dataset.event,undefined);
 assert.equal(card.nodes['.feature-image-link'].hidden,true);assert.equal(card.nodes['.feature-image-link'].href,undefined);assert.equal(card.nodes['.feature-image-link'].dataset.event,undefined);
 assert.equal(card.dataset.articleId,undefined);assert.equal(card.nodes['.feature-count'].textContent,'00 / 0');assert.ok(card.controls.every(control=>control.disabled));
 assert.equal(card.nodes['.feature-category'].textContent,'Подкасты · Наука и образование');
 scope.carouselPools[0]=[articles[0]];scope.setCarouselSlide(card,99);
 assert.equal(card.nodes['.feature-image'].hidden,false);assert.equal(card.nodes['.feature-link'].hidden,false);
 assert.equal(card.nodes['.feature-image-link'].href,`#article/${articles[0].id}`);assert.equal(card.nodes['.feature-image-link'].dataset.event,articles[0].id);
 assert.equal(card.dataset.articleId,articles[0].id);assert.equal(card.nodes['.feature-count'].textContent,'01 / 1');assert.ok(card.controls.every(control=>control.disabled));
 scope.carouselPools[0]=[articles[0],articles[1]];scope.setCarouselSlide(card,-1);
 assert.equal(card.dataset.articleId,articles[1].id);assert.equal(card.nodes['.feature-count'].textContent,'02 / 2');assert.equal(card.nodes['.feature-progress span'].style.width,'100%');assert.ok(card.controls.every(control=>!control.disabled));
 assert.equal(card.nodes['.feature-image-link'].href,`#article/${articles[1].id}`);assert.equal(card.nodes['.feature-image-link'].dataset.event,articles[1].id);assert.equal(card.nodes['.feature-link'].href,card.nodes['.feature-image-link'].href);
});

function sameOwnerArticles(count){
 const article=featured.find(article=>article.category==='science');
 return Array.from({length:count},(_,index)=>({...article,id:`publication-${index}`,publishedAt:'2026-11-07'}));
}
test('carousel candidates are the three latest publications in each category, independent of input ordering',()=>{
 const input=['podcast','science'].flatMap(category=>Array.from({length:5},(_,index)=>({...articles[0],id:`recent-${category}-${index}`,category,publishedTimestamp:`2026-11-07T10:0${index}:00.000Z`})));
 const expected=input.filter(article=>Number(article.id.at(-1))>=2);
 const pools=partition(input.reverse());assertDisjointCoverage(pools,expected);
 for(const pool of pools)for(let index=1;index<pool.length;index++)assert.ok(context.articlePublicationTime(pool[index-1])>=context.articlePublicationTime(pool[index]));
 assert.deepEqual([...membership(pools).keys()].sort(),[...membership(partition([...input].reverse())).keys()].sort());
});
test('actual publication timestamps determine freshness, never future event/context dates or later edits',()=>{
 const group=sameOwnerArticles(5);
 const input=[
  {...group[0],publishedAt:'2020-01-01',publishedTimestamp:undefined,date:'2099-12-31',eventStart:'2099-12-31'},
  {...group[1],publishedTimestamp:'2026-11-07T10:00:00.000Z',updatedAt:'2099-01-01T00:00:00.000Z'},
  {...group[2],publishedTimestamp:'2026-11-07T11:00:00.000Z'},
  {...group[3],publishedTimestamp:'2026-11-07T11:00:00.001Z'},
  {...group[4],publishedAt:undefined,publishedTimestamp:'invalid',date:'2099-12-31'}
 ];
 const pools=partition(input);assert.deepEqual(Array.from(pools[0],article=>article.id),[group[3].id,group[2].id,group[1].id]);
 assert.equal(context.articlePublicationTime(input[4]),0);
});
test('a new latest publication immediately replaces an older displayed slide; ordinary edits keep the selection',()=>{
 const [old,older,newest]=sameOwnerArticles(3);
 old.publishedTimestamp='2026-11-07T10:00:00.000Z';older.publishedTimestamp='2026-11-07T09:00:00.000Z';newest.publishedTimestamp='2026-11-07T11:00:00.000Z';
 const cards=Array.from({length:4},(_,index)=>{const card=carousel();card.dataset.carousel=String(index);return card;});const stage={hidden:false};
 const scope={t:value=>value,locale:'ru-RU',carouselName:settings=>settings.name,carouselSettings:model.defaultConfig(),window:{CarouselModel:model},mixedArticles:[old,older],carouselPools:partition([old,older]),carouselPositions:[0,0,0,0],carouselPromotions:[null,null,null,null],performance:{now:()=>10000},categoryNames,formatDate:value=>value,$$:()=>cards,$:()=>stage};
 vm.createContext(scope);vm.runInContext(source.slice(source.indexOf('function articlePublicationTime('),source.indexOf('const carouselPools=')),scope);
 vm.runInContext(source.slice(source.indexOf('function setCarouselSlide('),source.indexOf('function initializeCarousels(')),scope);
 cards.forEach(card=>scope.setCarouselSlide(card,0));scope.setCarouselSlide(cards[0],1);
 assert.equal(cards[0].dataset.articleId,older.id);
 scope.mixedArticles.push(newest);scope.refreshCarouselPools();assert.equal(cards[0].dataset.articleId,newest.id);assert.equal(scope.carouselPositions[0],0);
 scope.setCarouselSlide(cards[0],2);assert.equal(cards[0].dataset.articleId,older.id);
 scope.mixedArticles[0]={...old,title:'Edited later',updatedAt:'2099-01-01T00:00:00.000Z'};
 scope.refreshCarouselPools();assert.equal(cards[0].dataset.articleId,older.id);
});

test('promoted articles survive a too-soon anchored tick without blocking manual navigation or changing timer offsets',()=>{
 const [old,older,newest]=sameOwnerArticles(3);
 old.publishedTimestamp='2026-11-07T10:00:00.000Z';older.publishedTimestamp='2026-11-07T09:00:00.000Z';newest.publishedTimestamp='2026-11-07T11:00:00.000Z';
 const cards=Array.from({length:4},(_,index)=>{const card=carousel();card.dataset.carousel=String(index);return card;});
 let time=4999;
 const scope={t:value=>value,locale:'ru-RU',carouselName:settings=>settings.name,carouselSettings:model.defaultConfig(),window:{CarouselModel:model},mixedArticles:[old,older],carouselPools:partition([old,older]),carouselPositions:[0,0,0,0],carouselPromotions:[null,null,null,null],categoryNames,formatDate:value=>value,$$:()=>cards,$:()=>({hidden:false}),performance:{now:()=>time}};
 vm.createContext(scope);vm.runInContext(source.slice(source.indexOf('function articlePublicationTime('),source.indexOf('const carouselPools=')),scope);
 vm.runInContext(source.slice(source.indexOf('function setCarouselSlide('),source.indexOf('function initializeCarousels(')),scope);
 cards.forEach(card=>scope.setCarouselSlide(card,0));scope.mixedArticles.push(newest);scope.refreshCarouselPools();
 assert.equal(cards[0].dataset.articleId,newest.id);
 // Execute the actual advance callback from the production autoplay loop.
 const scheduling=source.slice(source.indexOf('    const scheduleNext=()=>{'),source.indexOf("    carousel.addEventListener('keydown'"));
 const timers=[];scope.carousel=cards[0];scope.paused=false;scope.hovered=false;scope.document={hidden:false};Object.assign(scope.window,{setTimeout:(callback,delay)=>timers.push({callback,delay,at:time+delay}),clearTimeout(){}});
 scope.carouselTimingOrigin=0;scope.carouselIndex=0;scope.intervalMs=5000;scope.settings=model.defaultConfig().carousels[0];scope.reducedMotion={matches:false};scope.updateAutoplay=()=>{};scope.carouselControllers=[];
 vm.runInContext(scheduling,scope);const initial=timers.shift();assert.equal(initial.at,5000);time=initial.at;initial.callback();
 assert.equal(cards[0].dataset.articleId,newest.id,'The anchored5s tick cannot immediately remove the new article');
 time=9998;assert.equal(scope.carouselPromotionActive(cards[0]),true,'Promotion remains held before its full5s deadline');
 time=9999;assert.equal(scope.carouselPromotionActive(cards[0]),false);assert.equal(cards[0].dataset.articleId,newest.id,'Reaching the deadline does not create an extra timer');
 const tick=timers.shift();assert.equal(tick.at,10000);time=tick.at;tick.callback();assert.equal(cards[0].dataset.articleId,old.id,'The next anchored tick advances after full visibility');
 scope.setCarouselSlide(cards[0],0);scope.carouselPromotions[0]={id:newest.id,until:15000};time=10001;
 assert.equal(scope.carouselPromotionActive(cards[0]),true);
 scope.stepCarousel(cards[0],1);assert.equal(cards[0].dataset.articleId,old.id,'Manual next works during the deadline');
 assert.equal(scope.carouselPromotionActive(cards[0]),false,'The deadline does not hold another manually selected article');
 scope.hovered=true;
 const hoveredTick=timers.shift();time=hoveredTick.at;hoveredTick.callback();
 assert.equal(cards[0].dataset.articleId,old.id,'A hovered carousel keeps its current slide');
 scope.hovered=false;
 const resumedTick=timers.shift();time=resumedTick.at;resumedTick.callback();
 assert.equal(cards[0].dataset.articleId,older.id,'Autoplay resumes at the next scheduled tick');
 assert.ok(timers.every(timer=>timer.delay===5000));
});
