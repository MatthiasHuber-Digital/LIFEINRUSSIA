'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Readable}=require('node:stream');
const sharp=require('sharp');
const {createApp}=require('../server.cjs');
const {createMediaStore}=require('../media.cjs');

const host='guide.example.com';
const origin='https://'+host;
const password='Test-admin-passphrase1!';

function fixture(t,options={}){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'lar-production-http-'));
  const mediaStore=createMediaStore({directory:path.join(directory,'media')});
  const app=createApp({...options,dataDirectory:directory,publicOrigin:origin,adminPassword:password,mediaStore});
  t.after(()=>{app.closeArticleStreams();fs.rmSync(directory,{recursive:true,force:true});});
  function request(method,url,body,headers={}){
    return new Promise((resolve,reject)=>{
      const type=Buffer.isBuffer(body)?'image/png':'application/json';
      const req=Readable.from(body===undefined?[]:[Buffer.isBuffer(body)?body:JSON.stringify(body)]);
      Object.assign(req,{method,url,headers:{host,'content-type':type,...headers},socket:{remoteAddress:'127.0.0.1'}});
      const res={headersSent:false,headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=value;},
        writeHead(status,values){this.headersSent=true;this.status=status;for(const [k,v] of Object.entries(values))this.setHeader(k,v);},
        end(body){resolve({status:this.status,headers:this.headers,body,json(){return JSON.parse(body);}});},
        destroy(){reject(new Error('Response destroyed'));}};
      app(req,res);
    });
  }
  return {request};
}

test('public index and article details use separate cacheable responses through the public HTTPS origin',async t=>{
  const {request}=fixture(t);
  assert.equal((await request('GET','/',undefined,{host:'unexpected.example.com'})).status,403);
  assert.equal((await request('GET','/?lang=en')).status,200);
  assert.equal((await request('GET','/api/admin/articles')).status,401);
  const branding=await request('GET','/assets/sky-clean-background-720.webp?v=f85c6dc2c43c');
  assert.match(branding.headers['cache-control'],/public.*immutable/);
  const index=await request('GET','/api/article-index?lang=ru');
  assert.equal(index.status,200);
  assert.ok(index.headers.etag);
  const [card]=index.json().articles;
  assert.ok(card.title&&!Object.hasOwn(card,'body'));
  const cached=await request('GET','/api/article-index?lang=ru',undefined,{'if-none-match':index.headers.etag});
  assert.equal(cached.status,304);
  assert.equal(cached.body,undefined);
  const detail=await request('GET','/api/article-index/'+card.id);
  assert.ok(detail.json().article.body.length);
  assert.equal((await request('POST','/api/admin/login',{username:'admin@admin.ru',password},{origin:'http://'+host})).status,403);
  const login=await request('POST','/api/admin/login',{username:'admin@admin.ru',password},{origin});
  assert.match(login.headers['set-cookie'],/; Secure$/);
  const published=await request('POST','/api/admin/articles',{title:'New event',category:'culture',status:'published',content:'Published production test article body.'},{origin,cookie:login.headers['set-cookie'].split(';')[0]});
  assert.equal(published.status,201);
  const updated=await request('GET','/api/article-index?lang=ru',undefined,{'if-none-match':index.headers.etag});
  assert.equal(updated.status,200);
  assert.notEqual(updated.headers.etag,index.headers.etag);
});

test('managed uploads stay private until published and only published variants use the Caddy handoff',async t=>{
  const {request}=fixture(t,{proxyMedia:true});
  const login=await request('POST','/api/admin/login',{username:'admin@admin.ru',password},{origin});
  const headers={origin,cookie:login.headers['set-cookie'].split(';')[0]};
  const input=await sharp({create:{width:800,height:400,channels:3,background:'red'}}).png().toBuffer();
  const uploaded=await request('POST','/api/admin/uploads',input,headers);
  assert.equal(uploaded.status,201);
  const {image,variants,imageId}=uploaded.json();
  const thumbnailUpload='/api/admin/uploads?purpose=video-thumbnail';
  assert.equal((await request('POST',thumbnailUpload,input,{origin})).status,401);
  assert.equal((await request('POST','/api/admin/uploads',input,headers)).status,409);
  const reused=await request('POST',thumbnailUpload,input,headers);
  assert.equal(reused.status,201);
  assert.deepEqual(reused.json(),uploaded.json());
  assert.equal((await request('GET',image)).status,404);
  assert.equal((await request('GET',image,undefined,headers)).headers['cache-control'],'private, no-store');
  const draft={title:'Article with a picture',category:'culture',content:'A complete body for the managed media test.',images:[{image}]};
  const saved=await request('POST','/api/admin/articles',{...draft,status:'draft'},headers);
  assert.equal(saved.status,201);
  const article=saved.json().article;
  assert.equal((await request('GET','/api/article-index/'+article.id)).status,404);
  const published=await request('PUT','/api/admin/articles/'+article.id,{...draft,status:'published',updatedAt:article.updatedAt},headers);
  assert.equal(published.status,200);
  for(const variant of variants){
    const result=await request('GET',variant.image);
    assert.equal(result.status,200);
    assert.equal(result.headers['x-lar-media-file'],'/objects/'+imageId+'/'+path.basename(variant.image));
    assert.equal(result.headers['cache-control'],'private, no-store');
  }
  assert.equal((await request('GET','/media/'+imageId+'/original')).status,404);
  const unpublished=await request('PUT','/api/admin/articles/'+article.id,{...draft,status:'draft',updatedAt:published.json().article.updatedAt},headers);
  assert.equal(unpublished.status,200);
  assert.equal((await request('GET',image)).status,404);
});
