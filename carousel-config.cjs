'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const model=require('./assets/carousel-model.js');
const {CATEGORIES}=require('./articles.cjs');
function invalid(message){const error=new Error(message);error.status=400;throw error;}
function validateCarousels(input,count,withTopics){
  if(!Array.isArray(input)||input.length!==count)invalid(`Provide settings for all ${count} carousels.`);
  const ids=new Set(),assignedTopics=new Set();
  return input.map(item=>{
    if(!item||!Number.isInteger(item.id)||item.id<0||item.id>=count||ids.has(item.id))invalid('Each carousel must have a unique valid ID.');
    ids.add(item.id);
    if(typeof item.name!=='string'||!item.name.trim()||item.name.trim().length>60)invalid('Carousel names must contain 1–60 characters.');
    if(!Number.isInteger(item.intervalSeconds)||item.intervalSeconds<2||item.intervalSeconds>60)invalid('Choose an interval from 2 to 60 whole seconds.');
    if(!Number.isInteger(item.maxArticles)||item.maxArticles<1||item.maxArticles>50)invalid('Choose an article limit from 1 to 50.');
    if(typeof item.autoplay!=='boolean')invalid('Autoplay must be on or off.');
    const carousel={id:item.id,name:item.name.trim(),intervalSeconds:item.intervalSeconds,maxArticles:item.maxArticles,autoplay:item.autoplay};
    if(withTopics){
      if(!Array.isArray(item.topics)||!item.topics.length)invalid(`Choose at least one topic for carousel ${item.id+1}.`);
      for(const topic of item.topics){
        if(typeof topic!=='string'||!Object.hasOwn(CATEGORIES,topic))invalid('Choose a valid carousel topic.');
        if(assignedTopics.has(topic))invalid('Assign each topic to only one carousel in a layout.');
        assignedTopics.add(topic);
      }
      carousel.topics=[...item.topics];
    }
    return carousel;
  }).sort((a,b)=>a.id-b.id);
}
function validateCarouselConfig(input){
  if(input?.version===1)return model.landingConfig({version:1,carousels:validateCarousels(input.carousels,4,false)});
  if(input?.version!==2||!Object.hasOwn(model.layouts,input.layout))invalid('Choose a landing page layout.');
  const layouts=Object.fromEntries(Object.entries(model.layouts).map(([layout,count])=>[
    layout,validateCarousels(input.layouts?.[layout],count,true)
  ]));
  if(Object.hasOwn(input,'podcastLive')&&typeof input.podcastLive!=='boolean')invalid('Choose whether the podcast is live.');
  return {version:2,layout:input.layout,layouts,...(input.podcastLive?{podcastLive:true}:{})};
}
function migrateHeadlineTopics(config){
  if(config.version!==2)return config;
  const layouts=Object.fromEntries(Object.entries(config.layouts??{}).map(([layout,items])=>{
    if(!Array.isArray(items)||!items.some(item=>item?.topics?.includes('headlines')))return [layout,items];
    const assigned=new Set(items.flatMap(item=>item.topics).filter(topic=>topic!=='headlines'));
    return [layout,items.map(item=>{
      if(!item.topics.includes('headlines'))return item;
      const topics=item.topics.filter(topic=>topic!=='headlines');
      if(!assigned.has('news')){topics.unshift('news');assigned.add('news');}
      if(!topics.length){
        const candidates=[...(model.landingConfig().layouts[layout]?.[item.id]?.topics??[]),...Object.keys(CATEGORIES)];
        const fallback=candidates.find(topic=>!assigned.has(topic));
        topics.push(fallback);assigned.add(fallback);
      }
      return {...item,topics};
    })];
  }));
  return {...config,layouts};
}
function createCarouselConfigStore({dataDirectory=path.join(__dirname,'.data'),onChange=()=>{},persistence}={}){
  const file=path.join(dataDirectory,'carousel-config.json');
  const stored=persistence?persistence.initial:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
  const migrated=stored&&migrateHeadlineTopics(stored);
  if(migrated?.version===2&&migrated.layouts&&!Object.hasOwn(migrated.layouts,'squares')){
    migrated.layouts={...migrated.layouts,squares:model.landingConfig().layouts.squares};
  }
  let config=migrated?validateCarouselConfig(migrated):model.landingConfig();
  let pending=Promise.resolve();
  function get(){return structuredClone(config);}
  function commit(next){
    if(JSON.stringify(next)===JSON.stringify(config))return get();
    if(persistence)return persistence.write(next).then(()=>updated(next));
    fs.mkdirSync(dataDirectory,{recursive:true,mode:0o700});const temp=path.join(dataDirectory,`.carousel-config-${crypto.randomUUID()}.tmp`);
    fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600});fs.renameSync(temp,file);
    return updated(next);
  }
  function updated(next){
    config=next;
    try{onChange();}catch{/* A disconnected live-update listener must not invalidate saved settings. */}
    return get();
  }
  function save(input){
    const next=validateCarouselConfig(input);
    if(!persistence)return commit(next);
    const result=pending.then(()=>commit(next));
    pending=result.catch(()=>{});
    return result;
  }
  function reset(){return save({...model.landingConfig(),podcastLive:config.podcastLive===true});}
  return {get,save,reset};
}
module.exports={createCarouselConfigStore,validateCarouselConfig,getCarouselAvailability:model.availability};
