'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {Readable}=require('node:stream');
const {createApp}=require('../server.cjs');
const {CATEGORIES}=require('../articles.cjs');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
const added={'historical-figures':'Топ-10 исторических личностей',sports:'Спорт',family:'Семья',gatherings:'Встречи',podcast:'Подкасты',education:'Образование',dating:'Дружба','travel-top10':'Топ-10 направлений по России',games:'Игры',cartoons:'Мультфильмы',blog:'Блог'};
function publicScope(extra={}){
 const scope={locale:'ru-RU',t:value=>value,...extra};vm.createContext(scope);
 vm.runInContext(source.slice(source.indexOf('const categoryNames='),source.indexOf('function mixArticles()'))+'\nthis.names=categoryNames;this.descriptions=categoryDescriptions;this.categoryIds=categories;',scope);
 return scope;
}
function request(app,method,url,body,headers={}){return new Promise((resolve,reject)=>{const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.method=method;req.url=url;req.headers={host:'localhost:5173','content-type':'application/json',...headers};req.socket={remoteAddress:'127.0.0.1'};const res={headersSent:false,headers:{},setHeader(key,value){this.headers[key.toLowerCase()]=value;},writeHead(status,values={}){this.status=status;for(const [key,value]of Object.entries(values))this.setHeader(key,value);},end(body){resolve({status:this.status,headers:this.headers,json:()=>JSON.parse(body)});},destroy(){reject(new Error('Response destroyed'));}};app(req,res);});}
test('editorial categories remain available and public navigation groups member sections',()=>{
 const scope=publicScope(),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.equal(Object.keys(CATEGORIES).length,22);assert.ok(!Object.hasOwn(CATEGORIES,'calendar'));assert.ok(!Object.hasOwn(CATEGORIES,'economy'));assert.ok(!html.includes('data-category="economy"'));assert.equal(scope.categoryIds.length,22);
 for(const [id,label]of Object.entries(CATEGORIES)){assert.equal(scope.names[id],label);assert.ok(scope.descriptions[id]);}
 for(const [id,label]of Object.entries(added))assert.equal(CATEGORIES[id],label);
 const nav=html.match(/<nav[^>]*id="main-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
 assert.equal(CATEGORIES.christianity,'Религия');
 assert.match(nav, /data-category="christianity"[^>]*>Религия<\/a>/);
 const hidden=['games','cartoons','parties','gatherings','russian'];
 for(const id of Object.keys(CATEGORIES).filter(id=>!hidden.includes(id)))assert.ok(nav.includes(`data-category="${id}"`));
 for(const id of hidden)assert.ok(!nav.includes(`data-category="${id}"`));
 assert.match(html,/data-friendship="meetups"/);
 assert.match(html,/data-friendship="private-parties"/);
 assert.doesNotMatch(html,/id="game-category-filters"|id="editorial-section"|id="choice-rail"|class="country-mark"/);
 assert.match(html,/href="#page-top"/);
 assert.ok(html.includes('id="top-ten-title">Топ-10 направлений по России'),'Travel Top 10 remains independent');
});
test('all main category choices use the expanded visible navigation',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),css=fs.readFileSync(path.join(root,'assets/navigation.css'),'utf8');
 assert.ok(html.includes('assets/navigation.css'));
 const nav=css.match(/\.header #main-nav\s*\{([^}]+)\}/)[1];
 assert.match(nav,/flex-wrap:\s*wrap/);assert.match(nav,/overflow:\s*visible/);
 assert.match(nav,/height:\s*auto/);assert.match(css,/\.feature-stage\s*\{height:max\(460px,/);
});
test('administrator category data accepts publishing in every new category and retains publications after restart',async t=>{
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-categories-'));const app=createApp({dataDirectory,adminPassword:'category-test-password'});
 t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});
 const login=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:'category-test-password'});const cookie=login.headers['set-cookie'].split(';')[0];
 const library=(await request(app,'GET','/api/admin/articles',undefined,{cookie})).json();assert.equal(library.taxonomy.categories.filter(category=>category.parent===null).length,22);
 assert.equal(library.taxonomy.categories.filter(category=>category.parent==='culture').length,5);
 assert.ok(!Object.hasOwn(library.categories,'economy'));
 assert.equal((await request(app,'POST','/api/admin/articles',{title:'Retired category',category:'economy',status:'published',content:'This retired category must no longer accept a new publication.'},{cookie})).status,400);
 const russianIds=library.articles.filter(article=>article.category==='russian').map(article=>article.id);
 const publications=[],memberPublications=[];
 for(const category of Object.keys(added)){
  const rank=category==='historical-figures'?{historicalRank:1}:{};
  if(category==='travel-top10'){
   const occupant=library.articles.find(article=>article.topTenRank===1);
   Object.assign(rank,{topTenRank:1,replaceTopTen:{topTenRank:occupant.id}});
  }
  const response=await request(app,'POST','/api/admin/articles',{title:`New ${category} article`,category,...rank,status:'published',content:'A complete article that can be published in this newly added section.',date:'2026-11-14'},{cookie});
  assert.equal(response.status,201,category);assert.equal(response.json().article.category,category);if(['gatherings','dating'].includes(category))memberPublications.push(response.json().article.id);else publications.push(response.json().article.id);
 }
 const restarted=createApp({dataDirectory,adminPassword:'category-test-password'});t.after(()=>restarted.closeArticleStreams());
 const published=(await request(restarted,'GET','/api/articles')).json().articles;
 assert.ok(!published.some(article=>memberPublications.includes(article.id)));
 assert.ok(publications.every(id=>published.some(article=>article.id===id)));
 assert.deepEqual(published.filter(article=>article.category==='russian').map(article=>article.id),russianIds,'Existing Russian articles retain their category and IDs');
});
test('an article can publish in multiple categories under the same ID',async t=>{
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'lar-article-categories-'));
 const options={dataDirectory,adminPassword:'category-test-password'};
 const app=createApp(options);
 t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});
 const login=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:options.adminPassword});
 const cookie=login.headers['set-cookie'].split(';')[0];
 const input={title:'An editorial article',category:'news',categories:['news','science','science','cuisine'],status:'published',content:'A complete article with enough text to publish.'};
 assert.equal((await request(app,'POST','/api/admin/articles',{...input,categories:['unknown']},{cookie})).status,400);
 const saved=await request(app,'POST','/api/admin/articles',input,{cookie});
 assert.equal(saved.status,201);
 const {article}=saved.json();
 assert.deepEqual(article.categories,['news','science','cuisine']);
 const restarted=createApp(options);
 t.after(()=>restarted.closeArticleStreams());
 const index=(await request(restarted,'GET','/api/article-index?lang=en&q=Science')).json().articles;
 assert.deepEqual(index.filter(item=>item.id===article.id).map(item=>item.categories),[article.categories]);
 const updated=await request(app,'PUT','/api/admin/articles/'+article.id,{...input,categories:['news','science'],updatedAt:article.updatedAt},{cookie});
 assert.equal(updated.status,200);
 assert.equal(updated.json().article.id,article.id);
 const after=(await request(app,'GET','/api/article-index/'+article.id)).json().article;
 assert.deepEqual(after.categories,['news','science']);
});

test('category sections keep Games topics distinct while search spans all categories',()=>{
 const articles=[{id:'game',category:'games'},{id:'cartoon',category:'cartoons'},{id:'russian',category:'russian'},{id:'sport',category:'sports'}].map(article=>({...article,title:article.id,description:'A useful introduction',format:'Статья',body:['Text'],sources:[],date:'2026-11-14'}));
 const state={category:'games',format:'all',query:'',sort:'mixed'};
 const scope=publicScope({mixedArticles:articles,state});
 vm.runInContext(source.slice(source.indexOf('function filteredEvents(){'),source.indexOf('\nfunction render(){')),scope);
 for(const category of ['games','cartoons','russian','sports']){state.category=category;assert.deepEqual(articles.filter(article=>scope.matchesCategory(article,category)).map(article=>article.category),[category]);assert.equal(scope.filteredEvents().length,4,'Navigation does not narrow search');}
 state.category='all';state.query='подкасты';assert.equal(scope.filteredEvents().length,0);
 state.query='спорт';assert.deepEqual(Array.from(scope.filteredEvents(),article=>article.id),['sport']);
});
test('search results appear only with a query and category navigation keeps Friendships visible',()=>{
 const nodes=new Map();
 const node=()=>({hidden:false,textContent:'',value:'',innerHTML:'',attributes:{},classList:{toggle(name,value){this[name]=value;}},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];}});
 const $=selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);};
 const links=['games','russian','sports'].map(category=>({...node(),dataset:{category}}));
 const state={category:'russian',query:'',limit:14};
 const scope=publicScope({friendshipMember:null,state,events:[],filteredEvents:()=>[],card:()=>'',renderFavorites(){},$, $$:()=>links});
 vm.runInContext(source.slice(source.indexOf('function render(){'),source.indexOf('\nfunction categorySectionId(')),scope);
 scope.render();assert.equal(links[1].attributes['aria-current'],'location');
 assert.equal($('#friendships-view').hidden,true);assert.equal($('#friendships-gate').hidden,false);assert.equal($('#search-results').hidden,true);
 state.category='sports';scope.render();assert.equal(links[1].attributes['aria-current'],undefined);assert.equal(links[2].attributes['aria-current'],'location');
 assert.equal($('#friendships-view').hidden,true);assert.equal($('#friendships-gate').hidden,false);
 state.query='спорт';scope.render();assert.equal($('#search-results').hidden,false);
 state.query='';scope.render();assert.equal($('#search-results').hidden,true);
});
test('the administrator selects categories in one checklist and retains their priority order',()=>{
 const admin=fs.readFileSync(path.join(root,'admin.js'),'utf8');
 const options={addEventListener(type,handler){this.change=handler;}};
 const primary={};
 const articleEditor={categories:CATEGORIES,selectedCategories:[]};
 const scope={articleEditor,escapeHTML:String,renderTopTenChoices(){},$:selector=>selector==='#article-category-options'?options:primary};
 vm.createContext(scope);
 vm.runInContext(admin.slice(admin.indexOf('function showPrimaryArticleCategory('),admin.indexOf('function renderArticleLibrary(')),scope);
 vm.runInContext(admin.slice(admin.indexOf("$('#article-category-options').addEventListener"),admin.indexOf('function updateArticleCalendarFields(')),scope);
 scope.renderArticleCategoryChoices(['russian','games']);
 assert.equal((options.innerHTML.match(/type="checkbox"/g)||[]).length,22);
 for(const id of ['games','cartoons','russian','sports','blog'])assert.ok(options.innerHTML.includes(`value="${id}"`));
 for(const id of ['calendar','headlines'])assert.ok(!options.innerHTML.includes(`value="${id}"`));
 assert.ok(options.innerHTML.includes('value="russian" checked'));
 assert.ok(options.innerHTML.includes('value="games" checked'));
 assert.ok(primary.textContent.includes(CATEGORIES.russian));
 options.change({target:{value:'sports',checked:true}});
 assert.deepEqual(Array.from(articleEditor.selectedCategories),['russian','games','sports']);
 options.change({target:{value:'russian',checked:false}});
 assert.deepEqual(Array.from(articleEditor.selectedCategories),['games','sports']);
 assert.ok(primary.textContent.includes(CATEGORIES.games));
});

test('Headlines limits the feed to the latest publications across categories',()=>{
 const scope={articlePublicationTime:require('../assets/carousel-model.js').publicationTime};
 vm.createContext(scope);
 vm.runInContext(source.slice(source.indexOf('function recentHeadlines('),source.indexOf('function renderHeadlines(')),scope);
 const articles=Array.from({length:14},(_,index)=>({
  id:`article-${index}`,category:index%2?'news':'science',date:'2050-01-01',
  publishedTimestamp:`2026-11-${String(index+1).padStart(2,'0')}T15:00:00Z`
 }));
 const ids=Array.from(scope.recentHeadlines(articles),article=>article.id);
 assert.deepEqual(ids,articles.slice(2).reverse().map(article=>article.id));
 assert.equal(articles[0].id,'article-0');
});

test('homepage sections can be reordered without becoming deletable or assignable categories',async t=>{
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'lar-homepage-sections-'));
 const options={dataDirectory,adminPassword:'category-test-password'};
 const app=createApp(options);
 t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});
 const login=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:options.adminPassword});
 const auth={cookie:login.headers['set-cookie'].split(';')[0]};
 const route='/api/admin/categories';
 const {taxonomy}= (await request(app,'GET',route,undefined,auth)).json();
 assert.deepEqual(taxonomy.sectionOrder.slice(0,3),['headlines','calendar','news']);
 for(const id of ['headlines','calendar']){
  assert.ok(!taxonomy.categories.some(row=>row.id===id));
  assert.equal((await request(app,'PUT',route,{...taxonomy,sectionOrder:taxonomy.sectionOrder.filter(item=>item!==id)},auth)).status,400);
  assert.equal((await request(app,'POST',route+'/unprotect',{id,revision:taxonomy.revision,password:options.adminPassword},auth)).status,409);
  const article={title:'Invalid assignment',category:id,status:'published',content:'This article has enough content to publish.'};
  assert.equal((await request(app,'POST','/api/admin/articles',article,auth)).status,400);
 }
 const sectionOrder=['calendar','news','headlines',...taxonomy.sectionOrder.slice(3)];
 assert.equal((await request(app,'PUT',route,{...taxonomy,sectionOrder},auth)).status,200);
 const restarted=createApp(options);
 t.after(()=>restarted.closeArticleStreams());
 const catalog=(await request(restarted,'GET','/api/article-index')).json();
 assert.deepEqual(catalog.taxonomy.sectionOrder,sectionOrder);
});

test('category editing protects existing roots and moves articles with no remaining assignment to a private, durable backup',async t=>{
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'lar-category-manager-'));
 const options={dataDirectory,adminPassword:'category-test-password'};
 const app=createApp(options);
 t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});
 const anonymous=await request(app,'GET','/api/admin/categories');
 assert.equal(anonymous.status,401);
 const login=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:options.adminPassword});
 const cookie=login.headers['set-cookie'].split(';')[0];
 const auth={cookie};
 const route='/api/admin/categories';
 const initial=(await request(app,'GET',route,undefined,auth)).json();
 assert.equal(initial.backupCount,0);
 assert.ok(!initial.taxonomy.categories.some(category=>category.id==='headlines'));
 assert.ok(!initial.protectedCategories.includes('headlines'));
 const reserved={id:'headlines',label:'Последние публикации',parent:null};
 assert.equal((await request(app,'PUT',route,{...initial.taxonomy,categories:[...initial.taxonomy.categories,reserved]},auth)).status,400);
 const roots=initial.taxonomy.categories;
 const withoutNews=roots.filter(row=>row.id!=='news');
 assert.equal((await request(app,'PUT',route,{revision:0,categories:withoutNews},auth)).status,400);
 const withoutDefaultChild=roots.filter(row=>row.id!=='culture-literature');
 const created={id:'weekend-trips',label:'Поездки на выходные',english:'Weekend trips',parent:null};
 const child={id:'day-trips',label:'Однодневные поездки',english:'Day trips',parent:created.id};
 const members={id:'member-trips',label:'Закрытые поездки',parent:'dating'};
 const result=await request(app,'PUT',route,{revision:0,categories:[created,...withoutDefaultChild,members,child],password:options.adminPassword},auth);
 assert.equal(result.status,200);
 assert.equal((await request(app,'PUT',route,{revision:0,categories:roots},auth)).status,409);
 const index=(await request(app,'GET','/api/article-index')).json();
 assert.equal(index.taxonomy.categories[0].id,created.id);
 assert.equal(index.taxonomy.categories.at(-1).parent,created.id);
 assert.ok(!index.taxonomy.categories.some(row=>row.id==='culture-literature'));

 const content='A complete and persistent article for the category backup.';
 const make=(title,categories,status='published')=>request(app,'POST','/api/admin/articles',{title,categories,status,content},auth);
 const original=await make('Single category article',[child.id]);
 const multiple=await make('Multiple category article',[child.id,'news']);
 const draft=await make('Category draft',[created.id],'draft');
 for(const response of [original,multiple,draft])assert.equal(response.status,201);
 const single=original.json().article;
 const multi=multiple.json().article;
 const storedDraft=draft.json().article;
 const privateArticle=(await make('Originally member-only article',[members.id,'news'])).json().article;
 assert.equal((await request(app,'GET','/api/article-index/'+privateArticle.id)).status,401);
 const input={revision:1,categories:withoutDefaultChild};
 assert.equal((await request(app,'PUT',route,input,auth)).status,400);
 assert.equal((await request(app,'PUT',route,{...input,password:'incorrect'},auth)).status,403);
 assert.equal((await request(app,'GET',route,undefined,auth)).json().taxonomy.revision,1);
 assert.equal((await request(app,'GET','/api/article-index/'+single.id)).status,200);
 const update=await request(app,'PUT',route,{...input,password:options.adminPassword},auth);
 assert.equal(update.status,200);
 assert.equal(update.json().backupCount,2);
 assert.equal((await request(app,'GET','/api/article-index/'+single.id)).status,404);
 assert.equal((await request(app,'GET','/api/article-index/'+privateArticle.id)).status,401);
 assert.ok(!(await request(app,'GET','/api/articles')).json().articles.some(item=>item.id===single.id));
 const remaining=(await request(app,'GET','/api/article-index/'+multi.id)).json().article;
 assert.deepEqual(remaining.categories,['news']);
 assert.equal(remaining.publishedTimestamp,multi.publishedTimestamp);
 assert.deepEqual(remaining.body,multi.body);

 const restarted=createApp(options);
 t.after(()=>restarted.closeArticleStreams());
 const restartLogin=await request(restarted,'POST','/api/admin/login',{username:'admin@admin.ru',password:options.adminPassword});
 const restartAuth={cookie:restartLogin.headers['set-cookie'].split(';')[0]};
 const snapshot=(await request(restarted,'GET','/api/admin/articles',undefined,restartAuth)).json();
 assert.equal(snapshot.backupCount,2);
 assert.equal(snapshot.taxonomy.revision,2);
 const backup=snapshot.articles.find(article=>article.id===single.id);
 assert.deepEqual(backup.body,single.body);
 assert.deepEqual(backup.categories,['category-backup']);
 assert.equal(backup.publishedTimestamp,single.publishedTimestamp);
 assert.equal(snapshot.articles.find(article=>article.id===storedDraft.id).status,'draft');
 const restored=await request(restarted,'PUT','/api/admin/articles/'+single.id,{title:single.title,categories:['travel'],status:'published',content,updatedAt:backup.updatedAt},restartAuth);
 assert.equal(restored.status,200);
 assert.equal(restored.json().article.publishedTimestamp,single.publishedTimestamp);
 assert.equal((await request(restarted,'GET','/api/article-index/'+single.id)).status,200);

 const unassigned=await request(restarted,'PUT','/api/admin/articles/'+single.id,{title:single.title,categories:[],status:'published',content,updatedAt:restored.json().article.updatedAt},restartAuth);
 assert.equal(unassigned.status,200);
 assert.equal(unassigned.json().article.category,'category-backup');
 assert.equal((await request(restarted,'GET',route,undefined,restartAuth)).json().backupCount,2);
});

test('unprotecting an original category requires the signed-in administrator’s password and survives a restart',async t=>{
 const {scryptSync}=require('node:crypto');
 const {createAdminAccounts}=require('../admin-accounts.cjs');
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'lar-category-protection-'));
 const password='CategoryOwner1!';
 const otherPassword='OtherEditor2!';
 const salt='category-protection-test';
 const bootstrap=()=>({id:'initial-admin',name:'Administrator',email:'admin@admin.ru',salt,hash:scryptSync(password,salt,64).toString('hex')});
 const accounts=createAdminAccounts({dataDirectory,bootstrap});
 await accounts.save({name:'Other editor',username:'other-editor',password:otherPassword},undefined,()=>true);
 const options={dataDirectory,adminPassword:password};
 const app=createApp(options);
 t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});
 const login=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password});
 const auth={cookie:login.headers['set-cookie'].split(';')[0]};
 const route='/api/admin/categories';
 const removalRoute=route+'/unprotect';
 const initial=(await request(app,'GET',route,undefined,auth)).json();
 assert.ok(initial.protectedCategories.includes('news'));
 assert.ok(initial.taxonomy.categories.every(category=>category.english));
 assert.ok(!Object.hasOwn(initial.taxonomy,'protectedIds'));
 const input={id:'news',revision:initial.taxonomy.revision,password};
 assert.equal((await request(app,'POST',removalRoute,input)).status,401);
 assert.equal((await request(app,'POST',removalRoute,input,{...auth,origin:'https://elsewhere.test'})).status,403);
 assert.equal((await request(app,'POST',removalRoute,{...input,password:otherPassword,username:'other-editor'},auth)).status,403);
 assert.equal((await request(app,'POST',removalRoute,{...input,password:''},auth)).status,400);
 const withoutNews=initial.taxonomy.categories.filter(category=>category.id!=='news');
 const forged={revision:input.revision,categories:withoutNews,protectedIds:[]};
 assert.equal((await request(app,'PUT',route,forged,auth)).status,400);

 const articleResult=await request(app,'POST','/api/admin/articles',{title:'Original category article',category:'news',status:'published',content:'This story is preserved when its category is removed.'},auth);
 assert.equal(articleResult.status,201);
 const article=articleResult.json().article;
 const unlocked=await request(app,'POST',removalRoute,input,auth);
 assert.equal(unlocked.status,200);
 const settings=unlocked.json();
 assert.ok(!settings.protectedCategories.includes('news'));
 assert.ok(settings.taxonomy.categories.some(category=>category.id==='news'));
 assert.equal((await request(app,'GET','/api/article-index/'+article.id)).status,200);

 const restarted=createApp(options);
 t.after(()=>restarted.closeArticleStreams());
 const restartLogin=await request(restarted,'POST','/api/admin/login',{username:'admin@admin.ru',password});
 const restartAuth={cookie:restartLogin.headers['set-cookie'].split(';')[0]};
 const saved=(await request(restarted,'GET',route,undefined,restartAuth)).json();
 assert.ok(!saved.protectedCategories.includes('news'));
 assert.ok(saved.protectedCategories.includes('culture'));
 const renamed=withoutNews.map(category=>category.id==='travel'?{...category,english:'Travel journal'}:category);
 assert.equal((await request(restarted,'PUT',route,{revision:saved.taxonomy.revision,categories:renamed},restartAuth)).status,200);
 assert.equal((await request(restarted,'GET','/api/article-index/'+article.id)).status,404);
 const savedLibrary=(await request(restarted,'GET','/api/admin/articles',undefined,restartAuth)).json();
 assert.equal(savedLibrary.articles.find(item=>item.id===article.id).category,'category-backup');
 assert.equal(savedLibrary.taxonomy.categories.find(category=>category.id==='travel').english,'Travel journal');
});
