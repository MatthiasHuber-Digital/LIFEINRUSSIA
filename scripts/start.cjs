'use strict';

const {startInstance}=require('./instance.cjs');

startInstance().then(instance=>{
  console.log(instance.alreadyRunning?'Life in Russia is already running.':'Life in Russia started in the background.');
  console.log(`Website: ${instance.url}`);
  console.log(`Administrator: ${instance.url}/admin`);
  console.log('Stop it with: npm run site:stop');
}).catch(error=>{console.error(`Could not start the site: ${error.message}`);process.exitCode=1;});
