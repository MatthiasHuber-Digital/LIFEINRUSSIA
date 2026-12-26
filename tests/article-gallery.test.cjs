'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {createArticleStore}=require('../articles.cjs');
const gallery=require('../assets/article-gallery.js');
const draft={title:'A gallery article',category:'culture',status:'draft',content:'Article text with a gallery of several pictures.',date:'2026-11-14'};
const images=['moscow','kazan','baikal','altai','derbent'].map((name,index)=>({image:`assets/test-photos/${name}.jpg`,imageAlt:`Picture ${index+1}`,imageCaption:`Credit ${index+1}`,imageFit:index%2?'contain':'cover'}));
function storeFixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-gallery-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));return {dataDirectory,store:createArticleStore({dataDirectory})};}
test('the bundled catalog assigns every picture to a single article',t=>{
 const {store}=storeFixture(t);
 const owners=new Map();
 for(const article of store.list(true)){
  for(const photo of gallery.photos(article)){
   const bytes=fs.readFileSync(path.join(__dirname,'..',photo.image));
   const hash=crypto.createHash('sha256').update(bytes).digest('hex');
   assert.ok(!owners.has(hash),`${article.id} and ${owners.get(hash)} share ${photo.image}`);
   owners.set(hash,article.id);
  }
 }
});
test('five pictures and their individual metadata persist; the first picture remains the cover after reordering',t=>{
 const {dataDirectory,store}=storeFixture(t);
 let article=store.save({...draft,images});
 assert.deepEqual(article.images,images);
 for(const key of ['image','imageAlt','imageCaption','imageFit'])assert.equal(article[key],images[0][key]);
 const reordered=[...images].reverse();
 article=store.save({...draft,images:reordered,updatedAt:article.updatedAt},article.id);
 const restarted=createArticleStore({dataDirectory}).list(true).find(item=>item.id===article.id);
 assert.deepEqual(restarted.images,reordered);assert.equal(restarted.image,reordered[0].image);
 const removed=store.save({...draft,images:[images[3]],updatedAt:article.updatedAt},article.id);
 assert.equal(removed.images.length,1);assert.equal(removed.image,images[3].image);
});
test('invalid galleries are rejected before persistence, including a sixth picture and invalid later pictures',t=>{
 const {store}=storeFixture(t);const initial=store.list(true).length;
 const invalid=[[...images,images[0]],[images[0],images[0]],null,{},[null],[{image:'https://example.com/photo.jpg'}],[images[0],{image:'../../server.cjs'}],[{...images[0],imageAlt:'a'.repeat(301)}],[{...images[0],imageCaption:'a'.repeat(601)}]];
 for(const supplied of invalid)assert.throws(()=>store.save({...draft,images:supplied}),error=>error.status===400);
 assert.equal(store.list(true).length,initial);
});
test('legacy single-photo submissions work and legacy updates preserve the rest of an existing gallery',t=>{
 const {store}=storeFixture(t);let article=store.save({...draft,...images[2]});
 assert.deepEqual(article.images,[images[2]]);
 article=store.save({...draft,images,updatedAt:article.updatedAt},article.id);
 const cover={...images[4],image:'assets/test-photos/replacement.jpg'};
 const updated=store.save({...draft,...cover,updatedAt:article.updatedAt},article.id);
 assert.deepEqual(updated.images,[cover,...images.slice(1)]);
 const unchanged=store.save({...draft,updatedAt:updated.updatedAt},article.id);assert.deepEqual(unchanged.images,updated.images);
});
test('another article cannot reuse an image, including a byte-identical upload under a new filename',async t=>{
 const {store}=storeFixture(t);
 const bytes=fs.readFileSync(path.join(__dirname,'../assets/sky-clean-background.png'));
 const upload=await store.upload([bytes]);
 const copy=await store.upload([bytes]);
 const article=store.save({...draft,images:[images[0],upload]});
 for(const photo of [upload,copy])assert.throws(()=>store.save({...draft,images:[photo]}),error=>error.status===409);
 const cleared=store.save({...draft,images:[],updatedAt:article.updatedAt},article.id);
 assert.deepEqual(cleared.images,[]);
 assert.equal(gallery.render(cleared),'');
});
test('legacy articles render one photo without navigation; multi-photo galleries escape captions and attributes',()=>{
 const single=gallery.render({...images[0],title:'Legacy article'});assert.ok(!single.includes('data-gallery-step'));assert.equal(gallery.photos({...images[0]}).length,1);
 const output=gallery.render({title:'Gallery',images:[{...images[0],imageAlt:'" onload="bad',imageCaption:'<script>bad</script>'},images[1]]});
 assert.ok(output.includes('data-gallery-step="1"'));assert.ok(output.includes('1 / 2'));
 assert.ok(!output.includes('<script>'));assert.ok(!output.includes('alt="" onload='));
 assert.equal((output.match(/data-gallery-index=/g)||[]).length,2);
});
