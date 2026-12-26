'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {startInstance, stopInstance} = require('./instance.cjs');

const directory = path.resolve(__dirname, '../.data/snapshot-20261221');
const options = {dataDirectory: directory, port: 5174};

async function main() {
  process.umask(0o077);
  if (process.argv[2] === 'stop') {
    const result = await stopInstance(options);
    console.log(result.stopped ? 'Snapshot stopped.' : 'Snapshot is already stopped.');
    return;
  }
  if (process.argv[2] !== 'start') throw new Error('Choose start or stop.');
  const media = path.join(directory, 'media');
  for (const file of ['articles.json', 'media/objects', 'media/videos']) {
    if (!fs.existsSync(path.join(directory, file))) {
      throw new Error('Missing local snapshot file or directory: ' + file);
    }
  }
  process.env.LAR_BIND_ADDRESS = '127.0.0.1';
  process.env.LAR_MEDIA_DIRECTORY = media;
  const instance = await startInstance(options);
  console.log('Life in Russia snapshot ' + instance.url);
  console.log('Administrator ' + instance.url + '/admin');
  console.log('Use Stop Snapshot.command to stop the server.');
  if (!process.argv.includes('--no-open')) {
    try { execFileSync('/usr/bin/open', [instance.url]); }
    catch { console.warn('Open the website address above in your browser.'); }
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
