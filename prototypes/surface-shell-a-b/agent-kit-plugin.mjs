import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {digest} from './agent-kit-contract.mjs';
import {prepareAgentKit} from '../../scripts/prepare-agent-kit.mjs';
import {createAgentKitMiddleware} from './agent-kit-server.mjs';
const repository=fileURLToPath(new URL('../../',import.meta.url));
const kitRoot=fileURLToPath(new URL('./agent-kit/',import.meta.url));
export function agentKitPlugin(){
 const configure=async server=>{
  await prepareAgentKit(repository,kitRoot);
  const manifestSha256=digest(await readFile(new URL('./agent-kit/agent-kit.json',import.meta.url)));
  server.middlewares.use(createAgentKitMiddleware({kitRoot,manifestSha256}));
 };
 return {name:'tafelraum-agent-kit',configureServer:configure,configurePreviewServer:configure,
  async closeBundle(){await prepareAgentKit(repository,kitRoot);}};
}
