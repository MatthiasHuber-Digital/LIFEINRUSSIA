'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {execFileSync, spawnSync} = require('node:child_process');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {once} = require('node:events');
const {createServer} = require('../server.cjs');
const {createPools} = require('../assets/carousel-model.js');
const gallery = require('../assets/article-gallery.js');
const sharp = require('sharp');

const password = 'Video-test-password!';
const draft = {title:'An original video article', category:'podcast', content:'An article with a single video and a custom thumbnail.', status:'draft'};
const hasFFmpeg = ['ffmpeg','ffprobe'].every(command => spawnSync(command, ['-version']).status === 0);

async function startServer(t, options) {
  const server = createServer({adminPassword:password, ...options});
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return (url, init) => fetch(`http://127.0.0.1:${server.address().port}${url}`, init);
}

function json(method, data, cookie) {
  return {method, body:JSON.stringify(data), headers:{'Content-Type':'application/json', ...(cookie?{cookie}:{})}};
}

async function signIn(request) {
  const login = await request('/api/admin/login', json('POST', {username:'admin@admin.ru', password}));
  assert.equal(login.status, 200);
  return login.headers.get('set-cookie').split(';')[0];
}

test('the persisted video limit applies both with and without a declared content length', async t => {
  const dataDirectory = await fs.mkdtemp(path.join(tmpdir(),'lar-video-limit-'));
  t.after(() => fs.rm(dataDirectory,{recursive:true,force:true}));
  const request = await startServer(t, {dataDirectory});
  assert.equal((await request('/api/admin/video-settings')).status, 401);
  assert.equal((await request('/api/admin/videos', {method:'POST',body:'video'})).status, 401);
  const cookie = await signIn(request);
  const headers = {cookie};
  const settings = '/api/admin/video-settings';
  assert.equal((await (await request(settings,{headers})).json()).limitMB,500);
  assert.equal((await request(settings,json('PUT',{limitMB:0},cookie))).status,400);
  assert.equal((await request(settings,json('PUT',{limitMB:1},cookie))).status,200);
  const bytes = Buffer.alloc(1024 ** 2 + 1);
  bytes.write('ftyp',4);
  for (const body of [bytes, (async function*(){yield bytes.subarray(0,1024 ** 2);yield bytes.subarray(-1);})()]) {
    const overLimit = await request('/api/admin/videos',{method:'POST',headers,body,duplex:'half'});
    assert.equal(overLimit.status,413);
    assert.match((await overLimit.json()).error,/1 MB/);
  }
  assert.equal((await request('/api/admin/videos',{method:'POST',headers,body:'This is a broken file.'})).status,400);
  assert.deepEqual(await fs.readdir(path.join(dataDirectory,'videos','staging')),[]);
  const restarted = await startServer(t, {dataDirectory});
  assert.equal((await (await restarted(settings,{headers:{cookie:await signIn(restarted)}})).json()).limitMB,1);
});

test('video articles use private staged media, seekable playback and a replaceable carousel thumbnail', {skip:!hasFFmpeg}, async t => {
  const dataDirectory = await fs.mkdtemp(path.join(tmpdir(),'lar-video-playback-'));
  t.after(() => fs.rm(dataDirectory,{recursive:true,force:true}));
  const videoDirectory = path.join(dataDirectory,'article-videos');
  const request = await startServer(t, {dataDirectory,videoDirectory});
  const cookie = await signIn(request);
  const options = {headers:{cookie}};
  const articles = '/api/admin/articles';
  const source = path.join(dataDirectory,'sample.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=15','-t','1','-c:v','libx264',source]);
  const upload = await request('/api/admin/videos',{...options,method:'POST',body:await fs.readFile(source)});
  assert.equal(upload.status,201);
  const {video} = await upload.json();
  assert.deepEqual([video.width,video.height,video.duration],[320,180,1]);
  const videoId = video.src.split('/')[3];
  assert.deepEqual((await fs.readdir(path.join(videoDirectory,videoId))).sort(),['metadata.json','poster.webp','video.mp4']);

  for(const path of [video.src,video.poster]) {
    assert.equal((await request(path)).status,404);
    assert.equal((await request(path,{...options,method:'HEAD'})).status,200);
  }
  assert.equal((await request(articles,json('POST',{...draft,video:[video,video]},cookie))).status,400);
  assert.equal((await request(articles,json('POST',{...draft,video,images:[{image:'assets/city.jpg'}]},cookie))).status,400);
  const created = await request(articles,json('POST',{...draft,video},cookie));
  assert.equal(created.status,201);
  let {article} = await created.json();
  const uri = `${articles}/${article.id}`;
  assert.equal((await request(video.src)).status,404);
  const published = {...draft,status:'published'};
  const updated = await request(uri,json('PUT',{...published,updatedAt:article.updatedAt},cookie));
  assert.equal(updated.status,200);
  ({article} = await updated.json());
  assert.equal(article.image,video.poster);
  const range = await request(video.src,{headers:{Range:'bytes=4-7'}});
  assert.equal(range.status,206);
  assert.equal(range.headers.get('accept-ranges'),'bytes');
  assert.match(range.headers.get('content-range'),/^bytes 4-7\/\d+$/);
  assert.equal(await range.text(),'ftyp');
  assert.equal((await request(video.src,{headers:{Range:'bytes=99999999-'}})).status,416);
  assert.equal((await request(video.poster)).headers.get('content-type'),'image/webp');

  const image = await sharp({create:{width:80,height:45,channels:3,background:'#10356a'}}).png().toBuffer();
  const custom = await request('/api/admin/uploads',{method:'POST',headers:{cookie,'Content-Type':'image/png'},body:image});
  assert.equal(custom.status,201);
  const {image:thumbnail} = await custom.json();
  const change = await request(uri,json('PUT',{...published,updatedAt:article.updatedAt,video:{src:video.src,thumbnail}},cookie));
  assert.equal(change.status,200);
  ({article} = await change.json());
  const {articles:catalog} = await (await request('/api/article-index?lang=en')).json();
  const card = createPools(catalog).flat().find(entry=>entry.id===article.id);
  assert.equal(card.image,thumbnail);
  assert.equal(card.video.src,video.src);
  assert.equal(article.publishedTimestamp,card.publishedTimestamp);
  assert.match(gallery.render(article,{language:'en'}),/<video [^>]*poster="\/api\/uploads\//);
  assert.equal((await request(thumbnail,{method:'HEAD'})).status,200);

  const restarted = await startServer(t,{dataDirectory,videoDirectory});
  const editor = await signIn(restarted);
  const reset = await restarted(uri,json('PUT',{...published,updatedAt:article.updatedAt,video:{src:video.src,thumbnail:null}},editor));
  assert.equal(reset.status,200);
  ({article} = await reset.json());
  assert.equal(article.image,video.poster);
  assert.equal((await restarted(thumbnail)).status,404);
  const memberArticle = await restarted(uri,json('PUT',{...published,category:'dating',updatedAt:article.updatedAt},editor));
  assert.equal(memberArticle.status,200);
  assert.equal((await restarted(video.src)).status,404);
  assert.equal((await restarted(video.poster)).status,404);
  assert.equal((await restarted(video.src,{method:'HEAD',headers:{cookie:editor}})).status,200);
});
