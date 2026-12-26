'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const model=require('../assets/carousel-model.js');
const {validateCarouselConfig}=require('../carousel-config.cjs');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const rowSections=['podcast','social','christianity','science','cuisine','sports'];
const expectedTopics={
 four:[['podcast','science'],['social','culture'],['christianity','cuisine'],['sports','health']],
 squares:[...rowSections,'culture','health'].map(category=>[category]),
 row:rowSections.map(category=>[category])
};
const categories=[...expectedTopics.squares.flat(),'news','travel'];
const articles=categories.flatMap(category=>Array.from({length:5},(_,index)=>({id:`layout-${category}-${index}`,category,title:`Article ${category}/${index}`,description:'Description',image:'assets/city.jpg',imageAlt:'City',format:'Статья',date:'2026-11-14',publishedTimestamp:`2026-11-14T10:0${index}:00.000Z`})));
function ownerMap(pools){return new Map(pools.flatMap((pool,index)=>pool.map(article=>[article.id,index])));}
test('each layout limits each carousel to its assigned topics while keeping legacy carousel settings valid',()=>{
 const config=model.defaultConfig(),copy=structuredClone(config);
 assert.deepEqual(validateCarouselConfig(config),model.landingConfig(copy));assert.equal(config.carousels.length,4);
 assert.deepEqual(model.createPools(articles,config),model.createPools(articles,config,4));
 for(const topics of Object.values(expectedTopics)){
  const count=topics.length,pools=model.createPools(articles,config,count);
  assert.deepEqual(pools.map(pool=>Array.from(new Set(pool.map(article=>article.category))).sort()),topics.map(pair=>[...pair].sort()));
  const expectedIds=topics.flat().flatMap(category=>[2,3,4].map(index=>`layout-${category}-${index}`));
  assert.deepEqual(pools.flat().map(article=>article.id).sort(),expectedIds.sort());
  assert.deepEqual(ownerMap(pools),ownerMap(model.createPools([...articles].reverse(),config,count)),'Reordering never changes ownership within a view');
  assert.deepEqual(model.availability(articles,config,count).map(row=>row.available),topics.map(pair=>pair.length*3));
 }
 config.carousels[1].maxArticles=2;
 const row=model.createPools([...articles].reverse(),config,6);
 assert.deepEqual(row.map(pool=>pool.map(article=>article.category)),rowSections.map((category,index)=>Array(index===1?2:3).fill(category)));
 assert.deepEqual(row.map(pool=>pool.map(article=>Number(article.id.at(-1)))),[[4,3,2],[4,3],[4,3,2],[4,3,2],[4,3,2],[4,3,2]]);
 assert.deepEqual(model.availability(articles,config,6).map(({available,shown})=>[available,shown]),[[3,3],[3,2],[3,3],[3,3],[3,3],[3,3]]);
 config.carousels[1].maxArticles=copy.carousels[1].maxArticles;
 assert.equal(model.settingsFor(4,config).name,'Подборка 5');assert.equal(model.settingsFor(5,config).intervalSeconds,5);assert.equal(model.settingsFor(7,config).name,'Подборка 8');assert.deepEqual(config,copy,'Extra defaults do not mutate saved four-card settings');
});
function node(){return {hidden:false,textContent:'',dataset:{},style:{},attributes:{},listeners:new Map(),classList:{toggle(){}},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this[name];delete this.attributes[name];},addEventListener(name,callback){if(!this.listeners.has(name))this.listeners.set(name,[]);this.listeners.get(name).push(callback);}};}
function carousel(index){
 const card=node();card.dataset.carousel=String(index);
 const selectors=['.feature-image','.feature-image-link','.feature-link','.feature-credit','.feature-category','.feature-title','.feature-description','.feature-count','.feature-progress span','.feature-copy','.feature-edition','.feature-autoplay'];
 card.nodes=Object.fromEntries(selectors.map(selector=>[selector,node()]));card.controls=[card.nodes['.feature-autoplay'],node(),node()];
 card.querySelector=selector=>card.nodes[selector];card.querySelectorAll=()=>card.controls;return card;
}
test('saved layouts and phone breakpoints reuse the public carousel controllers',()=>{
 const cards=Array.from({length:8},(_,index)=>carousel(index)),stage=node();
 const config=model.landingConfig(),timers=new Map();let clock=0,nextTimer=0;
 const viewport={matches:false,addEventListener(){}};
 const scope={t:value=>value,locale:'ru-RU',mixedArticles:articles,categoryNames:Object.fromEntries(categories.map(category=>[category,category])),articleCategoryLabel:article=>article.category,formatDate:value=>value,performance:{now:()=>clock},document:{hidden:false},storage:{get:()=> 'four',set(){}},$:()=>stage,$$:()=>cards,window:{CarouselModel:model,matchMedia:query=>query.startsWith('(max-width')?viewport:{matches:false,addEventListener(){}},setTimeout(callback,delay){const id=++nextTimer;timers.set(id,{callback,due:clock+delay});return id;},clearTimeout:id=>timers.delete(id)}};
 vm.createContext(scope);
 vm.runInContext(source.slice(source.indexOf('let carouselSettings='),source.indexOf("\ndocument.addEventListener('click'")),scope);
 const {carouselControllers,carouselPools,carouselPositions}=vm.runInContext('({carouselControllers,carouselPools,carouselPositions})',scope);
 scope.initializeLandingLayout();scope.initializeCarousels();
 assert.equal(stage.dataset.layout,'row');assert.equal(timers.size,6);assert.equal(carouselControllers.length,8);
 assert.deepEqual(cards.slice(0,6).map(card=>card.nodes['.feature-category'].textContent),rowSections);
 scope.mixedArticles=articles.filter(article=>article.category!=='science');
 scope.refreshCarouselPools();
 assert.equal(cards[3].nodes['.feature-category'].textContent,'science');
 assert.equal(cards[3].nodes['.feature-link'].href,undefined);
 assert.ok(cards[3].controls.every(control=>control.disabled));
 assert.deepEqual(cards.slice(4,6).map(card=>card.nodes['.feature-category'].textContent),rowSections.slice(4));
 scope.mixedArticles=articles;
 const listenerCounts=cards.map(card=>[...card.listeners.entries()].map(([event,listeners])=>[event,listeners.length]));
 for(const layout of ['squares','four','row','squares','four']){
  const topics=expectedTopics[layout],count=topics.length;
  scope.nextConfig={...config,layout};
  vm.runInContext('carouselSettings=nextConfig;setLandingLayout(nextConfig.layout);',scope);
  assert.equal(stage.dataset.layout,layout);assert.equal(carouselPools.length,count);assert.equal(timers.size,count);
  for(const [index,card]of cards.entries()){
   assert.equal(card.hidden,index>=count);assert.equal(card.inert,index>=count);
   if(index>=count){assert.equal(card.nodes['.feature-image-link'].href,undefined);assert.equal(card.nodes['.feature-link'].href,undefined);continue;}
   const pool=carouselPools[index],current=pool[carouselPositions[index]];
   const topicLabel=topics[index].join(' · ');
   assert.equal(card.nodes['.feature-category'].textContent,topicLabel);
   assert.equal(card.attributes['aria-label'],`${topicLabel}: своя коллекция статей`);
   assert.equal(card.nodes['.feature-image-link'].href,`#article/${current.id}`);assert.equal(card.nodes['.feature-link'].href,`#article/${current.id}`);
   assert.equal(card.nodes['.feature-count'].textContent,`${String(carouselPositions[index]+1).padStart(2,'0')} / ${pool.length}`);
  }
 }
 assert.deepEqual(cards.map(card=>[...card.listeners.entries()].map(([event,listeners])=>[event,listeners.length])),listenerCounts,'Switches do not register more pointer, key or touch handlers');
 carouselControllers[4].applySettings({...model.settingsFor(4,config),intervalSeconds:2});assert.equal(timers.size,4,'Settings updates cannot restart an inactive extra carousel');
 const before=cards[0].dataset.articleId;cards[0].listeners.get('keydown')[0]({key:'ArrowRight',preventDefault(){}});assert.notEqual(cards[0].dataset.articleId,before);assert.ok(cards[0].nodes['.feature-image-link'].href.endsWith(cards[0].dataset.articleId));
 assert.equal(cards[0].nodes['.feature-category'].textContent,'podcast · science');
 const [timerId,timer]=timers.entries().next().value;timers.delete(timerId);clock=timer.due;timer.callback();assert.equal(timers.size,4,'An advance schedules only one replacement timer');
 scope.setLandingLayout('invalid');assert.equal(stage.dataset.layout,'four');assert.equal(timers.size,4);

 const desktopIds=carouselPools.flat().map(article=>article.id).sort();
 viewport.matches=true;
 scope.initializeLandingLayout();
 assert.equal(stage.dataset.layout,'mobile');assert.equal(timers.size,1);
 assert.deepEqual(carouselPools.flat().map(article=>article.id).sort(),desktopIds);
 assert.ok(cards.slice(1).every(card=>card.hidden&&card.inert&&!card.nodes['.feature-image'].src));
 const mobileCard=cards[0];
 scope.stepCarousel(mobileCard,1,{manual:true});
 const selected=mobileCard.dataset.articleId;
 assert.equal(mobileCard.nodes['.feature-category'].textContent,carouselPools[0][carouselPositions[0]].category);
 assert.equal(mobileCard.nodes['.feature-link'].href,`#article/${selected}`);
 assert.equal(mobileCard.nodes['.feature-autoplay'].attributes['aria-pressed'],'true');
 scope.mixedArticles=[...articles].reverse();
 scope.initializeLandingLayout();
 assert.equal(mobileCard.dataset.articleId,selected);
 viewport.matches=false;
 scope.initializeLandingLayout();
 assert.equal(stage.dataset.layout,'four');assert.equal(timers.size,4);
});

test('the mobile pool shuffles the selected articles and retains their order across edits',()=>{
 const first={id:'first'},second={id:'second'},third={id:'third'};
 const mixed=model.mobilePool([[first,second],[third]],[],()=>0);
 assert.deepEqual(mixed,[second,third,first]);
 const edited={...third,title:'Updated title'};
 const added={id:'added'};
 assert.deepEqual(model.mobilePool([[first,edited],[added]],mixed,()=>0),[edited,first,added]);
 assert.deepEqual(model.mobilePool([[]],mixed),[]);
});

test('saved topics replace the default ones in the active layout',()=>{
 const config=model.landingConfig();
 config.layouts.row[0].topics=['news','travel'];
 const pools=model.createPools(articles,validateCarouselConfig(config));
 assert.deepEqual(new Set(pools[0].map(article=>article.category)),new Set(['news','travel']));
 assert.equal(pools[0].length,6);
 assert.ok(!pools.flat().some(article=>article.category==='podcast'));
});

test('multi-category articles use the first eligible topic and never repeat across carousels',()=>{
 const config=model.landingConfig();
 const shared={id:'shared',category:'news',categories:['news','science','cuisine'],publishedTimestamp:'2026-12-01T00:00:00Z'};
 const pools=model.createPools([shared],config);
 assert.equal(pools[3][0],shared);
 assert.equal(pools.flat().length,1);
});
