import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {digest} from './agent-kit-contract.mjs';
import {prepareAgentKit} from '../../scripts/prepare-agent-kit.mjs';
import {createAgentKitMiddleware} from './agent-kit-server.mjs';
const repository=fileURLToPath(new URL('../../',import.meta.url));
const kitRoot=fileURLToPath(new URL('./agent-kit/',import.meta.url));
export function agentKitPlugin(){
 let manifestSha256;
 const configure=server=>{
  server.middlewares.use(createAgentKitMiddleware({kitRoot,manifestSha256}));
 };
 return {
  name:'tafelraum-agent-kit',
  async configResolved(){
   // Replace the staged kit before Vite starts watching it. Open directory
   // handles can prevent the atomic rename on Windows.
   await prepareAgentKit(repository,kitRoot);
   manifestSha256=digest(await readFile(new URL('./agent-kit/agent-kit.json',import.meta.url)));
  },
  configureServer:configure,
  configurePreviewServer:configure,
 };
}
