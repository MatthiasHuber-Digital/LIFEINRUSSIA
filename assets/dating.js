(function(root){
 'use strict';
 const {t=value=>value,locale='ru-RU'}=root.SiteLanguage||{};
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const state={user:null,profiles:[],matches:[],page:0,total:0,hasMore:false,loaded:false,loading:false,error:'',notice:'',request:0,authRevision:0,pendingLikes:new Set(),pendingLike:null,panel:null,chatTimer:null,pollTimer:null};
 let options=null,controller=null;
 const modalRoot=()=>document.querySelector('#modal-content');
 const interests=value=>String(value||'').split(',').map(item=>item.trim()).filter(Boolean).slice(0,6);
 const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase();
 function localizeDemo(profile){
  if(!profile.demo)return profile;
  return {...profile,name:t(profile.name),city:t(profile.city),bio:t(profile.bio),interests:profile.interests?.map(value=>t(value))};
 }
 function errorMessage(message){
  if(typeof message!=='string')return t('Не удалось выполнить действие.');
  if(locale==='ru-RU')return message;
  const field=message.match(/^([^:]+): (проверьте введённое значение\.|заполните поле\.)$/);
  return field?t(`{field}: ${field[2]}`,{field:t(field[1])}):t(message);
 }
 async function api(path,{method='GET',body,signal}={}){
  let response;
  try{response=await fetch(`/api/dating${path}`,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal});}
  catch(error){if(error.name==='AbortError')throw error;throw new Error(t('Не удалось подключиться. Проверьте соединение и попробуйте ещё раз.'));}
  let data;try{data=await response.json();}catch{throw new Error(t('Сервис знакомств временно недоступен. Попробуйте ещё раз.'));}
  if(!response.ok){const error=new Error(errorMessage(data.error));error.status=response.status;throw error;}return data;
 }
 function publishUser(){options?.onUserChange?.(state.user);}
 function signedOut(notice=''){
  controller?.abort();state.request++;state.authRevision++;state.user=null;state.profiles=[];state.matches=[];state.page=0;state.total=0;state.hasMore=false;state.loaded=false;state.loading=false;state.error='';state.notice=notice;state.pendingLikes.clear();stopChat();publishUser();paint();
  if(state.panel&&state.panel.type!=='auth'){state.panel=null;options?.closeModal?.();}
 }
 function guestView(notice='',checking=false){
  return `<div class="dating-intro"><div><span class="dating-eyebrow">${t('ЗНАКОМСТВА · 18+')}</span><h3>${t('Начните с общего интереса')}</h3><p>${t('Войдите или создайте анкету, чтобы смотреть анкеты, отмечать симпатии и общаться после взаимного интереса.')}</p></div><div class="dating-member-actions"><button type="button" class="dating-button" data-dating-action="auth-login">${t('Войти')}</button><button type="button" class="dating-button dating-button-secondary" data-dating-action="auth-register">${t('Создать анкету')}</button></div></div>`;
 }
 function avatar(profile,className=''){
  return `<span class="dating-avatar ${className}"><span class="dating-initials" aria-hidden="true">${escape(initials(profile.name))}</span>${profile.photo?`<img src="${escape(profile.photo)}" alt="${escape(profile.demo?`${t('Вымышленный персонаж:')} ${profile.name}`:profile.name)}" loading="lazy" decoding="async">`:''}</span>`;
 }
 function profileActions(profile){
  const pending=state.pendingLikes.has(profile.id),label=profile.liked?t('Убрать симпатию'):profile.demo?t('Попробовать симпатию'):t('Нравится');
  return `<button type="button" class="dating-like ${profile.liked?'is-liked':''}" data-dating-action="like" data-profile-id="${escape(profile.id)}" aria-pressed="${Boolean(profile.liked)}" ${pending?'disabled':''}><span aria-hidden="true">${profile.liked?'♥':'♡'}</span>${pending?t('Сохраняем…'):label}</button>${!profile.demo&&profile.matched?`<button type="button" class="dating-button dating-button-secondary" data-dating-action="chat" data-profile-id="${escape(profile.id)}">${t('Написать')}</button>`:''}`;
 }
 function profileCard(profile){
  profile=localizeDemo(profile);
  return `<article class="dating-card" data-dating-profile="${escape(profile.id)}"><button type="button" class="dating-photo-button" data-dating-action="profile" data-profile-id="${escape(profile.id)}" aria-label="${t('Анкета:')} ${escape(profile.name)}, ${escape(profile.age)}">${avatar(profile,'dating-card-avatar')}${profile.demo?`<span class="dating-demo-badge">${t('Демо · вымышленная анкета')}</span>`:''}</button><div class="dating-card-body"><div class="dating-person-heading"><h3><button type="button" data-dating-action="profile" data-profile-id="${escape(profile.id)}">${escape(profile.name)}, <span>${escape(profile.age)}</span></button></h3><span class="dating-city">${escape(profile.city)}</span></div><p class="dating-bio">${escape(profile.bio)}</p><ul class="dating-interests" aria-label="${t('Интересы')}">${(profile.interests||[]).map(interest=>`<li>${escape(interest)}</li>`).join('')}</ul><div class="dating-card-actions">${profileActions(profile)}</div></div></article>`;
 }
 function paint(){
  if(!options?.container)return;
  const user=state.user;
  const intro=user?`<div class="dating-intro"><div><span class="dating-eyebrow">${t('ЗНАКОМСТВА · 18+')}</span><h3>${t('Начните с общего интереса')}</h3><p>${t('Познакомьтесь с людьми, которым близки ваши увлечения. Переписка открывается после взаимной симпатии.')}</p></div><div class="dating-member-actions"><span class="dating-signed-in">${t('Вы вошли как')} ${escape(user.name)}</span><button type="button" class="dating-button" data-dating-action="account">${t('Моя анкета')}</button><button type="button" class="dating-button dating-button-secondary" data-dating-action="matches">${t('Взаимные симпатии')}${state.matches.length?` · ${state.matches.length}`:''}</button></div></div>`:guestView();
  options.container.innerHTML=`<div class="dating-widget">${intro}<p class="dating-demo-note">${t('Анкеты с меткой «Демо» — шесть вымышленных взрослых персонажей для знакомства с сервисом. Демо-персонажи не отвечают на сообщения. Для настоящего знакомства создайте свою анкету и выберите реального участника.')}</p>${state.notice?`<p class="dating-status" role="status">${escape(state.notice)}</p>`:''}${state.error?`<div class="dating-status dating-error" role="alert">${escape(state.error)} <button type="button" data-dating-action="retry">${t('Повторить')}</button></div>`:''}${state.loading?`<p class="dating-loading" role="status">${t('Загружаем анкеты…')}</p>`:''}<div class="dating-grid" aria-busy="${state.loading}">${state.profiles.map(profileCard).join('')}</div>${state.loaded&&!state.loading&&!state.profiles.length?`<div class="dating-empty">${t('Пока нет доступных анкет. Загляните позже.')}</div>`:''}${state.hasMore?`<button type="button" class="dating-button dating-more" data-dating-action="more">${t('Показать ещё анкеты')}</button>`:''}<a class="dating-reading-link" href="#article/dating-museum-conversation" data-event="dating-museum-conversation">${t('Идея для встречи: свидание в музее')} <span aria-hidden="true">↗</span></a></div>`;
 }
 async function loadProfiles(append=false){
  if(!options||!state.user)return;
  controller?.abort();controller=new AbortController();const request=++state.request,memberId=state.user?.id;
  state.loading=true;state.error='';paint();
  try{const page=append?state.page+1:0,data=await api(`/profiles?page=${page}`,{signal:controller.signal});if(request!==state.request||state.user?.id!==memberId)return;state.profiles=append?[...state.profiles,...data.profiles.filter(profile=>!state.profiles.some(old=>old.id===profile.id))]:data.profiles;state.page=data.page;state.total=data.total;state.hasMore=Boolean(data.hasMore);state.loaded=true;}
  catch(error){if(error.name!=='AbortError'&&request===state.request){if(error.status===401)signedOut(t('Войдите, чтобы отмечать симпатии и общаться.'));else state.error=error.message;}}
  finally{if(request===state.request){state.loading=false;paint();}}
 }
 async function refreshSession(){
  const revision=state.authRevision;
  try{const data=await api('/session');if(revision!==state.authRevision)return state.user;if(!data.authenticated)signedOut();else{state.user=data.user;publishUser();await refreshMatches(true);}}
  catch{if(revision===state.authRevision)paint();}
  return state.user;
 }
 function showPanel(markup,type){
  stopChat();state.panel=type;options.openModal(`<div class="modal-body dating-panel">${markup}</div>`);
  const panel=modalRoot()?.querySelector('.dating-panel');panel?.addEventListener('click',onAction);panel?.addEventListener('submit',onSubmit);panel?.addEventListener('change',onPhotoChange);
  panel?.addEventListener('error',event=>{if(event.target.tagName==='IMG')event.target.hidden=true;},{capture:true});
 }
 function errorMarkup(){return '<p class="dating-form-error" data-dating-form-error role="alert" hidden></p>';}
 function input(label,name,{type='text',value='',max=100,min,autocomplete='',required=true,placeholder=''}={}){
  return `<label class="dating-field"><span>${label}</span><input name="${name}" type="${type}" value="${escape(value)}" ${max?`maxlength="${max}"`:''} ${min!==undefined?`min="${min}"`:''} ${type==='number'?'max="100" step="1"':''} ${autocomplete?`autocomplete="${autocomplete}"`:''} ${required?'required':''} placeholder="${escape(placeholder)}"></label>`;
 }
 function profileFields(user={}){
  return `<div class="dating-fields">${input(t('Имя'),'name',{value:user.name,max:60,autocomplete:'given-name'})}${input(t('Возраст'),'age',{type:'number',value:user.age||'',min:18,max:null})}${input(t('Город'),'city',{value:user.city,max:100,autocomplete:'address-level2'})}</div><label class="dating-field"><span>${t('О себе')}</span><textarea name="bio" rows="3" maxlength="800" placeholder="${t('Что вам интересно и с кем вы хотели бы познакомиться')}">${escape(user.bio)}</textarea></label>${input(t('Интересы — до 6, через запятую'),'interests',{value:(user.interests||[]).join(', '),max:200,required:false,placeholder:t('Прогулки, музыка, кино')})}`;
 }
 function validatePhotoFile(file){
  if(!file||!file.size)throw new Error(t('Выберите одно фото для анкеты.'));
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error(t('Подойдёт фото в формате JPEG, PNG или WebP.'));
  if(file.size>3*1024*1024)throw new Error(t('Размер фото должен быть не больше 3 МБ.'));
  return file;
 }
 function readPhoto(file){
  validatePhotoFile(file);
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error(t('Не удалось прочитать фото. Выберите файл ещё раз.')));reader.readAsDataURL(file);});
 }
 function photoEditor(user,notice=''){
  return `<section class="dating-photo-editor"><h3>${t('Одно фото анкеты')}</h3>${notice?`<p class="dating-status" role="status">${escape(notice)}</p>`:''}<div class="dating-photo-edit-layout"><div data-dating-photo-preview>${avatar(user,'dating-own-photo')}</div><form class="dating-form" data-dating-form="photo"><label class="dating-field"><span>${user.photo?t('Заменить фото'):t('Добавить фото')}</span><input type="file" name="photo" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" required aria-describedby="dating-photo-help"></label><p class="dating-help" id="dating-photo-help">${t('Один файл JPEG, PNG или WebP до 3 МБ. Новое фото заменит предыдущее.')}</p>${errorMarkup()}<button type="submit" class="dating-button">${user.photo?t('Заменить фото'):t('Сохранить фото')}</button>${user.photo?`<button type="button" class="dating-text-button" data-dating-action="photo-remove">${t('Удалить фото')}</button>`:''}</form></div></section>`;
 }
 async function onPhotoChange(event){
  const input=event.target;if(!input.matches('input[name="photo"]'))return;
  const form=input.closest('form'),errorBox=form.querySelector('[data-dating-form-error]'),preview=form.closest('.dating-photo-editor').querySelector('[data-dating-photo-preview]'),file=input.files[0];errorBox.hidden=true;
  if(!file){preview.innerHTML=avatar(state.user,'dating-own-photo');return;}
  try{const dataUrl=await readPhoto(file);if(input.isConnected&&input.files[0]===file)preview.innerHTML=avatar({...state.user,photo:dataUrl},'dating-own-photo');}
  catch(error){if(input.isConnected){errorBox.textContent=error.message;errorBox.hidden=false;preview.innerHTML=avatar(state.user,'dating-own-photo');}}
 }
 function openAuth(mode='login'){
  const register=mode==='register';
  showPanel(`<span class="dating-eyebrow">${t('LIFE IN RUSSIA · ЗНАКОМСТВА')}</span><h2>${register?t('Создать анкету'):t('Войти в знакомства')}</h2><div class="dating-auth-tabs" role="group" aria-label="${t('Вход или регистрация')}"><button type="button" data-dating-action="auth-login" aria-pressed="${!register}">${t('Вход')}</button><button type="button" data-dating-action="auth-register" aria-pressed="${register}">${t('Регистрация')}</button></div><form class="dating-form" data-dating-form="${register?'register':'login'}">${register?profileFields():''}${input(t('Электронная почта'),'email',{type:'email',max:254,autocomplete:'email'})}${input(t('Пароль'),'password',{type:'password',max:256,autocomplete:register?'new-password':'current-password'})}${register?`<p class="dating-help">${t('Пароль — от 10 символов. Электронная почта не показывается в публичной анкете. Одно фото можно добавить после регистрации в разделе «Моя анкета».')}</p><label class="dating-check"><input type="checkbox" name="adultConfirmed" required><span>${t('Мне исполнилось 18 лет.')}</span></label><label class="dating-check"><input type="checkbox" name="publicConsent" required><span>${t('Я согласен показывать имя, возраст, город, интересы, описание и фото участникам раздела знакомств, которые вошли в аккаунт.')}</span></label>`:''}${errorMarkup()}<button type="submit" class="dating-button">${register?t('Создать анкету'):t('Войти')}</button></form>`,{type:'auth',mode});
 }
 function openAccount(){
  if(!options)return;
  if(!state.user){state.pendingLike=null;openAuth();return;}
  const user=state.user;
  showPanel(`<span class="dating-eyebrow">${t('ВАША АНКЕТА')}</span><h2>${escape(user.name)}</h2><p class="dating-account-email">${escape(user.email)}</p>${state.notice?`<p class="dating-status" role="status">${escape(state.notice)}</p>`:''}${photoEditor(user)}<form class="dating-form" data-dating-form="profile">${profileFields(user)}<label class="dating-check"><input type="checkbox" name="visible" ${user.visible?'checked':''}><span>${t('Показывать мою анкету другим пользователям')}</span></label>${errorMarkup()}<button type="submit" class="dating-button">${t('Сохранить анкету')}</button></form><div class="dating-account-footer"><button type="button" class="dating-button dating-button-secondary" data-dating-action="matches">${t('Взаимные симпатии')}${state.matches.length?` · ${state.matches.length}`:''}</button><button type="button" class="dating-text-button" data-dating-action="logout">${t('Выйти')}</button></div><details class="dating-delete"><summary>${t('Удалить аккаунт')}</summary><p>${t('Анкета и связанные с ней данные будут удалены.')}</p><form class="dating-form" data-dating-form="delete">${input(t('Подтвердите пароль'),'password',{type:'password',max:256,autocomplete:'current-password'})}${errorMarkup()}<button type="submit" class="dating-text-button dating-delete-button">${t('Удалить мой аккаунт')}</button></form></details>`,{type:'account'});
 }
 function profileById(id){return state.profiles.find(profile=>profile.id===id)||state.matches.find(profile=>profile.id===id);}
 function openProfile(id){
  const found=profileById(id);if(!found)return;
  const profile=localizeDemo(found);
  showPanel(`<div class="dating-detail">${avatar(profile,'dating-detail-avatar')}<div>${profile.demo?`<span class="dating-demo-inline">${t('Демонстрационная анкета · вымышленный персонаж')}</span>`:''}<h2>${escape(profile.name)}, ${escape(profile.age)}</h2><p class="dating-detail-city">${escape(profile.city)}</p><p class="dating-detail-bio">${escape(profile.bio)}</p><ul class="dating-interests">${(profile.interests||[]).map(interest=>`<li>${escape(interest)}</li>`).join('')}</ul><div class="dating-card-actions">${profileActions(profile)}</div>${profile.demo?`<p class="dating-help">${t('Можно попробовать поставить симпатию. Это вымышленная анкета: встречи и переписка доступны только с реальными зарегистрированными пользователями после взаимной симпатии.')}</p>`:''}${state.notice?`<p class="dating-status" role="status">${escape(state.notice)}</p>`:''}</div></div>`,{type:'profile',id});
 }
 async function likeProfile(id){
  const profile=profileById(id);if(!profile||state.pendingLikes.has(id))return;
  if(!state.user){state.pendingLike=id;openAuth();return;}
  state.pendingLikes.add(id);paint();
  try{
   const data=await api(`/likes/${encodeURIComponent(id)}`,{method:profile.liked?'DELETE':'POST',body:{}});
   for(const entry of [...state.profiles,...state.matches])if(entry.id===id)Object.assign(entry,data.profile||{liked:data.liked,matched:data.matched});
   state.notice=!data.liked?t('Симпатия убрана.'):data.demo?t('Тестовая симпатия сохранена. Демонстрационные анкеты не создают пары и не отвечают на сообщения.'):data.matched?t('У вас взаимная симпатия! Теперь можно написать друг другу.'):t('Симпатия отправлена. Переписка появится после взаимной симпатии.');
   await refreshMatches(true);
  }catch(error){if(error.status===401){signedOut(t('Войдите, чтобы отмечать симпатии и общаться.'));openAuth();}else state.notice=error.message;}
  finally{state.pendingLikes.delete(id);paint();if(state.panel?.type==='profile'&&state.panel.id===id&&modalRoot()?.querySelector('.dating-panel'))openProfile(id);}
 }
 async function refreshMatches(quiet=false){
  if(!state.user){state.matches=[];return [];}
  const memberId=state.user.id;
  try{const data=await api('/matches');if(state.user?.id!==memberId)return [];state.matches=data.matches||[];for(const profile of state.profiles)profile.matched=!profile.demo&&state.matches.some(match=>match.id===profile.id);if(quiet&&options?.container&&!options.container.hidden)paint();return state.matches;}
  catch(error){if(error.status===401&&state.user?.id===memberId)signedOut(t('Войдите, чтобы отмечать симпатии и общаться.'));if(!quiet)throw error;return state.matches;}
 }
 async function openMatches(){
  if(!state.user){state.pendingLike=null;openAuth();return;}
  showPanel(`<h2>${t('Взаимные симпатии')}</h2><p role="status">${t('Загружаем…')}</p>`,{type:'matches'});
  try{const matches=await refreshMatches();if(state.panel?.type!=='matches')return;showPanel(`<span class="dating-eyebrow">${t('МОЖНО НАЧАТЬ РАЗГОВОР')}</span><h2>${t('Взаимные симпатии')}</h2>${matches.length?`<div class="dating-match-list">${matches.map(profile=>`<button type="button" class="dating-match" data-dating-action="chat" data-profile-id="${escape(profile.id)}">${avatar(profile)}<span><strong>${escape(profile.name)}, ${escape(profile.age)}</strong><span>${escape(profile.city)}</span>${profile.lastMessage?`<small>${escape(profile.lastMessage.text)}</small>`:`<small>${t('Начните знакомство с сообщения')}</small>`}</span><span aria-hidden="true">→</span></button>`).join('')}</div>`:`<p class="dating-empty">${t('Пока нет взаимных симпатий. Поставьте симпатию реальной анкете; когда она станет взаимной, здесь появится возможность написать друг другу.')}</p>`}<button type="button" class="dating-text-button" data-dating-action="account">${t('Моя анкета')}</button>`,{type:'matches'});}
  catch(error){if(state.panel?.type==='matches')showPanel(`<h2>${t('Взаимные симпатии')}</h2><p class="dating-form-error" role="alert">${escape(error.message)}</p><button type="button" class="dating-button" data-dating-action="matches">${t('Повторить')}</button>`,{type:'matches'});}
 }
 function stopChat(){if(state.chatTimer){clearInterval(state.chatTimer);state.chatTimer=null;}}
 function messageList(messages){return messages.map(message=>`<div class="dating-message ${message.from===state.user?.id?'is-mine':''}"><p>${escape(message.text)}</p><time datetime="${escape(message.createdAt)}">${escape(new Date(message.createdAt).toLocaleString(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}</time></div>`).join('');}
 async function refreshChat(id){
  if(state.panel?.type!=='chat'||state.panel.id!==id){stopChat();return;}
  try{const data=await api(`/messages/${encodeURIComponent(id)}`);if(state.panel?.type!=='chat'||state.panel.id!==id)return;const box=modalRoot()?.querySelector('.dating-messages');if(!box){stopChat();return;}const nearEnd=box.scrollHeight-box.scrollTop-box.clientHeight<100;box.innerHTML=data.messages.length?messageList(data.messages):`<p class="dating-chat-empty">${t('Поздоровайтесь и спросите об одном из общих интересов.')}</p>`;if(nearEnd)box.scrollTop=box.scrollHeight;}
  catch(error){if(error.status===401){signedOut(t('Войдите, чтобы снова открыть переписку.'));return;}const errorBox=modalRoot()?.querySelector('[data-dating-form-error]');if(errorBox&&state.panel?.id===id){errorBox.hidden=false;errorBox.textContent=error.message;}if([403,404].includes(error.status))stopChat();}
 }
 async function openChat(id){
  if(!state.user){state.pendingLike=null;openAuth();return;}
  const known=profileById(id);if(known?.demo){state.notice=t('Демонстрационные анкеты не отвечают на сообщения.');paint();return;}
  showPanel(`<h2>${t('Переписка')}</h2><p role="status">${t('Загружаем разговор…')}</p>`,{type:'chat',id});
  try{const data=await api(`/messages/${encodeURIComponent(id)}`);if(state.panel?.type!=='chat'||state.panel.id!==id)return;showPanel(`<div class="dating-chat-heading">${avatar(data.profile)}<div><span class="dating-eyebrow">${t('ВЗАИМНАЯ СИМПАТИЯ')}</span><h2>${escape(data.profile.name)}</h2><p>${escape(data.profile.city)}</p></div></div><div class="dating-messages" aria-label="${t('Сообщения')}" aria-live="polite" aria-relevant="additions">${data.messages.length?messageList(data.messages):`<p class="dating-chat-empty">${t('Поздоровайтесь и спросите об одном из общих интересов.')}</p>`}</div><form class="dating-form dating-message-form" data-dating-form="message" data-profile-id="${escape(id)}"><label class="dating-field"><span>${t('Ваше сообщение')}</span><textarea name="text" rows="3" maxlength="2000" required placeholder="${t('Напишите сообщение…')}"></textarea></label>${errorMarkup()}<button type="submit" class="dating-button">${t('Отправить')}</button></form>`,{type:'chat',id});const box=modalRoot().querySelector('.dating-messages');box.scrollTop=box.scrollHeight;state.chatTimer=setInterval(()=>{if(!document.hidden)refreshChat(id);},5000);}
  catch(error){if(state.panel?.type==='chat'&&state.panel.id===id)showPanel(`<h2>${t('Переписка')}</h2><p class="dating-form-error" role="alert">${escape(error.message)}</p><button type="button" class="dating-button" data-dating-action="matches">${t('К взаимным симпатиям')}</button>`,{type:'matches'});}
 }
 async function onAction(event){
  const button=event.target.closest('[data-dating-action]');if(!button||button.disabled)return;
  const action=button.dataset.datingAction,id=button.dataset.profileId;
  if(action==='account')openAccount();
  else if(action==='auth-login')openAuth();
  else if(action==='auth-register')openAuth('register');
  else if(action==='retry')loadProfiles();
  else if(action==='more')loadProfiles(true);
  else if(action==='profile')openProfile(id);
  else if(action==='like')await likeProfile(id);
  else if(action==='matches')await openMatches();
  else if(action==='chat')await openChat(id);
  else if(action==='photo-remove'){
   const section=button.closest('.dating-photo-editor'),form=section.querySelector('form'),errorBox=section.querySelector('[data-dating-form-error]'),memberId=state.user?.id;busy(form,true);errorBox.hidden=true;
   try{const result=await api('/photo',{method:'DELETE',body:{}});if(state.user?.id!==memberId)return;state.user=result.user;publishUser();state.notice=t('Фото удалено.');if(section.isConnected)section.outerHTML=photoEditor(state.user,state.notice);paint();}
   catch(error){if(error.status===401)signedOut(t('Войдите, чтобы отмечать симпатии и общаться.'));if(section.isConnected){errorBox.hidden=false;errorBox.textContent=error.message;busy(form,false);}}
  }
  else if(action==='logout'){
   button.disabled=true;try{await api('/logout',{method:'POST',body:{}});signedOut(t('Вы вышли из аккаунта.'));options.closeModal();}catch(error){state.notice=error.message;button.disabled=false;paint();}
  }
 }
 function busy(form,value){form.querySelectorAll('input,textarea,button').forEach(element=>element.disabled=value);}
 async function onSubmit(event){
  const form=event.target.closest('[data-dating-form]');if(!form)return;event.preventDefault();if(form.dataset.busy==='true')return;
  const action=form.dataset.datingForm,data=new FormData(form),value=name=>String(data.get(name)||'').trim();
  const fields={name:value('name'),age:Number(value('age')),city:value('city'),bio:value('bio'),interests:interests(value('interests'))};
  const errorBox=form.querySelector('[data-dating-form-error]');errorBox.hidden=true;form.dataset.busy='true';busy(form,true);
  try{
   if(action==='login'||action==='register'){
    const payload={email:value('email'),password:String(data.get('password')||'')};if(action==='register')Object.assign(payload,fields,{adultConfirmed:data.has('adultConfirmed'),publicConsent:data.has('publicConsent'),visible:true});
    const result=await api(`/${action}`,{method:'POST',body:payload});state.authRevision++;state.user=result.user;publishUser();state.notice=action==='register'?t('Анкета создана. Теперь можно знакомиться.'):t('Вы вошли в аккаунт.');const pending=state.pendingLike;state.pendingLike=null;await refreshMatches(true);await loadProfiles();if(form.isConnected)options.closeModal();if(pending)await likeProfile(pending);
   }else if(action==='profile'){
    const result=await api('/profile',{method:'PUT',body:{...fields,visible:data.has('visible')}});state.user=result.user;publishUser();state.notice=t('Анкета сохранена.');await loadProfiles();if(form.isConnected)openAccount();
   }else if(action==='photo'){
    const memberId=state.user?.id,dataUrl=await readPhoto(data.get('photo')),result=await api('/photo',{method:'POST',body:{dataUrl}});if(state.user?.id!==memberId)return;state.user=result.user;publishUser();state.notice=t('Фото сохранено. В анкете показывается одно изображение.');if(form.isConnected)form.closest('.dating-photo-editor').outerHTML=photoEditor(state.user,state.notice);paint();
   }else if(action==='message'){
    await api(`/messages/${encodeURIComponent(form.dataset.profileId)}`,{method:'POST',body:{text:value('text')}});if(form.isConnected){form.querySelector('[name="text"]').value='';await refreshChat(form.dataset.profileId);}
   }else if(action==='delete'){
    if(!root.confirm(t('Удалить аккаунт и связанные с ним данные?')))return;
    await api('/account',{method:'DELETE',body:{password:String(data.get('password')||'')}});signedOut(t('Аккаунт удалён.'));options.closeModal();
   }
  }catch(error){if(form.isConnected){errorBox.hidden=false;errorBox.textContent=error.message;}if(error.status===401&&['profile','message','photo'].includes(action))signedOut(t('Войдите, чтобы отмечать симпатии и общаться.'));}
  finally{if(form.isConnected){form.dataset.busy='false';busy(form,false);}}
 }
 function render(){paint();if(state.user&&!state.loaded&&!state.loading)loadProfiles();}
 function init(settings){
  if(options)return;options=settings;
  if(!options.container)throw new Error('Dating container is required');
  options.container.addEventListener('click',onAction);
  options.container.addEventListener('error',event=>{if(event.target.tagName==='IMG')event.target.hidden=true;},{capture:true});
  document.querySelector('#modal')?.addEventListener('close',()=>{state.panel=null;stopChat();});
  state.pollTimer=setInterval(()=>{if(state.user&&!document.hidden&&!options.container.hidden)refreshMatches(true);},10000);
  refreshSession().then(()=>{if(!options.container.hidden)render();});
 }
 const publicApi={init,render,openAccount,refreshSession};
 if(typeof module==='object'&&module.exports)module.exports={escape,initials,interests,profileCard,messageList,guestView,photoEditor,validatePhotoFile};else root.Dating=publicApi;
})(typeof window==='object'?window:globalThis);
