'use strict';

const {stopInstance}=require('./instance.cjs');

stopInstance().then(result=>{
  if(result.stopped)console.log('Life in Russia stopped.');
  else if(result.stale)console.log('No matching site process is running. The stale instance record was removed; no other process was stopped.');
  else console.log('Life in Russia is already stopped.');
}).catch(error=>{console.error(`Could not stop the site: ${error.message}`);process.exitCode=1;});
