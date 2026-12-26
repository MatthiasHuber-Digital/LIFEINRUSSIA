'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {startInstance,stopInstance,fingerprint}=require('../scripts/instance.cjs');
const ROOT=path.resolve(__dirname,'..');

function fixture(t) {
  const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'russia-instance-test-'));
  const options={dataDirectory,port:0};
  t.after(async()=>{
    try {await stopInstance(options);}
    finally {fs.rmSync(dataDirectory,{recursive:true,force:true});}
  });
  return {options,dataDirectory,metadata:path.join(dataDirectory,'server-instance.json')};
}

test('background start waits for readiness, persists identity, reuses instance and stops idempotently',async t=>{
  const f=fixture(t);
  const first=await startInstance(f.options);
  assert.equal(first.alreadyRunning,false);
  assert.ok(first.pid>0);assert.ok(first.port>0);
  assert.equal(first.url,`http://localhost:${first.port}`);
  const saved=JSON.parse(fs.readFileSync(f.metadata,'utf8'));
  assert.equal(saved.pid,first.pid);assert.equal(saved.fingerprint,fingerprint(first.pid));
  assert.match(saved.fingerprint,/server\.cjs --instance-token=/);
  const response=await fetch(`http://127.0.0.1:${first.port}/api/admin/session`);
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{authenticated:false});
  const second=await startInstance(f.options);
  assert.equal(second.alreadyRunning,true);assert.equal(second.pid,first.pid);assert.equal(second.port,first.port);
  assert.equal((await stopInstance(f.options)).stopped,true);
  assert.equal(fs.existsSync(f.metadata),false);
  assert.equal((await stopInstance(f.options)).alreadyStopped,true);
});

test('stale metadata pointing to an unrelated process never signals that process',async t=>{
  const f=fixture(t);
  const unrelated=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
  t.after(async()=>{if(unrelated.exitCode===null && unrelated.signalCode===null){unrelated.kill('SIGTERM');await once(unrelated,'exit');}});
  const originalFingerprint=fingerprint(unrelated.pid);
  fs.writeFileSync(f.metadata,JSON.stringify({version:1,root:ROOT,server:path.join(ROOT,'server.cjs'),pid:unrelated.pid,port:5173,token:'a'.repeat(48),fingerprint:originalFingerprint}));
  const result=await stopInstance(f.options);
  assert.equal(result.stale,true);assert.equal(result.stopped,false);
  assert.equal(fingerprint(unrelated.pid),originalFingerprint);
  assert.equal(fs.existsSync(f.metadata),false);
});

test('occupied ports fail without leaving instance metadata or a launcher lock',async t=>{
  const f=fixture(t);
  const occupied=http.createServer((req,res)=>res.end('unrelated'));
  await new Promise((resolve,reject)=>{occupied.once('error',reject);occupied.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>{occupied.closeAllConnections();occupied.close(resolve);}));
  await assert.rejects(startInstance({...f.options,port:occupied.address().port}),/EADDRINUSE|address already in use/);
  assert.equal(fs.existsSync(f.metadata),false);
  assert.equal(fs.existsSync(path.join(f.dataDirectory,'server-instance.lock')),false);
  assert.match(fs.readFileSync(path.join(f.dataDirectory,'server.log'),'utf8'),/address already in use|EADDRINUSE/);
  assert.equal(await (await fetch(`http://127.0.0.1:${occupied.address().port}`)).text(),'unrelated');
});

test('CLI start exits with a surviving background instance and CLI stop ends that instance',async t=>{
  const f=fixture(t);
  async function command(script) {
    const child=spawn(process.execPath,[path.join(ROOT,'scripts',script)],{cwd:ROOT,env:{...process.env,PORT:'0',LAR_DATA_DIRECTORY:f.dataDirectory},stdio:['ignore','pipe','pipe']});
    let output='';child.stdout.on('data',data=>{output+=data;});child.stderr.on('data',data=>{output+=data;});
    const [code]=await once(child,'exit');
    return {code,output};
  }
  const started=await command('start.cjs');
  assert.equal(started.code,0,started.output);assert.match(started.output,/started in the background/);
  const record=JSON.parse(fs.readFileSync(f.metadata,'utf8'));
  assert.ok(fingerprint(record.pid));
  assert.equal((await fetch(`http://127.0.0.1:${record.port}/`)).status,200);
  const stopped=await command('stop.cjs');
  assert.equal(stopped.code,0,stopped.output);assert.match(stopped.output,/stopped/);
  assert.equal(fs.existsSync(f.metadata),false);
});

test('process-inspection permission errors do not leave a launcher lock behind',async t=>{
  const f=fixture(t);
  const script=`
    const assert=require('node:assert/strict');
    const fs=require('node:fs');
    const path=require('node:path');
    require('node:child_process').execFileSync=()=>{const error=new Error('process inspection denied');error.code='EPERM';throw error;};
    const {startInstance}=require(${JSON.stringify(path.join(ROOT,'scripts/instance.cjs'))});
    startInstance({dataDirectory:process.env.LAR_DATA_DIRECTORY,port:0}).then(()=>{throw new Error('Unexpected successful start');}).catch(error=>{
      assert.match(error.message,/Cannot inspect process/);
      assert.equal(fs.existsSync(path.join(process.env.LAR_DATA_DIRECTORY,'server-instance.lock')),false);
      assert.equal(fs.existsSync(path.join(process.env.LAR_DATA_DIRECTORY,'server-instance.json')),false);
    });
  `;
  const child=spawn(process.execPath,['-e',script],{env:{...process.env,LAR_DATA_DIRECTORY:f.dataDirectory},stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',data=>{output+=data;});child.stderr.on('data',data=>{output+=data;});
  const [code]=await once(child,'exit');assert.equal(code,0,output);
});
