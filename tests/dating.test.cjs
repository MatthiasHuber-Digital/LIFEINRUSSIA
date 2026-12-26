'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {Readable}=require('node:stream');
const {createApp}=require('../server.cjs');
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-dating-'));let date=new Date('2026-11-14T12:00:00.000Z');const options={dataDirectory,now:()=>date};const app=createApp(options);t.after(()=>{app.closeArticleStreams();fs.rmSync(dataDirectory,{recursive:true,force:true});});return {dataDirectory,app,options,advance(milliseconds){date=new Date(date.getTime()+milliseconds);}};}
function request(app,method,url,body,headers={}){return new Promise((resolve,reject)=>{const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.method=method;req.url=url;req.headers={host:'localhost:5173','content-type':'application/json',...headers};req.socket={remoteAddress:'127.0.0.1',encrypted:false};const res={headersSent:false,headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=value;},writeHead(status,values={}){this.status=status;this.headersSent=true;for(const [key,value]of Object.entries(values))this.setHeader(key,value);},end(body){resolve({status:this.status,headers:this.headers,body,json:()=>JSON.parse(body)});},destroy(){reject(new Error('Response destroyed'));}};app(req,res);});}
const person={email:'anna@example.test',password:'a-long-member-password',name:'Anna',age:29,city:'Moscow',bio:'Museums and long walks.',interests:['Art','Walking'],adultConfirmed:true,publicConsent:true};
async function register(app,changes={}){const response=await request(app,'POST','/api/dating/register',{...person,...changes});assert.equal(response.status,201,JSON.stringify(response.json()));return {user:response.json().user,cookie:response.headers['set-cookie'].split(';')[0]};}
test('signed-in members can browse six fictional profiles and guests cannot browse',async t=>{
 const {app}=fixture(t);assert.equal((await request(app,'GET','/api/dating/session')).json().authenticated,false);assert.equal((await request(app,'GET','/api/dating/profiles')).status,401);const {cookie}=await register(app);const result=await request(app,'GET','/api/dating/profiles',undefined,{cookie});assert.equal(result.status,200);const data=result.json();assert.equal(data.profiles.length,6);assert.equal(data.total,6);assert.equal(data.pageSize,6);assert.equal(data.hasMore,false);
 for(const p of data.profiles){assert.equal(p.demo,true);assert.ok(p.age>=18);assert.match(p.photo,/^assets\/dating\/[a-z]+\.png$/);assert.ok(!('email'in p)&&!('passwordHash'in p)&&!('passwordSalt'in p));assert.equal(p.matched,false);}
 assert.equal((await request(app,'GET','/api/dating/profiles?page=-1',undefined,{cookie})).status,400);
 assert.equal((await request(app,'POST','/api/dating/likes/demo-anna',{})).status,401);
});
test('registration enforces adulthood and publication consent, hashes passwords, and separates member authentication from administration',async t=>{
 const f=fixture(t);
 for(const changes of [{age:17},{adultConfirmed:false},{publicConsent:false},{password:'short'},{email:'invalid'},{age:'29'},{interests:Array(7).fill('Art')}])assert.equal((await request(f.app,'POST','/api/dating/register',{...person,...changes})).status,400);
 const member=await register(f.app);assert.equal(member.user.email,person.email);assert.equal(member.user.visible,true);
 const session=await request(f.app,'GET','/api/dating/session',undefined,{cookie:member.cookie});assert.equal(session.json().authenticated,true);assert.match(member.cookie,/^lar_member_session=[a-f0-9]{64}$/);
 const stored=JSON.parse(fs.readFileSync(path.join(f.dataDirectory,'dating.json'),'utf8'));assert.ok(!JSON.stringify(stored).includes(person.password));assert.match(stored.members[0].passwordSalt,/^[a-f0-9]{32}$/);assert.match(stored.members[0].passwordHash,/^[a-f0-9]{128}$/);assert.equal(fs.statSync(path.join(f.dataDirectory,'dating.json')).mode&0o777,0o600);
 assert.equal((await request(f.app,'GET','/api/admin/session',undefined,{cookie:member.cookie})).json().authenticated,false);
 assert.equal((await request(f.app,'GET','/.data/dating.json')).status,404);
 const response=await request(f.app,'POST','/api/dating/login',{email:person.email,password:person.password});assert.equal(response.status,200);assert.match(response.headers['set-cookie'],/HttpOnly; SameSite=Strict/);
 const cookie=response.headers['set-cookie'].split(';')[0];await request(f.app,'POST','/api/dating/logout',{}, {cookie});assert.equal((await request(f.app,'GET','/api/dating/session',undefined,{cookie})).json().authenticated,false);
});
test('private likes and match-only messages persist, with no fabricated demo matches or replies',async t=>{
 const f=fixture(t),anna=await register(f.app),mikhail=await register(f.app,{email:'mikhail@example.test',name:'Mikhail',age:34}),third=await register(f.app,{email:'third@example.test',name:'Third',age:30});
 const publicList=(await request(f.app,'GET','/api/dating/profiles',undefined,{cookie:anna.cookie})).json();assert.equal(publicList.profiles.length,6);assert.equal(publicList.profiles[0].demo,false);assert.ok(!publicList.profiles.some(p=>p.id===anna.user.id));assert.ok(publicList.profiles.every(p=>!('email'in p)));assert.equal(publicList.hasMore,true);
 const demo=await request(f.app,'POST','/api/dating/likes/demo-anna',{}, {cookie:anna.cookie});assert.deepEqual({liked:demo.json().liked,matched:demo.json().matched,demo:demo.json().demo},{liked:true,matched:false,demo:true});assert.equal((await request(f.app,'POST','/api/dating/messages/demo-anna',{text:'Hello'},{cookie:anna.cookie})).status,400);
 assert.equal((await request(f.app,'GET',`/api/dating/messages/${mikhail.user.id}`,undefined,{cookie:anna.cookie})).status,403);
 const first=await request(f.app,'POST',`/api/dating/likes/${mikhail.user.id}`,{}, {cookie:anna.cookie});assert.equal(first.json().matched,false);
 const second=await request(f.app,'POST',`/api/dating/likes/${anna.user.id}`,{}, {cookie:mikhail.cookie});assert.equal(second.json().matched,true);
 const matches=(await request(f.app,'GET','/api/dating/matches',undefined,{cookie:anna.cookie})).json().matches;assert.equal(matches.length,1);assert.equal(matches[0].id,mikhail.user.id);assert.equal(matches[0].lastMessage,null);
 const sent=await request(f.app,'POST',`/api/dating/messages/${mikhail.user.id}`,{text:'Shall we visit a museum?'},{cookie:anna.cookie});assert.equal(sent.status,201);assert.equal(sent.json().message.from,anna.user.id);
 const messages=(await request(f.app,'GET',`/api/dating/messages/${anna.user.id}`,undefined,{cookie:mikhail.cookie})).json().messages;assert.equal(messages.length,1);assert.equal(messages[0].text,'Shall we visit a museum?');
 assert.equal((await request(f.app,'GET',`/api/dating/messages/${anna.user.id}`,undefined,{cookie:third.cookie})).status,403);
 assert.equal((await request(f.app,'POST',`/api/dating/messages/${mikhail.user.id}`,{text:'x'.repeat(2001)},{cookie:anna.cookie})).status,400);
 const restarted=createApp(f.options);t.after(()=>restarted.closeArticleStreams());const login=await request(restarted,'POST','/api/dating/login',{email:person.email,password:person.password});const cookie=login.headers['set-cookie'].split(';')[0];assert.equal((await request(restarted,'GET','/api/dating/matches',undefined,{cookie})).json().matches.length,1);assert.equal((await request(restarted,'GET',`/api/dating/messages/${mikhail.user.id}`,undefined,{cookie})).json().messages.length,1);
 const partnerLogin=await request(restarted,'POST','/api/dating/login',{email:'mikhail@example.test',password:person.password});await request(restarted,'PUT','/api/dating/profile',{visible:false},{cookie:partnerLogin.headers['set-cookie'].split(';')[0]});
 assert.equal((await request(restarted,'DELETE',`/api/dating/likes/${mikhail.user.id}`,{}, {cookie})).status,200);assert.equal((await request(restarted,'GET','/api/dating/matches',undefined,{cookie})).json().matches.length,0);assert.equal((await request(restarted,'GET',`/api/dating/messages/${mikhail.user.id}`,undefined,{cookie})).status,403);
});
test('profile visibility and account deletion are owned by the authenticated member and remove private data',async t=>{
 const f=fixture(t),first=await register(f.app),other=await register(f.app,{email:'other@example.test',name:'Other'});
 assert.equal((await request(f.app,'PUT','/api/dating/profile',{name:'Intruder'})).status,401);
 assert.equal((await request(f.app,'PUT','/api/dating/profile',{visible:false},{cookie:first.cookie})).status,200);assert.ok(!(await request(f.app,'GET','/api/dating/profiles',undefined,{cookie:other.cookie})).json().profiles.some(p=>p.id===first.user.id));
 assert.equal((await request(f.app,'POST',`/api/dating/likes/${other.user.id}`,{}, {cookie:first.cookie})).status,403);
 await request(f.app,'PUT','/api/dating/profile',{visible:true,id:other.user.id,email:'changed@example.test',name:'Anna Updated'},{cookie:first.cookie});
 const own=(await request(f.app,'GET','/api/dating/session',undefined,{cookie:first.cookie})).json().user;assert.equal(own.id,first.user.id);assert.equal(own.email,person.email);assert.equal(own.name,'Anna Updated');
 assert.equal((await request(f.app,'DELETE','/api/dating/account',{password:'wrong'},{cookie:first.cookie})).status,401);
 assert.equal((await request(f.app,'DELETE','/api/dating/account',{password:person.password},{cookie:first.cookie})).status,200);assert.equal((await request(f.app,'GET','/api/dating/session',undefined,{cookie:first.cookie})).json().authenticated,false);assert.ok(!fs.readFileSync(path.join(f.dataDirectory,'dating.json'),'utf8').includes(person.email));
});
test('cross-site writes and missing sessions are rejected, member sessions expire, and repeated login attempts are limited',async t=>{
 const f=fixture(t);assert.equal((await request(f.app,'POST','/api/dating/register',person,{origin:'https://unrelated.example'})).status,403);
 for(const route of ['/api/dating/matches','/api/dating/messages/member-unknown'])assert.equal((await request(f.app,'GET',route)).status,401);
 const member=await register(f.app);f.advance(7*24*60*60*1000+1);assert.equal((await request(f.app,'GET','/api/dating/session',undefined,{cookie:member.cookie})).json().authenticated,false);
 for(let i=0;i<12;i++)assert.equal((await request(f.app,'POST','/api/dating/login',{email:person.email,password:'wrong-password'})).status,401);
 assert.equal((await request(f.app,'POST','/api/dating/login',{email:person.email,password:person.password})).status,429);
 f.advance(15*60*1000+1);assert.equal((await request(f.app,'POST','/api/dating/login',{email:person.email,password:person.password})).status,200);
});
test('members own one validated private profile photograph, replacement and deletion remove old files',async t=>{
 const f=fixture(t),owner=await register(f.app),other=await register(f.app,{email:'other@example.test',name:'Other'}),headers={cookie:owner.cookie};
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7V0AAAAASUVORK5CYII=','base64'),dataUrl=`data:image/png;base64,${png.toString('base64')}`;
 assert.equal((await request(f.app,'POST','/api/dating/photo',{dataUrl})).status,401);assert.equal((await request(f.app,'POST','/api/dating/photo',{dataUrl},{...headers,origin:'https://unrelated.example'})).status,403);
 for(const invalid of ['https://unrelated.example/picture.png','data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=','data:image/png;base64,SGVsbG8=','data:image/jpeg;base64,'+png.toString('base64'),[dataUrl]])assert.equal((await request(f.app,'POST','/api/dating/photo',{dataUrl:invalid},headers)).status,400);
 const oversized=Buffer.alloc(3*1024*1024+1);assert.equal((await request(f.app,'POST','/api/dating/photo',{dataUrl:`data:image/png;base64,${oversized.toString('base64')}`},headers)).status,413);
 const tooWide=Buffer.from(png);tooWide.writeUInt32BE(8001,16);assert.equal((await request(f.app,'POST','/api/dating/photo',{dataUrl:`data:image/png;base64,${tooWide.toString('base64')}`},headers)).status,400);
 const uploaded=await request(f.app,'POST','/api/dating/photo',{dataUrl},headers);assert.equal(uploaded.status,200);const first=uploaded.json().user.photo;assert.match(first,/^\/api\/dating\/photo\/[a-f0-9-]{36}\.png$/);
 const media=path.join(f.dataDirectory,'dating-media');assert.equal(fs.readdirSync(media).length,1);assert.equal(fs.statSync(path.join(media,first.split('/').at(-1))).mode&0o777,0o600);
 const profiles=(await request(f.app,'GET','/api/dating/profiles',undefined,{cookie:other.cookie})).json().profiles;assert.equal(profiles.find(p=>p.id===owner.user.id).photo,first);assert.ok(profiles.every(p=>!('email'in p)&&!('passwordHash'in p)&&!p.liked&&!p.matched));
 assert.equal((await request(f.app,'GET',first)).status,404);const photo=await request(f.app,'GET',first,undefined,{cookie:other.cookie});assert.equal(photo.status,200);assert.equal(photo.headers['content-type'],'image/png');assert.equal(photo.headers['cache-control'],'private, no-store');assert.deepEqual(photo.body,png);assert.equal((await request(f.app,'HEAD',first,undefined,{cookie:other.cookie})).status,200);
 await request(f.app,'PUT','/api/dating/profile',{visible:false},headers);assert.equal((await request(f.app,'GET',first)).status,404);assert.equal((await request(f.app,'GET',first,undefined,{cookie:other.cookie})).status,404);assert.equal((await request(f.app,'GET',first,undefined,headers)).status,200);assert.ok(!(await request(f.app,'GET','/api/dating/profiles',undefined,{cookie:other.cookie})).json().profiles.some(p=>p.id===owner.user.id));
 const second=(await request(f.app,'POST','/api/dating/photo',{dataUrl},headers)).json().user.photo;assert.notEqual(second,first);assert.equal(fs.readdirSync(media).length,1);assert.equal((await request(f.app,'GET',first,undefined,headers)).status,404);
 await request(f.app,'DELETE','/api/dating/photo',{}, {cookie:other.cookie});assert.equal((await request(f.app,'GET',second,undefined,headers)).status,200);
 const cleared=await request(f.app,'DELETE','/api/dating/photo',{},headers);assert.equal(cleared.json().user.photo,null);assert.equal(fs.readdirSync(media).length,0);
 for(const [type,image] of [['image/jpeg',fs.readFileSync(path.join(__dirname,'../assets/city.jpg'))],['image/webp',Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64')]]){const saved=await request(f.app,'POST','/api/dating/photo',{dataUrl:`data:${type};base64,${image.toString('base64')}`},headers);assert.equal(saved.status,200);assert.equal((await request(f.app,'GET',saved.json().user.photo,undefined,headers)).headers['content-type'],type);assert.equal(fs.readdirSync(media).length,1);}
 await request(f.app,'DELETE','/api/dating/account',{password:person.password},headers);assert.equal(fs.readdirSync(media).length,0);
});

test('Friendship articles and uploaded images require a member session and stay out of public catalogs',async t=>{
 const {app,dataDirectory}=fixture(t);
 const member=await register(app);
 const login=await request(app,'POST','/api/admin/login',{email:'admin@admin.ru',password:'admin'});
 const admin=login.headers['set-cookie'].split(';')[0];
 const image='/api/uploads/11111111-1111-4111-8111-111111111111.png';
 fs.mkdirSync(path.join(dataDirectory,'uploads'));
 fs.writeFileSync(path.join(dataDirectory,'uploads',path.basename(image)),'test image');
 const result=await request(app,'POST','/api/admin/articles',{title:'Private meetup',content:'Full text for a members-only meeting announcement.',category:'news',categories:['news','gatherings'],status:'published',image},{cookie:admin});
 assert.equal(result.status,201);
 const {id}=result.json().article;
 const detail='/api/article-index/'+id;
 assert.equal((await request(app,'GET',detail)).status,401);
 assert.equal((await request(app,'GET',image)).status,404);
 assert.equal((await request(app,'GET','/api/friendships/articles')).status,401);
 assert.ok(!(await request(app,'GET','/api/article-index?q=Private%20meetup')).json().articles.some(article=>article.id===id));
 const headers={cookie:member.cookie};
 assert.ok((await request(app,'GET','/api/friendships/articles',undefined,headers)).json().articles.some(article=>article.id===id));
 assert.equal((await request(app,'GET',detail,undefined,headers)).json().article.id,id);
 assert.equal((await request(app,'GET',image,undefined,headers)).status,200);
 await request(app,'POST','/api/dating/logout',{},headers);
 assert.equal((await request(app,'GET',detail,undefined,headers)).status,401);
});
