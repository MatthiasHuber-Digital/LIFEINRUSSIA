const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const context={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/articles.js'),'utf8'),context);
const articles=JSON.parse(JSON.stringify(context.window.siteArticles));
const {CATEGORIES}=require('../articles.cjs');
const {scenes}=require('../scripts/draw-article-illustrations.cjs');
const categories=['news','social','parties','culture','interviews','christianity','russian','science','health','cuisine','travel','travel-top10'];
const originalCounts={news:9,culture:5,science:4,'travel-top10':10};
test('the original 52 articles retain complete content in their editorial categories',()=>{
 const originalArticles=articles.filter(article=>!article.collection&&categories.includes(article.category));
 assert.equal(originalArticles.length,52);assert.ok(articles.length>=52);
 assert.equal(new Set(articles.map(a=>a.id)).size,articles.length);
 assert.equal(new Set(articles.map(a=>a.title)).size,articles.length);
 for(const category of categories)assert.equal(originalArticles.filter(a=>a.category===category).length,originalCounts[category]??3,category);
 for(const article of articles){
  assert.match(article.id,/^[a-z0-9-]+$/);
  assert.ok(Object.hasOwn(CATEGORIES,article.category));
  assert.ok(article.body.length>=3,article.id);
  assert.ok(article.body.join(' ').split(/\s+/).length>=90,`${article.id}: full article required`);
  assert.ok(article.description.length>30);
  assert.ok(article.imageAlt&&article.imageCaption);
  assert.ok(fs.existsSync(path.join(root,article.image)),`${article.id}: image exists`);
  assert.ok(article.sources.length);
  for(const source of article.sources){assert.equal(new URL(source.url).protocol,'https:');assert.ok(source.publisher);}
  for(const field of ['date','publishedAt','verifiedAt'])assert.match(article[field],/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(article.verifiedAt<=article.publishedAt);
  assert.ok(!('rating' in article)&&!('price' in article),'No fabricated catalog ratings or prices');
 }
});
test('Top 10 contains ten full destination guides with two original destination illustrations each',()=>{
 const guides=articles.filter(article=>Number.isInteger(article.topTenRank)).sort((a,b)=>a.topTenRank-b.topTenRank);
 assert.deepEqual(guides.map(article=>article.topTenRank),Array.from({length:10},(_,index)=>index+1));
 assert.deepEqual(guides.map(article=>article.id),['moscow','saint-petersburg','kazan','vladimir-suzdal','karelia-kizhi','solovki','baikal','altai','kamchatka','derbent'].map(destination=>`travel-top10-${destination}`));
 for(const article of guides){
  assert.equal(article.category,'travel-top10');assert.equal(article.format,'Путеводитель');assert.equal(article.body.length,6);
  const wordCount=article.body.join(' ').split(/\s+/).length;assert.ok(wordCount>=350,`${article.id}: substantive full guide`);
  assert.equal(article.readingMinutes,Math.ceil(wordCount/180));
  assert.ok(article.sources.some(source=>source.url.startsWith('https://whc.unesco.org/en/list/')));
  assert.ok(article.images.length>=2&&article.images.length<=5,`${article.id}: a populated popup carousel`);
  assert.equal(article.images[0].image,article.image);
  assert.equal(new Set(article.images.map(photo=>photo.image)).size,article.images.length);
  for(const photo of article.images){
   assert.ok(fs.existsSync(path.join(root,photo.image)));
   assert.match(photo.image,/^assets\/editorial\/illustrations\/travel-top10-[a-z-]+\.webp$/);
   assert.equal(photo.imageCaption,'Оригинальная редакционная иллюстрация.');
  }
 }
});
test('calendar entries have valid date ranges and interview summaries are identified',()=>{
 const marked=articles.filter(a=>a.showInCalendar===true);
 assert.deepEqual(marked.map(article=>[article.id,article.category]),[['science-day-calendar','science'],['bookfair-december','culture'],['arbat-composers','culture']]);
 for(const article of marked){
  assert.match(article.eventStart,/^\d{4}-\d{2}-\d{2}$/);assert.match(article.eventEnd,/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(article.eventStart<=article.eventEnd);assert.ok(article.venue);
 }
 for(const article of articles.filter(a=>a.category==='interviews'))assert.equal(article.format,'Обзор интервью');
});
test('every bundled cover matches its original drawing and the puzzle answer is accessible',()=>{
 for(const article of articles){
  assert.equal(article.image,`assets/editorial/illustrations/${article.id}.webp`);
  assert.equal(article.imageAlt,scenes[article.id][3]);
  assert.equal(article.imageCaption,'Оригинальная редакционная иллюстрация.');
  assert.ok(!article.sources.some(({publisher})=>/^(Фото|Лицензия) (обложки|галереи|фотографии|·)/.test(publisher)));
 }
 const exercise=articles.find(a=>a.id==='russian-rainbow');
 assert.match(exercise.imageAlt,/У, Г, Д, А, Р, А/);
 assert.equal(exercise.imageFit,'contain');assert.ok(exercise.exercise.answer.includes('РА́ДУГА'));
});
