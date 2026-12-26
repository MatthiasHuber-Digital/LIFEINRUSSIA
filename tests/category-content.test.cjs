'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {createArticleStore,CATEGORIES}=require('../articles.cjs');
const scope={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/articles.js'),'utf8'),scope);
const articles=JSON.parse(JSON.stringify(scope.window.siteArticles));
const edition=articles.filter(a=>a.collection==='category-content-2026-11-14');
const minimumEdition=articles.filter(a=>a.collection==='category-article-minimum-2026');
const travelEdition=articles.filter(a=>a.collection==='travel-guides-2026-12-05');
test('the seeded editorial categories have at least three distinct articles',()=>{
 assert.equal(articles.length,87);assert.equal(edition.length,8);assert.equal(minimumEdition.length,17);
 assert.deepEqual(travelEdition.map(a=>a.id),['karelia','kamchatka','baikal','altai','peterhof','elbrus','sheregesh','siberia','sakhalin','pskov'].map(place=>`travel-guide-${place}`));
 for(const guide of travelEdition){
  assert.equal(guide.category,'travel');
  assert.equal(guide.topTenRank,undefined);
  assert.ok(guide.body.join(' ').split(/\s+/).length>=160,guide.id);
  assert.equal(new Set(guide.sources.map(source=>source.url)).size,2,guide.id);
 }
 assert.deepEqual(edition.map(a=>a.category).sort(),['historical-figures','education','podcast','sports','family','gatherings','dating','cartoons'].sort());
 for(const category of Object.keys(CATEGORIES).filter(id=>!['dating','blog'].includes(id))){
  const categoryArticles=articles.filter(a=>a.category===category);
  assert.ok(new Set(categoryArticles.map(a=>a.id)).size>=3,category);
 }
 assert.equal(new Set(articles.map(a=>a.id)).size,articles.length);
 assert.equal(new Set(articles.map(a=>a.body.join(' '))).size,articles.length);
 for(const article of edition){assert.ok(article.body.join(' ').split(/\s+/).length>=350);assert.ok(article.sources.length>=2);assert.ok(fs.existsSync(path.join(__dirname,'..',article.image)));}
 const figures=edition.find(a=>a.category==='historical-figures');for(let n=1;n<=10;n++)assert.ok(figures.body.some(p=>p.startsWith(`${n}. `)),`Historical figure ${n}`);
 assert.equal(articles.filter(a=>a.category==='travel-top10').length,10);assert.equal(articles.filter(a=>a.category==='travel').length,13);assert.ok(!articles.some(a=>a.category==='economy'));
});
test('category editions import once without overwriting user articles, edited drafts, or later removals',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-category-content-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const existing=articles.filter(a=>!a.collection).map(a=>({...a,status:'published',updatedAt:`${a.publishedAt}T00:00:00.000Z`}));
 const custom={...existing[0],id:'article-existing-user',title:'User publication',publishedTimestamp:'2026-11-13T14:00:00.000Z',publishedAt:'2026-11-13',updatedAt:'2026-11-13T14:00:00.000Z'};
 const edited={...edition[0],title:'Existing edited draft',status:'draft',updatedAt:'2026-11-14T12:00:00.000Z'};
 const editedMinimum={...minimumEdition[0],title:'Edited minimum-edition draft',status:'draft',updatedAt:'2026-11-20T12:00:00.000Z'};
 fs.writeFileSync(path.join(directory,'articles.json'),JSON.stringify({version:1,articles:[...existing,custom,edited,editedMinimum]}));
 const store=createArticleStore({dataDirectory:directory});assert.equal(store.list(true).length,articles.length+1);
 assert.deepEqual(store.list().filter(a=>a.collection===travelEdition[0].collection).map(a=>a.id),travelEdition.map(a=>a.id));
 for(const original of [custom,edited,editedMinimum])assert.deepEqual(store.list(true).find(a=>a.id===original.id),original);
 const removed=[edition[1].id,minimumEdition[1].id,travelEdition[0].id];
 for(const id of removed)store.remove(id);
 const restarted=createArticleStore({dataDirectory:directory}).list(true);
 assert.equal(restarted.length,articles.length+1-removed.length);
 assert.ok(restarted.every(a=>!removed.includes(a.id)));
 for(const original of [custom,edited,editedMinimum])assert.deepEqual(restarted.find(a=>a.id===original.id),original);
});
test('the cover update replaces old stock covers once and preserves article and gallery edits',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-category-covers-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const store=createArticleStore({dataDirectory:directory});
 const [chess,draughts]=minimumEdition;
 const stockCover={image:'assets/museum.jpg',imageAlt:'Старая иллюстрация',imageCaption:'Тематическая иллюстрация из коллекции сайта.',imageFit:'cover'};
 const extra={image:'assets/art.jpg',imageAlt:'My additional image',imageCaption:'My credit',imageFit:'contain'};
 const editorialSources=[{publisher:'My source',url:'https://example.com/my-source'}];
 const obsoleteCredit={publisher:'Фото обложки · Old credit',url:'https://example.com/stock-cover'};
 const old={...chess,...stockCover,title:'My article title',sources:[...editorialSources,obsoleteCredit],images:[stockCover,extra],status:'published',updatedAt:'2026-11-20T12:00:00.000Z'};
 const custom={...draughts,...extra,image:'assets/city.jpg',status:'draft',updatedAt:'2026-11-20T12:00:00.000Z'};
 const file=path.join(directory,'articles.json');
 store.save({title:'Initialize article store',category:'games',status:'draft'});
 const stored=JSON.parse(fs.readFileSync(file,'utf8'));
 const importedCollections=stored.importedCollections.filter(name=>name!=='original-article-illustrations');
 fs.writeFileSync(file,JSON.stringify({...stored,importedCollections,articles:[old,custom]}));
 const migrated=createArticleStore({dataDirectory:directory,now:()=>new Date('2026-11-20T13:00:00.000Z')}).list(true);
 const updated=migrated.find(a=>a.id===old.id);
 const {image,imageAlt,imageCaption,imageFit}=chess;
 const cover={image,imageAlt,imageCaption,imageFit};
 assert.deepEqual(updated,{...old,...cover,images:[cover,extra],sources:editorialSources,updatedAt:'2026-11-20T13:00:00.000Z'});
 assert.deepEqual(migrated.find(a=>a.id===custom.id),custom);
 assert.deepEqual(createArticleStore({dataDirectory:directory}).list(true),migrated);
});
