'use strict';

const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');

const ADMIN_PASSWORD_RULES='Use 10 to 256 characters, including an uppercase letter, a number, and a special character.';

function validAdminPassword(password){
  return typeof password==='string'&&password.length>=10&&password.length<=256&&
    /\p{Lu}/u.test(password)&&/\p{Nd}/u.test(password)&&/[\p{P}\p{S}]/u.test(password);
}

function fail(message,status=400){
  throw Object.assign(new Error(message),{status});
}

function publicAccount({id,name,email}){
  return {id,name,email};
}

function createAdminAccounts({dataDirectory,persistence,bootstrap}){
  const file=path.join(dataDirectory,'admin-accounts.json');
  const stored=persistence?persistence.initial:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
  if(stored&&(!Array.isArray(stored.accounts)||!stored.accounts.length))throw new Error('Invalid administrator accounts.');
  let accounts=stored?.accounts??[bootstrap()];
  let pending=Promise.resolve();

  function mutate(authorize,change){
    const operation=pending.then(async()=>{
      if(!authorize())fail('Authentication required',401);
      const {next,result}=change();
      const snapshot={accounts:next};
      if(persistence)await persistence.write(snapshot);
      else {
        fs.mkdirSync(dataDirectory,{recursive:true,mode:0o700});
        const temporary=file+'.'+crypto.randomUUID()+'.tmp';
        try{
          fs.writeFileSync(temporary,JSON.stringify(snapshot),{mode:0o600});
          fs.renameSync(temporary,file);
        }finally{
          fs.rmSync(temporary,{force:true});
        }
      }
      accounts=next;
      return result;
    });
    pending=operation.catch(()=>{});
    return operation;
  }

  function get(id){return accounts.find(account=>account.id===id);}
  function login(email,password){
    const account=accounts.find(item=>item.email===email.trim().toLowerCase());
    const hash=crypto.scryptSync(password,account?.salt??'missing-administrator',64);
    return crypto.timingSafeEqual(hash,account?Buffer.from(account.hash,'hex'):Buffer.alloc(64))?account:undefined;
  }
  function save(input,id,authorize){
    return mutate(authorize,()=>{
      const previous=id?get(id):undefined;
      if(id&&!previous)fail('Administrator not found.',404);
      const name=typeof input.name==='string'?input.name.trim():'';
      const loginName=input.username??input.email;
      const email=typeof loginName==='string'?loginName.trim().toLowerCase():'';
      if(!name||name.length>100)fail('Enter a name of up to 100 characters.');
      const validLoginName=/^[a-z0-9][a-z0-9._-]{0,63}$/.test(email)||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if(email.length>254||(!validLoginName&&email!==previous?.email))fail('Enter a valid username or email address.');
      if(accounts.some(account=>account.id!==id&&account.email===email))fail('An administrator already uses that sign-in name.',409);
      const password=input.password??'';
      if((password!==''||!previous)&&!validAdminPassword(password))fail(ADMIN_PASSWORD_RULES);
      const credentials=password?{salt:crypto.randomBytes(32).toString('hex')}:previous;
      const hash=password?crypto.scryptSync(password,credentials.salt,64).toString('hex'):previous.hash;
      const revision=!previous||password||email!==previous.email?crypto.randomUUID():previous.revision;
      const account={id:id??crypto.randomUUID(),name,email,salt:credentials.salt,hash,revision};
      if(previous?.mustChangePassword||password&&input.mustChangePassword===true)account.mustChangePassword=true;
      const next=previous?accounts.map(item=>item.id===id?account:item):[...accounts,account];
      return {next,result:publicAccount(account)};
    });
  }
  function changeTemporaryPassword(id,password,authorize){
    return mutate(authorize,()=>{
      const previous=get(id);
      if(!previous?.mustChangePassword)fail('No password change is pending.',403);
      if(!validAdminPassword(password))fail(ADMIN_PASSWORD_RULES);
      if(login(previous.email,password))fail('Choose a password different from the temporary password.');
      const salt=crypto.randomBytes(32).toString('hex');
      const account={...previous,salt,hash:crypto.scryptSync(password,salt,64).toString('hex'),revision:crypto.randomUUID(),mustChangePassword:false};
      return {next:accounts.map(item=>item.id===id?account:item),result:account};
    });
  }
  return {get,login,save,changeTemporaryPassword,list:()=>accounts.map(publicAccount)};
}

module.exports={createAdminAccounts,validAdminPassword,ADMIN_PASSWORD_RULES};
