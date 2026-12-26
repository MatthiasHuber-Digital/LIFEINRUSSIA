'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {createArticleStore}=require('../articles.cjs');
const root=path.resolve(__dirname,'..');
const data={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/articles.js'),'utf8'),data);
const articles=JSON.parse(JSON.stringify(data.window.siteArticles));
const guides=articles.filter(article=>article.topTenRank);
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-travel-top10-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));return dataDirectory;}

test('an existing library imports guides once, preserves editor content, and respects later edits and deletions',t=>{
 const dataDirectory=fixture(t);
 const custom={...articles[0],id:'article-user-test',title:'Test Article',status:'published',publishedTimestamp:'2026-11-07T10:00:00.000Z',updatedAt:'2026-11-13T10:00:00.000Z'};
 const existingGuide={...guides[0],title:'A previously edited guide',status:'draft',updatedAt:'2026-11-13T11:00:00.000Z'};
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,articles:[custom,existingGuide]}));
 const store=createArticleStore({dataDirectory});
 assert.deepEqual(store.list(true).find(article=>article.id===custom.id),custom,'User publication remains intact');
 assert.deepEqual(store.list(true).find(article=>article.id===existingGuide.id),existingGuide,'Existing guide is not overwritten or republished');
 assert.equal(store.list(true).filter(article=>article.topTenRank).length,10);
 const guide=store.list().find(article=>article.topTenRank===2);
 const edited=store.save({title:'Edited destination guide',category:guide.category,status:'published',content:guide.body.join('\n\n'),image:guide.image,imageCaption:guide.imageCaption,updatedAt:guide.updatedAt},guide.id);
 assert.equal(edited.topTenRank,2,'Normal editor save retains curated position');
 const removedId=guides.find(article=>article.topTenRank===3).id;store.remove(removedId);
 const restarted=createArticleStore({dataDirectory});
 assert.equal(restarted.list(true).filter(article=>article.topTenRank).length,9);
 assert.ok(!restarted.list(true).some(article=>article.id===removedId),'Deleted guide is not reimported');
 assert.equal(restarted.list().find(article=>article.id===guide.id).title,'Edited destination guide');
 assert.deepEqual(restarted.list(true).find(article=>article.id===existingGuide.id),existingGuide);
 assert.equal(restarted.list().filter(article=>article.id===custom.id).length,1);
});

test('existing single-photo destination articles gain popup galleries once without replacing editor pictures or article text',t=>{
 const dataDirectory=fixture(t);
 const legacy={...guides[0],title:'My edited Moscow introduction',status:'published',updatedAt:'2026-11-14T10:00:00.000Z',imageCaption:'My existing cover caption',sources:guides[0].sources.filter(source=>!source.publisher.includes('галереи'))};delete legacy.images;
 const customGallery={...guides[1],status:'published',images:[{image:'assets/art.jpg',imageAlt:'My own picture',imageCaption:'My credit',imageFit:'contain'}]};
 const changedCover={...guides[2],status:'draft',image:'assets/city.jpg'};delete changedCover.images;
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,importedCollections:['category-content-2026-11-14','category-article-minimum-2026','travel-guides-2026-12-05','travel-top10-2026-11-14'],articles:[legacy,customGallery,changedCover]}));
 const store=createArticleStore({dataDirectory});assert.equal(store.list(true).length,3,'No deleted guides reappear');
 const updated=store.list(true).find(article=>article.id===legacy.id);
 assert.equal(updated.images.length,2);assert.equal(updated.images[0].imageCaption,legacy.imageCaption);assert.equal(updated.images[1].image,guides[0].images[1].image);
 for(const field of ['title','body','status','publishedAt','updatedAt'])assert.deepEqual(updated[field],legacy[field]);
 assert.deepEqual(store.list(true).find(article=>article.id===customGallery.id),customGallery);
 assert.deepEqual(store.list(true).find(article=>article.id===changedCover.id),changedCover);
 const saved=store.save({title:updated.title,category:updated.category,status:'published',content:updated.body.join('\n\n'),images:[updated.images[0]],sourceUrl:updated.sources[0].url,sourcePublisher:updated.sources[0].publisher,updatedAt:updated.updatedAt},updated.id);
 assert.deepEqual(saved.sources,updated.sources,'Photo credits survive a normal editor save');
 const restarted=createArticleStore({dataDirectory});assert.equal(restarted.list().find(article=>article.id===legacy.id).images.length,1,'A later photo removal remains removed');
});

test('Top 10 rendering selects only the designated travel guides and follows curated order after live changes',()=>{
 const nodes=new Map();
 const $=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',hidden:false,dataset:{}});return nodes.get(selector);};
 const scope={t:value=>value,events:[...articles].reverse(),mixedArticles:[articles[0]],categoryNames:{travel:'Путешествия','travel-top10':'Топ-10 направлений по России'},card:article=>article.id,categoryPageSizes:new Map(),categorySectionSnapshots:new Map(),escapeHTML:value=>String(value),window:{CultureTopics:require('../assets/culture-topics.js')},$};
 const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
 vm.createContext(scope);
 vm.runInContext(source.slice(source.indexOf('function matchesCategory('),source.indexOf('function mixArticles(')),scope);
 vm.runInContext(source.slice(source.indexOf('function renderArticleCollections(){'),source.indexOf('function renderCultureTopics(')),scope);
 scope.renderArticleCollections();
 const listed=Array.from($('#top-ten-list').innerHTML.matchAll(/data-event="([^"]+)"/g),match=>match[1]);
 assert.deepEqual(listed,guides.map(article=>article.id));
 assert.ok(!listed.includes(articles[0].id),'Mixed-category lead articles cannot enter Top 10');
 scope.events=scope.events.filter(article=>article.id!==guides[0].id);
 scope.renderArticleCollections();
 assert.ok(!$('#top-ten-list').innerHTML.includes(guides[0].id),'Unpublished/deleted guide disappears');
 assert.equal(($('#top-ten-list').innerHTML.match(/class="top-ten-item"/g)||[]).length,9);
 scope.events=[...articles.filter(article=>!article.topTenRank),{...articles[0],id:'additional-guide',category:'travel',categories:['travel','travel-top10','dating'],topTenRank:undefined}];
 scope.renderArticleCollections();assert.equal($('#top-ten-section').hidden,false);assert.equal($('#top-ten-list').innerHTML,'');
 assert.match($('#top-ten-articles').innerHTML,/additional-guide/);
});
