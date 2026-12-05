import {createDirectSentenceGateway as directGateway} from './sentence-assessment-direct.mjs';
import {readFile} from 'node:fs/promises';

import {object,validSentenceRequest,validSentenceResult} from './sentence-check-contract.mjs';
export {sentenceCheckCapability,validSentenceRequest,validSentenceResult} from './sentence-check-contract.mjs';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};

// Outside an authenticated desktop session both services remain unavailable,
// including when an HTML package declares a valid capability.
const unavailable = async () => fail(503, 'Teacher service unavailable.');
export function createDirectSentenceGateway(options) {
  return options?.consumeApproval && options.keyStore ? directGateway(options) : unavailable;
}

// Optional, private loopback companion; never credentials, URLs or free prompts from a package.
export function createVideoLabSentenceGateway({configPath,request=fetch,consumeApproval}={}){
  if(!consumeApproval)return unavailable;
  let pending=0;
  return async(capability,data,signal,context)=>{
    if(capability?.protocol!=='video-lab-v1'||!validSentenceRequest(data,capability.projectId))fail(400,'Invalid sentence check.');
    const body=JSON.stringify(data);
    if(pending>=2)fail(429,'Two sentences are already being checked. Try again shortly.');
    pending++;
    try{
      signal?.throwIfAborted();
      if(await consumeApproval(JSON.parse(body),context)!==true)fail(403,'Teacher approval required.');
      signal?.throwIfAborted();
      let config;
      try{config=JSON.parse(await readFile(configPath,'utf8'));}catch{fail(503,'AI check is not connected. Please ask your teacher.');}
      if(!object(config)||config.version!==1||!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(config.origin??'')||!Array.isArray(config.projects)||!config.projects.includes(capability.projectId))fail(503,'AI check is not enabled for this activity.');
      let origin;
      try{origin=new URL(config.origin).origin;}catch{fail(503,'Invalid companion configuration.');}
      signal?.throwIfAborted();
      const response=await request(origin+'/api/assessment',{method:'POST',redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(23000),...(signal?[signal]:[])]),headers:{'Content-Type':'application/json',Origin:origin},body});
      // Bound and validate the companion result; no arbitrary upstream payloads/errors.
      const reader=response.body?.getReader();let text='',size=0;
      if(!reader)fail(502,'AI check returned no feedback. Please try again.');
      const decoder=new TextDecoder();
      while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();fail(502,'AI check returned no usable feedback.');}text+=decoder.decode(value,{stream:true});}
      text+=decoder.decode();
      if(!response.ok)fail(response.status===409?409:response.status===429?429:503,response.status===409?'The task has changed. Please reload the activity.':'AI check is unavailable. Please check that Video Lab is running.');
      let result;try{result=JSON.parse(text);}catch{fail(502,'AI check returned no usable feedback.');}
      if(!validSentenceResult(result)||/sk-[a-zA-Z0-9_-]{16,}/.test(result.feedback))fail(502,'AI check returned no usable feedback.');
      return {correct:result.correct,feedback:result.feedback.trim()};
    }catch(error){if(error.status)throw error;fail(503,'AI check could not connect to Video Lab. Please try again.');}
    finally{pending--;}
  };
}

// Injected only for explicitly declared packages. Sandboxed code never fetches.
export function installSentenceCheckBridge(){
  const pending=new Map();
  window.tafelraumSentenceCheck={check(data,{signal}={}){
    return new Promise((resolve,reject)=>{
      const id=crypto.randomUUID();
      const finish=(error,result)=>{const item=pending.get(id);if(!item)return;pending.delete(id);clearTimeout(item.timer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve(result);};
      const cancel=()=>{parent.postMessage({type:'tafelraum:sentence-cancel',id},'*');finish(new Error('Sentence check cancelled.'));};
      if(signal?.aborted){reject(new Error('Sentence check cancelled.'));return;}
      pending.set(id,{finish,timer:setTimeout(()=>{parent.postMessage({type:'tafelraum:sentence-cancel',id},'*');finish(new Error('AI check is unavailable. Please try again.'));},50000)});
      signal?.addEventListener('abort',cancel,{once:true});
      parent.postMessage({type:'tafelraum:sentence-check',id,request:data},'*');
    });
  }};
  window.addEventListener('message',event=>{
    if(event.source!==parent||event.data?.type!=='tafelraum:sentence-result')return;
    const item=pending.get(event.data.id);if(!item)return;
    item.finish(event.data.error?new Error('AI check is unavailable. Please ask your teacher to check the connection.'):null,event.data.result);
  });
}
export function sentenceCheckBridgeScript(){return `<script>(${installSentenceCheckBridge.toString()})()</script>`;}
