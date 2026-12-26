'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Readable}=require('node:stream');
const {createTelegramFeed,channelUsername,postPreview}=require('../telegram.cjs');
const {createApp}=require('../server.cjs');
const channel={id:-10012345,type:'channel',username:'russia_test',title:'Russia test'};
function post(id,text,chat=channel){return {message_id:id,date:1794038400,chat,text};}
function fixture(t,batches){
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-telegram-test-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));
 const calls=[];
 const options={dataDirectory,token:'test-token-kept-private',channel:'https://t.me/russia_test',fetch:async(url,request)=>{
  const method=url.split('/').pop();calls.push({method,body:JSON.parse(request.body)});
  const result=method==='getWebhookInfo'?{url:''}:method==='getChat'?channel:batches.shift()||[];
  return {ok:true,status:200,json:async()=>({ok:true,result})};
 }};
 return {feed:createTelegramFeed(options),options,calls,dataDirectory};
}
test('public channel addresses are parsed strictly and other chats and service posts are ignored',()=>{
 assert.equal(channelUsername('@Russia_Test'),'russia_test');assert.equal(channelUsername('https://t.me/russia_test/'),'russia_test');
 for(const value of ['https://evil.test/russia_test','https://t.me/+private','russia_test/42','bad?x=1'])assert.equal(channelUsername(value),null);
 assert.equal(postPreview(post(1,'News',{...channel,id:-100999}),channel.id),null);
 assert.equal(postPreview(post(1,''),channel.id),null);
 const preview=postPreview({...post(1,''),caption:'Headline\n\nA photo caption'},channel.id);assert.equal(preview.title,'Headline');assert.equal(preview.description,'A photo caption');
});
test('new posts and edits upsert once, filtering other channels and persisting cursor before acknowledgement',async t=>{
 const first=post(4,'First headline\nSome text <script>bad()</script>');
 const f=fixture(t,[[{update_id:10,channel_post:first},{update_id:11,channel_post:post(5,'Other channel',{...channel,id:-100999})}],[{update_id:12,edited_channel_post:{...first,text:'Edited headline\nUpdated text',edit_date:1794038500}}],[]]);
 await f.feed.syncOnce();assert.equal(f.feed.publicFeed().posts.length,1);assert.equal(f.feed.publicFeed().posts[0].url,'https://t.me/russia_test/4');
 await f.feed.syncOnce();const output=f.feed.publicFeed();assert.equal(output.posts.length,1);assert.equal(output.posts[0].title,'Edited headline');assert.ok(output.posts[0].editedAt);
 const saved=JSON.parse(fs.readFileSync(path.join(f.dataDirectory,'telegram-feed.json'),'utf8'));assert.equal(saved.offset,13);assert.ok(!JSON.stringify(saved).includes(f.options.token));assert.ok(!JSON.stringify(output).includes(f.options.token));
 const restarted=createTelegramFeed(f.options);await restarted.syncOnce();assert.equal(f.calls.filter(call=>call.method==='getUpdates').at(-1).body.offset,13);
 assert.deepEqual(f.calls.find(call=>call.method==='getUpdates').body.allowed_updates,['channel_post','edited_channel_post']);
 const changed=createTelegramFeed({...f.options,channel:'different_channel'});assert.equal(changed.publicFeed().posts.length,0);
});
test('an existing webhook is left untouched and reported as a conflict',async t=>{
 const f=fixture(t,[]);const feed=createTelegramFeed({...f.options,fetch:async()=>({ok:true,status:200,json:async()=>({ok:true,result:{url:'https://other.example/hook'}})})});
 await assert.rejects(feed.syncOnce(),/already uses a webhook/);
});
test('disabled feed makes no network calls and public endpoint does not expose configuration secrets',async t=>{
 const f=fixture(t,[]);const feed=createTelegramFeed({...f.options,token:''});await feed.syncOnce();assert.equal(f.calls.length,0);assert.deepEqual(feed.publicFeed(),{configured:false,channel:null,lastSync:null,posts:[]});
 const app=createApp({dataDirectory:f.dataDirectory,telegramFeed:f.feed});
 async function request(url){return new Promise(resolve=>{const req=Readable.from([]);req.method='GET';req.url=url;req.headers={host:'localhost:5173'};req.socket={};const res={headersSent:false,setHeader(){},writeHead(status){this.status=status;},end(body){resolve({status:this.status,body:JSON.parse(body)});}};app(req,res);});}
 assert.equal((await request('/api/telegram/posts')).status,200);assert.equal((await request('/api/admin/telegram')).status,401);
 assert.ok(!JSON.stringify((await request('/api/telegram/posts')).body).includes(f.options.token));
});
