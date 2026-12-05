import {spawn} from 'node:child_process';

import channels from './distribution/desktop-channels.json' with {type:'json'};

// Only the native host supplies its verified release identity. Never derive it
// from request headers, archived content, an environment variable or a user setting.
function serviceFor(release) {
 if (release?.schemaVersion !== 1) return null;
 for (const lane of [channels.personal, channels.public]) {
  if (release.channel === lane.channel && release.identifier === lane.identifier && release.port === lane.port) {
   return lane.identifier + '.openai';
  }
 }
 return null;
}
export const supportsAiRelease = release => serviceFor(release) !== null;
const account='personal-api-key';
const fail=()=>{throw Object.assign(new Error('Der macOS-Schlüsselbund ist nicht erreichbar. Bitte erneut versuchen.'),{status:503});};
export const validApiKey=value=>typeof value==='string'&&/^sk-[a-zA-Z0-9_-]{16,}$/.test(value)&&value.length<=512;

// No shell, secret arguments, files, environment variables or console output.
// security's interactive mode receives the validated secret through a private pipe.
function runKeychain(args,input){
 return new Promise((resolve,reject)=>{
  const child=spawn('/usr/bin/security',args,{stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='',size=0,settled=false;
  const timer=setTimeout(()=>{child.kill();finish(new Error('Keychain timeout'));},15000);
  const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(new Error('Keychain unavailable')):resolve(value);};
  for(const [stream,name] of [[child.stdout,'out'],[child.stderr,'err']])stream.on('data',chunk=>{size+=chunk.length;if(size>8192){child.kill();finish(new Error('Oversized'));return;}if(name==='out')stdout+=chunk;else stderr+=chunk;});
  child.on('error',()=>finish(new Error('Keychain unavailable')));
  child.stdin.on('error',()=>{});
  child.on('close',code=>finish(null,{code,stdout,stderr}));
  child.stdin.end(input??'');
 });
}
export function createPersonalAiKeyStore({nativeRelease,platform=process.platform,run=runKeychain}={}){
 let queue=Promise.resolve();
 const service=serviceFor(nativeRelease);
 const supported=platform==='darwin' && service!==null;
 const exec=async(args,input)=>{if(!supported)fail();try{return await run(args,input);}catch{fail();}};
 const serialize=fn=>{const next=queue.then(fn);queue=next.catch(()=>{});return next;};
 return {
  async status(){
   if(!supported)return {supported:false,configured:false};
   const result=await exec(['find-generic-password','-s',service,'-a',account]);
   if(result.code!==0&&result.code!==44)fail();
   return {supported:true,configured:result.code===0};
  },
  async read(){
   const result=await exec(['find-generic-password','-s',service,'-a',account,'-w']);
   if(result.code===44)return '';
   if(result.code!==0||!validApiKey(result.stdout.trim()))fail();
   return result.stdout.trim();
  },
  save(value){return serialize(async()=>{
   if(!validApiKey(value))throw Object.assign(new Error('Bitte einen vollständigen OpenAI-API-Key eingeben.'),{status:400});
   const result=await exec(['-i'],`add-generic-password -U -s ${service} -a ${account} -w ${value}\n`);
   // Interactive security may exit zero even when the subcommand failed.
   if(result.code!==0||/returned -?\d+|SecKeychain|SecItem|Error:/i.test(result.stderr))fail();
   return {supported:true,configured:true};
  });},
  remove(){return serialize(async()=>{
   const result=await exec(['delete-generic-password','-s',service,'-a',account]);
   if(result.code!==0&&result.code!==44)fail();
   return {supported:true,configured:false};
  });}
 };
}
