(function(root){
 'use strict';
 // Configure external destinations when they are ready.
 const links={
  'public-chat':'',
  'dating':'#friendships/dating',
  'private-parties':'#friendships/private-parties',
  'meetups':'#friendships/meetups',
  'marriages':''
 };
 function destinationFor(id,value){
  if(['dating','private-parties','meetups'].includes(id))return `#friendships/${id}`;
  if(typeof value!=='string'||!value.trim())return null;
  try{
   const url=new URL(value.trim());
   if(url.protocol!=='https:'||url.username||url.password)return null;
   if(id==='public-chat'&&!['t.me','telegram.me'].includes(url.hostname.toLowerCase()))return null;
   return url.href;
  }catch{return null;}
 }
 function initialize(container,settings=links){
  for(const anchor of container.querySelectorAll('[data-friendship]')){
   const id=anchor.dataset.friendship,destination=destinationFor(id,settings[id]);
   anchor.href=destination||`#friendships/${id}`;
   anchor.querySelector('.friendships-link-status').hidden=Boolean(destination);
   if(destination?.startsWith('https:')){anchor.target='_blank';anchor.rel='noopener noreferrer';}
   else{anchor.removeAttribute('target');anchor.removeAttribute('rel');}
  }
 }
 const api={links,destinationFor,initialize};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.Friendships=api;
})(typeof window==='object'?window:globalThis);
