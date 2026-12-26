'use strict';

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');

function channelUsername(value=''){
  const name=value.trim().replace(/^https:\/\/t\.me\//i,'').replace(/^@/,'').replace(/\/$/,'');
  return /^[a-z][a-z0-9_]{4,31}$/i.test(name)?name.toLowerCase():null;
}
function postPreview(message,chatId){
  if(!message||message.chat?.type!=='channel'||String(message.chat.id)!==String(chatId))return null;
  if(!Number.isSafeInteger(message.message_id)||message.message_id<1||!Number.isSafeInteger(message.date)||message.date<1)return null;
  const text=(message.text||message.caption||'').trim();
  if(!text)return null;
  const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const title=Array.from(lines[0]).slice(0,140).join('');
  const remainder=lines.slice(1).join(' ');
  const description=Array.from(remainder).slice(0,320).join('');
  const publishedAt=new Date(message.date*1000);
  if(Number.isNaN(publishedAt.getTime()))return null;
  return {id:`${message.chat.id}:${message.message_id}`,postId:message.message_id,title,description,publishedAt:publishedAt.toISOString(),editedAt:message.edit_date?new Date(message.edit_date*1000).toISOString():null};
}
function createTelegramFeed(options={}){
  const token=options.token??process.env.TELEGRAM_BOT_TOKEN??'';
  const source=channelUsername(options.channel??process.env.TELEGRAM_CHANNEL??'');
  const fetchAPI=options.fetch??fetch;
  const file=path.join(options.dataDirectory||path.join(__dirname,'.data'),'telegram-feed.json');
  const configured=Boolean(token&&source);
  let state={version:1,source,channel:null,offset:0,posts:[],lastSync:null};
  const persistence=options.persistence;
  const saved=persistence?persistence.initial:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
  if(saved){
    if(saved.version===1&&saved.source===source&&Array.isArray(saved.posts))state=saved;
  }
  let lastError=null;
  let connected=false;
  let running=false;
  let controller;
  async function save(next){
    if(persistence){await persistence.write(next);state=next;return;}
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    const temp=`${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600});fs.renameSync(temp,file);state=next;
  }
  async function api(method,body,signal){
    const requestController=new AbortController();
    const abort=()=>requestController.abort();
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,45000);timer.unref?.();
    try{
      const response=await fetchAPI(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:requestController.signal});
      const data=await response.json();
      // Never propagate an upstream URL or error message containing the bot token.
      if(!response.ok||!data.ok)throw new Error(`Telegram ${method} failed (${response.status}).`);
      return data.result;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }

  async function connect(signal){
    const webhook=await api('getWebhookInfo',{},signal);
    if(webhook.url)throw new Error('This bot already uses a webhook. Configure a dedicated bot for this feed.');
    const channel=await api('getChat',{chat_id:`@${source}`},signal);
    if(channel.type!=='channel'||!channelUsername(channel.username))throw new Error('A public Telegram channel is required.');
    const sameChannel=String(state.channel?.id)===String(channel.id);
    await save({...state,channel:{id:String(channel.id),username:channel.username,title:channel.title||channel.username},posts:sameChannel?state.posts:[],offset:sameChannel?state.offset:0});
  }
  async function ingest(updates){
    if(!state.channel||!Array.isArray(updates))return;
    const posts=new Map(state.posts.map(post=>[post.id,post]));
    let offset=state.offset;
    for(const update of updates){
      if(!Number.isSafeInteger(update.update_id)||update.update_id<offset)continue;
      const post=postPreview(update.edited_channel_post||update.channel_post,state.channel.id);
      if(post)posts.set(post.id,post);
      offset=Math.max(offset,update.update_id+1);
    }
    await save({...state,offset,posts:[...posts.values()].sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)||b.postId-a.postId).slice(0,500),lastSync:new Date().toISOString()});
    lastError=null;
  }
  async function syncOnce(timeout=0,signal){
    if(!configured)return;
    if(!connected){await connect(signal);connected=true;}
    const updates=await api('getUpdates',{offset:state.offset,timeout,limit:100,allowed_updates:['channel_post','edited_channel_post']},signal);
    await ingest(updates);
  }
  function publicFeed(){
    const channel=configured?state.channel:null;
    return {configured,channel:channel?{title:channel.title,url:`https://t.me/${channel.username}`}:null,lastSync:configured?state.lastSync:null,posts:channel?state.posts.slice(0,100).map(post=>({...post,url:`https://t.me/${channel.username}/${post.postId}`})):[]};
  }
  function status(){return {...publicFeed(),error:lastError};}
  function start(){
    if(!configured||running)return;
    running=true;controller=new AbortController();
    (async()=>{
      while(running){
        try{await syncOnce(30,controller.signal);}
        catch(error){
          if(!running)break;
          lastError=error.message.startsWith('Telegram ')||error.message.startsWith('This bot ')||error.message.startsWith('A public ')?error.message:'Telegram connection unavailable. Check the channel, token and network.';
          try{await delay(15000,undefined,{signal:controller.signal});}catch{break;}
        }
      }
    })();
  }
  function stop(){running=false;controller?.abort();}
  return {publicFeed,status,start,stop,syncOnce};
}
module.exports={channelUsername,postPreview,createTelegramFeed};
