'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {pipeline}=require('node:stream/promises');
const {createTelegramFeed}=require('./telegram.cjs');
const {createArticleStore,CATEGORIES,isFriendshipArticle}=require('./articles.cjs');
const {createCarouselConfigStore,getCarouselAvailability}=require('./carousel-config.cjs');
const {createDating}=require('./dating.cjs');
const {createAdminAccounts,validAdminPassword,ADMIN_PASSWORD_RULES}=require('./admin-accounts.cjs');
const {createNewsletter,configuredNewsletter}=require('./newsletter.cjs');
const {createVideoStore,createVideoSettings}=require('./videos.cjs');

const SECTIONS = Object.freeze([
  { id:'home', label:'Главная' },
  { id:'events', label:'Материалы и события' },
  { id:'festivals', label:'Общественные события' },
  { id:'top10', label:'ТОП-10' },
  { id:'guides', label:'Городские подборки' },
  { id:'concerts', label:'Вечеринки' },
  { id:'theatre', label:'Культура' },
  { id:'editors', label:'Выбор редакции' },
  { id:'newsletter', label:'Рассылка' }
]);
const TIMEZONE = 'Europe/Moscow';
const SESSION_AGE = 8 * 60 * 60;
const VISITOR_AGE = 365 * 24 * 60 * 60;
const PASSWORD_SALT = 'c506f3659ad7a4c798c2f0b513bffa57';
const DEFAULT_PASSWORD_HASH = '0df888170766174b626d1be35988d8a51ca53a6c51fa148b4097770fda99090749418e22967128a76a5960dab8db01cd345d1c20e1be8ef902f20dabf7a6393a';
const MIME = { '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf', '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.avif':'image/avif', '.txt':'text/plain; charset=utf-8' };
const PUBLIC_FILES = new Set([
  '/admin.html','/admin.css','/admin.js','/admin-language.js',
  '/assets/article-gallery.css','/assets/article-gallery.js','/assets/site-theme.css',
  '/assets/favicon.svg','/assets/life-in-russia-logo.svg','/assets/russian-flag.svg',
  '/assets/editorial/russia-meme.jpg',
  '/assets/sky-clean-background.png','/assets/sky-clean-background-720.webp','/assets/sky-clean-background-1536.webp',
  '/assets/cathedral-generated-480.webp','/assets/cathedral-generated-960.webp',
  '/assets/fonts/onest-cyrillic.woff2','/assets/fonts/onest-latin.woff2'
]);
const STATIC_FILES = new Set(['/index.html', '/styles.css', '/app.js', '/newsletter.html', ...PUBLIC_FILES]);
const CHECK_CACHE='public, max-age=0, must-revalidate';
const PRIVATE_CACHE='private, no-store';
const PUBLIC_IMAGE_VERSIONS={
  '/assets/sky-clean-background-720.webp':'f85c6dc2c43c',
  '/assets/sky-clean-background-1536.webp':'f5d71a9d4064',
  '/assets/cathedral-generated-480.webp':'b06d9763be18',
  '/assets/cathedral-generated-960.webp':'33891acc85a6'
};
const MEDIA_FILE=/^\/media\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/(320|640|1280)\.webp$/;
const httpsRequest=Symbol('httpsRequest');

function dayKey(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(part => [part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function json(res, status, body, extra = {}) {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', ...extra });
  res.end(JSON.stringify(body));
}

function cookies(req) {
  const result = {};
  for (const item of (req.headers.cookie || '').split(';')) {
    const index = item.indexOf('=');
    if (index > 0) result[item.slice(0,index).trim()] = item.slice(index+1).trim();
  }
  return result;
}

function cookie(req, name, value, seconds, sameSite='Strict') {
  return `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=${sameSite}${req.socket.encrypted||req[httpsRequest] ? '; Secure' : ''}`;
}

async function readJSON(req,limit=8192) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    const error = new Error('Use application/json'); error.status = 415; throw error;
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > limit) { const error = new Error('Request body too large'); error.status = 413; throw error; }
  }
  try {
    const value = JSON.parse(body);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { const error = new Error('Invalid JSON body'); error.status = 400; throw error; }
}

function sameOrigin(req,publicOrigin) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  if (!req.headers.origin) return true;
  const protocol = req.socket.encrypted ? 'https:' : 'http:';
  return req.headers.origin === (publicOrigin||`${protocol}//${req.headers.host}`);
}

function matchesETag(req,etag){
  const tag=etag.replace(/^W\//,'');
  return (req.headers['if-none-match']||'').split(',').some(value=>value.trim()==='*'||value.trim().replace(/^W\//,'')===tag);
}
function encodedJSON(value){
  const body=JSON.stringify(value);
  return {body,etag:`"${crypto.createHash('sha256').update(body).digest('hex')}"`};
}
function sendCatalog(req,res,{body,etag}){
  const headers={'Cache-Control':PRIVATE_CACHE,ETag:etag};
  if(matchesETag(req,etag)){res.writeHead(304,headers);return res.end();}
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8',...headers});
  res.end(req.method==='HEAD'?undefined:body);
}
async function sendFile(req,res,file,headers,range){
  res.writeHead(range?206:200,headers);
  if(req.method==='HEAD')return res.end();
  if(typeof res.write!=='function'){
    const contents=await fs.promises.readFile(file);
    return res.end(range?contents.subarray(range.start,range.end+1):contents);
  }
  await pipeline(fs.createReadStream(file,range),res);
}

function videoRange(value,size){
  const match=value?.match(/^bytes=(\d*)-(\d*)$/i);
  if(!match||(!match[1]&&!match[2]))return null;
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  return start<=end?{start,end}:false;
}
function createApp(options = {}) {
  const root = options.rootDirectory || __dirname;
  const dataDirectory = options.dataDirectory || path.join(__dirname,'.data');
  const {persistence,mediaStore,analyticsStore}=options;
  const videoDirectory=path.resolve(options.videoDirectory||path.join(options.mediaDirectory||dataDirectory,'videos'));
  const videoStore=createVideoStore({directory:videoDirectory});
  const videoSettings=createVideoSettings({dataDirectory,persistence:persistence?.videoSettings});
  const publicSite=options.publicOrigin?new URL(options.publicOrigin):null;
  if(publicSite&&(publicSite.protocol!=='https:'||options.publicOrigin!==publicSite.origin))throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash.');
  const publicOrigin=publicSite?.origin;
  const publicHost=publicSite?.host;
  const dataFile = path.join(dataDirectory,'analytics.json');
  const telegram=options.telegramFeed||createTelegramFeed({dataDirectory,persistence:persistence?.telegram});
  const articleSubscribers=new Map();
  const publicArticleIndexes=new Map();
  function notifyArticleSubscribers(event='articles-changed'){
    if(event==='articles-changed')publicArticleIndexes.clear();
    for(const [res,{cleanup}] of articleSubscribers){
      if(res.destroyed||res.writableEnded){cleanup();continue;}
      try{if(!res.write(`event: ${event}\ndata: {}\n\n`)){cleanup();res.destroy();}}
      catch{cleanup();res.destroy();}
    }
  }
  function subscribeToArticles(req,res){
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-store, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
    res.flushHeaders?.();
    res.write('retry: 3000\n: connected\n\n');
    const cleanup=()=>{clearInterval(heartbeat);articleSubscribers.delete(res);};
    const heartbeat=setInterval(()=>{
      try{if(res.destroyed||res.writableEnded||!res.write(': heartbeat\n\n')){cleanup();res.destroy();}}catch{cleanup();res.destroy();}
    },25000);
    heartbeat.unref?.();
    articleSubscribers.set(res,{cleanup});
    res.once('close',cleanup);res.once('error',cleanup);
    req.once('aborted',cleanup);
  }
  const carouselConfig=createCarouselConfigStore({dataDirectory,persistence:persistence?.carousel,onChange:()=>notifyArticleSubscribers('carousel-config-changed')});
  const articleStore=createArticleStore({dataDirectory,rootDirectory:root,mediaStore,videoStore,persistence:persistence?.articles,now:()=>new Date(options.now?options.now():Date.now()),onPublishedChange:notifyArticleSubscribers});
  const publicArticles=()=>articleStore.list().filter(article=>!isFriendshipArticle(article));
  const carouselSettingsResponse=()=>{
    const config=carouselConfig.get();
    const articles=publicArticles();
    const availability=Object.fromEntries(Object.keys(config.layouts).map(layout=>[
      layout,getCarouselAvailability(articles,{...config,layout}).map(entry=>({...entry,topics:config.layouts[layout][entry.id].topics}))
    ]));
    const labels=articleStore.categoryLabels();
    const categories=Object.fromEntries(Object.keys(CATEGORIES).map(id=>[id,labels[id]||CATEGORIES[id]]));
    return {config,availability,categories};
  };
  const now = () => new Date(options.now ? options.now() : Date.now());
  const newsletter=createNewsletter({dataDirectory,now,persistence:persistence?.newsletter,config:options.newsletter});
  const clientAddress=req=>(publicOrigin&&options.trustProxy&&req.headers['x-lar-client-ip'])||req.socket.remoteAddress||'local';
  const dating=createDating({dataDirectory,rootDirectory:root,now,json,readJSON,cookies,cookie,clientAddress,persistence:persistence?.dating});
  const admins=createAdminAccounts({dataDirectory,persistence:persistence?.admins,bootstrap(){
    const email=(options.adminUsername??process.env.ADMIN_USERNAME??'admin@admin.ru').trim().toLowerCase();
    const password=options.adminPassword??process.env.ADMIN_PASSWORD;
    if(publicOrigin&&!validAdminPassword(password))throw new Error(`Invalid production ADMIN_PASSWORD. ${ADMIN_PASSWORD_RULES}`);
    const salt=password===undefined?PASSWORD_SALT:crypto.randomBytes(32).toString('hex');
    return {id:'initial-admin',name:'Administrator',email,salt,hash:password===undefined?DEFAULT_PASSWORD_HASH:crypto.scryptSync(password,salt,64).toString('hex')};
  }});
  const sectionIds = new Set(SECTIONS.map(section => section.id));
  const sessions = new Map();
  const failedLogins = new Map();
  const failedCategoryPasswords = new Map();
  let data = { version:1, salt:crypto.randomBytes(32).toString('hex'), days:{} };
  if (!analyticsStore&&fs.existsSync(dataFile)) {
    data = JSON.parse(fs.readFileSync(dataFile,'utf8'));
    if (data.version !== 1 || !data.salt || !data.days || typeof data.days !== 'object') throw new Error('Invalid analytics data format');
  }

  function save() {
    fs.mkdirSync(dataDirectory,{recursive:true,mode:0o700});
    const tempFile = path.join(dataDirectory,`.analytics-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
    fs.writeFileSync(tempFile,JSON.stringify(data),{mode:0o600});
    fs.renameSync(tempFile,dataFile);
  }

  function adminSessionAccount(req) {
    const token=cookies(req).lar_session;
    const session=sessions.get(token);
    if(session?.expiration>now().getTime()){
      const account=admins.get(session.id);
      if(account&&account.revision===session.revision)return account;
    }
    if(token)sessions.delete(token);
  }
  function currentAdmin(req){
    const account=adminSessionAccount(req);
    return account?.mustChangePassword?undefined:account;
  }
  function verifyCategoryPassword(req,password){
    const account=currentAdmin(req);
    if(!account)throw Object.assign(new Error('Authentication required'),{status:401});
    if(typeof password!=='string'||!password||password.length>256){
      throw Object.assign(new Error('Enter your current password.'),{status:400});
    }
    const timestamp=now().getTime();
    const previous=failedCategoryPasswords.get(account.id);
    const attempts=previous?.until>timestamp?previous:null;
    if(attempts?.count>=8){
      throw Object.assign(new Error('Too many attempts. Try again in 15 minutes.'),{
        status:429,retryAfter:String(Math.ceil((attempts.until-timestamp)/1000))
      });
    }
    if(admins.login(account.email,password)?.id!==account.id){
      failedCategoryPasswords.set(account.id,{count:(attempts?.count??0)+1,until:attempts?.until??timestamp+15*60*1000});
      throw Object.assign(new Error('Your current password is incorrect.'),{status:403});
    }
    failedCategoryPasswords.delete(account.id);
    return account;
  }
  function adminSessionResponse(account){
    return account?.mustChangePassword?{authenticated:false,mustChangePassword:true}:{authenticated:Boolean(account)};
  }
  function startAdminSession(req,res,account){
    sessions.delete(cookies(req).lar_session);
    const token=crypto.randomBytes(32).toString('hex');
    sessions.set(token,{id:account.id,revision:account.revision,expiration:now().getTime()+SESSION_AGE*1000});
    return json(res,200,adminSessionResponse(account),{'Set-Cookie':cookie(req,'lar_session',token,SESSION_AGE)});
  }
  const authenticated=req=>Boolean(currentAdmin(req));
  const canViewMedia=(req,pathname)=>articleStore.isPublicMedia(pathname)||articleStore.isMemberMedia(pathname)&&dating.isMember(req)||authenticated(req);
  function articleAdministrator(req){
    const account=currentAdmin(req);
    if(!account)throw Object.assign(new Error('Authentication required'),{status:401});
    const {id,name}=account;
    return {id,name};
  }

  async function saveAdminArticle(req,res,status,id){
    const input=await readJSON(req,300000);
    const article=await articleStore.save(input,id,articleAdministrator(req));
    const replacedIds=new Set();
    for(const move of input.topTenMoves??[]){
      replacedIds.add(move.articleId);
      if(Array.isArray(move.placement?.expected))for(const [id] of move.placement.expected)replacedIds.add(id);
      if(typeof move.replaceId==='string')replacedIds.add(move.replaceId);
    }
    replacedIds.delete(article.id);
    if(article.status==='published'){
      for(const field of ['topTenRank','historicalRank']){
        if(!article[field])continue;
        const expected=input.topTenPlacements?.[field]?.expected;
        if(Array.isArray(expected))for(const [id] of expected)replacedIds.add(id);
        if(typeof input.replaceTopTen?.[field]==='string')replacedIds.add(input.replaceTopTen[field]);
      }
    }
    const replaced=replacedIds.size?articleStore.list(true).filter(item=>replacedIds.has(item.id)):[];
    return json(res,status,{article,...(replaced.length?{replaced}:{})});
  }

  async function diskUsage(){
    const filesystems=new Map();
    const locations=[['Application data',dataDirectory]];
    if(options.mediaDirectory)locations.push(['Media',options.mediaDirectory]);
    if(fs.existsSync(videoDirectory))locations.push(['Article videos',videoDirectory]);
    for(const [label,directory] of locations){
      const device=(await fs.promises.stat(directory)).dev;
      if(filesystems.has(device)){filesystems.get(device).locations.push(label);continue;}
      const {blocks,bfree,bavail,bsize}=await fs.promises.statfs(directory,{bigint:true});
      filesystems.set(device,{
        locations:[label],
        totalBytes:Number(blocks*bsize),
        usedBytes:Number((blocks-bfree)*bsize),
        availableBytes:Number(bavail*bsize)
      });
    }
    return [...filesystems.values()];
  }

  async function serveVideo(req,res,pathname){
    const video=canViewMedia(req,pathname)&&await videoStore.resolve(pathname);
    if(!video)return json(res,404,{error:'Video media not found'});
    const headers={'Content-Type':video.type,'Cache-Control':PRIVATE_CACHE,ETag:video.etag};
    if(video.type==='video/mp4'){
      headers['Accept-Ranges']='bytes';
      const range=req.method==='GET'&&(!req.headers['if-range']||req.headers['if-range']===video.etag)
        ?videoRange(req.headers.range,video.size):null;
      if(range===false){
        res.writeHead(416,{...headers,'Content-Range':`bytes */${video.size}`});
        return res.end();
      }
      if(range){
        headers['Content-Range']=`bytes ${range.start}-${range.end}/${video.size}`;
        headers['Content-Length']=String(range.end-range.start+1);
        return sendFile(req,res,video.file,headers,range);
      }
    }
    return sendFile(req,res,video.file,{...headers,'Content-Length':String(video.size)});
  }

  async function serveManagedMedia(req,res,pathname){
    const requested=pathname.match(MEDIA_FILE);
    if(!requested)return json(res,404,{error:'Image not found'});
    const published=articleStore.isPublicMedia(pathname);
    if(!canViewMedia(req,pathname))return json(res,404,{error:'Image not found'});
    if(published&&options.proxyMedia){
      const [,id,size]=requested;
      res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':PRIVATE_CACHE,'X-LAR-Media-File':`/objects/${id}/${size}.webp`});
      return res.end();
    }
    const image=await mediaStore.resolve(pathname);
    if(!image)return json(res,404,{error:'Image not found'});
    const headers={'Content-Type':image.type,'Cache-Control':PRIVATE_CACHE,ETag:image.etag};
    if(published&&matchesETag(req,image.etag)){res.writeHead(304,headers);return res.end();}
    return sendFile(req,res,image.file,{...headers,'Content-Length':String(image.size)});
  }

  async function statistics(days) {
    const today = dayKey(now());
    const anchor = new Date(`${today}T12:00:00Z`);
    let count=days;
    if(days==='all') {
      const earliest=analyticsStore?await analyticsStore.earliest(today):Object.keys(data.days).filter(key=>/^\d{4}-\d{2}-\d{2}$/.test(key)&&key<=today).sort()[0]||today;
      count=Math.round((anchor-new Date(`${earliest}T12:00:00Z`))/86400000)+1;
    }
    const first=new Date(anchor);
    first.setUTCDate(first.getUTCDate()-count+1);
    const counted=analyticsStore&&await analyticsStore.counts(dayKey(first),today);
    const daily = Array.from({length:count},(_,index) => {
      const date = new Date(anchor); date.setUTCDate(date.getUTCDate() - count + index + 1);
      const key = date.toISOString().slice(0,10);
      if(counted){
        const entry=counted.get(key);
        return {date:key,total:entry?.get('site')||0,sections:Object.fromEntries(SECTIONS.map(section=>[section.id,entry?.get(section.id)||0]))};
      }
      const entry = data.days[key];
      return { date:key, total:entry?.visitors.length || 0, sections:Object.fromEntries(SECTIONS.map(section => [section.id,entry?.sections[section.id]?.length || 0])) };
    });
    return {timezone:TIMEZONE, sections:SECTIONS, daily};
  }

  async function handle(req,res) {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    if(req.url==='/healthz'&&req.method==='GET'){
      if(persistence?.pool)await persistence.pool.query('SELECT 1');
      return json(res,200,{ok:true});
    }
    const requestHost=req.headers.host||'';
    if (publicHost?requestHost.toLowerCase()!==publicHost:!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(requestHost))return json(res,403,{error:'Host not allowed'});
    req[httpsRequest]=Boolean(publicOrigin);
    let url;
    let pathname;
    try { url = new URL(req.url,`http://${req.headers.host}`); pathname = decodeURIComponent(url.pathname); }
    catch { return json(res,400,{error:'Bad request'}); }

    if(pathname.startsWith('/media/')&&mediaStore&&['GET','HEAD'].includes(req.method)){
      return serveManagedMedia(req,res,pathname);
    }
    if (pathname.startsWith('/api/')) {
      if (['POST','PUT','DELETE'].includes(req.method) && !sameOrigin(req,publicOrigin)) return json(res,403,{error:'Cross-origin request denied'});
      if(pathname==='/api/newsletter/settings'&&req.method==='GET'){
        return json(res,200,newsletter.settings(url.searchParams.get('lang')));
      }
      if(['/api/newsletter/subscribe','/api/newsletter/confirm','/api/newsletter/unsubscribe'].includes(pathname)){
        if(req.method!=='POST')return json(res,405,{error:'Method not allowed'},{Allow:'POST'});
        const input=await readJSON(req,1024);
        if(pathname.endsWith('/subscribe')){
          await newsletter.subscribe(input,clientAddress(req));
          return json(res,200,{pending:true});
        }
        if(pathname.endsWith('/confirm'))await newsletter.confirm(input.token);
        else await newsletter.unsubscribe(input.token);
        return json(res,200,{ok:true});
      }
      if(pathname==='/api/admin/newsletter/subscribers.csv'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        if(req.method!=='GET')return json(res,405,{error:'Method not allowed'},{Allow:'GET'});
        const csv=await newsletter.exportCSV();
        res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="newsletter-subscribers.csv"','Cache-Control':PRIVATE_CACHE});
        return res.end(csv);
      }
      if(pathname.startsWith('/api/videos/')&&['GET','HEAD'].includes(req.method))return serveVideo(req,res,pathname);
      if(pathname==='/api/admin/video-settings'||pathname==='/api/admin/videos'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        if(pathname==='/api/admin/video-settings'){
          if(req.method==='GET')return json(res,200,videoSettings.get());
          if(req.method==='PUT')return json(res,200,await videoSettings.save((await readJSON(req)).limitMB));
          return json(res,405,{error:'Method not allowed'},{Allow:'GET, PUT'});
        }
        if(req.method!=='POST')return json(res,405,{error:'Method not allowed'},{Allow:'POST'});
        const upload=new AbortController();
        const cancel=()=>upload.abort();
        res.once('close',cancel);
        try{
          const video=await videoStore.upload(req,videoSettings.get().limitMB,upload.signal);
          return json(res,201,{video});
        }catch(error){
          if(res.destroyed)return;
          if(!req.complete)res.setHeader('Connection','close');
          if(!error.status||error.status>=500)console.error('video upload failed',error.code||error.status||'internal');
          throw error;
        }finally{res.removeListener('close',cancel);}
      }
      if(pathname.startsWith('/api/dating/'))return dating.handle(req,res,url);
      if(pathname==='/api/carousels'&&req.method==='GET')return json(res,200,{config:carouselConfig.get()});
      if(pathname==='/api/admin/carousels'||pathname==='/api/admin/carousels/reset'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        if(pathname==='/api/admin/carousels'){
          if(req.method==='GET')return json(res,200,carouselSettingsResponse());
          if(req.method==='PUT'){await carouselConfig.save(await readJSON(req,20000));return json(res,200,carouselSettingsResponse());}
        }
        if(pathname==='/api/admin/carousels/reset'&&req.method==='POST'){await carouselConfig.reset();return json(res,200,carouselSettingsResponse());}
        return json(res,405,{error:'Method not allowed'});
      }
      if(pathname==='/api/admin/categories'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        if(req.method==='GET')return json(res,200,articleStore.categorySettings());
        if(req.method==='PUT'){
          const input=await readJSON(req,100000);
          return json(res,200,await articleStore.saveTaxonomy(input,()=>verifyCategoryPassword(req,input.password)));
        }
        return json(res,405,{error:'Method not allowed'});
      }
      if(pathname==='/api/admin/categories/unprotect'&&req.method==='POST'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        const input=await readJSON(req);
        const account=verifyCategoryPassword(req,input?.password);
        const result=await articleStore.unprotectCategory({id:input.id,revision:input.revision},()=>currentAdmin(req)===account);
        return json(res,200,result);
      }
      if(pathname==='/api/articles/stream'&&req.method==='GET')return subscribeToArticles(req,res);
      if(pathname==='/api/articles'&&req.method==='GET')return json(res,200,{articles:publicArticles()});
      if(pathname==='/api/friendships/articles'&&req.method==='GET'){
        if(!dating.isMember(req))return json(res,401,{error:'Member sign-in required'});
        const {buildArticleIndex}=require('./catalog.cjs');
        const language=url.searchParams.get('lang')==='en'?'en':'ru';
        return json(res,200,buildArticleIndex(articleStore.list().filter(isFriendshipArticle),{language}));
      }
      if(pathname.startsWith('/api/article-index')&&['GET','HEAD'].includes(req.method)){
        const {buildArticleIndex,localizePublicArticle}=require('./catalog.cjs');
        const language=url.searchParams.get('lang')==='en'?'en':'ru';
        if(pathname==='/api/article-index'){
          const query=(url.searchParams.get('q')||'').trim();
          if(query.length>180)return json(res,400,{error:'Search is too long'});
          if(query)return sendCatalog(req,res,encodedJSON(buildArticleIndex(publicArticles(),{language,query,taxonomy:articleStore.getTaxonomy()})));
          if(!publicArticleIndexes.has(language))publicArticleIndexes.set(language,encodedJSON({...buildArticleIndex(publicArticles(),{language}),taxonomy:articleStore.getTaxonomy()}));
          return sendCatalog(req,res,publicArticleIndexes.get(language));
        }
        const detail=pathname.match(/^\/api\/article-index\/([a-z0-9-]+)$/);
        const article=detail&&(articleStore.list().find(item=>item.id===detail[1]));
        if(!article)return json(res,404,{error:'Article not found'});
        if(isFriendshipArticle(article)&&!dating.isMember(req))return json(res,401,{error:'Member sign-in required'});
        return sendCatalog(req,res,encodedJSON({article:localizePublicArticle(article,language)}));
      }
      if(pathname.startsWith('/api/uploads/')&&['GET','HEAD'].includes(req.method)){
        const name=pathname.slice('/api/uploads/'.length);
        const id=name.match(/^([a-f0-9-]{36})\.(?:png|jpg|webp)$/)?.[1];
        if(mediaStore&&id){
          const canonical=`/media/${id}/1280.webp`;
          if(articleStore.isPublicMedia(canonical)||articleStore.isMemberMedia(canonical)&&dating.isMember(req)||authenticated(req)&&await mediaStore.resolve(canonical)){
            res.writeHead(302,{Location:canonical,'Cache-Control':'private, no-store'});
            return res.end();
          }
        }
        if(!canViewMedia(req,pathname))return json(res,404,{error:'Image not found'});
        const image=articleStore.uploadedFile(name);
        if(!image)return json(res,404,{error:'Image not found'});
        return sendFile(req,res,image.file,{'Content-Type':image.type,'Cache-Control':PRIVATE_CACHE});
      }
      if(pathname==='/api/admin/articles'||pathname.startsWith('/api/admin/articles/')||pathname==='/api/admin/uploads'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        if(pathname==='/api/admin/uploads'&&req.method==='POST'){
          try{
            const reuseExisting=url.searchParams.get('purpose')==='video-thumbnail';
            const image=mediaStore?await mediaStore.upload(req,{reuseExisting}):await articleStore.upload(req);
            return json(res,201,image);
          }
          catch(error){
            if(mediaStore&&(!error.status||error.status>=500))console.error('managed media upload failed',error.code||error.status||'internal');
            throw error;
          }
        }
        if(pathname==='/api/admin/articles'){
          if(req.method==='GET')return json(res,200,{articles:articleStore.list(true),categories:articleStore.categoryLabels(),taxonomy:articleStore.getTaxonomy(),backupCount:articleStore.backupCount(),videoSettings:videoSettings.get()});
          if(req.method==='POST')return await saveAdminArticle(req,res,201);
        }
        const match=pathname.match(/^\/api\/admin\/articles\/([a-z0-9-]+)$/);
        if(match&&req.method==='PUT')return await saveAdminArticle(req,res,200,match[1]);
        if(match&&req.method==='DELETE'){await articleStore.remove(match[1]);return json(res,200,{ok:true});}
        return json(res,405,{error:'Method not allowed'});
      }
      if (pathname === '/api/telegram/posts' && req.method === 'GET') return json(res,200,telegram.publicFeed());
      if (pathname === '/api/admin/telegram' && req.method === 'GET') {
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        return json(res,200,telegram.status());
      }
      const adminAccountRoute=pathname.match(/^\/api\/admin\/accounts(?:\/([a-z0-9-]+))?$/);
      if(adminAccountRoute){
        const account=currentAdmin(req);
        if(!account)return json(res,401,{error:'Authentication required'});
        const id=adminAccountRoute[1];
        const authorize=()=>authenticated(req);
        if(!id&&req.method==='GET')return json(res,200,{accounts:admins.list(),currentId:account.id});
        if(id&&req.method==='PUT')return json(res,200,{account:await admins.save(await readJSON(req),id,authorize)});
        return json(res,405,{error:'Method not allowed'},{Allow:id?'PUT':'GET'});
      }
      if(pathname==='/api/admin/storage'&&req.method==='GET'){
        if(!authenticated(req))return json(res,401,{error:'Authentication required'});
        return json(res,200,{filesystems:await diskUsage()});
      }
      if (pathname === '/api/admin/session' && req.method === 'GET') return json(res,200,adminSessionResponse(adminSessionAccount(req)));
      if(pathname==='/api/admin/password'&&req.method==='POST'){
        const account=adminSessionAccount(req);
        if(!account?.mustChangePassword)return json(res,401,{error:'Sign in with your temporary password first.'});
        const {password}=await readJSON(req);
        const updated=await admins.changeTemporaryPassword(account.id,password,()=>adminSessionAccount(req)?.id===account.id);
        return startAdminSession(req,res,updated);
      }
      if (pathname === '/api/admin/login' && req.method === 'POST') {
        const key = clientAddress(req);
        const timestamp = now().getTime();
        for (const [address,attempt] of failedLogins) if (attempt.until <= timestamp) failedLogins.delete(address);
        const attempts = failedLogins.get(key);
        if (attempts?.count >= 8) return json(res,429,{error:'Too many attempts. Try again in 15 minutes.'},{'Retry-After':String(Math.max(1,Math.ceil((attempts.until-timestamp)/1000)))});
        const body = await readJSON(req);
        const email=body.email??body.username;
        if(typeof email!=='string'||email.length>254||typeof body.password!=='string'||body.password.length>256)return json(res,400,{error:'Email and password are required'});
        const account=admins.login(email,body.password);
        if(!account){
          failedLogins.set(key,{count:(attempts?.count || 0)+1,until:attempts?.until || timestamp+15*60*1000});
          return json(res,401,{error:'Invalid username or password'});
        }
        failedLogins.delete(key);
        return startAdminSession(req,res,account);
      }
      if (pathname === '/api/admin/logout' && req.method === 'POST') {
        sessions.delete(cookies(req).lar_session);
        return json(res,200,{authenticated:false},{'Set-Cookie':cookie(req,'lar_session','',0)});
      }
      if (pathname === '/api/admin/stats' && req.method === 'GET') {
        if (!authenticated(req)) return json(res,401,{error:'Authentication required'});
        const requested=url.searchParams.get('days')||'30';
        const days=requested==='all'?'all':Number(requested);
        if (days!=='all' && ![7,30,90].includes(days)) return json(res,400,{error:'days must be 7, 30, 90, or all'});
        return json(res,200,await statistics(days));
      }
      if (pathname === '/api/analytics/visit' && req.method === 'POST') {
        const body = await readJSON(req);
        if (body.section !== 'site' && !sectionIds.has(body.section)) return json(res,400,{error:'Unknown section'});
        let visitor = cookies(req).lar_visitor;
        const headers = {};
        if (!/^[a-f0-9]{32}$/.test(visitor || '')) {
          visitor = crypto.randomBytes(16).toString('hex');
          headers['Set-Cookie'] = cookie(req,'lar_visitor',visitor,VISITOR_AGE);
        }
        const id = crypto.createHmac('sha256',analyticsStore?.salt||data.salt).update(visitor).digest('hex');
        const key = dayKey(now());
        if(analyticsStore){
          await analyticsStore.visit(key,body.section,id);
          return json(res,200,{ok:true},headers);
        }
        const entry = data.days[key] ||= {visitors:[],sections:{}};
        let changed = false;
        if (!entry.visitors.includes(id)) { entry.visitors.push(id); changed = true; }
        if (body.section !== 'site') {
          const visitors = entry.sections[body.section] ||= [];
          if (!visitors.includes(id)) { visitors.push(id); changed = true; }
        }
        if (changed) save();
        return json(res,200,{ok:true},headers);
      }
      return json(res,404,{error:'API endpoint not found'});
    }

    if (!['GET','HEAD'].includes(req.method)) return json(res,405,{error:'Method not allowed'},{Allow:'GET, HEAD'});
    if (pathname === '/') pathname = '/index.html';
    if(pathname==='/index.html'){
      res.setHeader('X-Frame-Options','SAMEORIGIN');
      res.setHeader('Content-Security-Policy',"frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
    }
    if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
    if (['/login','/login/','/login.html'].includes(pathname)) {
      res.writeHead(302,{Location:`/${url.search}`,'Cache-Control':PRIVATE_CACHE});
      return res.end();
    }
    const segments = pathname.split('/');
    const asset = pathname.startsWith('/assets/') && segments.every(segment => !segment.startsWith('.')) && Object.hasOwn(MIME,path.extname(pathname));
    if (!STATIC_FILES.has(pathname) && !asset) return json(res,404,{error:'Not found'});
    if(pathname==='/assets/articles-en.js')return json(res,404,{error:'Not found'});
    if(pathname==='/assets/articles.js'){
      const content=`'use strict';\nwindow.siteArticles = ${JSON.stringify(publicArticles())};\n`;
      res.writeHead(200,{'Content-Type':MIME['.js'],'Cache-Control':'no-store'});
      return res.end(req.method==='HEAD'?undefined:content);
    }
    const file = path.resolve(root,'.'+pathname);
    if (!file.startsWith(root+path.sep)) return json(res,403,{error:'Forbidden'});
    let stat;
    try { stat = await fs.promises.stat(file); }
    catch { return json(res,404,{error:'Not found'}); }
    if(!stat.isFile())return json(res,404,{error:'Not found'});
    const privateFile=!PUBLIC_FILES.has(pathname)||pathname.startsWith('/admin.');
    const version=url.searchParams.get('v');
    const cache=version&&PUBLIC_IMAGE_VERSIONS[pathname]===version?'public, max-age=31536000, immutable':CHECK_CACHE;
    const headers={'Cache-Control':privateFile?PRIVATE_CACHE:cache};
    if(!privateFile){
      headers.ETag=`W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
      if(matchesETag(req,headers.ETag)){res.writeHead(304,headers);return res.end();}
    }
    return sendFile(req,res,file,{'Content-Type':MIME[path.extname(file)] || 'application/octet-stream','Content-Length':String(stat.size),...headers});
  }

  const app=(req,res) => handle(req,res).catch(error => {
    if (!res.headersSent) return json(res,error.status || 500,{error:error.status ? error.message : 'Internal server error'},
      error.retryAfter?{'Retry-After':error.retryAfter}:undefined);
    res.destroy();
  });
  app.purgeExpiredNewsletterSignups=newsletter.purge;
  app.closeArticleStreams=()=>{for(const [res,{cleanup}]of articleSubscribers){cleanup();res.end();}};
  return app;
}

function createServer(options) {
  const app=createApp(options);const server=http.createServer({requestTimeout:60*60*1000},app);const close=server.close.bind(server);
  // SSE connections otherwise keep server.close() waiting indefinitely.
  const purge=()=>Promise.resolve().then(app.purgeExpiredNewsletterSignups).catch(()=>console.error('Newsletter retention cleanup failed'));
  const cleanup=setInterval(purge,60*60*1000).unref();
  server.once('listening',purge);
  server.close=callback=>{clearInterval(cleanup);app.closeArticleStreams();return close(callback);};
  return server;
}

async function start() {
  const port = Number(process.env.PORT || 5173);
  const dataDirectory=path.resolve(process.env.LAR_DATA_DIRECTORY||path.join(__dirname,'.data'));
  const publicOrigin=process.env.PUBLIC_ORIGIN;
  const mediaDirectory=process.env.LAR_MEDIA_DIRECTORY;
  const connectionString=process.env.DATABASE_URL;
  if(publicOrigin&&(!mediaDirectory||!connectionString))throw new Error('Set DATABASE_URL and LAR_MEDIA_DIRECTORY for a public deployment.');
  const mediaStore=mediaDirectory?require('./media.cjs').createMediaStore({directory:path.resolve(mediaDirectory)}):undefined;
  const persistence=connectionString?await require('./postgres.cjs').openPostgresPersistence({
    connectionString,dataDirectory,rootDirectory:__dirname,mediaStore,
    onDisconnect(){console.error('PostgreSQL connection lost. Restart required.');process.exit(1);}
  }):undefined;
  try{
    const analyticsStore=persistence&&await require('./production-analytics.cjs').openAnalyticsStore(persistence.pool,persistence.analytics.initial);
    const telegramFeed=createTelegramFeed({dataDirectory,persistence:persistence?.telegram});
    const newsletter=configuredNewsletter(process.env,publicOrigin);
    const server=createServer({dataDirectory,newsletter,mediaDirectory,videoDirectory:process.env.LAR_VIDEO_DIRECTORY,publicOrigin,telegramFeed,persistence,mediaStore,analyticsStore,trustProxy:process.env.LAR_TRUST_PROXY==='1',proxyMedia:process.env.LAR_PROXY_MEDIA==='1'});
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(port,process.env.LAR_BIND_ADDRESS||'127.0.0.1',()=>{
        server.removeListener('error',reject);
        resolve();
      });
    });
    telegramFeed.start();
    const actualPort=server.address().port;
    const origin=publicOrigin||`http://localhost:${actualPort}`;
    console.log(`Life in Russia is running at ${origin}\nAdministrator: ${origin}/admin`);
    if(process.send&&process.connected)process.send({type:'ready',pid:process.pid,port:actualPort});
    let closing=false;
    function shutdown(){
      if(closing)return;
      closing=true;
      telegramFeed.stop();
      server.close(async()=>{
        try{await persistence?.close();process.exit(0);}
        catch{process.exit(1);}
      });
      server.closeIdleConnections?.();
      setTimeout(()=>process.exit(1),publicOrigin?28000:3000).unref();
    }
    process.on('SIGTERM',shutdown);
    process.on('SIGINT',shutdown);
  }catch(error){
    await persistence?.close();
    throw error;
  }
}

if(require.main===module){
  start().catch(error=>{
    const message=`Could not start server: ${error.message}`;
    console.error(message);
    if(process.send&&process.connected)process.send({type:'startup-error',message},()=>process.exit(1));
    else process.exitCode=1;
  });
}

module.exports = {createApp,createServer,SECTIONS,TIMEZONE};
