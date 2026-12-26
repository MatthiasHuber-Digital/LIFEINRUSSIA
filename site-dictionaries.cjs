'use strict';

const fs=require('node:fs');
const path=require('node:path');

function readDictionary(file,name){
 const script=fs.readFileSync(path.join(__dirname,'assets',file),'utf8').trim();
 const assignment=`window.${name} = `;
 const start=script.indexOf(assignment);
 if(start<0)throw new Error(`Missing dictionary ${name} in ${file}`);
 return JSON.parse(script.slice(start+assignment.length).replace(/;$/,''));
}

module.exports={readDictionary};
