'use strict';
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.CarouselModel=factory();
})(typeof globalThis==='undefined'?this:globalThis,function(){
  const singleTopicCarousels=['podcast','social','christianity','science','cuisine','sports','culture','health']
    .map(category=>[category]);
  const topicsByCount=new Map([
    [4,[['podcast','science'],['social','culture'],['christianity','cuisine'],['sports','health']]],
    [6,singleTopicCarousels.slice(0,6)],
    [8,singleTopicCarousels]
  ]);
  const layouts={row:6,four:4,squares:8};
  function layoutFor(config){return config?.version===2?config.layout:'row';}
  function topicsFor(count=4,config){
    if(config?.version===2&&config.layouts[layoutFor(config)]?.length===count)return config.layouts[layoutFor(config)].map(item=>item.topics);
    return topicsByCount.get(count)||topicsByCount.get(4);
  }
  function defaultSettings(id){return {id,name:`Подборка ${id+1}`,intervalSeconds:5,maxArticles:16,autoplay:true};}
  function defaultConfig(){return {version:1,carousels:Array.from({length:4},(_,id)=>defaultSettings(id))};}
  function landingConfig(legacy=defaultConfig()){
    return {version:2,layout:'row',layouts:Object.fromEntries(Object.entries(layouts).map(([layout,count])=>[
      layout,topicsFor(count).map((topics,id)=>({...settingsFor(id,legacy),topics:[...topics]}))
    ]))};
  }
  function settingsFor(id,config=defaultConfig()){
    const settings=config.version===2?config.layouts[layoutFor(config)]:config.carousels;
    return settings.find(item=>item.id===id)||defaultSettings(id);
  }
  function publicationTime(article){
    for(const value of [article.publishedTimestamp,article.publishedAt]){
      if(typeof value!=='string'||!value)continue;
      const timestamp=Date.parse(value);if(Number.isFinite(timestamp))return timestamp;
    }
    return 0;
  }
  function order(first,second){return publicationTime(second)-publicationTime(first)||(first.id<second.id?-1:first.id>second.id?1:0);}
  function recentOwnedPools(articles,count,config){
    const topics=topicsFor(count,config);
    const owners=new Map(topics.flatMap((categories,index)=>categories.map(category=>[category,index])));
    const pools=topics.map(()=>[]);
    const seen=new Set(),categoryCounts=new Map();
    const recent=articles.filter(article=>article&&typeof article.id==='string').sort(order);
    for(const article of recent){
      if(seen.has(article.id))continue;
      seen.add(article.id);
      const category=(article.categories??[article.category]).find(topic=>
        owners.has(topic)&&(categoryCounts.get(topic)||0)<3);
      if(category===undefined)continue;
      categoryCounts.set(category,(categoryCounts.get(category)||0)+1);
      pools[owners.get(category)].push(article);
    }
    return pools;
  }
  function createPools(articles,config=defaultConfig(),count=config.version===2?layouts[layoutFor(config)]:4){return recentOwnedPools(articles,count,config).map((pool,index)=>pool.slice(0,settingsFor(index,config).maxArticles));}
  function mobilePool(pools,previous=[],random=Math.random){
    const articles=new Map(pools.flat().map(article=>[article.id,article]));
    const retained=[];
    for(const {id} of previous){
      if(!articles.has(id))continue;
      retained.push(articles.get(id));
      articles.delete(id);
    }
    const added=[...articles.values()];
    for(let index=added.length-1;index>0;index--){
      const swap=Math.floor(random()*(index+1));
      [added[index],added[swap]]=[added[swap],added[index]];
    }
    return [...retained,...added];
  }
  function availability(articles,config=defaultConfig(),count=config.version===2?layouts[layoutFor(config)]:4){return recentOwnedPools(articles,count,config).map((pool,id)=>({id,available:pool.length,shown:Math.min(pool.length,settingsFor(id,config).maxArticles)}));}
  return {layouts,layoutFor,landingConfig,topicsFor,defaultConfig,settingsFor,publicationTime,createPools,mobilePool,availability};
});
