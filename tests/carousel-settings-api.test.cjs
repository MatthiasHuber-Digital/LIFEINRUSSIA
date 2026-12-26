'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {Readable}=require('node:stream');const {EventEmitter}=require('node:events');const {createApp}=require('../server.cjs');
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-carousel-settings-'));const app=createApp({dataDirectory,adminPassword:'settings-test-password'});t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});return {app,dataDirectory};}
function request(app,method,url,body,headers={}){return new Promise((resolve,reject)=>{const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.method=method;req.url=url;req.headers={host:'localhost:5173','content-type':'application/json',...headers};req.socket={remoteAddress:'127.0.0.1'};const res={headersSent:false,headers:{},setHeader(key,value){this.headers[key.toLowerCase()]=value;},writeHead(status,values={}){this.status=status;this.headersSent=true;for(const [key,value]of Object.entries(values))this.setHeader(key,value);},end(body){resolve({status:this.status,headers:this.headers,text:body?.toString(),json:()=>JSON.parse(body)});},destroy(){reject(new Error('Response destroyed'));}};app(req,res);});}
async function login(app){const response=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:'settings-test-password'});return response.headers['set-cookie'].split(';')[0];}
function subscribe(app){const req=Readable.from([]);req.method='GET';req.url='/api/articles/stream';req.headers={host:'localhost:5173'};req.socket={};const res=new EventEmitter();res.chunks=[];res.setHeader=()=>{};res.writeHead=()=>{res.headersSent=true;};res.flushHeaders=()=>{};res.write=chunk=>{res.chunks.push(chunk);return true;};res.end=()=>res.emit('close');res.destroy=()=>res.emit('close');app(req,res);return res;}
test('carousel settings are public to read but administrator-only and same-origin to change',async t=>{
 const {app}=fixture(t);
 const home=await request(app,'GET','/');
 const admin=await request(app,'GET','/admin');
 assert.equal(home.headers['x-frame-options'],'SAMEORIGIN');
 assert.match(home.headers['content-security-policy'],/frame-ancestors 'self'/);
 assert.equal(admin.headers['x-frame-options'],'DENY');
 assert.doesNotMatch(home.text,/data-landing-layout/);
 const publicResponse=await request(app,'GET','/api/carousels');assert.equal(publicResponse.status,200);const config=publicResponse.json().config;assert.equal(config.layout,'row');assert.equal(config.layouts.row.length,6);assert.equal(config.layouts.four.length,4);
 assert.equal((await request(app,'GET','/api/admin/carousels')).status,401);assert.equal((await request(app,'PUT','/api/admin/carousels',config)).status,401);assert.equal((await request(app,'POST','/api/admin/carousels/reset',{})).status,401);
 const cookie=await login(app);assert.equal((await request(app,'PUT','/api/admin/carousels',config,{cookie,origin:'https://other.example'})).status,403);assert.equal((await request(app,'POST','/api/admin/carousels/reset',{}, {cookie,'sec-fetch-site':'cross-site'})).status,403);
 assert.equal((await request(app,'GET','/.data/carousel-config.json')).status,404);
});
test('each carousel saves its own interval, article cap, autoplay and name; reload/reset persist and availability is pre-cap',async t=>{
 const {app,dataDirectory}=fixture(t),cookie=await login(app);const original=(await request(app,'GET','/api/admin/carousels',undefined,{cookie})).json();
 const published=(await request(app,'GET','/api/articles')).json().articles,categoryCounts=new Map();for(const article of published)categoryCounts.set(article.category,(categoryCounts.get(article.category)||0)+1);
 const pairs=[['podcast','science'],['social','culture'],['christianity','cuisine'],['sports','health']];
 assert.deepEqual(original.availability.four.map(entry=>entry.available),pairs.map(pair=>pair.reduce((sum,category)=>sum+Math.min(categoryCounts.get(category)||0,3),0)));
 const config=structuredClone(original.config);config.layout='four';config.layouts.four[0].topics.push('travel');for(const carousel of config.layouts.four){carousel.name=`Collection ${carousel.id+1}`;carousel.intervalSeconds=3+carousel.id;carousel.maxArticles=1+carousel.id;carousel.autoplay=carousel.id%2===0;}
 const response=await request(app,'PUT','/api/admin/carousels',config,{cookie});assert.equal(response.status,200);assert.deepEqual(response.json().config,config);for(const entry of response.json().availability.four)assert.equal(entry.shown,Math.min(entry.available,config.layouts.four[entry.id].maxArticles));
 const restarted=createApp({dataDirectory,adminPassword:'settings-test-password'});t.after(()=>restarted.closeArticleStreams());assert.deepEqual((await request(restarted,'GET','/api/carousels')).json().config,config);
 const reset=await request(app,'POST','/api/admin/carousels/reset',{}, {cookie});assert.equal(reset.status,200);assert.deepEqual(reset.json().config,original.config);assert.deepEqual((await request(app,'GET','/api/carousels')).json().config,original.config);
});
test('invalid settings never persist or broadcast; successful saves/reset emit signal-only live events',async t=>{
 const {app}=fixture(t),cookie=await login(app);const original=(await request(app,'GET','/api/carousels')).json().config;const stream=subscribe(app);
 for(const change of [{intervalSeconds:1},{intervalSeconds:61},{intervalSeconds:2.5},{maxArticles:0},{maxArticles:51},{autoplay:'yes'},{name:''},{topics:[]},{topics:['unrecognized']},{topics:['social']}]){const invalid=structuredClone(original);Object.assign(invalid.layouts.row[0],change);assert.equal((await request(app,'PUT','/api/admin/carousels',invalid,{cookie})).status,400);}
 assert.equal(stream.chunks.filter(chunk=>chunk.startsWith('event:')).length,0);assert.deepEqual((await request(app,'GET','/api/carousels')).json().config,original);
 const valid=structuredClone(original);valid.layout='squares';valid.layouts.squares[7].intervalSeconds=9;assert.equal((await request(app,'PUT','/api/admin/carousels',valid,{cookie})).status,200);assert.deepEqual(stream.chunks.filter(chunk=>chunk.startsWith('event:')),['event: carousel-config-changed\ndata: {}\n\n']);
 await request(app,'POST','/api/admin/carousels/reset',{}, {cookie});assert.deepEqual(stream.chunks.filter(chunk=>chunk.startsWith('event:')),Array(2).fill('event: carousel-config-changed\ndata: {}\n\n'));
});
