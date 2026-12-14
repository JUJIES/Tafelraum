import {agentKitFormat, digest, verifyAgentKit} from './agent-kit-contract.mjs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

// Only a source server has the canonical generator. Packaged servers must
// have their own build pin, even if a complete older kit is present.
async function expectedManifestSha256(){
 if (import.meta.url.endsWith('/prototypes/surface-shell-a-b/agent-kit-server.mjs')) {
  const {collectAgentKit}=await import('../../scripts/prepare-agent-kit.mjs');
  const {files}=await collectAgentKit(fileURLToPath(new URL('../../',import.meta.url)));
  return digest(files.get('agent-kit.json'));
 }
 return (await readFile(new URL('./agent-kit.sha256',import.meta.url),'utf8')).trim();
}

export function createAgentKitMiddleware({kitRoot,manifestSha256}){
 return async function middleware(request,response,next){
  if(new URL(request.url??'/','http://local').pathname!=='/api/agent-kit')return next();
  const reply=(status,value)=>{response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(JSON.stringify(value));};
  const host=request.headers.host??'',origin=request.headers.origin;
  if(!/^(127\.0\.0\.1|localhost):\d+$/.test(host)||request.headers['x-tafelraum-agent']!=='1'
   ||(origin!==undefined&&origin!==`http://${host}`)||['cross-site','same-site'].includes(request.headers['sec-fetch-site']))return reply(403,{error:'Lokaler Agentzugriff nicht erlaubt.'});
  if(request.method!=='GET')return reply(405,{error:'Nur lesender Einstieg.'});
  try{
   const expected=manifestSha256 ?? await expectedManifestSha256();
   const {root,manifest,manifestSha256:actual}=await verifyAgentKit(kitRoot);
   if(actual!==expected)throw Error('Agentenpaket passt nicht zu diesem Build.');
   const appUrl=`http://${host}`;
   return reply(200,{protocol:agentKitFormat,appVersion:manifest.appVersion,revision:manifest.revision,appUrl,root,nodeBinary:process.execPath});
  }catch{return reply(503,{error:'Das Agentenpaket fehlt oder ist unvollständig. Ressourcen dieses Quellstands neu vorbereiten.'});}
 };
}
