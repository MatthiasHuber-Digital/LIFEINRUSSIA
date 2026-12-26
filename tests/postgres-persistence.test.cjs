'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {openPostgresPersistence}=require('../postgres.cjs');
const {createArticleStore}=require('../articles.cjs');
const {createCarouselConfigStore}=require('../carousel-config.cjs');
const {createMediaStore}=require('../media.cjs');
const {createAdminAccounts}=require('../admin-accounts.cjs');
const {createVideoSettings}=require('../videos.cjs');

const input={
  title:'Calendar event',
  category:'culture',
  status:'published',
  description:'Saved through PostgreSQL',
  content:'The published description of the upcoming cultural event.',
  date:'2026-11-20',
  showInCalendar:true,
  eventStart:'2026-12-01',
  eventEnd:'2026-12-02',
  venue:'Public library'
};

test('the asynchronous article store publishes changes only after persistence and recovers from a rejected commit',async()=>{
  let rejectWrite=true;
  let notifications=0;
  let unblock;
  const gate=new Promise(resolve=>{unblock=resolve;});
  const store=createArticleStore({
    persistence:{initial:{articles:[]},commit:async()=>{
      if(rejectWrite){rejectWrite=false;throw new Error('Database is unavailable');}
      await gate;
    }},
    onPublishedChange:()=>notifications++
  });
  const seeded=store.list().map(article=>article.id);
  await assert.rejects(store.save(input),/Database is unavailable/);
  assert.deepEqual(store.list().map(article=>article.id),seeded);
  assert.equal(notifications,0);
  const saving=store.save(input);
  assert.equal(notifications,0);
  assert.ok(store.list().every(article=>article.title!==input.title));
  unblock();
  const article=await saving;
  assert.equal(notifications,1);
  assert.equal(store.list()[0].id,article.id);
});

const testDatabase=process.env.LAR_TEST_DATABASE_URL;
test('PostgreSQL preserves the catalog, media ownership, ordering, event dates and legacy state across restarts',{skip:!testDatabase},async t=>{
  const {Pool}=require('pg');
  const admin=new Pool({connectionString:testDatabase});
  const schema='lar_test_'+crypto.randomBytes(8).toString('hex');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'lar-postgres-'));
  let schemaCreated=false;
  let database;
  t.after(async()=>{
    await database?.close();
    if(schemaCreated)await admin.query('DROP SCHEMA '+schema+' CASCADE');
    await admin.end();
    fs.rmSync(directory,{recursive:true,force:true});
  });
  await admin.query('CREATE SCHEMA '+schema);
  schemaCreated=true;
  const scoped=new URL(testDatabase);
  scoped.searchParams.set('options','-csearch_path='+schema);
  const metadata=new Map();
  for(const [name,checksum] of [['11111111-1111-4111-8111-111111111111','a'],['22222222-2222-4222-8222-222222222222','b'],['33333333-3333-4333-8333-333333333333','b']]){
    const image='/media/'+name+'/1280.webp';
    metadata.set(image,{image,imageChecksum:checksum.repeat(64),width:1280,height:900,imageId:name,
      variants:[{image:'/media/'+name+'/320.webp',width:320,height:225}]});
  }
  const media=createMediaStore({directory:path.join(directory,'managed')});
  const mediaStore={
    lookup:image=>metadata.get(image)||media.lookup(image),
    importLegacyArticles:media.importLegacyArticles
  };
  const file=path.join(directory,'articles.json');
  const legacy=createArticleStore({dataDirectory:directory});
  const photoId='44444444-4444-4444-8444-444444444444';
  const legacyPhoto='/api/uploads/'+photoId+'.png';
  const uploadDirectory=path.join(directory,'uploads');
  fs.mkdirSync(uploadDirectory);
  fs.copyFileSync(path.join(__dirname,'../assets/sky-clean-background.png'),path.join(uploadDirectory,photoId+'.png'));
  const previous=legacy.save({...input,title:'An existing article',image:legacyPhoto,imageCaption:'Original photographer'});
  const legacyData=fs.readFileSync(file,'utf8');
  fs.writeFileSync(path.join(directory,'analytics.json'),JSON.stringify({version:1,salt:'test',days:{}}));
  database=await openPostgresPersistence({connectionString:scoped.href,dataDirectory:directory,mediaStore});
  const options={connectionString:scoped.href,dataDirectory:directory,mediaStore};
  await assert.rejects(openPostgresPersistence(options),/running Life in Russia/);
  assert.equal(database.analytics.initial.salt,'test');
  const video={src:'/api/videos/abc/video.mp4',poster:'/api/videos/abc/poster.webp',width:320,height:180,duration:3};
  const videoStore={lookup:src=>src===video.src?video:null};
  let store=createArticleStore({persistence:database.articles,mediaStore,videoStore});
  const imported=store.list().find(article=>article.id===previous.id);
  assert.equal(imported.image,'/media/'+photoId+'/1280.webp');
  assert.equal(imported.imageCaption,previous.imageCaption);
  assert.equal(imported.images[0].imageChecksum,media.lookup(imported.image).imageChecksum);
  for(const key of ['id','title','category','body','publishedAt','showInCalendar','eventStart','eventEnd'])assert.deepEqual(imported[key],previous[key]);
  assert.equal(fs.readFileSync(file,'utf8'),legacyData);
  const photos=Array.from(metadata.keys());
  const credits=['First credit','Second credit'];
  const article=await store.save({...input,categories:[input.category,'education'],images:photos.slice(0,2).map((image,index)=>({image,imageCaption:credits[index]}))});
  assert.ok(store.isPublicImage(article.images[0].variants[0].image));
  await assert.rejects(store.save({...input,title:'Second article',images:[{image:photos[2]}]}),error=>error.status===409);
  const videoArticle=await store.save({...input,title:'Video article',video});
  assert.equal(videoArticle.image,video.poster);
  await assert.rejects(store.save({...input,video:{src:video.src,thumbnail:photos[0]},updatedAt:videoArticle.updatedAt},videoArticle.id),error=>error.status===409);
  await createVideoSettings({dataDirectory:directory,persistence:database.videoSettings}).save(750);
  const settings=createCarouselConfigStore({persistence:database.carousel});
  const config=settings.get();
  config.layout='four';
  config.layouts.four[0].name='Saved in PostgreSQL';
  config.layouts.four[0].topics.push('travel');
  await settings.save(config);
  const adminOptions={dataDirectory:directory,bootstrap:()=>({id:'initial-admin',name:'Owner',email:'owner@example.com'})};
  const admins=createAdminAccounts({...adminOptions,persistence:database.admins});
  const editor=await admins.save({name:'Editor',email:'editor@example.com',password:'Durable-test-password1!'},undefined,()=>true);
  await database.telegram.write({source:'test-feed'});
  await database.dating.write({version:1,members:[],likes:[],messages:[]});
  const signup={id:crypto.randomUUID(),email:'probe@example.com',language:'en',
    subscribedAt:'2026-12-04T10:00:00.000Z',expiresAt:'2026-12-05T10:00:00.000Z',
    confirmationHash:'a'.repeat(64),consent:'Policy consent',advertisingConsent:'Advertising consent',
    consentVersion:'v1',policyURL:'https://example.com/privacy'};
  const cutoff='2026-12-04T09:45:00.000Z';
  assert.equal(await database.newsletter.add(signup,cutoff),true);
  assert.equal(await database.newsletter.add(signup,cutoff),false);
  assert.deepEqual(await database.newsletter.list(),[]);
  assert.equal(await database.newsletter.confirm(signup.confirmationHash,signup.subscribedAt),true);
  assert.equal((await database.newsletter.list())[0].id,signup.id);
  await database.pool.query('UPDATE lar_newsletter_opt_ins SET restored=true WHERE id=$1',[signup.id]);
  assert.deepEqual(await database.newsletter.list(),[]);
  const fresh={...signup,id:crypto.randomUUID(),confirmationHash:'b'.repeat(64)};
  assert.equal(await database.newsletter.add(fresh,cutoff),true);
  assert.equal(await database.newsletter.confirm(fresh.confirmationHash,fresh.subscribedAt),true);
  assert.equal((await database.newsletter.list())[0].id,fresh.id);
  await database.newsletter.remove(fresh.id);
  assert.deepEqual(await database.newsletter.list(),[]);
  const {rows:[record]}=await database.pool.query('SELECT show_in_calendar,event_start::text,event_end::text FROM lar_articles WHERE id=$1',[article.id]);
  assert.deepEqual(record,{show_in_calendar:true,event_start:'2026-12-01',event_end:'2026-12-02'});
  await database.close();
  database=await openPostgresPersistence(options);
  store=createArticleStore({persistence:database.articles,mediaStore,videoStore});
  assert.deepEqual(store.list()[0],videoArticle);
  assert.deepEqual(store.list().find(record=>record.id===article.id),article);
  assert.ok(store.isPublicMedia(video.src));
  assert.equal(createVideoSettings({dataDirectory:directory,persistence:database.videoSettings}).get().limitMB,750);
  assert.deepEqual(createCarouselConfigStore({persistence:database.carousel}).get(),config);
  assert.deepEqual(database.telegram.initial,{source:'test-feed'});
  assert.equal(database.dating.initial.version,1);
  const restoredAdmins=createAdminAccounts({...adminOptions,persistence:database.admins});
  assert.equal(restoredAdmins.login(editor.email,'Durable-test-password1!').id,editor.id);
  await store.remove(article.id);
  assert.equal(store.isPublicImage(article.image),false);
  await store.remove(previous.id);
  await database.close();
  database=await openPostgresPersistence(options);
  store=createArticleStore({persistence:database.articles,mediaStore});
  assert.ok(!store.list(true).some(record=>record.id===previous.id), 'deleted legacy articles stay deleted');
  const taxonomy=store.getTaxonomy();
  const customCategory={id:'local-trips',label:'Поездки рядом',parent:'travel'};
  const sectionOrder=['calendar','news','headlines',...taxonomy.sectionOrder.slice(3)];
  await store.saveTaxonomy({...taxonomy,sectionOrder,categories:[...taxonomy.categories,customCategory]});
  const categorized=await store.save({...input,category:customCategory.id,showInCalendar:false,images:[{image:photos[0]}]});
  const removeSubcategory={revision:taxonomy.revision+1,categories:taxonomy.categories};
  await assert.rejects(store.saveTaxonomy(removeSubcategory),/Enter your current password/);
  await store.saveTaxonomy(removeSubcategory,()=>{});
  assert.equal(store.isPublicImage(categorized.image),false);
  await database.close();
  database=await openPostgresPersistence(options);
  store=createArticleStore({persistence:database.articles,mediaStore});
  const backup=store.list(true).find(record=>record.id===categorized.id);
  assert.equal(backup.category,'category-backup');
  assert.equal(backup.image,categorized.image);
  assert.deepEqual(backup.body,categorized.body);
  assert.equal(store.backupCount(),1);
  assert.equal(store.getTaxonomy().revision,taxonomy.revision+2);
  assert.deepEqual(store.getTaxonomy().sectionOrder,sectionOrder);
  assert.ok(!store.list().some(record=>record.id===categorized.id));
  await store.unprotectCategory({id:'news',revision:store.getTaxonomy().revision},()=>true);
  await database.close();
  database=await openPostgresPersistence(options);
  store=createArticleStore({persistence:database.articles,mediaStore});
  assert.ok(!store.categorySettings().protectedCategories.includes('news'));
  assert.ok(store.categorySettings().protectedCategories.includes('travel'));
  assert.ok(store.getTaxonomy().categories.find(category=>category.id==='news').english);
});
