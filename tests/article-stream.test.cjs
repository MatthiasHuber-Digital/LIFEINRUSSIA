'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Readable}=require('node:stream');
const {EventEmitter}=require('node:events');
const {createApp,createServer}=require('../server.cjs');
const article={title:'A live article',category:'news',content:'This newly published article has enough readable text.',status:'draft',date:'2026-11-07'};
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-stream-test-'));const app=createApp({dataDirectory,adminPassword:'stream-test-password'});t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});return {app,dataDirectory};}
function request(app,method,url,body,cookie){return new Promise((resolve,reject)=>{
 const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.method=method;req.url=url;req.headers={host:'localhost:5173','content-type':'application/json',...(cookie?{cookie}:{})};req.socket={remoteAddress:'127.0.0.1'};
 const res={headersSent:false,headers:{},setHeader(key,value){this.headers[key.toLowerCase()]=value;},writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const [key,value]of Object.entries(headers))this.setHeader(key,value);},end(body){resolve({status:this.status,headers:this.headers,json:()=>JSON.parse(body)});},destroy(){reject(new Error('Response destroyed'));}};app(req,res);
});}
function subscribe(app){
 const req=Readable.from([]);req.method='GET';req.url='/api/articles/stream';req.headers={host:'localhost:5173'};req.socket={};
 const res=new EventEmitter();res.headers={};res.chunks=[];res.headersSent=false;res.writableEnded=false;res.destroyed=false;
 res.setHeader=(key,value)=>{res.headers[key.toLowerCase()]=value;};res.writeHead=(status,headers)=>{res.status=status;res.headersSent=true;for(const [key,value]of Object.entries(headers))res.setHeader(key,value);};res.flushHeaders=()=>{};
 res.write=chunk=>{res.chunks.push(chunk);return true;};res.end=()=>{res.writableEnded=true;res.emit('close');};res.destroy=()=>{res.destroyed=true;res.emit('close');};app(req,res);return res;
}
function events(stream){return stream.chunks.filter(chunk=>chunk.startsWith('event: articles-changed'));}
async function login(app){const response=await request(app,'POST','/api/admin/login',{username:'admin@admin.ru',password:'stream-test-password'});return response.headers['set-cookie'].split(';')[0];}
test('live streams notify only persisted public changes, never private draft work',async t=>{
 const {app,dataDirectory}=fixture(t);const cookie=await login(app);const first=subscribe(app),second=subscribe(app);
 assert.equal(first.status,200);assert.match(first.headers['content-type'],/^text\/event-stream/);assert.equal(first.headers['x-accel-buffering'],'no');assert.equal(events(first).length,0);
 let response=await request(app,'POST','/api/admin/articles',article,cookie);let saved=response.json().article;assert.equal(events(first).length,0,'draft create stays private');
 response=await request(app,'PUT',`/api/admin/articles/${saved.id}`,{...article,title:'Private draft title',updatedAt:saved.updatedAt},cookie);saved=response.json().article;assert.equal(events(first).length,0,'draft edit stays private');
 response=await request(app,'PUT',`/api/admin/articles/${saved.id}`,{...article,status:'published',updatedAt:saved.updatedAt},cookie);saved=response.json().article;assert.equal(events(first).length,1);assert.equal(events(second).length,1);
 assert.ok(JSON.parse(fs.readFileSync(path.join(dataDirectory,'articles.json'),'utf8')).articles.some(item=>item.id===saved.id&&item.status==='published'),'event follows persistence');
 response=await request(app,'PUT',`/api/admin/articles/${saved.id}`,{...article,status:'published',title:'Public revision',updatedAt:saved.updatedAt},cookie);saved=response.json().article;assert.equal(events(first).length,2);
 response=await request(app,'PUT',`/api/admin/articles/${saved.id}`,{...article,status:'draft',updatedAt:saved.updatedAt},cookie);saved=response.json().article;assert.equal(events(first).length,3,'unpublish notifies');
 await request(app,'DELETE',`/api/admin/articles/${saved.id}`,undefined,cookie);assert.equal(events(first).length,3,'draft deletion stays private');
 response=await request(app,'POST','/api/admin/articles',{...article,status:'published'},cookie);saved=response.json().article;assert.equal(events(first).length,4);
 await request(app,'DELETE',`/api/admin/articles/${saved.id}`,undefined,cookie);assert.equal(events(first).length,5,'published deletion notifies');
 for(const chunk of events(first))assert.equal(chunk,'event: articles-changed\ndata: {}\n\n','notification contains no titles, draft text or credentials');
});
test('disconnected streams are removed and shutdown closes remaining streams',async t=>{
 const {app}=fixture(t);const cookie=await login(app);const disconnected=subscribe(app),connected=subscribe(app);disconnected.destroy();
 await request(app,'POST','/api/admin/articles',{...article,status:'published'},cookie);assert.equal(events(disconnected).length,0);assert.equal(events(connected).length,1);
 app.closeArticleStreams();assert.equal(connected.writableEnded,true);
 await request(app,'POST','/api/admin/articles',{...article,status:'published'},cookie);assert.equal(events(connected).length,1);
});
test('server shutdown completes even when an HTTP event stream is still connected',async t=>{
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-stream-http-test-'));const server=createServer({dataDirectory,adminPassword:'stream-test-password'});
 t.after(()=>{server.closeAllConnections();fs.rmSync(dataDirectory,{recursive:true,force:true});});
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});}catch(error){if(['EPERM','EACCES'].includes(error.code)){t.skip('Environment blocks listening sockets.');return;}throw error;}
 const base=`http://127.0.0.1:${server.address().port}`;
 const response=await fetch(base+'/api/articles/stream');assert.equal(response.status,200);const reader=response.body.getReader();await reader.read();
 await new Promise(resolve=>server.close(resolve));assert.equal((await reader.read()).done,true);
});
