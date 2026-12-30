import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, realpath, mkdir, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {withStudioTools} from './studio.mjs';
import {png} from './media-png-fixture.mjs';
import {playwrightModule} from './host-layout.mjs';

const sheet=png(12,6,{raw(bytes){
  for(let y=0;y<6;y++) for(let x=0;x<12;x++){
    const i=37*y+1+3*x;
    if (x%6===0 || x%6===5 || y===0 || y===5 || (x%6===2 && y===2)) bytes.fill(255,i,i+3);
  }
}});
const image={result:sheet.toString('base64')};
async function setup(t) {
  const root=await mkdtemp(join(await realpath(tmpdir()),'image-tools-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const workspace=join(root,'workspace');
  await mkdir(workspace);
  const controller=new AbortController();
  const saved=[];
  const attached=[{id:'img',data:image.result,type:'image/png'}];
  const context={attached,attachmentStaging:root,checkAccess:()=>true,
    async offerMaterial({files,title}) {
      saved.push(await readFile(join(files[0].root,files[0].path)));
      return {id:'image',kind:'image',title};
    }};
  const author=withStudioTools({}, {}, {}, workspace,null,context);
  const run=async args=>JSON.parse((await author.call('image_assets',args,controller.signal))[0].text);
  return {author,run,root,workspace,saved,context,signal:controller.signal,controller};
}

test('enlarged grid cells never sample pixels from the adjacent image',async t=>{
  const {run,workspace}=await setup(t);
  const stripes=png(120,60,{raw(bytes){
    const stride=1+120*3;
    for(let y=0;y<60;y++) bytes.fill(255,y*stride+1+60*3,(y+1)*stride);
  }});
  await writeFile(join(workspace,'grid.png'),stripes);
  const {files}=await run({action:'edit',paths:['grid.png'],columns:2,width:120});
  assert.deepEqual(files.map(file=>file.luminanceStdDev),[0,0]);
  assert.ok((await run({action:'compare',paths:files.map(file=>file.path)})).changed===120*120);
});

test('split, clear connected paper only, trim, rotate and recombine without changing source',async t=>{
  const {run,workspace,author}=await setup(t);
  const {files}=await run({attachment:'img',action:'edit',columns:2,clearBorder:0,trim:true,rotate:90,printWidthMm:25.4});
  assert.equal(files.length,2);
  assert.notEqual(files[0].path,files[1].path);
  for(const file of files) {
    assert.equal(file.width,4);
    assert.equal(file.ppi,4);
    assert.equal(file.sourceFrame.clear,20);
    assert.equal('png' in file,false);
    assert.equal((await readFile(join(workspace,file.path))).readUInt32BE(16),4);
  }
  const paths=files.map(f=>f.path);
  assert.equal((await run({action:'compare',paths})).changed,0);
  const grid=await run({action:'sheet',paths,columns:2,width:6,height:6,padding:1});
  assert.equal(grid.files[0].width,12);
  assert.equal(grid.files[0].sourceFrame.clear,40);
  assert.equal((await run({action:'inspect',attachment:'img'})).files[0].sourceFrame.clear,0);
  assert.deepEqual(author.toolCalls[0].args,{});
});

test('native images are turn-local, exact standalone offers, never read provider paths', async t=>{
  const {author,signal,saved,run,context}=await setup(t);
  await assert.rejects(author.receiveNativeImage({result:'bad',savedPath:'/tmp/other'},signal));
  await author.receiveNativeImage({...image,savedPath:'/tmp/other'},signal);
  const {files}=await run({action:'edit',generation:0,regions:[{x:0,y:1,width:3,height:4}]});
  assert.equal(files[0].height,4);
  assert.equal(await author.offerNativeImages(signal),1);
  assert.deepEqual(saved,[sheet]);
  context.checkAccess=()=>false;
  await assert.rejects(author.receiveNativeImage(image,signal));
  await assert.rejects(author.offerNativeImages(signal));
  assert.equal(saved.length,1);
});

test('explicit offers suppress native intermediates and invalid sources stay blocked', async t=>{
  const {author,signal,workspace,run,saved,controller}=await setup(t);
  await author.receiveNativeImage(image,signal);
  const {files}=await run({action:'edit',generation:1});
  await author.call('offer_material',{kind:'file',title:'Result',path:files[0].path},signal);
  assert.equal(await author.offerNativeImages(signal),0);
  assert.equal(saved.length,1);
  await symlink(join(workspace,files[0].path),join(workspace,'link.png'));
  for(const input of [{paths:['link.png']},{paths:['../private.png']},{attachment:'missing'},{generation:2},
    {generation:1,columns:99},{generation:1,attachment:'img'},{generation:1,width:100000}]) {
    await assert.rejects(run({action:'edit',...input}));
  }
  controller.abort();
  await assert.rejects(run({action:'edit',generation:0}));
});

test('extract original PDF raster and render complete page separately',async t=>{
  const {chromium}=await import(playwrightModule);
  const {run,workspace}=await setup(t);
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();
    await page.setContent('<img width="240" src="data:image/png;base64,'+image.result+'">Caption');
    await writeFile(join(workspace,'source.pdf'),await page.pdf({format:'A4'}));
  } finally {await browser.close();}
  const paths=['source.pdf'];
  const {files}=await run({action:'extract',paths});
  assert.equal(files[0].width,12);
  assert.equal(files[0].height,6);
  assert.equal((await run({action:'page',paths})).files[0].height,3508);
  await assert.rejects(run({action:'extract',paths,page:2}));
});

test('photo: fractional deskew, contact preview, perspective and invalid corners',async t=>{
  const {author,signal,run}=await setup(t);
  const corners=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  const options={action:'edit',attachment:'img',corners};
  const items=await author.call('image_assets',{...options,rotate:2.6,preview:true},signal);
  const [file]=JSON.parse(items[0].text).files;
  assert.equal(file.width,13);
  assert.equal(file.height,7);
  assert.deepEqual(file.previewSize,{width:13,height:7});
  assert.equal(Buffer.from(items[1].imageUrl.split(',')[1],'base64').readUInt32BE(16),13);
  assert.match(items[1].imageUrl,/^data:image\/png;base64,/);
  const [plain,identity]=await Promise.all([run({action:'edit',attachment:'img'}),run(options)]);
  assert.equal((await run({action:'compare',paths:[plain.files[0].path,identity.files[0].path]})).changed,0);
  await assert.rejects(run({...options,corners:[corners[1],corners[0],...corners.slice(2)]}),/konvexe/);
});

test('draft without a lesson can discover current attachment metadata without reading archive or exposing bytes',async t=>{
  const {author,signal}=await setup(t);
  const items=await author.call('lesson_context',{action:'list'},signal);
  assert.deepEqual(JSON.parse(items[0].text),[{id:'img',type:'image/png'}]);
});
