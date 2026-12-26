'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {Readable}=require('node:stream');const {createApp}=require('../server.cjs');
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-editor-test-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));return {dataDirectory,app:createApp({dataDirectory,adminPassword:'editor-test-password'})};}
function request(app,method,url,body,headers={}){return new Promise((resolve,reject)=>{const binary=Buffer.isBuffer(body);const req=Readable.from(body===undefined?[]:[binary?body:JSON.stringify(body)]);req.method=method;req.url=url;req.headers={host:'localhost:5173','content-type':binary?'image/png':'application/json',...headers};req.socket={remoteAddress:'127.0.0.1'};const res={headersSent:false,headers:{},setHeader(key,value){this.headers[key.toLowerCase()]=value;},writeHead(status,values={}){this.status=status;for(const [key,value]of Object.entries(values))this.setHeader(key,value);this.headersSent=true;},end(content){resolve({status:this.status,headers:this.headers,text:content?.toString(),json:()=>JSON.parse(content)});},destroy(){reject(new Error('Response destroyed'));}};app(req,res);});}
async function signIn(app){const response=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:'editor-test-password'});return response.headers['set-cookie'].split(';')[0];}
const draft={title:'An original article',category:'culture',content:'A meaningful first paragraph for this newly written article.\n\nA second paragraph with further details.',description:'An introduction',status:'draft',date:'2026-11-07',author:'Editor'};
test('drafts are private; publishing, updating, unpublishing and deletion persist across restarts',async t=>{
 const f=fixture(t),cookie=await signIn(f.app);const initial=(await request(f.app,'GET','/api/articles')).json().articles.length;
 const created=await request(f.app,'POST','/api/admin/articles',draft,{cookie});assert.equal(created.status,201);let article=created.json().article;
 assert.equal((await request(f.app,'GET','/api/articles')).json().articles.length,initial);
 assert.ok(!(await request(f.app,'GET','/assets/articles.js')).text.includes(article.id));
 assert.ok((await request(f.app,'GET','/api/admin/articles',undefined,{cookie})).json().articles.some(a=>a.id===article.id));
 const publish=await request(f.app,'PUT',`/api/admin/articles/${article.id}`,{...draft,status:'published',updatedAt:article.updatedAt},{cookie});assert.equal(publish.status,200);article=publish.json().article;
 assert.equal((await request(f.app,'GET','/api/articles')).json().articles.length,initial+1);assert.equal(article.body.length,2);assert.equal(article.author,'Editor');
 const restarted=createApp({dataDirectory:f.dataDirectory,adminPassword:'editor-test-password'});assert.ok((await request(restarted,'GET','/api/articles')).json().articles.some(a=>a.id===article.id));
 const stale=await request(f.app,'PUT',`/api/admin/articles/${article.id}`,{...draft,updatedAt:'old'},{cookie});assert.equal(stale.status,409);
 const unpublished=await request(f.app,'PUT',`/api/admin/articles/${article.id}`,{...draft,updatedAt:article.updatedAt},{cookie});assert.equal(unpublished.status,200);assert.equal((await request(f.app,'GET','/api/articles')).json().articles.length,initial);
 assert.equal((await request(f.app,'DELETE',`/api/admin/articles/${article.id}`,undefined,{cookie})).status,200);
 assert.ok(!(await request(f.app,'GET','/api/admin/articles',undefined,{cookie})).json().articles.some(a=>a.id===article.id));
});
test('article changes and image uploads require authentication and same-origin requests',async t=>{
 const {app}=fixture(t);
 for(const method of ['GET','POST'])assert.equal((await request(app,method,'/api/admin/articles',method==='POST'?draft:undefined)).status,401);
 for(const method of ['PUT','DELETE'])assert.equal((await request(app,method,'/api/admin/articles/test',draft)).status,401);
 assert.equal((await request(app,'POST','/api/admin/uploads',Buffer.from('image'))).status,401);
 const cookie=await signIn(app);for(const method of ['POST','PUT','DELETE'])assert.equal((await request(app,method,'/api/admin/articles/test',draft,{cookie,origin:'https://other.example'})).status,403);
 assert.equal((await request(app,'GET','/.data/articles.json')).status,404);
});
test('publishing validates content, category, dates and source URLs; image files are served safely',async t=>{
 const {app}=fixture(t),cookie=await signIn(app);
 for(const invalid of [{content:''},{category:'unknown'},{date:'2026-02-31'},{sourceUrl:'javascript:alert(1)'},{image:'../../server.cjs'},{category:'calendar',showInCalendar:true,eventStart:'2026-12-04'},{showInCalendar:true},{showInCalendar:'true'},{showInCalendar:true,eventStart:'2026-12-04',eventEnd:'2026-12-03'}])assert.equal((await request(app,'POST','/api/admin/articles',{...draft,status:'published',...invalid},{cookie})).status,400);
 const svg=await request(app,'POST','/api/admin/uploads',Buffer.from('<svg onload="alert(1)"></svg>'),{cookie});assert.equal(svg.status,400);
 const image=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);const upload=await request(app,'POST','/api/admin/uploads',image,{cookie});assert.equal(upload.status,201);
 const imagePath=upload.json().image;
 assert.equal((await request(app,'GET',imagePath)).status,404);
 const stored=await request(app,'GET',imagePath,undefined,{cookie});assert.equal(stored.status,200);assert.equal(stored.headers['content-type'],'image/png');
 assert.equal((await request(app,'POST','/api/admin/articles',{...draft,status:'published',image:imagePath},{cookie})).status,201);
 assert.equal((await request(app,'GET',imagePath)).status,200);
 const oversized=await request(app,'POST','/api/admin/uploads',Buffer.alloc(5*1024*1024+1),{cookie});assert.equal(oversized.status,413);
});

test('Calendar visibility is an article setting and can be toggled independently of category',async t=>{
 const {app,dataDirectory}=fixture(t),cookie=await signIn(app);
 const publish={...draft,status:'published',category:'science'};
 const created=await request(app,'POST','/api/admin/articles',{...publish,showInCalendar:true,eventStart:'2026-12-04',venue:'Online'},{cookie});
 assert.equal(created.status,201);
 const article=created.json().article;
 assert.equal(article.category,'science');assert.equal(article.showInCalendar,true);
 assert.equal(article.eventEnd,article.eventStart);
 const edited=await request(app,'PUT',`/api/admin/articles/${article.id}`,{...publish,category:'education',updatedAt:article.updatedAt},{cookie});
 assert.equal(edited.status,200);assert.equal(edited.json().article.showInCalendar,true);
 const removed=await request(app,'PUT',`/api/admin/articles/${article.id}`,{...publish,category:'education',showInCalendar:false,updatedAt:edited.json().article.updatedAt},{cookie});
 assert.equal(removed.status,200);
 const restarted=createApp({dataDirectory,adminPassword:'editor-test-password'});
 t.after(()=>restarted.closeArticleStreams());
 const stored=(await request(restarted,'GET','/api/articles')).json().articles.find(item=>item.id===article.id);
 assert.equal(stored.category,'education');assert.equal(stored.showInCalendar,false);assert.equal(stored.eventStart,article.eventStart);assert.equal(stored.venue,'Online');
});

test('legacy Calendar articles migrate to editorial categories with dates, IDs, and history preserved',t=>{
 const {createArticleStore}=require('../articles.cjs');
 const {dataDirectory}=fixture(t);
 const known=createArticleStore({dataDirectory}).list().find(article=>article.id==='bookfair-december');
 const custom={...known,id:'article-custom-event',status:'draft',title:'Editor event',publishedTimestamp:'2026-11-08T10:00:00.000Z'};
 const legacy=[known,custom].map(({showInCalendar,...article})=>({...article,category:'calendar'}));
 fs.writeFileSync(path.join(dataDirectory,'articles.json'),JSON.stringify({version:1,importedCollections:['category-content-2026-11-14','category-article-minimum-2026','travel-top10-2026-11-14','travel-top10-galleries-2026-11-14'],articles:legacy}));
 const migrated=createArticleStore({dataDirectory,now:()=>new Date('2026-11-20T12:00:00.000Z')}).list(true);
 for(const [old,category] of [[legacy[0],'culture'],[legacy[1],'social']]){
  const next=migrated.find(article=>article.id===old.id);
  assert.deepEqual(next,{...old,category,showInCalendar:true,updatedAt:'2026-11-20T12:00:00.000Z'});
 }
 assert.deepEqual(createArticleStore({dataDirectory,now:()=>new Date('2026-11-21T12:00:00.000Z')}).list(true),migrated);
});

test('publication timestamps distinguish same-day posts, stay unchanged on edits and advance on republishing',t=>{
 const {createArticleStore}=require('../articles.cjs');const f=fixture(t);const instant=new Date('2027-01-15T10:00:00.000Z');
 const store=createArticleStore({dataDirectory:f.dataDirectory,now:()=>instant});
 const first=store.save({...draft,status:'published',date:'2099-01-01'});
 const second=store.save({...draft,title:'A second publication',status:'published'});
 assert.equal(first.publishedAt,'2027-01-15');assert.equal(first.publishedTimestamp,'2027-01-15T10:00:00.000Z');
 assert.ok(Date.parse(second.publishedTimestamp)>Date.parse(first.publishedTimestamp),'Publishing in the same millisecond still has a strict order');
 instant.setUTCHours(11);
 const edited=store.save({...draft,title:'Edited first article',status:'published',updatedAt:first.updatedAt},first.id);
 assert.equal(edited.publishedTimestamp,first.publishedTimestamp);assert.equal(edited.publishedAt,first.publishedAt);
 const unpublished=store.save({...draft,status:'draft',updatedAt:edited.updatedAt},first.id);
 const republished=store.save({...draft,status:'published',updatedAt:unpublished.updatedAt},first.id);
 assert.ok(Date.parse(republished.publishedTimestamp)>Date.parse(second.publishedTimestamp));
 const restarted=createArticleStore({dataDirectory:f.dataDirectory});assert.equal(restarted.list().find(article=>article.id===first.id).publishedTimestamp,republished.publishedTimestamp);
});

test('published-change notifications follow persistence and exclude private draft writes',t=>{
 const {createArticleStore}=require('../articles.cjs');const f=fixture(t);let notifications=0;
 const store=createArticleStore({dataDirectory:f.dataDirectory,onPublishedChange:()=>{notifications++;assert.ok(fs.existsSync(path.join(f.dataDirectory,'articles.json')));}});
 const savedDraft=store.save(draft);assert.equal(notifications,0);
 const editedDraft=store.save({...draft,title:'Edited draft',updatedAt:savedDraft.updatedAt},savedDraft.id);assert.equal(notifications,0);
 const published=store.save({...draft,status:'published',updatedAt:editedDraft.updatedAt},savedDraft.id);assert.equal(notifications,1);
 const updated=store.save({...draft,status:'published',title:'Updated publication',updatedAt:published.updatedAt},savedDraft.id);assert.equal(notifications,2);
 store.save({...draft,status:'draft',updatedAt:updated.updatedAt},savedDraft.id);assert.equal(notifications,3);
 store.remove(savedDraft.id);assert.equal(notifications,3);
 const other=store.save({...draft,status:'published'});assert.equal(notifications,4);store.remove(other.id);assert.equal(notifications,5);
 assert.throws(()=>store.save({...draft,status:'published',content:''}));assert.equal(notifications,5);
 const disconnected=createArticleStore({dataDirectory:f.dataDirectory,onPublishedChange:()=>{throw new Error('Disconnected subscriber');}});
 assert.doesNotThrow(()=>disconnected.save({...draft,status:'published'}));
});

test('legacy custom publication timestamps are inferred once without changing article content or promoting later edits',t=>{
 const {createArticleStore}=require('../articles.cjs');const f=fixture(t);
 const base=createArticleStore({dataDirectory:f.dataDirectory}).list()[0];
 const legacy={...base,id:'article-legacy-custom',publishedAt:'2026-11-07',updatedAt:'2026-11-07T06:59:36.146Z'};
 const incompatible={...base,id:'article-later-edit',publishedAt:'2026-11-07',updatedAt:'2026-11-09T14:00:00.000Z'};
 const normalized={...base,id:'article-offset-time',publishedAt:'2026-11-07',updatedAt:'2026-11-08T01:00:00+03:00'};
 const invalid={...base,id:'article-invalid-day',publishedAt:'invalid',updatedAt:'2026-11-07T06:59:36.146Z'};
 const existing={...legacy,id:'article-existing-timestamp',publishedTimestamp:'2026-11-07T04:00:00.000Z'};
 fs.writeFileSync(path.join(f.dataDirectory,'articles.json'),JSON.stringify({version:1,articles:[legacy,incompatible,normalized,invalid,existing,base]}));
 const store=createArticleStore({dataDirectory:f.dataDirectory,now:()=>new Date('2026-11-10T12:00:00.000Z')});
 const migrated=store.list().find(article=>article.id===legacy.id);
 assert.equal(migrated.publishedTimestamp,'2026-11-07T06:59:36.146Z');assert.equal(migrated.publishedTimestampInferred,true);
 const {publishedTimestamp,publishedTimestampInferred,...content}=migrated;assert.deepEqual(content,legacy,'Migration changes only publication metadata');
 assert.equal(store.list().find(article=>article.id===incompatible.id).publishedTimestamp,'2026-11-07T00:00:00.000Z');
 assert.equal(store.list().find(article=>article.id===normalized.id).publishedTimestamp,'2026-11-07T22:00:00.000Z');
 assert.equal(store.list().find(article=>article.id===invalid.id).publishedTimestamp,undefined);
 assert.deepEqual(store.list().find(article=>article.id===base.id),base,'Seed articles are untouched');
 assert.deepEqual(store.list().find(article=>article.id===existing.id),existing,'Existing exact timestamps are untouched');
 const persisted=JSON.parse(fs.readFileSync(path.join(f.dataDirectory,'articles.json'),'utf8')).articles.find(article=>article.id===legacy.id);assert.equal(persisted.publishedTimestamp,migrated.publishedTimestamp);
 const edited=store.save({...draft,title:'A later editorial change',status:'published',updatedAt:migrated.updatedAt,images:[]},legacy.id);
 assert.equal(edited.publishedTimestamp,migrated.publishedTimestamp);assert.equal(edited.publishedTimestampInferred,true);assert.notEqual(edited.updatedAt,migrated.updatedAt);
 const restarted=createArticleStore({dataDirectory:f.dataDirectory});assert.equal(restarted.list().find(article=>article.id===legacy.id).publishedTimestamp,migrated.publishedTimestamp);
});

test('Top 10 places are independent and an occupied place requires confirmation before publishing',async t=>{
 const {app,dataDirectory}=fixture(t),cookie=await signIn(app);
 const headers={cookie};
 const url='/api/admin/articles';
 const destination=(await request(app,'GET',url,undefined,headers)).json().articles.find(article=>article.topTenRank===1);
 const historical={...draft,category:'historical-figures',historicalRank:1,status:'published'};
 assert.equal((await request(app,'POST',url,{...historical,historicalRank:undefined},headers)).status,400);
 assert.equal((await request(app,'POST',url,{...historical,status:'draft',historicalRank:null},headers)).status,400);
 assert.equal((await request(app,'POST',url,{...historical,status:'draft',categories:['travel-top10']},headers)).status,400);
 const first=await request(app,'POST',url,historical,headers);
 assert.equal(first.status,201);
 const figure=first.json().article;

 const replacement={...historical,title:'A replacement for both places',category:'travel-top10',categories:['historical-figures'],topTenRank:1};
 assert.equal((await request(app,'POST',url,replacement,headers)).status,409);
 const pending=await request(app,'POST',url,{...replacement,status:'draft'},headers);
 assert.equal(pending.status,201);
 const pendingArticle=pending.json().article;
 const publishUrl=url+'/'+pendingArticle.id;
 const confirmed={...replacement,updatedAt:pendingArticle.updatedAt,replaceTopTen:{topTenRank:destination.id,historicalRank:figure.id}};
 assert.equal((await request(app,'PUT',publishUrl,{...confirmed,replaceTopTen:{...confirmed.replaceTopTen,historicalRank:'stale-id'}},headers)).status,409);
 const published=await request(app,'PUT',publishUrl,confirmed,headers);
 assert.equal(published.status,200);
 assert.equal(published.json().replaced.length,2);

 const restarted=createApp({dataDirectory,adminPassword:'editor-test-password'});
 const entries=(await request(restarted,'GET','/api/article-index?lang=en')).json().articles;
 const winner=entries.find(article=>article.id===pendingArticle.id);
 assert.deepEqual([winner.topTenRank,winner.historicalRank],[1,1]);
 assert.equal(entries.find(article=>article.id===destination.id).topTenRank,undefined);
 assert.equal(entries.find(article=>article.id===figure.id).historicalRank,undefined);
});

test('saving an article applies a Top 10 move and article changes together',async t=>{
 const {app,dataDirectory}=fixture(t),cookie=await signIn(app);
 const headers={cookie};
 const url='/api/admin/articles';
 const {articles}= (await request(app,'GET','/api/admin/articles',undefined,headers)).json();
 const source=articles.find(article=>article.topTenRank===1);
 const target=articles.find(article=>article.topTenRank===2);
 const move={category:'travel-top10',from:1,to:2,articleId:source.id,updatedAt:source.updatedAt};
 const route=url+'/'+source.id;
 const input={...draft,title:'An updated destination guide',content:source.body.join('\n\n'),category:source.category,
  status:'published',updatedAt:source.updatedAt,topTenRank:2,topTenMoves:[move]};
 assert.equal((await request(app,'POST',url+'/top-ten',move,headers)).status,405);
 assert.equal((await request(app,'PUT',route,input)).status,401);
 assert.equal((await request(app,'PUT',route,input,headers)).status,409);
 const confirmed={...input,topTenMoves:[{...move,placement:{strategy:'replace',expected:[[target.id,target.updatedAt]]}}]};
 assert.equal((await request(app,'PUT',route,{...confirmed,content:''},headers)).status,400);
 const before=(await request(app,'GET',url,undefined,headers)).json().articles;
 assert.deepEqual(before.find(article=>article.id===source.id),source);
 assert.deepEqual(before.find(article=>article.id===target.id),target);
 const response=await request(app,'PUT',route,confirmed,headers);
 assert.equal(response.status,200);
 const {article:moved,replaced:[replaced]}=response.json();
 assert.equal(moved.title,input.title);
 assert.equal(moved.topTenRank,2);
 assert.equal(replaced.topTenRank,undefined);
 assert.deepEqual(moved.body,source.body);
 assert.equal(moved.publishedTimestamp,source.publishedTimestamp);
 assert.equal(replaced.status,'published');
 assert.equal((await request(app,'PUT',route,confirmed,headers)).status,409);
 const restarted=createApp({dataDirectory,adminPassword:'editor-test-password'});
 const entries=(await request(restarted,'GET','/api/article-index?lang=en')).json().articles;
 assert.equal(entries.find(article=>article.id===source.id).topTenRank,2);
 assert.equal(entries.find(article=>article.id===target.id).topTenRank,undefined);
 assert.equal(entries.some(article=>article.topTenRank===1),false);
});

test('shifting Top 10 entries uses the nearest vacancy and checks the boundary occupant',async t=>{
 const {app}=fixture(t),cookie=await signIn(app);
 const headers={cookie};
 const url='/api/admin/articles';
 const ranked=(await request(app,'GET',url,undefined,headers)).json().articles.filter(article=>article.topTenRank).sort((a,b)=>a.topTenRank-b.topTenRank);
 const source=ranked[3];
 const expected=ranked.slice(5).map(article=>[article.id,article.updatedAt]);
 const move={category:'travel-top10',from:4,to:6,articleId:source.id,updatedAt:source.updatedAt,placement:{strategy:'down',expected}};
 const nextMove={...move,from:6,to:4,placement:{strategy:'replace',expected:[]}};
 const editor=ranked[0];
 const input={...draft,category:editor.category,status:'published',updatedAt:editor.updatedAt,topTenRank:1};
 const route=url+'/'+editor.id;
 assert.equal((await request(app,'PUT',route,{...input,topTenMoves:[{...move,placement:{...move.placement,expected:expected.slice(0,-1)}}]},headers)).status,409);
 const saved=await request(app,'PUT',route,{...input,topTenMoves:[move,nextMove]},headers);
 assert.equal(saved.status,200);
 const {replaced:updated}=saved.json();
 assert.deepEqual([source,...ranked.slice(5)].map(item=>updated.find(article=>article.id===item.id).topTenRank),[4,7,8,9,10,undefined]);
 assert.equal(updated.find(article=>article.id===ranked[9].id).status,'published');

 const current=(await request(app,'GET',url,undefined,headers)).json().articles;
 const occupants=rank=>current.find(article=>article.topTenRank===rank);
 const publish={...draft,category:'travel-top10',topTenRank:3,status:'published',
  topTenPlacements:{topTenRank:{strategy:'up',expected:[3,2,1].map(rank=>[occupants(rank).id,occupants(rank).updatedAt])}}};
 const result=await request(app,'POST',url,publish,headers);
 assert.equal(result.status,201);
 assert.equal(result.json().article.topTenRank,3);
 assert.deepEqual(result.json().replaced.map(article=>[article.id,article.topTenRank]).sort(),
  [[occupants(1).id,undefined],[occupants(2).id,1],[occupants(3).id,2]].sort());

 const {placementChanges}=require('../assets/top-ten.js');
 assert.deepEqual(placementChanges([ranked[0],undefined,ranked[2],ranked[3]],3,'up'),
  [{article:ranked[2],rank:2}]);
});

test('newsletter requires recorded consent and exports only confirmed addresses to administrators',async t=>{
 const {app,dataDirectory}=fixture(t);
 const subscribe='/api/newsletter/subscribe';
 const download='/api/admin/newsletter/subscribers.csv';
 assert.equal((await request(app,'POST',subscribe,{email:'reader@example.com'})).status,503);
 assert.equal((await request(app,'GET',download)).status,401);

 const inbox=[];
 let now=Date.parse('2026-12-04T10:00:00Z');
 const newsletter={
  origin:'http://localhost:5173',operator:'Test Operator',contact:'privacy@example.com',
  policyURL:'https://example.com/privacy',version:'test-v1',tokenSecret:'a'.repeat(64),
  send:async message=>inbox.push(message)
 };
 const options={dataDirectory,adminPassword:'editor-test-password',newsletter,now:()=>now};
 const enabled=createApp(options);
 const cookie=await signIn(enabled);
 const form={email:' +Reader@Example.com ',language:'en',consent:true,advertising:true,version:'test-v1'};
 fs.writeFileSync(path.join(dataDirectory,'newsletter-subscribers.json'),JSON.stringify([{email:'legacy@example.com'}]));
 assert.equal((await request(enabled,'POST',subscribe,{...form,email:'invalid-address'})).status,400);
 assert.equal((await request(enabled,'POST',subscribe,{...form,consent:false})).status,400);
 assert.equal((await request(enabled,'POST',subscribe,{...form,advertising:false})).status,400);
 assert.equal((await request(enabled,'POST',subscribe,{...form,version:'obsolete'})).status,400);
 assert.equal((await request(enabled,'POST',subscribe,form,{origin:'https://other.example'})).status,403);
 assert.equal((await request(enabled,'GET','/api/newsletter/settings?lang=en')).json().version,'test-v1');
 assert.deepEqual((await request(enabled,'POST',subscribe,form)).json(),{pending:true});
 assert.deepEqual((await request(enabled,'POST',subscribe,form)).json(),{pending:true});
 assert.equal(inbox.length,1);
 assert.doesNotMatch((await request(enabled,'GET',download,undefined,{cookie})).text,/@example/);

 const confirmation=new URL(inbox[0].url);
 assert.equal(confirmation.searchParams.has('token'),false);
 const token=confirmation.hash.slice(1);
 const pending=JSON.parse(fs.readFileSync(path.join(dataDirectory,'newsletter-opt-ins.json'),'utf8'))[0];
 assert.notEqual(pending.confirmationHash,token);
 assert.match(pending.consent,/Test Operator/);
 assert.match(pending.advertisingConsent,/advertising and paid sponsorships/);
 assert.equal(pending.consentVersion,'test-v1');
 const restarted=createApp(options);
 assert.equal((await request(restarted,'POST','/api/newsletter/confirm',{token})).status,200);

 const auth={cookie:await signIn(restarted)};
 const csv=await request(restarted,'GET',download,undefined,auth);
 assert.equal(csv.headers['cache-control'],'private, no-store');
 assert.match(csv.headers['content-disposition'],/^attachment/);
 assert.match(csv.text,/"'\+reader@example\.com","en"/);
 const unsubscribeURL=csv.text.match(/http:[^"]+unsubscribe#[^"]+/)[0];
 const unsubscribeToken=new URL(unsubscribeURL).hash.slice(1);
 assert.equal((await request(restarted,'POST','/api/newsletter/unsubscribe',{token:unsubscribeToken})).status,200);
 assert.doesNotMatch((await request(restarted,'GET',download,undefined,auth)).text,/@example/);
 assert.deepEqual((await request(restarted,'POST',subscribe,form)).json(),{pending:true});
 assert.equal(inbox.length,2);
 now+=25*60*60*1000;
 assert.equal((await request(restarted,'POST','/api/newsletter/confirm',{token:new URL(inbox[1].url).hash.slice(1)})).status,400);
 await restarted.purgeExpiredNewsletterSignups();
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDirectory,'newsletter-opt-ins.json'),'utf8')),[]);
});
