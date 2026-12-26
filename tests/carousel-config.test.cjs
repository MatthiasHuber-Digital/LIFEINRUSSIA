'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const model=require('../assets/carousel-model.js');const {createCarouselConfigStore,validateCarouselConfig,getCarouselAvailability}=require('../carousel-config.cjs');
function fixture(t){const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-carousel-config-'));t.after(()=>fs.rmSync(dataDirectory,{recursive:true,force:true}));return dataDirectory;}
test('carousel settings save, survive restart and reset, notifying only after changed settings persist',t=>{
 const dataDirectory=fixture(t);let changed=0;let persistedAtNotification;
 const store=createCarouselConfigStore({dataDirectory,onChange:()=>{changed++;persistedAtNotification=JSON.parse(fs.readFileSync(path.join(dataDirectory,'carousel-config.json'),'utf8'));}});
 assert.deepEqual(store.get(),model.landingConfig());const settings=store.get();Object.assign(settings.layouts.row[0],{name:'Latest stories',intervalSeconds:2,maxArticles:1,autoplay:false});
 assert.deepEqual(store.save(settings),settings);assert.equal(changed,1);assert.deepEqual(persistedAtNotification,settings);
 store.save(settings);assert.equal(changed,1,'Identical saves do not reset live carousels');
 assert.deepEqual(createCarouselConfigStore({dataDirectory}).get(),settings);assert.deepEqual(store.reset(),model.landingConfig());assert.equal(changed,2);
 const copy=store.get();copy.layouts.row[0].name='Unsaved edit';assert.notEqual(store.get().layouts.row[0].name,copy.layouts.row[0].name);
});
test('invalid names, counts, intervals, IDs and autoplay settings are rejected without changing storage',t=>{
 const store=createCarouselConfigStore({dataDirectory:fixture(t)});
 const invalid=[{name:''},{name:'x'.repeat(61)},{intervalSeconds:1},{intervalSeconds:61},{intervalSeconds:2.5},{maxArticles:0},{maxArticles:51},{maxArticles:'10'},{autoplay:'false'},{id:1}];
 for(const patch of invalid){const config=store.get();Object.assign(config.layouts.row[0],patch);assert.throws(()=>store.save(config),error=>error.status===400);assert.deepEqual(store.get(),model.landingConfig());}
 assert.throws(()=>validateCarouselConfig({version:1,carousels:[]}),error=>error.status===400);
 const reordered=store.get();reordered.layouts.row.reverse();assert.deepEqual(validateCarouselConfig(reordered),model.landingConfig());
});
test('shared availability counts recent owned articles before total caps and capped pools preserve newest leaders',()=>{
 const categories=['podcast','science','social','culture','christianity','cuisine','sports','health','news'];
 const articles=Array.from({length:categories.length*5},(_,index)=>({id:`counted-${index}`,category:categories[Math.floor(index/5)],publishedTimestamp:`2026-11-07T10:${String(index).padStart(2,'0')}:00.000Z`}));
 const uncapped=model.createPools(articles);const config=model.defaultConfig();config.carousels.forEach((settings,index)=>{settings.maxArticles=index+1;});
 const pools=model.createPools(articles,config);const counts=getCarouselAvailability(articles,config);
 assert.deepEqual(counts.map(row=>row.available),[6,6,6,6],'Both assigned topics contribute up to three articles');
 const seen=new Set();for(let index=0;index<4;index++){
  assert.equal(counts[index].available,uncapped[index].length);assert.equal(counts[index].shown,pools[index].length);assert.ok(pools[index].length<=index+1);
  assert.deepEqual(pools[index],uncapped[index].slice(0,index+1));
  for(const article of pools[index]){assert.ok(!seen.has(article.id));seen.add(article.id);}
 }
});
test('a disconnected config update listener does not invalidate saved settings',t=>{
 const store=createCarouselConfigStore({dataDirectory:fixture(t),onChange:()=>{throw new Error('Disconnected');}});const config=store.get();config.layouts.row[3].autoplay=false;assert.doesNotThrow(()=>store.save(config));assert.equal(store.get().layouts.row[3].autoplay,false);
});

test('stored headline topics migrate without displacing an existing News topic',t=>{
 const dataDirectory=fixture(t);
 const config=model.landingConfig();
 config.layouts.row[0].topics=['headlines'];
 config.layouts.row[1].topics=['news'];
 config.layouts.four[0].topics=['headlines','science'];
 fs.writeFileSync(path.join(dataDirectory,'carousel-config.json'),JSON.stringify(config));
 const settings=createCarouselConfigStore({dataDirectory}).get();
 assert.deepEqual(settings.layouts.row[0].topics,['podcast']);
 assert.deepEqual(settings.layouts.row[1].topics,['news']);
 assert.deepEqual(settings.layouts.four[0].topics,['news','science']);
});

test('loading two-layout settings restores the square grid and preserves saved choices',t=>{
 const dataDirectory=fixture(t);
 const older=model.landingConfig();
 older.layout='four';
 older.podcastLive=true;
 older.layouts.row[5].name='Custom carousel';
 delete older.layouts.squares;
 fs.writeFileSync(path.join(dataDirectory,'carousel-config.json'),JSON.stringify(older));
 const restored=createCarouselConfigStore({dataDirectory}).get();
 assert.deepEqual(restored,{...older,layouts:{...older.layouts,squares:model.landingConfig().layouts.squares}});
});
