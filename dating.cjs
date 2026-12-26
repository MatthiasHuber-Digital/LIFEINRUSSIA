'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const scrypt=promisify(crypto.scrypt);
const SESSION_SECONDS=7*24*60*60;
const SESSION_COOKIE='lar_member_session';
const PHOTO_BYTES=3*1024*1024;
const PHOTO_TYPES={png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
function fail(message,status=400){const error=new Error(message);error.status=status;throw error;}
function photoData(value){
 if(typeof value!=='string')fail('Выберите одну фотографию JPEG, PNG или WebP.');
 if(value.length>Math.ceil(PHOTO_BYTES/3)*4+40)fail('Размер фотографии не должен превышать 3 МБ.',413);
 const match=value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);if(!match||match[2].length%4!==0)fail('Выберите одну фотографию JPEG, PNG или WebP.');
 const buffer=Buffer.from(match[2],'base64');if(buffer.length>PHOTO_BYTES)fail('Размер фотографии не должен превышать 3 МБ.',413);
 let extension,width=0,height=0;
 if(buffer.length>=45&&buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))){
  extension='png';let offset=8,header=false,image=false,end=false;
  while(offset+12<=buffer.length){const length=buffer.readUInt32BE(offset),kind=buffer.toString('ascii',offset+4,offset+8);if(offset+12+length>buffer.length)break;
   if(!header){if(kind!=='IHDR'||length!==13)break;width=buffer.readUInt32BE(offset+8);height=buffer.readUInt32BE(offset+12);header=true;}
   if(kind==='acTL')fail('Выберите статичную фотографию.');if(kind==='IDAT'&&length>0)image=true;
   offset+=12+length;if(kind==='IEND'){end=length===0&&offset===buffer.length;break;}
  }
  if(!header||!image||!end)fail('Не удалось прочитать PNG. Выберите другую фотографию.');
 }else if(buffer.length>=12&&buffer[0]===0xff&&buffer[1]===0xd8&&buffer.readUInt16BE(buffer.length-2)===0xffd9){
  extension='jpg';let offset=2;
  while(offset+4<=buffer.length){if(buffer[offset++]!==0xff)break;while(buffer[offset]===0xff)offset++;const marker=buffer[offset++];if(marker===0xda||marker===0xd9)break;if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;
   if(offset+2>buffer.length)break;const length=buffer.readUInt16BE(offset);if(length<2||offset+length>buffer.length)break;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8){height=buffer.readUInt16BE(offset+3);width=buffer.readUInt16BE(offset+5);break;}offset+=length;
  }
 }else if(buffer.length>=20&&buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP'&&buffer.readUInt32LE(4)+8===buffer.length){
  extension='webp';let offset=12,frame=false;
  while(offset+8<=buffer.length){const kind=buffer.toString('ascii',offset,offset+4),length=buffer.readUInt32LE(offset+4),start=offset+8;if(start+length>buffer.length)break;
   if(kind==='ANIM'||kind==='ANMF')fail('Выберите статичную фотографию.');
   if(kind==='VP8 '&&length>=10&&buffer.subarray(start+3,start+6).equals(Buffer.from('9d012a','hex'))){width=buffer.readUInt16LE(start+6)&0x3fff;height=buffer.readUInt16LE(start+8)&0x3fff;frame=true;}
   if(kind==='VP8L'&&length>=5&&buffer[start]===0x2f){const dimensions=buffer.readUInt32LE(start+1);width=(dimensions&0x3fff)+1;height=((dimensions>>>14)&0x3fff)+1;frame=true;}
   offset=start+length+(length%2);
  }
  if(!frame||offset!==buffer.length)fail('Не удалось прочитать WebP. Выберите другую фотографию.');
 }
 if(!extension||PHOTO_TYPES[extension]!==match[1]||!width||!height)fail('Не удалось прочитать фотографию. Выберите JPEG, PNG или WebP.');
 if(width>8000||height>8000||width*height>40000000)fail('Выберите фотографию до 8000 пикселей по каждой стороне и до 40 мегапикселей.');
 return {buffer,extension};
}
function text(value,max,label,min=0){if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))fail(`${label}: проверьте введённое значение.`);const result=value.trim();if(result.length<min)fail(`${label}: заполните поле.`);return result;}
function email(value){const normalized=text(value,254,'Электронная почта',3).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))fail('Введите корректную электронную почту.');return normalized;}
function password(value){if(typeof value!=='string'||value.length<10||value.length>256)fail('Пароль должен содержать от 10 до 256 символов.');return value;}
function profileFields(body,previous={}){
 const name=text(body.name??body.displayName??previous.name??'',60,'Имя',2);
 const age=body.age??previous.age;if(!Number.isInteger(age)||age<18||age>100)fail('Знакомства доступны только взрослым: укажите возраст от 18 до 100 лет.');
 const city=text(body.city??previous.city??'',100,'Город',2),bio=text(body.bio??previous.bio??'',800,'О себе');
 const interests=body.interests??previous.interests??[];if(!Array.isArray(interests)||interests.length>6)fail('Добавьте не больше шести интересов.');
 const normalized=[...new Set(interests.map(item=>text(item,32,'Интерес',1)))];
 const visible=body.visible??previous.visible??true;if(typeof visible!=='boolean')fail('Проверьте видимость анкеты.');
 return {name,age,city,bio,interests:normalized,visible};
}
function createDating({dataDirectory,rootDirectory=__dirname,now=()=>new Date(),json,readJSON,cookies,cookie,persistence,clientAddress=req=>req.socket.remoteAddress||'local'}={}){
 const file=path.join(dataDirectory,'dating.json');
 const mediaDirectory=path.join(dataDirectory,'dating-media');
 const demos=JSON.parse(fs.readFileSync(path.join(rootDirectory,'assets/dating-profiles.json'),'utf8')).map(profile=>({...profile,demo:true}));
 const stored=persistence?persistence.initial:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
 let data=stored||{version:1,members:[],likes:[],messages:[]};
 if(data.version!==1||!Array.isArray(data.members)||!Array.isArray(data.likes)||!Array.isArray(data.messages))throw new Error('Invalid dating data');
 const sessions=new Map(),rates=new Map();
 let pending=Promise.resolve();
 function change(apply){
  const result=pending.then(async()=>{
   const next=structuredClone(data);
   const value=apply(next);
   if(persistence)await persistence.write(next);
   else{
    fs.mkdirSync(dataDirectory,{recursive:true,mode:0o700});
    const temp=path.join(dataDirectory,`.dating-${crypto.randomUUID()}.tmp`);
    fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600});fs.renameSync(temp,file);
   }
   data=next;
   return value;
  });
  pending=result.catch(()=>{});
  return result;
 }
 function findMember(state,id){const member=state.members.find(item=>item.id===id);if(!member)fail('Войдите в аккаунт, чтобы продолжить.',401);return member;}
 function mediaName(photo){return typeof photo==='string'&&/^\/api\/dating\/photo\/[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(photo)?photo.split('/').at(-1):null;}
 function removePhoto(photo){const name=mediaName(photo);if(name)fs.rmSync(path.join(mediaDirectory,name),{force:true});}
 const instant=()=>now().getTime();
 function rate(req,action,limit,period){const timestamp=instant();for(const [key,value]of rates)if(value.until<=timestamp)rates.delete(key);const key=`${action}:${clientAddress(req)}`;let entry=rates.get(key);if(!entry){entry={count:0,until:timestamp+period};rates.set(key,entry);}if(++entry.count>limit)fail('Слишком много попыток. Попробуйте немного позже.',429);}
 const digest=token=>crypto.createHash('sha256').update(token).digest('hex');
 function memberFor(req){const token=cookies(req)[SESSION_COOKIE];if(!token||!/^[a-f0-9]{64}$/.test(token))return null;const key=digest(token),session=sessions.get(key);if(!session)return null;if(session.expires<=instant()){sessions.delete(key);return null;}return data.members.find(member=>member.id===session.memberId)||null;}
 function requireMember(req){const member=memberFor(req);if(!member)fail('Войдите в аккаунт, чтобы продолжить.',401);return member;}
 function sessionCookie(req,member){const timestamp=instant();for(const [key,value]of sessions)if(value.expires<=timestamp)sessions.delete(key);const prior=cookies(req)[SESSION_COOKIE];if(prior)sessions.delete(digest(prior));const token=crypto.randomBytes(32).toString('hex');sessions.set(digest(token),{memberId:member.id,expires:timestamp+SESSION_SECONDS*1000});return cookie(req,SESSION_COOKIE,token,SESSION_SECONDS);}
 const hasLike=(from,to,state=data)=>state.likes.some(like=>like.from===from&&like.to===to);
 const mutual=(from,to,state=data)=>Boolean(state.members.some(member=>member.id===to)&&hasLike(from,to,state)&&hasLike(to,from,state));
 function publicProfile(member,viewer){return {id:member.id,name:member.name,age:member.age,city:member.city,bio:member.bio,interests:[...member.interests],photo:member.photo||null,demo:member.demo===true,liked:Boolean(viewer&&hasLike(viewer.id,member.id)),matched:Boolean(viewer&&member.demo!==true&&mutual(viewer.id,member.id))};}
 function self(member){return {...publicProfile(member,member),email:member.email,visible:member.visible,createdAt:member.createdAt};}
 async function correctPassword(member,value){const submitted=typeof value==='string'&&value.length<=256?value:'';const hash=await scrypt(submitted,member?.passwordSalt||'00000000000000000000000000000000',64);return Boolean(member&&crypto.timingSafeEqual(hash,Buffer.from(member.passwordHash,'hex')));}
 function chatPartner(member,id,state=data){if(demos.some(profile=>profile.id===id))fail('Это демонстрационная анкета. Переписка доступна только между реальными участниками.',400);const other=state.members.find(profile=>profile.id===id);if(!other)fail('Анкета не найдена.',404);if(!mutual(member.id,id,state))fail('Переписка доступна после взаимной симпатии.',403);return other;}
 function conversation(from,to){return data.messages.filter(message=>(message.from===from&&message.to===to)||(message.from===to&&message.to===from));}
 async function handle(req,res,url){
  const pathname=url.pathname,method=req.method;
  if(pathname==='/api/dating/session'&&method==='GET'){const member=memberFor(req);return json(res,200,{authenticated:Boolean(member),user:member?self(member):null});}
  if(pathname==='/api/dating/register'&&method==='POST'){
   rate(req,'register',10,15*60*1000);const body=await readJSON(req,12000);const address=email(body.email),secret=password(body.password),fields=profileFields(body);
   if(body.adultConfirmed!==true)fail('Подтвердите, что вам исполнилось 18 лет.');
   if(body.publicConsent!==true)fail('Подтвердите согласие на публикацию данных анкеты.');
   if(data.members.some(member=>member.email===address))fail('Аккаунт с этой почтой уже существует. Попробуйте войти.',409);
   const salt=crypto.randomBytes(16).toString('hex'),hash=await scrypt(secret,salt,64);
   const member={id:`member-${crypto.randomUUID()}`,email:address,passwordSalt:salt,passwordHash:hash.toString('hex'),...fields,photo:null,demo:false,adultConfirmedAt:now().toISOString(),publicConsentAt:now().toISOString(),createdAt:now().toISOString(),updatedAt:now().toISOString()};
   await change(next=>{
    if(next.members.some(item=>item.email===address))fail('Аккаунт с этой почтой уже существует. Попробуйте войти.',409);
    next.members.push(member);
   });return json(res,201,{authenticated:true,user:self(member)},{'Set-Cookie':sessionCookie(req,member)});
  }
  if(pathname==='/api/dating/login'&&method==='POST'){
   rate(req,'login',12,15*60*1000);const body=await readJSON(req);const address=email(body.email);if(typeof body.password!=='string'||body.password.length>256)fail('Проверьте почту и пароль.');const member=data.members.find(item=>item.email===address);
   if(!await correctPassword(member,body.password))fail('Неверная почта или пароль.',401);
   const current=findMember(data,member.id);
   return json(res,200,{authenticated:true,user:self(current)},{'Set-Cookie':sessionCookie(req,current)});
  }
  if(pathname==='/api/dating/logout'&&method==='POST'){const token=cookies(req)[SESSION_COOKIE];if(token)sessions.delete(digest(token));return json(res,200,{authenticated:false,user:null},{'Set-Cookie':cookie(req,SESSION_COOKIE,'',0)});}
  if(pathname==='/api/dating/profiles'&&method==='GET'){
   const member=requireMember(req),raw=url.searchParams.get('page')??'0';if(!/^\d{1,6}$/.test(raw))fail('Некорректная страница анкет.');const page=Number(raw),pageSize=6;
   const profiles=[...data.members.filter(profile=>profile.visible&&profile.id!==member?.id).slice().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),...demos];
   return json(res,200,{profiles:profiles.slice(page*pageSize,(page+1)*pageSize).map(profile=>publicProfile(profile,member)),total:profiles.length,page,pageSize,hasMore:(page+1)*pageSize<profiles.length});
  }
  if(pathname==='/api/dating/profile'&&method==='PUT'){
   const {id}=requireMember(req),body=await readJSON(req,12000);
   const member=await change(next=>{
    const current=findMember(next,id);
    return Object.assign(current,profileFields(body,current),{updatedAt:now().toISOString()});
   });
   return json(res,200,{user:self(member)});
  }
  if(pathname==='/api/dating/photo'&&['POST','DELETE'].includes(method)){
   const {id}=requireMember(req);let uploaded;
   if(method==='POST'){rate(req,`photo:${id}`,20,60*1000);const body=await readJSON(req,Math.ceil(PHOTO_BYTES/3)*4+256),image=photoData(body.dataUrl);fs.mkdirSync(mediaDirectory,{recursive:true,mode:0o700});uploaded=`${crypto.randomUUID()}.${image.extension}`;fs.writeFileSync(path.join(mediaDirectory,uploaded),image.buffer,{mode:0o600,flag:'wx'});}
   let saved;
   try{
    saved=await change(next=>{
     const member=findMember(next,id),previous=member.photo;
     member.photo=uploaded?`/api/dating/photo/${uploaded}`:null;
     member.updatedAt=now().toISOString();
     return {member,previous};
    });
   }catch(error){
    if(uploaded)fs.rmSync(path.join(mediaDirectory,uploaded),{force:true});
    throw error;
   }
   removePhoto(saved.previous);
   return json(res,200,{user:self(saved.member)});
  }
  const photoRoute=pathname.match(/^\/api\/dating\/photo\/([a-f0-9-]{36}\.(?:png|jpg|webp))$/);
  if(photoRoute&&['GET','HEAD'].includes(method)){
   const member=memberFor(req),owner=data.members.find(profile=>profile.photo===pathname);if(!member||!owner||(!owner.visible&&owner.id!==member.id&&!mutual(member.id,owner.id)))fail('Фотография не найдена.',404);
   const image=path.join(mediaDirectory,photoRoute[1]);let bytes;
   try{
    if(method==='HEAD')await fs.promises.access(image);
    else bytes=await fs.promises.readFile(image);
   }catch(error){if(error.code==='ENOENT')fail('Фотография не найдена.',404);throw error;}
   res.writeHead(200,{'Content-Type':PHOTO_TYPES[photoRoute[1].split('.').at(-1)],'Cache-Control':'private, no-store','Content-Disposition':'inline'});return res.end(bytes);
  }
  const likeRoute=pathname.match(/^\/api\/dating\/likes\/([a-z0-9-]+)$/);
  if(likeRoute&&['POST','DELETE'].includes(method)){
   const {id:memberId}=requireMember(req),id=likeRoute[1];if(memberId===id)fail('Нельзя отправить симпатию своей анкете.');
   const {member,profile}=await change(next=>{
    const member=findMember(next,memberId);
    const profile=demos.find(item=>item.id===id)||next.members.find(item=>item.id===id&&(item.visible||method==='DELETE'&&hasLike(memberId,id,next)));
    if(!profile)fail('Анкета не найдена.',404);
    if(method==='POST'){
     if(!member.visible)fail('Сначала включите видимость своей анкеты в настройках профиля.',403);
     if(!hasLike(memberId,id,next))next.likes.push({from:memberId,to:id,createdAt:now().toISOString()});
    }else next.likes=next.likes.filter(like=>like.from!==memberId||like.to!==id);
    return {member,profile};
   });
   return json(res,200,{liked:hasLike(memberId,id),matched:mutual(memberId,id),demo:profile.demo===true,profile:publicProfile(profile,member)});
  }
  if(pathname==='/api/dating/matches'&&method==='GET'){
   const member=requireMember(req);const matches=data.members.filter(other=>other.id!==member.id&&mutual(member.id,other.id)).map(other=>({...publicProfile(other,member),lastMessage:conversation(member.id,other.id).at(-1)||null}));return json(res,200,{matches});
  }
  const messageRoute=pathname.match(/^\/api\/dating\/messages\/([a-z0-9-]+)$/);
  if(messageRoute&&['GET','POST'].includes(method)){
   const member=requireMember(req),partner=chatPartner(member,messageRoute[1]);
   if(method==='GET')return json(res,200,{profile:publicProfile(partner,member),messages:conversation(member.id,partner.id).slice(-200)});
   rate(req,`message:${member.id}`,30,60*1000);const body=await readJSON(req,12000),content=text(body.text,2000,'Сообщение',1);const message={id:crypto.randomUUID(),from:member.id,to:partner.id,text:content,createdAt:now().toISOString()};
   await change(next=>{
    chatPartner(findMember(next,member.id),partner.id,next);
    next.messages.push(message);
   });
   return json(res,201,{message});
  }
  if(pathname==='/api/dating/account'&&method==='DELETE'){
   const member=requireMember(req),body=await readJSON(req);if(!await correctPassword(member,body.password))fail('Для удаления аккаунта подтвердите пароль.',401);
   const photo=await change(next=>{
    const current=findMember(next,member.id);
    next.members=next.members.filter(item=>item.id!==member.id);
    next.likes=next.likes.filter(like=>like.from!==member.id&&like.to!==member.id);
    next.messages=next.messages.filter(message=>message.from!==member.id&&message.to!==member.id);
    return current.photo;
   });
   for(const [key,session]of sessions)if(session.memberId===member.id)sessions.delete(key);
   removePhoto(photo);return json(res,200,{authenticated:false,user:null},{'Set-Cookie':cookie(req,SESSION_COOKIE,'',0)});
  }
  return json(res,404,{error:'Раздел знакомств не найден.'});
 }
 return {handle,isMember:req=>Boolean(memberFor(req))};
}
module.exports={createDating};
