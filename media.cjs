'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const VARIANT_SIZES = [320, 640, 1280];
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const MEDIA_URL = /^\/media\/([a-f0-9-]{36})\/(320|640|1280)\.webp$/;
const LEGACY_URL = /^\/api\/uploads\/([a-f0-9-]{36})\.(?:png|jpg|webp)$/;

function mediaError(message, status = 400) {
  return Object.assign(new Error(message), {status});
}

function imageFormat(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'jpeg';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

async function syncDirectory(directory) {
  const handle = await fs.promises.open(directory, 'r');
  try { await handle.sync(); }
  finally { await handle.close(); }
}

async function writeDurably(file, data) {
  const handle = await fs.promises.open(file, 'wx', 0o600);
  try { await handle.writeFile(data); await handle.sync(); }
  finally { await handle.close(); }
}

async function stageOriginal(open, filename, closeSource) {
  const hash = crypto.createHash('sha256');
  const header = Buffer.alloc(12);
  let size = 0;
  const handle = await fs.promises.open(filename, 'wx', 0o600);
  let source;
  try {
    source = open();
    const input = source.iterator ? source.iterator({destroyOnReturn:false}) : source;
    for await (const chunk of input) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (size + bytes.length > MAX_BYTES) throw mediaError('Choose an image smaller than 5 MB.', 413);
      if (size < header.length) bytes.copy(header, size, 0, header.length - size);
      size += bytes.length;
      hash.update(bytes);
      await handle.writeFile(bytes);
    }
    const format = imageFormat(header);
    if (!format) throw mediaError('Choose a JPEG, PNG or WebP image.');
    await handle.sync();
    return {checksum:hash.digest('hex'), format, size};
  } finally {
    if (closeSource) source?.destroy();
    await handle.close();
  }
}

function publicMetadata(manifest) {
  const {imageId, imageChecksum, width, height, variants} = manifest;
  return {
    image: `/media/${imageId}/1280.webp`,
    imageId, imageChecksum, width, height,
    variants: variants.map(({image, width, height}) => ({image, width, height}))
  };
}

function createMediaStore({directory, maxPending = 8} = {}) {
  if (!directory) throw new Error('A media directory is required.');
  if (!Number.isInteger(maxPending) || maxPending < 1) throw new Error('Invalid media queue capacity.');
  // Lazy-load Sharp so a development server using the legacy store can still run without native dependencies.
  const sharp = require('sharp');
  const root = path.resolve(directory);
  const objects = path.join(root, 'objects');
  const checksums = path.join(root, 'checksums');
  const staging = path.join(root, 'staging');
  let worker = Promise.resolve();
  let pending = 0;

  function readManifest(imageId) {
    try { return JSON.parse(fs.readFileSync(path.join(objects, imageId, 'manifest.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }

  function lookup(url) {
    const match = typeof url === 'string' && url.match(MEDIA_URL);
    if (!match || !UUID.test(match[1])) return null;
    const manifest = readManifest(match[1]);
    if (!manifest?.variants.some(variant => variant.image === url)) return null;
    return publicMetadata(manifest);
  }

  async function resolve(url) {
    const match = typeof url === 'string' && url.match(MEDIA_URL);
    if (!match || !UUID.test(match[1])) return null;
    const [, imageId, size] = match;
    const folder = path.join(objects, imageId);
    try {
      const manifest = JSON.parse(await fs.promises.readFile(path.join(folder, 'manifest.json'), 'utf8'));
      const variant = manifest.variants.find(item => item.image === url);
      if (!variant) return null;
      const file = path.join(folder, size + '.webp');
      const stat = await fs.promises.stat(file);
      if (!stat.isFile() || stat.size !== variant.size) return null;
      return {...publicMetadata(manifest), file, type:'image/webp', size:variant.size, etag:variant.etag};
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function byChecksum(checksum) {
    try { return JSON.parse(await fs.promises.readFile(path.join(checksums, checksum), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }

  function imageProcessor(filename) {
    return sharp(filename, {limitInputPixels:MAX_PIXELS, failOn:'warning'});
  }

  async function processImage({temporary, original, id, reuseExisting}) {
    const {checksum, format} = original;
    const existing = await byChecksum(checksum);
    if (existing) {
      if (reuseExisting) return publicMetadata(existing);
      throw mediaError('This picture has already been uploaded.', 409);
    }
    const destination = path.join(objects, id);
    const existingId = readManifest(id);
    if (existingId && existingId.imageChecksum !== checksum) throw mediaError('A different image already uses this upload identifier.', 409);
    const checksumFile = path.join(checksums, checksum);
    if (existingId) {
      try { await fs.promises.link(path.join(destination, 'manifest.json'), checksumFile); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      await syncDirectory(checksums);
      return publicMetadata(existingId);
    }

    const filename = path.join(temporary, 'original');
    let input;
    try { input = await imageProcessor(filename).metadata(); }
    catch { throw mediaError('Choose a valid JPEG, PNG or WebP image under 40 megapixels.'); }
    if (input.format !== format || !input.width || !input.height || input.width * input.height > MAX_PIXELS || (input.pages || 1) > 1) {
      throw mediaError('Choose a still JPEG, PNG or WebP image under 40 megapixels.');
    }
    const maxEdge = Math.max(input.width, input.height);
    const variants = [];
    for (const size of VARIANT_SIZES) {
      if (size !== 1280 && size >= maxEdge) continue;
      let result;
      try {
        result = await imageProcessor(filename).autoOrient().resize({
          width:size, height:size, fit:'inside', withoutEnlargement:true
        }).webp({quality:82}).toBuffer({resolveWithObject:true});
      } catch {
        throw mediaError('The image could not be decoded.');
      }
      await writeDurably(path.join(temporary, size + '.webp'), result.data);
      variants.push({
        image: `/media/${id}/${size}.webp`,
        width:result.info.width, height:result.info.height, size:result.info.size,
        etag:'"' + crypto.createHash('sha256').update(result.data).digest('hex') + '"'
      });
    }
    const {width, height} = variants.at(-1);
    const manifest = {version:1, imageId:id, imageChecksum:checksum, width, height, original, variants};
    await writeDurably(path.join(temporary, 'manifest.json'), JSON.stringify(manifest));
    await syncDirectory(temporary);
    await fs.promises.rename(temporary, destination);
    await syncDirectory(objects);
    try {
      await fs.promises.link(path.join(destination, 'manifest.json'), checksumFile);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // Another process committed the same bytes. This directory has not been given to a caller.
      await fs.promises.rm(destination, {recursive:true});
      await syncDirectory(objects);
      if (reuseExisting) return publicMetadata(await byChecksum(checksum));
      throw mediaError('This picture has already been uploaded.', 409);
    }
    await syncDirectory(checksums);
    return publicMetadata(manifest);
  }

  async function ingest(open, {id, importMode = false, reuseExisting = importMode} = {}) {
    if (id !== undefined && (typeof id !== 'string' || !UUID.test(id))) throw new Error('Invalid legacy upload identifier.');
    if (pending >= maxPending) throw mediaError('The image worker is busy. Try again shortly.', 503);
    pending++;
    let temporary;
    try {
      await Promise.all([objects, checksums, staging].map(folder => fs.promises.mkdir(folder, {recursive:true, mode:0o700})));
      temporary = await fs.promises.mkdtemp(path.join(staging, 'upload-'));
      const original = await stageOriginal(open, path.join(temporary, 'original'), importMode);
      const job = worker.then(() => processImage({temporary, original, id:id || crypto.randomUUID(), reuseExisting}));
      worker = job.catch(() => {});
      return await job;
    } finally {
      try { if (temporary) await fs.promises.rm(temporary, {recursive:true, force:true}); }
      finally { pending--; }
    }
  }

  async function upload(req, {reuseExisting = false} = {}) {
    if (Number(req.headers?.['content-length']) > MAX_BYTES) throw mediaError('Choose an image smaller than 5 MB.', 413);
    return ingest(() => req, {reuseExisting});
  }

  async function importFile(file, {id} = {}) {
    return ingest(() => fs.createReadStream(file), {id, importMode:true});
  }

  async function importLegacyArticles(articles, legacyDataDirectory) {
    const imported = new Map();
    async function replacePhoto(photo) {
      const match = typeof photo.image === 'string' && photo.image.match(LEGACY_URL);
      if (!match || !UUID.test(match[1])) return photo;
      if (!imported.has(photo.image)) {
        const metadata = await importFile(path.join(legacyDataDirectory, 'uploads', path.basename(photo.image)), {id:match[1]});
        imported.set(photo.image, metadata);
      }
      return {...photo, ...imported.get(photo.image)};
    }
    const result = [];
    for (const article of articles) {
      const cover = await replacePhoto(article);
      const images = [];
      for (const photo of article.images || []) images.push(await replacePhoto(photo));
      if (article.video?.thumbnail && cover.image !== article.image) cover.video = {...article.video, thumbnail:cover.image};
      result.push(article.images ? {...cover, images} : cover);
    }
    return result;
  }

  return {upload, lookup, resolve, importFile, importLegacyArticles};
}

module.exports = {createMediaStore};
