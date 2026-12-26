'use strict';
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.CultureTopics=factory();
})(globalThis,function(){
  const topics=[
    {id:'art-architecture',title:'Искусство и архитектура',image:'assets/editorial/covers/shukhov-tower.jpg',articles:['moscow-in-painting']},
    {id:'music',title:'Музыка',image:'assets/jazz.jpg',articles:['balalaika-beyond-meme','arbat-composers']},
    {id:'theatre-ballet-opera',title:'Театр, балет, опера',image:'assets/ballet.jpg',articles:[]},
    {id:'exhibitions',title:'Выставки',image:'assets/museum.jpg',articles:['tretyakov-first-visit']},
    {id:'literature',title:'Литература',image:'assets/editorial/covers/russian-state-library.jpg',articles:['bookfair-december']}
  ];

  function topicFor(article){
    if(!(article.categories??[article.category]).includes('culture'))return undefined;
    return topics.find(topic=>topic.articles.includes(article.id));
  }

  return {topics,topicFor};
});
