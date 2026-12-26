'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {scryptSync} = require('node:crypto');
const {Readable} = require('node:stream');
const {createApp,createServer,SECTIONS} = require('../server.cjs');
const {createAdminAccounts} = require('../admin-accounts.cjs');
const TEST_PASSWORD = 'integration-test-secret';

function fixture(t) {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(),'russia-analytics-test-'));
  t.after(() => fs.rmSync(dataDirectory,{recursive:true,force:true}));
  let timestamp = new Date('2026-10-30T10:00:00Z');
  const options = {dataDirectory,adminPassword:TEST_PASSWORD,now:()=>timestamp};
  const app = createApp(options);
  return {app,options,dataDirectory,setTime(value){timestamp=new Date(value);}};
}

function request(app,method,url,body,options={}) {
  return new Promise((resolve,reject) => {
    const req = Readable.from(body === undefined ? [] : [typeof body === 'string' ? body : JSON.stringify(body)]);
    req.method=method;req.url=url;
    req.headers={host:'localhost:5173',...(body === undefined ? {} : {'content-type':'application/json'}),...options.headers};
    req.socket={remoteAddress:'127.0.0.1',encrypted:false};
    const res={statusCode:200,headersSent:false,headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=value;},writeHead(status,headers){this.statusCode=status;Object.entries(headers||{}).forEach(([name,value])=>this.setHeader(name,value));this.headersSent=true;},end(content){const text=content?.toString()||'';resolve({status:this.statusCode,headers:this.headers,text,json:()=>JSON.parse(text)});},destroy(){reject(new Error('Response destroyed'));}};
    app(req,res);
  });
}

function cookieOf(response) { return response.headers['set-cookie']?.split(';')[0]; }
async function seedAdmin(dataDirectory,account){
  const salt='fixture-admin-salt';
  const bootstrap=()=>({id:'initial-admin',name:'Administrator',email:'admin@admin.ru',salt,hash:scryptSync(TEST_PASSWORD,salt,64).toString('hex'),revision:'initial-revision'});
  return createAdminAccounts({dataDirectory,bootstrap}).save(account,undefined,()=>true);
}
async function login(app) {
  const response=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:TEST_PASSWORD});
  assert.equal(response.status,200);
  return cookieOf(response);
}

test('the homepage and public data load anonymously and old login links return to the homepage',async t=>{
  const {app}=fixture(t);
  for (const url of ['/?lang=en','/index.html','/app.js','/api/articles','/api/article-index?lang=en','/api/telegram/posts']) {
    assert.equal((await request(app,'GET',url)).status,200,url);
  }
  const oldLogin=await request(app,'GET','/login?lang=en');
  assert.equal(oldLogin.status,302);
  assert.equal(oldLogin.headers.location,'/?lang=en');
  assert.equal((await request(app,'GET','/api/site/session')).status,404);
});

test('a username with a temporary password cannot use admin APIs until choosing a new password',async t=>{
  const {dataDirectory,options}=fixture(t);
  const temporary='Temporary1!';
  const credentials={username:'Michael',password:temporary};
  await seedAdmin(dataDirectory,{name:'Michael',...credentials,mustChangePassword:true});
  const restarted=createApp(options);
  const firstLogin=await request(restarted,'POST','/api/admin/login',credentials);
  const restricted={headers:{cookie:cookieOf(firstLogin)}};
  assert.deepEqual(firstLogin.json(),{authenticated:false,mustChangePassword:true});
  assert.deepEqual((await request(restarted,'GET','/api/admin/session',undefined,restricted)).json(),firstLogin.json());
  for(const url of ['/api/admin/accounts','/api/admin/articles','/api/admin/stats']){
    assert.equal((await request(restarted,'GET',url,undefined,restricted)).status,401);
  }
  assert.equal((await request(restarted,'POST','/api/admin/password',{password:temporary},restricted)).status,400);
  const password='Replacement2!';
  const changed=await request(restarted,'POST','/api/admin/password',{password},restricted);
  assert.deepEqual(changed.json(),{authenticated:true});
  assert.equal((await request(restarted,'GET','/api/admin/accounts',undefined,restricted)).status,401);
  assert.equal((await request(restarted,'GET','/api/admin/accounts',undefined,{headers:{cookie:cookieOf(changed)}})).status,200);
  const afterChange=createApp(options);
  assert.equal((await request(afterChange,'POST','/api/admin/login',credentials)).status,401);
  assert.deepEqual((await request(afterChange,'POST','/api/admin/login',{username:'michael',password})).json(),{authenticated:true});
});

test('admin statistics require authentication and credentials use HttpOnly session cookies',async t=>{
  const {app}=fixture(t);
  assert.deepEqual((await request(app,'GET','/api/admin/session')).json(),{authenticated:false});
  assert.equal((await request(app,'GET','/api/admin/stats')).status,401);
  assert.equal((await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:'incorrect'})).status,401);
  const response=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:TEST_PASSWORD});
  assert.match(response.headers['set-cookie'],/HttpOnly; SameSite=Strict/);
  assert.match(response.headers['set-cookie'],/Max-Age=28800/);
  const cookie=cookieOf(response);
  assert.deepEqual((await request(app,'GET','/api/admin/session',undefined,{headers:{cookie}})).json(),{authenticated:true});
  assert.equal((await request(app,'GET','/api/admin/stats?days=7',undefined,{headers:{cookie}})).status,200);
  assert.equal((await request(app,'POST','/api/admin/logout',undefined,{headers:{cookie}})).status,200);
  assert.equal((await request(app,'GET','/api/admin/stats',undefined,{headers:{cookie}})).status,401);
});

test('administrators can edit existing accounts but cannot add or remove them',async t=>{
  const {dataDirectory,options}=fixture(t);
  const accounts='/api/admin/accounts';
  const credentials={name:'Article Editor',email:'Editor@example.com',password:'Editor123!'};
  const account=await seedAdmin(dataDirectory,credentials);
  const app=createApp(options);
  assert.equal((await request(app,'GET',accounts)).status,401);
  const administrator={headers:{cookie:await login(app)}};
  const original=(await request(app,'GET',accounts,undefined,administrator)).json();
  assert.equal((await request(app,'DELETE',accounts+'/'+original.currentId,undefined,administrator)).status,405);
  assert.equal((await request(app,'POST',accounts,{...credentials,email:'new@example.com'},administrator)).status,405);
  const accountPath=accounts+'/'+account.id;
  for(const password of ['Editor12!','editor123!','EditorAbc!','Editor1234']){
    assert.equal((await request(app,'PUT',accountPath,{...credentials,password},administrator)).status,400);
  }
  assert.deepEqual(account,{id:account.id,name:credentials.name,email:'editor@example.com'});
  const editorLogin=async (server,email,password)=>request(server,'POST','/api/admin/login',{email,password});
  const editor={headers:{cookie:cookieOf(await editorLogin(app,credentials.email,credentials.password))}};
  const articleInput={title:'An article',content:'A long enough body for this published article.',category:'culture',status:'published',author:'Public byline'};
  const {article}= (await request(app,'POST','/api/admin/articles',articleInput,editor)).json();
  assert.deepEqual(article.createdByAdmin,{id:account.id,name:account.name});
  const revised=(await request(app,'PUT','/api/admin/articles/'+article.id,{...articleInput,updatedAt:article.updatedAt},administrator)).json().article;
  assert.deepEqual(revised.createdByAdmin,article.createdByAdmin);
  assert.equal(revised.updatedByAdmin.id,original.currentId);
  const publicDetail=(await request(app,'GET','/api/article-index/'+article.id)).json().article;
  assert.equal(publicDetail.author,'Public byline');
  assert.equal(publicDetail.createdByAdmin,undefined);
  assert.equal(publicDetail.updatedByAdmin,undefined);
  const changed={name:'Revised Editor',email:'new-editor@example.com',password:'Revised123!'};
  assert.equal((await request(app,'PUT',accountPath,{...changed,password:'Revised123'},administrator)).status,400);
  assert.equal((await request(app,'PUT',accountPath,changed,administrator)).status,200);
  assert.equal((await request(app,'GET',accounts,undefined,editor)).status,401);
  assert.equal((await editorLogin(app,credentials.email,credentials.password)).status,401);
  const restarted=createApp(options);
  const newEditor={headers:{cookie:cookieOf(await editorLogin(restarted,changed.email,changed.password))}};
  assert.equal((await request(restarted,'GET',accounts,undefined,newEditor)).status,200);
  const owner={headers:{cookie:await login(restarted)}};
  assert.equal((await request(restarted,'DELETE',accountPath,undefined,owner)).status,405);
  assert.equal((await request(restarted,'GET',accounts,undefined,newEditor)).status,200);
  const retained=(await request(restarted,'GET','/api/admin/articles',undefined,owner)).json().articles.find(item=>item.id===article.id);
  assert.deepEqual(retained.createdByAdmin,article.createdByAdmin);
});

test('disk usage requires administrator access and combines locations sharing a filesystem',async t=>{
  const {options}=fixture(t);
  const mediaDirectory=path.join(options.dataDirectory,'media');
  fs.mkdirSync(mediaDirectory);
  const app=createApp({...options,mediaDirectory});
  assert.equal((await request(app,'GET','/api/admin/storage')).status,401);
  const response=await request(app,'GET','/api/admin/storage',undefined,{headers:{cookie:await login(app)}});
  assert.equal(response.status,200);
  const {filesystems}=response.json();
  assert.equal(filesystems.length,1);
  const [disk]=filesystems;
  assert.deepEqual(disk.locations,['Application data','Media']);
  assert.ok(disk.totalBytes>0&&disk.usedBytes>=0&&disk.availableBytes>=0);
  assert.ok(disk.usedBytes+disk.availableBytes<=disk.totalBytes);
});

test('visitors are counted once daily for the site and independently per visible section',async t=>{
  const {app}=fixture(t);
  const first=await request(app,'POST','/api/analytics/visit',{section:'site'});
  const cookie=cookieOf(first);
  assert.match(cookie,/lar_visitor=[a-f0-9]{32}/);
  for (const section of ['site','events','events','festivals']) assert.equal((await request(app,'POST','/api/analytics/visit',{section},{headers:{cookie}})).status,200);
  await request(app,'POST','/api/analytics/visit',{section:'events'});
  const adminCookie=await login(app);
  const stats=(await request(app,'GET','/api/admin/stats?days=7',undefined,{headers:{cookie:adminCookie}})).json();
  assert.equal(stats.timezone,'Europe/Moscow');
  assert.equal(stats.daily.length,7);
  assert.deepEqual(stats.sections,SECTIONS);
  assert.equal(stats.daily[0].date,'2026-10-24');
  assert.equal(stats.daily[0].total,0);
  assert.deepEqual(Object.values(stats.daily[0].sections),SECTIONS.map(()=>0));
  const today=stats.daily.at(-1);
  assert.equal(today.date,'2026-10-30');assert.equal(today.total,2);
  assert.equal(today.sections.events,2);assert.equal(today.sections.festivals,1);assert.equal(today.sections.top10,0);
});

test('analytics persist across server restarts and Moscow midnight starts a new unique day',async t=>{
  const f=fixture(t);
  const first=await request(f.app,'POST','/api/analytics/visit',{section:'home'});
  const visitor=cookieOf(first);
  f.setTime('2026-10-30T21:30:00Z');
  await request(f.app,'POST','/api/analytics/visit',{section:'home'},{headers:{cookie:visitor}});
  const restarted=createApp(f.options);
  const adminCookie=await login(restarted);
  const stats=(await request(restarted,'GET','/api/admin/stats?days=7',undefined,{headers:{cookie:adminCookie}})).json();
  assert.equal(stats.daily.at(-2).date,'2026-10-30');assert.equal(stats.daily.at(-2).total,1);
  assert.equal(stats.daily.at(-1).date,'2026-10-31');assert.equal(stats.daily.at(-1).total,1);
  const saved=JSON.parse(fs.readFileSync(path.join(f.dataDirectory,'analytics.json'),'utf8'));
  assert.notEqual(saved.days['2026-10-30'].visitors[0],visitor.split('=')[1]);
});

test('sessions expire after eight hours and unsupported ranges or unknown section names are rejected',async t=>{
  const f=fixture(t);const cookie=await login(f.app);
  assert.equal((await request(f.app,'GET','/api/admin/stats?days=15',undefined,{headers:{cookie}})).status,400);
  assert.equal((await request(f.app,'POST','/api/analytics/visit',{section:'not-real'})).status,400);
  f.setTime('2026-10-30T18:00:01Z');
  assert.deepEqual((await request(f.app,'GET','/api/admin/session',undefined,{headers:{cookie}})).json(),{authenticated:false});
});

test('entire history includes old visits, leap days and zero-visit gaps after a restart',async t=>{
  const f=fixture(t);
  f.setTime('2024-02-28T10:00:00Z');
  const first=await request(f.app,'POST','/api/analytics/visit',{section:'festivals'});
  const visitor=cookieOf(first);
  f.setTime('2026-10-30T10:00:00Z');
  await request(f.app,'POST','/api/analytics/visit',{section:'home'},{headers:{cookie:visitor}});
  const restarted=createApp(f.options);
  const adminCookie=await login(restarted);
  const all=(await request(restarted,'GET','/api/admin/stats?days=all',undefined,{headers:{cookie:adminCookie}})).json();
  assert.equal(all.daily[0].date,'2024-02-28');
  assert.equal(all.daily[0].total,1);
  assert.equal(all.daily[0].sections.festivals,1);
  assert.equal(all.daily.at(-1).date,'2026-10-30');
  assert.equal(all.daily.at(-1).total,1);
  assert.equal(all.daily.at(-1).sections.home,1);
  assert.ok(all.daily.length>900);
  const leapDay=all.daily.find(day=>day.date==='2024-02-29');
  assert.equal(leapDay.total,0);
  assert.deepEqual(Object.values(leapDay.sections),SECTIONS.map(()=>0));
  assert.equal(all.daily.reduce((sum,day)=>sum+day.total,0),2);
  const recent=(await request(restarted,'GET','/api/admin/stats?days=90',undefined,{headers:{cookie:adminCookie}})).json();
  assert.equal(recent.daily.length,90);
  assert.equal(recent.daily.reduce((sum,day)=>sum+day.total,0),1);
});

test('entire history starts with today when no visits have been recorded',async t=>{
  const {app}=fixture(t);
  assert.equal((await request(app,'GET','/api/admin/stats?days=all')).status,401);
  const cookie=await login(app);
  const all=(await request(app,'GET','/api/admin/stats?days=all',undefined,{headers:{cookie}})).json();
  assert.equal(all.daily.length,1);
  assert.equal(all.daily[0].date,'2026-10-30');
  assert.equal(all.daily[0].total,0);
  assert.deepEqual(Object.values(all.daily[0].sections),SECTIONS.map(()=>0));
});

test('cross-site writes, non-JSON bodies and exposure of backend source or analytics are blocked',async t=>{
  const {app}=fixture(t);
  for (const endpoint of ['/api/admin/login','/api/analytics/visit','/api/admin/logout']) {
    assert.equal((await request(app,'POST',endpoint,{}, {headers:{origin:'https://untrusted.example'}})).status,403);
    assert.equal((await request(app,'POST',endpoint,{}, {headers:{'sec-fetch-site':'cross-site'}})).status,403);
  }
  assert.equal((await request(app,'POST','/api/admin/login','plain text',{headers:{'content-type':'text/plain'}})).status,415);
  assert.equal((await request(app,'POST','/api/admin/login','{broken')).status,400);
  for (const file of ['/server.cjs','/.data/analytics.json','/package.json','/tests/server.test.cjs','/assets/../server.cjs']) assert.equal((await request(app,'GET',file)).status,404);
  assert.equal((await request(app,'GET','/',undefined,{headers:{host:'untrusted.example'}})).status,403);
  const homepage=await request(app,'GET','/');assert.equal(homepage.status,200);assert.match(homepage.text,/Life in Russia/);
});

test('repeated incorrect passwords are rate limited',async t=>{
  const {app}=fixture(t);
  for(let i=0;i<8;i++) assert.equal((await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:'incorrect'})).status,401);
  const blocked=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:TEST_PASSWORD});
  assert.equal(blocked.status,429);assert.ok(Number(blocked.headers['retry-after'])>0);
});

test('HTTP integration serves the site and authenticates over an actual local socket when permitted',async t=>{
  const f=fixture(t);const server=createServer(f.options);
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  } catch(error) {
    if(error.code==='EPERM'||error.code==='EACCES'){t.skip('Environment blocks local listening sockets; all request-handler tests above still ran.');return;}
    throw error;
  }
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const base=`http://127.0.0.1:${server.address().port}`;
  const homepage=await fetch(base+'/');assert.equal(homepage.status,200);
  const response=await fetch(base+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin@admin.ru',password:TEST_PASSWORD})});
  assert.equal(response.status,200);
  const cookie=response.headers.get('set-cookie').split(';')[0];
  const stats=await fetch(base+'/api/admin/stats?days=30',{headers:{cookie}});
  assert.equal(stats.status,200);assert.equal((await stats.json()).daily.length,30);
});
