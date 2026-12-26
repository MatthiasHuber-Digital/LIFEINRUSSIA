'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {isDeepStrictEqual} = require('node:util');
const {createArticleStore,articlePictures,hashLegacyPicture} = require('./articles.cjs');

const stateFiles = {
  admins:'admin-accounts.json',
  carousel:'carousel-config.json',
  videoSettings:'video-settings.json',
  analytics:'analytics.json',
  dating:'dating.json',
  telegram:'telegram-feed.json'
};

const schema = `
  CREATE TABLE IF NOT EXISTS lar_state (
    key text PRIMARY KEY,
    value jsonb NOT NULL
  );
  CREATE TABLE IF NOT EXISTS lar_newsletter_subscribers (
    email text PRIMARY KEY,
    language text NOT NULL CHECK (language IN ('en', 'ru')),
    subscribed_at timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS lar_newsletter_opt_ins (
    id uuid PRIMARY KEY,
    email text NOT NULL UNIQUE,
    language text NOT NULL CHECK (language IN ('en', 'ru')),
    subscribed_at timestamptz NOT NULL,
    confirmed_at timestamptz,
    confirmation_hash text UNIQUE,
    expires_at timestamptz,
    consent text NOT NULL,
    advertising_consent text NOT NULL,
    consent_version text NOT NULL,
    policy_url text NOT NULL,
    restored boolean NOT NULL DEFAULT false
  );
  CREATE INDEX IF NOT EXISTS lar_newsletter_pending_expiry ON lar_newsletter_opt_ins (expires_at) WHERE confirmed_at IS NULL;
  CREATE TABLE IF NOT EXISTS lar_articles (
    id text PRIMARY KEY,
    display_order bigint NOT NULL,
    category text NOT NULL CHECK (category <> 'calendar'),
    status text NOT NULL CHECK (status IN ('draft', 'published')),
    published_on date,
    show_in_calendar boolean NOT NULL,
    event_start date,
    event_end date,
    has_gallery boolean NOT NULL,
    record jsonb NOT NULL,
    CHECK (event_end IS NULL OR event_start IS NULL OR event_end >= event_start)
  );
  CREATE INDEX IF NOT EXISTS lar_articles_display_order ON lar_articles (display_order DESC);
  CREATE INDEX IF NOT EXISTS lar_articles_public_category
    ON lar_articles (category, display_order DESC) WHERE status = 'published';
  CREATE INDEX IF NOT EXISTS lar_articles_public_events
    ON lar_articles (event_start, event_end) WHERE status = 'published' AND show_in_calendar;
  CREATE TABLE IF NOT EXISTS lar_pictures (
    path text PRIMARY KEY,
    sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
    width integer CHECK (width IS NULL OR width > 0),
    height integer CHECK (height IS NULL OR height > 0),
    variants jsonb NOT NULL DEFAULT '[]'::jsonb
  );
  CREATE TABLE IF NOT EXISTS lar_article_pictures (
    article_id text NOT NULL REFERENCES lar_articles (id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 0 AND 4),
    path text NOT NULL REFERENCES lar_pictures (path),
    sha256 text,
    details jsonb NOT NULL,
    PRIMARY KEY (article_id, position),
    UNIQUE (path),
    UNIQUE (sha256)
  );
`;

async function legacyFile(directory,name){
  try{return JSON.parse(await fs.readFile(path.join(directory,name),'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
}

function optionalDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return null;
  const date=new Date(value);
  return Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==value?null:value;
}

async function openPostgresPersistence({connectionString,dataDirectory=path.join(__dirname,'.data'),rootDirectory=__dirname,mediaStore,onDisconnect=()=>{}}={}){
  if(!connectionString)throw new Error('A PostgreSQL connection string is required.');
  const {Pool}=require('pg');
  const pool=new Pool({connectionString,max:5,connectionTimeoutMillis:10000});
  pool.on('error',onDisconnect);
  let writer;
  let pending=Promise.resolve();
  let closing;
  const hashes=new Map();
  const locate={rootDirectory,dataDirectory};

  async function transaction(operation){
    await writer.query('BEGIN');
    try{
      const result=await operation();
      await writer.query('COMMIT');
      return result;
    }catch(error){
      try{await writer.query('ROLLBACK');}catch{/* Preserve the original failure if the server disconnected. */}
      throw error;
    }
  }

  function queue(operation){
    if(closing)return Promise.reject(new Error('PostgreSQL storage is closed.'));
    const result=pending.then(()=>transaction(operation));
    pending=result.catch(()=>{});
    return result;
  }

  function pictureChecksum(image){
    const registered=mediaStore?.lookup(image)?.imageChecksum;
    if(registered)return registered;
    if(!hashes.has(image)){
      const hash=hashLegacyPicture(image,locate);
      if(hash)hashes.set(image,hash);
      return hash;
    }
    return hashes.get(image);
  }

  async function putState(key,value){
    await writer.query(`INSERT INTO lar_state (key,value) VALUES ($1,$2::jsonb)
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,[key,JSON.stringify(value)]);
  }

  async function readArticles(collections,taxonomy){
    const {rows}=await writer.query(`
      SELECT a.record,a.has_gallery,
        COALESCE(jsonb_agg(p.details ORDER BY p.position) FILTER (WHERE p.position IS NOT NULL),'[]'::jsonb) AS pictures
      FROM lar_articles a LEFT JOIN lar_article_pictures p ON p.article_id=a.id
      GROUP BY a.id ORDER BY a.display_order DESC,a.id`);
    return {version:1,importedCollections:collections,taxonomy,articles:rows.map(({record,has_gallery,pictures})=>has_gallery?{...record,images:pictures}:record)};
  }

  async function writeArticle(article,order=null){
    const record={...article};
    const hasGallery=Array.isArray(record.images);
    if(hasGallery)delete record.images;
    const {id,category,status,publishedAt,showInCalendar,eventStart,eventEnd}=article;
    await writer.query(`
      INSERT INTO lar_articles (id,display_order,category,status,published_on,show_in_calendar,event_start,event_end,has_gallery,record)
      VALUES ($1,COALESCE($2::bigint,(SELECT COALESCE(max(display_order),0)+1 FROM lar_articles)),$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        display_order=COALESCE($2::bigint,lar_articles.display_order),category=EXCLUDED.category,status=EXCLUDED.status,
        published_on=EXCLUDED.published_on,show_in_calendar=EXCLUDED.show_in_calendar,
        event_start=EXCLUDED.event_start,event_end=EXCLUDED.event_end,has_gallery=EXCLUDED.has_gallery,record=EXCLUDED.record`,
    [id,order,category,status,optionalDate(publishedAt),showInCalendar===true,optionalDate(eventStart),optionalDate(eventEnd),hasGallery,JSON.stringify(record)]);
    await writer.query('DELETE FROM lar_article_pictures WHERE article_id=$1',[id]);
    const photos=articlePictures(article);
    for(const [position,photo] of photos.entries()){
      const hash=photo.imageChecksum||pictureChecksum(photo.image)||null;
      await writer.query(`
        INSERT INTO lar_pictures (path,sha256,width,height,variants) VALUES ($1,$2,$3,$4,$5::jsonb)
        ON CONFLICT (path) DO UPDATE SET sha256=COALESCE(EXCLUDED.sha256,lar_pictures.sha256),
          width=COALESCE(EXCLUDED.width,lar_pictures.width),height=COALESCE(EXCLUDED.height,lar_pictures.height),
          variants=CASE WHEN EXCLUDED.variants='[]'::jsonb THEN lar_pictures.variants ELSE EXCLUDED.variants END`,
      [photo.image,hash,photo.width||null,photo.height||null,JSON.stringify(photo.variants||[])]);
      await writer.query('INSERT INTO lar_article_pictures (article_id,position,path,sha256,details) VALUES ($1,$2,$3,$4,$5::jsonb)',
        [id,position,photo.image,hash,JSON.stringify(photo)]);
    }
  }

  function close(){
    if(!closing)closing=pending.then(async()=>{
      writer?.release(true);
      await pool.end();
    });
    return closing;
  }

  try{
    writer=await pool.connect();
    writer.on('error',onDisconnect);
    const {rows:[lock]}=await writer.query('SELECT pg_try_advisory_lock($1,$2) AS acquired',[1380012080,1]);
    if(!lock.acquired)throw new Error('This PostgreSQL database already has a running Life in Russia server.');
    const {initial,legacyStates}=await transaction(async()=>{
      await writer.query(schema);
      const {rows}=await writer.query('SELECT key,value FROM lar_state');
      const values=new Map(rows.map(row=>[row.key,row.value]));
      const mediaHashes=await writer.query('SELECT path,sha256 FROM lar_pictures WHERE sha256 IS NOT NULL');
      for(const row of mediaHashes.rows)hashes.set(row.path,row.sha256);
      const marker=values.get('article-import');
      const stored=marker?await readArticles(marker.importedCollections,marker.taxonomy):await legacyFile(dataDirectory,'articles.json');
      const normalized=createArticleStore({dataDirectory,rootDirectory,mediaStore,persistence:{initial:stored}}).snapshot();
      if(mediaStore?.importLegacyArticles)normalized.articles=await mediaStore.importLegacyArticles(normalized.articles,dataDirectory);
      if(!marker||!isDeepStrictEqual(stored,normalized)){
        // A migration can transfer an existing photo between records. Clear links before restoring the new graph.
        await writer.query('DELETE FROM lar_article_pictures');
        await writer.query('DELETE FROM lar_articles WHERE NOT (id=ANY($1::text[]))',[normalized.articles.map(article=>article.id)]);
        for(const [index,article] of normalized.articles.entries())await writeArticle(article,normalized.articles.length-index);
        await putState('article-import',{importedCollections:normalized.importedCollections,taxonomy:normalized.taxonomy});
      }
      for(const [key,file] of Object.entries(stateFiles)){
        if(values.has(key))continue;
        const value=await legacyFile(dataDirectory,file);
        await putState(key,value);
        values.set(key,value);
      }
      return {initial:normalized,legacyStates:values};
    });
    const state=key=>({initial:legacyStates.get(key),write:value=>queue(()=>putState(key,value))});
    const articles={
      initial,pictureChecksum,
      commit:change=>queue(async()=>{
        if(change.taxonomy){
          for(const article of change.categoryChanges){
            const {images,...record}=article;
            await writer.query('UPDATE lar_articles SET category=$2,record=$3::jsonb WHERE id=$1',[article.id,article.category,JSON.stringify(record)]);
          }
          await writer.query("UPDATE lar_state SET value=jsonb_set(value,'{taxonomy}',$1::jsonb) WHERE key='article-import'",[JSON.stringify(change.taxonomy)]);
        }
        for(const article of change.rankChanges??[])await writer.query('UPDATE lar_articles SET record=$2::jsonb WHERE id=$1',[article.id,JSON.stringify({...article,images:undefined})]);
        if(change.article)await writeArticle(change.article);
        if(change.id)await writer.query('DELETE FROM lar_articles WHERE id=$1',[change.id]);
      }).catch(error=>{
        if(error.code==='23505'&&['lar_article_pictures_path_key','lar_article_pictures_sha256_key'].includes(error.constraint)){
          const conflict=new Error('This picture is already used by another article. Choose a different picture.',{cause:error});
          conflict.status=409;
          throw conflict;
        }
        throw error;
      })
    };
    const newsletter={
      async add(record, cutoff){
        const {id,email,language,subscribedAt,confirmationHash,expiresAt,consent,advertisingConsent,consentVersion,policyURL}=record;
        const result=await pool.query(`
          INSERT INTO lar_newsletter_opt_ins (id,email,language,subscribed_at,confirmation_hash,expires_at,consent,advertising_consent,consent_version,policy_url)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          ON CONFLICT (email) DO UPDATE SET
            id=EXCLUDED.id, language=EXCLUDED.language, subscribed_at=EXCLUDED.subscribed_at,
            confirmation_hash=EXCLUDED.confirmation_hash, expires_at=EXCLUDED.expires_at,
            consent=EXCLUDED.consent, advertising_consent=EXCLUDED.advertising_consent,
            consent_version=EXCLUDED.consent_version, policy_url=EXCLUDED.policy_url,
            confirmed_at=NULL, restored=false
          WHERE lar_newsletter_opt_ins.restored OR
            (lar_newsletter_opt_ins.confirmed_at IS NULL AND lar_newsletter_opt_ins.subscribed_at <= $11)
        `,[id,email,language,subscribedAt,confirmationHash,expiresAt,consent,advertisingConsent,consentVersion,policyURL,cutoff]);
        return result.rowCount===1;
      },
      async confirm(digest,now){
        const result=await pool.query(`
          UPDATE lar_newsletter_opt_ins SET confirmed_at=$2, confirmation_hash=NULL, expires_at=NULL
          WHERE confirmation_hash=$1 AND expires_at>$2 AND NOT restored
        `,[digest,now]);
        return result.rowCount===1;
      },
      remove:id=>pool.query('DELETE FROM lar_newsletter_opt_ins WHERE id=$1',[id]),
      purge:now=>pool.query('DELETE FROM lar_newsletter_opt_ins WHERE confirmed_at IS NULL AND expires_at<=$1',[now]),
      async list(){
        const {rows}=await pool.query('SELECT id,email,language,confirmed_at FROM lar_newsletter_opt_ins WHERE confirmed_at IS NOT NULL AND NOT restored ORDER BY confirmed_at,email');
        return rows.map(({id,email,language,confirmed_at})=>({id,email,language,confirmedAt:confirmed_at.toISOString()}));
      }
    };
    return {pool,articles,newsletter,admins:state('admins'),carousel:state('carousel'),videoSettings:state('videoSettings'),analytics:state('analytics'),dating:state('dating'),telegram:state('telegram'),close};
  }catch(error){
    await close();
    throw error;
  }
}

module.exports={openPostgresPersistence};
