'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {createArticleStore,CATEGORIES}=require('../articles.cjs');
const scope={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/articles.js'),'utf8'),scope);
const seed=JSON.parse(JSON.stringify(scope.window.siteArticles));
const guides=seed.filter(article=>Number.isInteger(article.topTenRank));
test('Top 10 travel destinations is independent of Travel and historical figures in the seeded catalog',()=>{
 assert.equal(CATEGORIES['travel-top10'],'Топ-10 направлений по России');assert.equal(guides.length,10);
 assert.ok(guides.every(article=>article.category==='travel-top10'));
 assert.deepEqual(seed.filter(article=>article.category==='travel'&&!article.collection).map(article=>article.id),['baikal-reading','kazan-dialogue','vladimir-suzdal']);
 assert.ok(CATEGORIES['historical-figures']);
});
test('ranked destination guides move to their category once without replacing articles, publication history or galleries',t=>{
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-travel-category-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));
 const first={...guides[0],category:'travel',status:'published',updatedAt:'2026-11-14T09:00:00.000Z'};
 const edited={...guides[1],category:'travel',status:'draft',title:'My own destination title',body:['My own article text'],imageCaption:'My own credit',images:[{image:'assets/art.jpg',imageAlt:'Original picture',imageCaption:'Original photographer',imageFit:'contain'}],publishedTimestamp:'2026-11-10T10:00:00.000Z',updatedAt:'2050-01-01T00:00:00.000Z'};
 const alreadyMoved={...guides[2],category:'culture',status:'published',updatedAt:'2026-11-14T10:00:00.000Z'};
 const regular={...seed.find(article=>article.id==='baikal-reading'),status:'published',updatedAt:'2026-11-07T00:00:00.000Z'};
 const before=[first,edited,alreadyMoved,regular];
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,importedCollections:['category-content-2026-11-14','category-article-minimum-2026','travel-guides-2026-12-05','travel-top10-2026-11-14','travel-top10-galleries-2026-11-14','economy-to-news-2026-11-14'],articles:before}));
 const store=createArticleStore({dataDirectory,now:()=>new Date('2026-11-15T12:00:00.000Z')}),after=store.list(true);
 assert.equal(after.length,before.length,'Deleted guides are not recreated');
 for(const original of [first,edited]){
  const migrated=after.find(article=>article.id===original.id);assert.equal(migrated.category,'travel-top10');assert.ok(Date.parse(migrated.updatedAt)>Date.parse(original.updatedAt));
  const {category,updatedAt,...content}=migrated,{category:oldCategory,updatedAt:oldRevision,...oldContent}=original;assert.deepEqual(content,oldContent);
 }
 assert.deepEqual(after.find(article=>article.id===regular.id),regular);assert.deepEqual(after.find(article=>article.id===alreadyMoved.id),alreadyMoved);
 assert.throws(()=>store.save({title:first.title,category:'travel-top10',status:'published',content:first.body.join('\n\n'),updatedAt:first.updatedAt},first.id),error=>error.status===409);
 assert.deepEqual(createArticleStore({dataDirectory,now:()=>new Date('2055-01-01T00:00:00.000Z')}).list(true),after,'Migration is not repeated on restart');
 const current=after.find(article=>article.id===first.id);const reclassified=store.save({title:current.title,category:'culture',status:'published',content:current.body.join('\n\n'),updatedAt:current.updatedAt},current.id);
 assert.equal(createArticleStore({dataDirectory}).list().find(article=>article.id===first.id).category,reclassified.category,'Later editor category choices are preserved');
});
