'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn,execFileSync} = require('node:child_process');

const ROOT = path.resolve(__dirname,'..');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve,milliseconds));

function configuration(options={}) {
  const root = fs.realpathSync(options.rootDirectory || ROOT);
  const dataDirectory = path.resolve(options.dataDirectory || process.env.LAR_DATA_DIRECTORY || path.join(root,'.data'));
  const port = Number(options.port ?? process.env.PORT ?? 5173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be an integer between 0 and 65535.');
  fs.mkdirSync(dataDirectory,{recursive:true,mode:0o700});
  return {root,dataDirectory,port,server:path.join(root,'server.cjs'),record:path.join(dataDirectory,'server-instance.json'),lock:path.join(dataDirectory,'server-instance.lock'),log:path.join(dataDirectory,'server.log')};
}

function fingerprint(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid,0);
  } catch(error) {
    if(error.code==='ESRCH') return null;
    throw new Error(`Cannot verify process ${pid}: ${error.message}`);
  }
  try {
    const output=execFileSync('/bin/ps',['-ww','-p',String(pid),'-o','lstart=','-o','command='],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
    return output || null;
  } catch(error) {
    if(error.status===1 && !String(error.stderr || '').trim()) return null;
    throw new Error(`Cannot inspect process ${pid}: ${error.message}`);
  }
}

function readRecord(config) {
  try { return JSON.parse(fs.readFileSync(config.record,'utf8')); }
  catch(error) { if(error.code==='ENOENT')return null;if(error instanceof SyntaxError)return {};throw error; }
}

function belongsToSite(record,config) {
  if(!record || record.version!==1 || record.root!==config.root || record.server!==config.server || !Number.isSafeInteger(record.pid) || record.pid<=0 || record.pid===process.pid || !/^[a-f0-9]{48}$/.test(record.token || ''))return false;
  const current=fingerprint(record.pid);
  return Boolean(current && current===record.fingerprint && current.includes(`${config.server} --instance-token=${record.token}`));
}

async function withLock(config,operation) {
  const ownerFingerprint=fingerprint(process.pid);
  if(!ownerFingerprint)throw new Error('Could not verify the launcher process identity.');
  let descriptor;
  for(let attempt=0;attempt<2;attempt++) {
    try {
      descriptor=fs.openSync(config.lock,'wx',0o600);
      fs.writeFileSync(descriptor,JSON.stringify({pid:process.pid,fingerprint:ownerFingerprint}));
      break;
    } catch(error) {
      if(error.code!=='EEXIST') {
        if(descriptor!==undefined) {fs.closeSync(descriptor);fs.rmSync(config.lock,{force:true});}
        throw error;
      }
      let owner;
      try { owner=JSON.parse(fs.readFileSync(config.lock,'utf8')); }
      catch { throw new Error('An incomplete instance lock exists. Check that no start/stop is running, then remove .data/server-instance.lock.'); }
      if(owner.fingerprint && fingerprint(owner.pid)===owner.fingerprint)throw new Error('Another site start/stop operation is already running.');
      fs.rmSync(config.lock,{force:true});
    }
  }
  if(descriptor===undefined)throw new Error('Could not acquire the site instance lock.');
  try { return await operation(); }
  finally { fs.closeSync(descriptor);fs.rmSync(config.lock,{force:true}); }
}

function logTail(file) {
  try {return fs.readFileSync(file,'utf8').trim().split('\n').slice(-4).join('\n');}
  catch {return '';}
}

async function startInstance(options={}) {
  const config=configuration(options);
  return withLock(config,async()=>{
    const existing=readRecord(config);
    if(belongsToSite(existing,config))return {...existing,alreadyRunning:true};
    fs.rmSync(config.record,{force:true});
    const token=crypto.randomBytes(24).toString('hex');
    const log=fs.openSync(config.log,'a',0o600);
    fs.writeSync(log,`\n[${new Date().toISOString()}] Starting Life in Russia\n`);
    let child;
    try {
      child=spawn(process.execPath,[config.server,`--instance-token=${token}`],{cwd:config.root,detached:true,env:{...process.env,PORT:String(config.port),LAR_DATA_DIRECTORY:config.dataDirectory},stdio:['ignore',log,log,'ipc']});
    } finally {fs.closeSync(log);}
    try {
      const ready=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error(`The server did not become ready. See ${config.log}`)),options.timeout || 10000);
        function finish(callback,value) {clearTimeout(timer);child.removeListener('error',onError);child.removeListener('exit',onExit);child.removeListener('message',onMessage);callback(value);}
        function onError(error){finish(reject,error);}
        function onExit(code,signal){finish(reject,new Error(`Server exited before startup (${code ?? signal}). ${logTail(config.log)}`));}
        function onMessage(message){
          if(message?.type==='startup-error')finish(reject,new Error(message.message));
          else if(message?.type==='ready' && message.pid===child.pid && Number.isInteger(message.port) && message.port>0)finish(resolve,message);
        }
        child.once('error',onError);child.once('exit',onExit);child.on('message',onMessage);
      });
      const processFingerprint=fingerprint(child.pid);
      if(!processFingerprint || !processFingerprint.includes(`${config.server} --instance-token=${token}`))throw new Error('The started server identity could not be verified.');
      const record={version:1,root:config.root,server:config.server,pid:child.pid,port:ready.port,token,fingerprint:processFingerprint,startedAt:new Date().toISOString(),url:`http://localhost:${ready.port}`};
      const temporary=`${config.record}.${process.pid}.tmp`;
      try {fs.writeFileSync(temporary,JSON.stringify(record,null,2)+'\n',{mode:0o600});fs.renameSync(temporary,config.record);}
      finally {fs.rmSync(temporary,{force:true});}
      if(child.connected)child.disconnect();
      child.unref();
      return {...record,alreadyRunning:false};
    } catch(error) {
      if(child.exitCode===null && child.signalCode===null)child.kill('SIGTERM');
      if(child.connected)child.disconnect();
      child.unref();
      throw error;
    }
  });
}

async function stopInstance(options={}) {
  const config=configuration(options);
  return withLock(config,async()=>{
    const record=readRecord(config);
    if(!record)return {stopped:false,alreadyStopped:true};
    if(!belongsToSite(record,config)) {
      fs.rmSync(config.record,{force:true});
      return {stopped:false,stale:true};
    }
    // Recheck the complete start-time/command/token fingerprint immediately before signalling.
    if(belongsToSite(record,config)) {
      try {process.kill(record.pid,'SIGTERM');}
      catch(error){if(error.code!=='ESRCH')throw error;}
    }
    const deadline=Date.now()+4000;
    while(Date.now()<deadline && belongsToSite(record,config))await delay(50);
    if(belongsToSite(record,config)) {
      try {process.kill(record.pid,'SIGKILL');}
      catch(error){if(error.code!=='ESRCH')throw error;}
      const killDeadline=Date.now()+2000;
      while(Date.now()<killDeadline && belongsToSite(record,config))await delay(50);
    }
    if(belongsToSite(record,config))throw new Error('The site process did not stop. Its instance record was kept for a safe retry.');
    fs.rmSync(config.record,{force:true});
    return {stopped:true,pid:record.pid};
  });
}

module.exports={startInstance,stopInstance,fingerprint};
