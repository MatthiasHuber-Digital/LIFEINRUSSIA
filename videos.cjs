'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {Readable} = require('node:stream');
const {pipeline} = require('node:stream/promises');

const execute = promisify(execFile);
const MAX_UPLOAD_MB = 10240;
const DEFAULT_UPLOAD_MB = 500;
const VIDEO_URL = /^\/api\/videos\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/(video\.mp4|poster\.webp)$/;
const MOV_ATOMS = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip']);

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

function createVideoSettings({dataDirectory, persistence}) {
  const file = path.join(dataDirectory, 'video-settings.json');
  const isValid = value => Number.isInteger(value) && value >= 1 && value <= MAX_UPLOAD_MB;
  const stored = persistence ? persistence.initial : fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  let limitMB = isValid(stored?.limitMB) ? stored.limitMB : DEFAULT_UPLOAD_MB;
  let pending = Promise.resolve();
  const get = () => ({limitMB, maxLimitMB:MAX_UPLOAD_MB});

  function save(value) {
    if (!isValid(value)) fail(`Enter a whole number from 1 to ${MAX_UPLOAD_MB} MB.`);
    const updated = {limitMB:value};
    const write = pending.then(async () => {
      if (persistence) await persistence.write(updated);
      else {
        fs.mkdirSync(dataDirectory, {recursive:true, mode:0o700});
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
          fs.writeFileSync(temporary, JSON.stringify(updated), {mode:0o600});
          fs.renameSync(temporary, file);
        } finally { fs.rmSync(temporary, {force:true}); }
      }
      limitMB = value;
      return get();
    });
    pending = write.catch(() => {});
    return write;
  }
  return {get, save};
}

async function stageUpload(req, filename, limitMB) {
  const limit = limitMB * 1024 ** 2;
  const tooLarge = () => fail(`Choose a video no larger than ${limitMB} MB.`, 413);
  if (Number(req.headers['content-length']) > limit) tooLarge();
  const signature = Buffer.alloc(12);
  let size = 0;
  let demuxer;
  async function* chunks() {
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (size + bytes.length > limit) tooLarge();
      if (size < signature.length) {
        bytes.copy(signature, size, 0, signature.length - size);
        if (size + bytes.length >= signature.length) {
          if (MOV_ATOMS.has(signature.toString('ascii', 4, 8))) demuxer = 'mov';
          else if (signature.readUInt32BE(0) === 0x1a45dfa3) demuxer = 'matroska';
          else fail('Choose a valid MP4, MOV or WebM video.');
        }
      }
      size += bytes.length;
      yield bytes;
    }
  }
  await pipeline(Readable.from(chunks(), {objectMode:false}), fs.createWriteStream(filename, {mode:0o600}));
  if (!demuxer) fail('Choose a valid MP4, MOV or WebM video.');
  return demuxer;
}

async function runMediaTool(command, args, signal) {
  try {
    return await execute(command, args, {signal, timeout:60 * 60 * 1000, killSignal:'SIGKILL', maxBuffer:256 * 1024});
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error.code === 'ENOENT') fail('Video processing is unavailable. Install FFmpeg and FFprobe on the server.', 503);
    if (error.killed) fail('Video processing took too long. Try a shorter video.', 422);
    if (typeof error.code === 'number' || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      fail('The video could not be processed. Check that the file can play and try again.', 422);
    }
    throw error;
  }
}

function createVideoStore({directory}) {
  const staging = path.join(directory, 'staging');
  let busy = false;

  function lookup(src) {
    const match = typeof src === 'string' && src.match(VIDEO_URL);
    if (!match || match[2] !== 'video.mp4') return null;
    try { return JSON.parse(fs.readFileSync(path.join(directory, match[1], 'metadata.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }

  async function upload(req, limitMB, signal) {
    if (busy) fail('A video upload is already in progress. Try again shortly.', 503);
    busy = true;
    let temporary;
    try {
      await fs.promises.mkdir(staging, {recursive:true, mode:0o700});
      temporary = await fs.promises.mkdtemp(path.join(staging, 'upload-'));
      const input = path.join(temporary, 'input');
      const output = path.join(temporary, 'video.mp4');
      const demuxer = await stageUpload(req, input, limitMB);
      const ffmpeg = ['-nostdin', '-v', 'error', '-xerror', '-filter_threads', '2'];
      const inputOptions = ['-protocol_whitelist', 'file', '-threads', '2'];
      // Use display dimensions and even output sizes for square-pixel H.264.
      const fit = 'min(1,min(1920/(iw*sar),1080/ih))';
      const scale = `scale=w='max(2,trunc(iw*sar*${fit}/2)*2)':h='max(2,trunc(ih*${fit}/2)*2)',setsar=1`;
      await runMediaTool('ffmpeg', [...ffmpeg, ...inputOptions, '-f', demuxer, '-i', input,
        '-map', '0:V:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
        '-vf', scale,
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-maxrate', '8M', '-bufsize', '16M', '-pix_fmt', 'yuv420p', '-threads', '2',
        '-c:a', 'aac', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', output], signal);
      const {stdout} = await runMediaTool('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height:format=duration', '-of', 'json', output], signal);
      const probe = JSON.parse(stdout);
      const {width, height} = probe.streams?.[0] || {};
      const duration = Number(probe.format?.duration);
      if (!width || !height || !Number.isFinite(duration) || duration <= 0) fail('Choose a video with playable frames.', 422);
      const frame = path.join(temporary, 'frame.png');
      await runMediaTool('ffmpeg', [...ffmpeg, ...inputOptions, '-i', output,
        '-frames:v', '1', '-vf', "scale=w='min(1280,iw)':h=-2", '-update', '1', frame], signal);
      await require('sharp')(frame).webp({quality:82}).toFile(path.join(temporary, 'poster.webp'));
      const id = randomUUID();
      const video = {src:`/api/videos/${id}/video.mp4`, poster:`/api/videos/${id}/poster.webp`, width, height, duration};
      await Promise.all([input, frame].map(file => fs.promises.unlink(file)));
      await fs.promises.writeFile(path.join(temporary, 'metadata.json'), JSON.stringify(video), {mode:0o600});
      signal?.throwIfAborted();
      await fs.promises.rename(temporary, path.join(directory, id));
      temporary = undefined;
      return video;
    } finally {
      try { if (temporary) await fs.promises.rm(temporary, {recursive:true, force:true}); }
      finally { busy = false; }
    }
  }

  async function resolve(url) {
    const match = url.match(VIDEO_URL);
    if (!match) return null;
    const [, id, name] = match;
    const file = path.join(directory, id, name);
    try {
      const {size} = await fs.promises.stat(file);
      return {file, size, etag:`"${id}/${name}"`, type:name === 'video.mp4' ? 'video/mp4' : 'image/webp'};
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }

  return {lookup, upload, resolve};
}

module.exports = {createVideoSettings, createVideoStore};
