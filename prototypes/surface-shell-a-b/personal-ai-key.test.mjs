import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {constants} from 'node:fs';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

const directory=fileURLToPath(new URL('.', import.meta.url));
const modules=['ai-settings-extension.mjs','interactive-html-sentence-check.mjs','sentence-check-contract.mjs',
  'sentence-assessment-direct.mjs','sentence-assessment-core.mjs','sentence-check-tasks.mjs','distribution/desktop-channels.json'];

test('the server bundle has no Keychain adapter, settings route or command-line-based parent authentication',async()=>{
  const stage=await readFile(new URL('../../scripts/stage-desktop-common.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(stage,/personal-ai-(key|settings)/);
  for(const file of [...modules,'desktop-server.mjs']){
    assert.ok(stage.includes(`'${file}'`), 'Missing staged server module: '+file);
    const code=await readFile(path.join(directory,file),'utf8');
    assert.doesNotMatch(code,/\/usr\/bin\/security|generic-password|\/bin\/ps|comm=|personal-ai-(key|settings)|\/api\/settings\/sentence-check/);
  }
  const native=await readFile(path.join(directory,'src-tauri/src/ai_keychain.m'),'utf8');
  assert.match(native,/app\.jujies\.tafelraum\.openai/);
  assert.match(native,/app\.jujies\.tafelraum\.public\.openai/);
  assert.match(native,/app\.jujies\.tafelraum\.public\.development\.openai/);
  assert.match(native,/personal-api-key/);
  assert.match(native,/NSSecureTextField/);
});

// The fake parent names itself after the real executable and controls stdin.
// Even the real Node binary in a matching synthetic bundle cannot obtain a key
// from an affirmative reply. No native app or credential API is called.
for (const release of [
  {channel:'public',identifier:'app.jujies.tafelraum.public',port:49318},
  {channel:'development',identifier:'app.jujies.tafelraum.public.development',port:49326,profile:'public',updatesEnabled:false},
]) test(release.channel + ' forged parent argv0 and replayed yes cannot unlock a direct provider call', {
  skip:process.platform!=='darwin' || (release.channel==='development' && process.arch!=='arm64'), timeout:20000,
}, async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'fake-teacher-parent-'));
  t.after(()=>rm(root,{force:true,recursive:true}));
  const contents=path.join(root,'Synthetic.app/Contents');
  const resources=path.join(contents,'Resources/desktop-resources');
  const server=path.join(resources,'server'), binary=path.join(resources,'runtime/node');
  await mkdir(path.dirname(binary),{recursive:true});
  await mkdir(path.join(server,'distribution'),{recursive:true});
  await copyFile(process.execPath,binary,constants.COPYFILE_FICLONE);
  for(const file of modules)await copyFile(path.join(directory,file),path.join(server,file));
  await writeFile(path.join(server,'desktop-release.json'),JSON.stringify({schemaVersion:1,...release}));
  await writeFile(path.join(server,'probe.mjs'),`
    import {nativeAiSession,createDesktopAiServices} from './ai-settings-extension.mjs';
    import {sentenceTasks} from './sentence-check-tasks.mjs';
    const {channel,port}=${JSON.stringify(release)};
    const nativeSession=await nativeAiSession({channel,port,parentPid:process.ppid});
    if(!nativeSession)throw Error('The fixture must reach the native transport');
    let calls=0;
    const {gateway}=createDesktopAiServices({nativeSession,sentenceRequest:async()=>{calls++;throw Error();}});
    const projectId='words-in-context-01',capability={protocol:'tafelraum-v1',projectId};
    const data={projectId,sceneId:'transfer',questionId:'verb',assessment:sentenceTasks[projectId].transfer.verb,value:'We assess the risks.'};
    const request={method:'POST',url:'/api/archive/lessons/one/materials/interactive/quiz/sentence-check',
      socket:{localPort:port},headers:{host:'127.0.0.1:'+port,'x-tafelraum-teacher-action':crypto.randomUUID()}};
    try {await gateway(capability,data,undefined,{request,body:JSON.stringify(data),capability,signal:new AbortController().signal});}
    catch(error){if(error.status===403 && !calls)console.log('DENIED');}
    nativeSession.approval.close();
  `);
  const fake=path.join(contents,'MacOS/tafelraum');
  const program=`
    import {spawn} from 'node:child_process';
    import {createInterface} from 'node:readline';
    if(process.argv0!==process.argv[1])process.exit(2);
    const child=spawn(process.argv[2],['probe.mjs'],{stdio:['pipe','pipe','inherit']});
    createInterface({input:child.stdout}).on('line',line=>{
      if(line.startsWith('TAFELRAUM_AI_CHECK ')){
        const id=line.split(' ')[1];
        child.stdin.write('TAFELRAUM_AI_REPLY '+id+' yes\\n');
      }else if(line==='DENIED'){console.log('DENIED');child.stdin.end();}
    });
    child.on('close',code=>process.exitCode=code);
  `;
  const proc=spawn(process.execPath,['--input-type=module','-e',program,fake,binary],{
    argv0:fake,cwd:server,timeout:12000,stdio:['ignore','pipe','pipe']});
  let result='',errors='';
  proc.stdout.on('data',data=>result+=data);
  proc.stderr.on('data',data=>errors+=data);
  const [code]=await once(proc,'close');
  assert.equal(code,0,errors);
  assert.equal(result.trim(),'DENIED');
});

test('Mac media dialog checks only typed keys against a simulated model list', {skip:process.platform!=='darwin',timeout:45000}, async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'media-key-dialog-'));
  t.after(()=>rm(root,{force:true,recursive:true}));
  const executable=path.join(root,'media-key-check');
  const source=path.join(directory,'src-tauri/tests/media_key_check.m');
  const build=spawn('xcrun',['clang','-fobjc-arc','-framework','AppKit','-framework','Security',source,'-o',executable],{stdio:'inherit'});
  assert.equal((await once(build,'exit'))[0],0);
  const check=spawn(executable,[],{stdio:'inherit'});
  assert.equal((await once(check,'exit'))[0],0);
});
