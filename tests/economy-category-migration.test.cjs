'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {createArticleStore}=require('../articles.cjs');
const {DEFAULT_TAXONOMY}=require('../category-taxonomy.cjs');
const scope={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/articles.js'),'utf8'),scope);
const originalCategories=new Set(['news','social','parties','culture','interviews','christianity','russian','science','health','cuisine','travel','travel-top10']);
const seed=JSON.parse(JSON.stringify(scope.window.siteArticles)).filter(article=>!article.collection&&originalCategories.has(article.category));
const formerEconomyIds=['inflation-explained','sbp-everyday','digital-ruble-start'];
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-economy-migration-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));return dataDirectory;}
test('retiring Economy preserves all 53 stored articles and changes only category and editor revision',t=>{
 const dataDirectory=fixture(t),instant=new Date('2026-11-15T12:00:00.000Z');
 const legacy=seed.map(article=>({...article,status:'published',category:formerEconomyIds.includes(article.id)?'economy':article.category,updatedAt:`${article.publishedAt}T00:00:00.000Z`}));
 const custom={...legacy.find(article=>article.id===formerEconomyIds[0]),id:'article-edited-economy',title:'An editor-written title',body:['An entirely original body that must not be replaced.'],status:'draft',publishedTimestamp:'2026-10-01T10:00:00.000Z',imageCaption:'My original credit',images:[{image:'assets/travel/moscow.jpg',imageAlt:'First image',imageCaption:'First credit',imageFit:'contain'},{image:'assets/travel/kazan.jpg',imageAlt:'Second image',imageCaption:'Second credit',imageFit:'cover'}],sources:[{publisher:'Original source',url:'https://example.com/original'}],updatedAt:'2050-01-01T00:00:00.000Z'};
 legacy.push(custom);
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,taxonomy:DEFAULT_TAXONOMY,importedCollections:['category-content-2026-11-14','category-article-minimum-2026','travel-guides-2026-12-05','travel-top10-2026-11-14','travel-top10-galleries-2026-11-14'],articles:legacy}));
 const store=createArticleStore({dataDirectory,now:()=>instant}),after=store.list(true);
 assert.equal(after.length,53);assert.equal(new Set(after.map(article=>article.id)).size,53);assert.equal(after.filter(article=>article.category==='economy').length,0);
 assert.equal(after.filter(article=>article.category==='news').length,10);
 for(const original of legacy){
  const migrated=after.find(article=>article.id===original.id);
  if(original.category==='economy'){
   assert.equal(migrated.category,'news');assert.ok(Date.parse(migrated.updatedAt)>Date.parse(original.updatedAt),'Stale editor revisions are invalidated even for future revision times');
   const {category,updatedAt,...content}=migrated,{category:oldCategory,updatedAt:oldRevision,...oldContent}=original;assert.deepEqual(content,oldContent);
  }else assert.deepEqual(migrated,original);
 }
 const changed=after.find(article=>article.id===custom.id);assert.equal(changed.updatedAt,'2050-01-01T00:00:00.001Z');
 assert.throws(()=>store.save({title:custom.title,category:'news',status:'draft',content:custom.body.join('\n\n'),updatedAt:custom.updatedAt},custom.id),error=>error.status===409);
 const restarted=createArticleStore({dataDirectory,now:()=>new Date('2055-01-01T00:00:00.000Z')});assert.deepEqual(restarted.list(true),after,'Restart neither reruns the migration nor changes article history');
});
test('legacy publication timestamps are inferred before the category migration updates the editor revision',t=>{
 const dataDirectory=fixture(t);
 const article={...seed.find(article=>article.id===formerEconomyIds[0]),id:'article-legacy-economic-story',category:'economy',status:'published',publishedAt:'2026-11-07',updatedAt:'2026-11-07T09:30:00.000Z'};
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,importedCollections:['category-content-2026-11-14','category-article-minimum-2026','travel-guides-2026-12-05','travel-top10-2026-11-14','travel-top10-galleries-2026-11-14'],articles:[article]}));
 const migrated=createArticleStore({dataDirectory,now:()=>new Date('2026-11-15T12:00:00.000Z')}).list()[0];
 assert.equal(migrated.category,'news');assert.equal(migrated.updatedAt,'2026-11-15T12:00:00.000Z');assert.equal(migrated.publishedTimestamp,'2026-11-07T09:30:00.000Z');assert.equal(migrated.publishedTimestampInferred,true);assert.equal(migrated.publishedAt,article.publishedAt);
});

test('former Headlines assignments become News without changing publication history',t=>{
 const dataDirectory=fixture(t);
 const draft={...seed[0],id:'former-headline',category:'headlines',categories:['headlines','science','news'],status:'draft',updatedAt:'2026-11-15T00:00:00Z'};
 const published={...seed[1],id:'secondary-headline',category:'culture',categories:['culture','headlines'],status:'published',publishedTimestamp:'2026-11-14T18:00:00Z',updatedAt:'2026-11-15T00:00:00Z'};
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,articles:[draft,published]}));
 const now=()=>new Date('2026-11-16T00:00:00Z');
 const store=createArticleStore({dataDirectory,now});
 const result=store.list(true);
 assert.equal(result[0].category,'news');
 assert.deepEqual(result[0].categories,['news','science']);
 assert.equal(result[0].status,'draft');
 assert.deepEqual(result[1].categories,['culture','news']);
 assert.equal(result[1].publishedTimestamp,published.publishedTimestamp);
 assert.deepEqual(createArticleStore({dataDirectory,now}).list(true),result);
});
