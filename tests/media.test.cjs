'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {Readable} = require('node:stream');
const sharp = require('sharp');
const {createMediaStore} = require('../media.cjs');

async function mediaFixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'rave-media-'));
  t.after(() => fs.rm(directory, {recursive:true, force:true}));
  return {directory, store:createMediaStore({directory, ...options})};
}

function photo(width, height) {
  return sharp({create:{width, height, channels:3, background:'#123456'}}).png().toBuffer();
}

test('uploads hash bytes once, persist the original, and generate bounded display variants', async t => {
  const {directory, store} = await mediaFixture(t);
  const original = await photo(1500, 750);
  const result = await store.upload(Readable.from([original.subarray(0, 3), original.subarray(3)]));
  assert.match(result.image, /^\/media\/[a-f0-9-]{36}\/1280\.webp$/);
  assert.equal(result.imageChecksum, crypto.createHash('sha256').update(original).digest('hex'));
  assert.deepEqual(result.variants.map(({width, height}) => [width, height]), [[320,160],[640,320],[1280,640]]);
  assert.deepEqual(await fs.readFile(path.join(directory, 'objects', result.imageId, 'original')), original);
  assert.equal(await store.resolve(`/media/${result.imageId}/original`), null);
  assert.equal(await store.resolve('/media/../../etc/passwd'), null);
  const archived = createMediaStore({directory});
  assert.deepEqual(archived.lookup(result.variants[0].image), result);
  const file = await archived.resolve(result.variants[1].image);
  const metadata = await sharp(file.file).metadata();
  assert.deepEqual([metadata.format, metadata.width, metadata.height], ['webp', 640, 320]);
  assert.equal(file.size, (await fs.stat(file.file)).size);
  assert.match(file.etag, /^"[a-f0-9]{64}"$/);
  await assert.rejects(archived.upload(Readable.from([original])), {status:409});
  assert.deepEqual(await archived.upload(Readable.from([original]), {reuseExisting:true}), result);
  assert.deepEqual(await fs.readdir(path.join(directory, 'objects')), [result.imageId]);
  assert.deepEqual(await fs.readdir(path.join(directory, 'staging')), []);
});

test('invalid and excessive uploads leave no files behind and the worker keeps a bounded queue', async t => {
  const {directory, store} = await mediaFixture(t, {maxPending:1});
  const original = await photo(180, 90);
  let unblock;
  const blocked = new Promise(resolve => { unblock = resolve; });
  const first = store.upload(Readable.from((async function* () {
    await blocked;
    yield original;
  })()));
  await assert.rejects(store.upload(Readable.from([original])), {status:503});
  unblock();
  const result = await first;
  assert.deepEqual(result.variants, [{image:result.image, width:180, height:90}]);
  assert.equal(await store.resolve(result.image.replace('1280.webp','320.webp')), null);
  await assert.rejects(store.upload(Readable.from([Buffer.alloc(5 * 1024 * 1024 + 1)])), {status:413});
  const truncated = original.subarray(0, 20);
  await assert.rejects(store.upload(Readable.from([truncated])), {status:400});
  assert.deepEqual(await fs.readdir(path.join(directory, 'objects')), [result.imageId]);
  assert.deepEqual(await fs.readdir(path.join(directory, 'staging')), []);
});

test('legacy import preserves gallery metadata and is repeatable after restart', async t => {
  const {directory, store} = await mediaFixture(t);
  const legacy = await fs.mkdtemp(path.join(os.tmpdir(), 'rave-legacy-'));
  t.after(() => fs.rm(legacy, {recursive:true, force:true}));
  await fs.mkdir(path.join(legacy, 'uploads'));
  const id = crypto.randomUUID();
  const legacyFile = path.join(legacy, 'uploads', id + '.png');
  const original = await photo(250, 150);
  await fs.writeFile(legacyFile, original);
  const cover = {image:`/api/uploads/${id}.png`, imageAlt:'Alt', imageCaption:'Credit'};
  const second = {image:'assets/travel/moscow.jpg', imageCaption:'Another credit'};
  const article = {id:'original-id', status:'draft', ...cover, images:[cover,second]};
  const [record] = await store.importLegacyArticles([article], legacy);
  assert.equal(record.id, article.id);
  assert.equal(record.status, article.status);
  assert.equal(record.image, `/media/${id}/1280.webp`);
  assert.equal(record.imageCaption, cover.imageCaption);
  assert.equal(record.images[0].image, record.image);
  assert.equal(record.images[0].imageAlt, cover.imageAlt);
  assert.equal(record.images[1], second);
  assert.deepEqual(await fs.readFile(legacyFile), original);
  const reopened = createMediaStore({directory});
  assert.deepEqual(await reopened.importLegacyArticles([article],legacy), [record]);
  await assert.rejects(reopened.importFile(path.join(legacy,'absent.png')), {code:'ENOENT'});
});
