(function(root){
 'use strict';
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 function sourceSet(photo){
  return (photo.variants||[]).filter(variant=>Number.isInteger(variant.width)&&variant.width>0&&variant.image)
    .map(variant=>`${variant.image} ${variant.width}w`).join(', ');
 }
 function responsiveAttributes(photo,sizes){
  const srcset=sourceSet(photo);
  const dimensions=photo.width&&photo.height?` width="${Math.round(photo.width)}" height="${Math.round(photo.height)}"`:'';
  return dimensions+(srcset?` srcset="${escape(srcset)}" sizes="${escape(sizes)}"`:'');
 }
 function photos(article){
  if(article.video)return [];
  return (Array.isArray(article.images)&&article.images.length?article.images:[article]).filter(photo=>photo.image).slice(0,5).map(photo=>({image:photo.image,imageAlt:photo.imageAlt||article.title||'',imageCaption:photo.imageCaption||'',imageFit:photo.imageFit==='contain'?'contain':'cover',...(photo.variants?{variants:photo.variants}:{}),...(photo.width&&photo.height?{width:photo.width,height:photo.height}:{})}));
 }
 function renderVideo(article,en){
  const {src,poster,width,height,duration}=article.video;
  const seconds=Math.floor(duration);
  const stamp=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60];
  if(!stamp[0])stamp.shift();
  const time=stamp.map((value,index)=>index?String(value).padStart(2,'0'):value).join(':');
  const play=en?'Play video':'Воспроизвести видео';
  return `<div class="article-video" data-article-video>
   <div class="article-video-frame"><video src="${escape(src)}" poster="${escape(article.image||poster)}" controls playsinline preload="none" width="${width}" height="${height}" aria-label="${escape(article.title||play)}"></video>
    <button class="article-video-play" type="button" aria-label="${play}">▶</button>
    <span class="article-video-buffer" role="status" hidden>${en?'Buffering…':'Буферизация…'}</span></div>
   <div class="article-video-options"><span aria-label="${en?'Duration':'Длительность'} ${time}">${time}</span>
    <label>${en?'Playback speed':'Скорость'} <select class="article-video-speed">${[0.5,0.75,1,1.25,1.5,2].map(rate=>`<option value="${rate}"${rate===1?' selected':''}>${rate}×</option>`).join('')}</select></label></div>
   <div class="article-video-error" hidden><span role="alert">${en?'The video could not be played.':'Не удалось воспроизвести видео.'}</span> <button type="button">${en?'Retry':'Повторить'}</button></div>
  </div>`;
 }
 function initializeVideo(player){
  if(player.dataset.videoReady)return;
  player.dataset.videoReady='true';
  const video=player.querySelector('video'),play=player.querySelector('.article-video-play');
  const buffer=player.querySelector('.article-video-buffer'),speed=player.querySelector('.article-video-speed');
  const error=player.querySelector('.article-video-error');
  function start(){
   video.focus({preventScroll:true});
   video.play().catch(()=>{if(!video.error)play.hidden=false;});
  }
  play.addEventListener('click',start);
  speed.addEventListener('change',()=>{video.playbackRate=Number(speed.value);});
  video.addEventListener('ratechange',()=>{speed.value=String(video.playbackRate);});
  video.addEventListener('play',()=>{play.hidden=true;});
  video.addEventListener('waiting',()=>{if(!video.paused)buffer.hidden=false;});
  for(const event of ['playing','pause','ended','error'])video.addEventListener(event,()=>{buffer.hidden=true;});
  const showError=()=>{play.hidden=true;error.hidden=false;};
  video.addEventListener('error',showError);
  if(video.error)showError();
  error.querySelector('button').addEventListener('click',()=>{error.hidden=true;video.load();video.playbackRate=Number(speed.value);start();});
 }
 function stopVideos(container){
  container.querySelectorAll('.article-video video').forEach(video=>{
   video.pause();
   video.removeAttribute('src');
   video.load();
  });
 }
 const gallerySizes='(max-width: 700px) 94vw, 760px';
 function render(article,{language='ru'}={}){
  if(article.video)return renderVideo(article,language==='en');
  const images=photos(article),first=images[0],multiple=images.length>1,en=language==='en';
  if(!first)return '';
  const label=en?'Article pictures':'Фотографии статьи';
  const contentLanguage=article.language==='ru'?' lang="ru"':'';
  const image=`<img class="modal-cover ${first.imageFit==='contain'?'image-contain':''}" src="${escape(first.image)}"${responsiveAttributes(first,gallerySizes)} alt="${escape(first.imageAlt)}" decoding="async"${contentLanguage}>`;
  const picture=article.id?`<a class="article-gallery-link" href="#article/${escape(article.id)}" aria-label="${en?'Open article':'Открыть статью'}: ${escape(article.title)}">${image}</a>`:image;
  return `<figure class="article-figure article-gallery ${!multiple&&first.imageFit==='contain'?'single-image-contain':''}" data-gallery-images="${escape(JSON.stringify(images))}" data-gallery-language="${language}"${multiple?` role="region" aria-roledescription="${en?'carousel':'карусель'}" aria-label="${label}" tabindex="0"`:''}><div class="article-gallery-frame">${picture}${multiple?`<button type="button" class="article-gallery-arrow article-gallery-prev" data-gallery-step="-1" aria-label="${en?'Previous picture':'Предыдущая фотография'}">←</button><button type="button" class="article-gallery-arrow article-gallery-next" data-gallery-step="1" aria-label="${en?'Next picture':'Следующая фотография'}">→</button><div class="article-gallery-navigation"><div class="article-gallery-dots" role="group" aria-label="${en?'Choose a picture':'Выбрать фотографию'}">${images.map((_,i)=>`<button type="button" data-gallery-index="${i}" aria-label="${en?'Picture':'Фотография'} ${i+1}" aria-current="${i===0}"></button>`).join('')}</div><span class="article-gallery-count" aria-live="polite" aria-atomic="true">1 / ${images.length}</span></div>`:''}</div><figcaption${contentLanguage}${first.imageCaption?'':' hidden'}>${escape(first.imageCaption)}</figcaption></figure>`;
 }
 function initialize(container){
  container.querySelectorAll('[data-article-video]').forEach(initializeVideo);
  container.querySelectorAll('.article-gallery').forEach(gallery=>{
   if(gallery.dataset.galleryReady)return;
   gallery.dataset.galleryReady='true';
   const images=JSON.parse(gallery.dataset.galleryImages);if(images.length<2)return;
   let position=0,touchStart=null;
   const show=index=>{
    position=(index+images.length)%images.length;
    const photo=images[position],image=gallery.querySelector('img'),caption=gallery.querySelector('figcaption');
    setResponsiveSource(image,photo,gallerySizes);
    image.alt=photo.imageAlt;image.classList.toggle('image-contain',photo.imageFit==='contain');
    caption.textContent=photo.imageCaption;caption.hidden=!photo.imageCaption;
    gallery.querySelector('.article-gallery-count').textContent=`${position+1} / ${images.length}`;
    gallery.querySelectorAll('[data-gallery-index]').forEach((button,i)=>button.setAttribute('aria-current',String(i===position)));
   };
   gallery.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;if(button.hasAttribute('data-gallery-step'))show(position+Number(button.dataset.galleryStep));else if(button.hasAttribute('data-gallery-index'))show(Number(button.dataset.galleryIndex));});
   gallery.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();show(event.key==='Home'?0:event.key==='End'?images.length-1:position+(event.key==='ArrowLeft'?-1:1));});
   gallery.addEventListener('touchstart',event=>{touchStart=event.touches.length===1?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null;},{passive:true});
   gallery.addEventListener('touchend',event=>{if(!touchStart)return;const dx=event.changedTouches[0].clientX-touchStart.x,dy=event.changedTouches[0].clientY-touchStart.y;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)show(position+(dx<0?1:-1));touchStart=null;},{passive:true});
   gallery.addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
  });
 }
 function setResponsiveSource(image,photo,sizes){
  const srcset=sourceSet(photo);
  for(const [attribute,value] of Object.entries({sizes:srcset&&sizes,srcset,width:photo.width,height:photo.height})){
   if(value)image.setAttribute(attribute,value);
   else image.removeAttribute(attribute);
  }
  if(photo.image)image.src=photo.image;
  else image.removeAttribute('src');
 }
 const api={photos,render,initialize,stopVideos,responsiveAttributes,setResponsiveSource};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.articleGallery=api;
})(typeof window==='object'?window:globalThis);
