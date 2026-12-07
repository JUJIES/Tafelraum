import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {desktopReleaseIdentity, readDesktopRelease} from './desktop-release-config.mjs';

const app = new URL('../prototypes/surface-shell-a-b/', import.meta.url);
const config = JSON.parse(await readFile(new URL('src-tauri/tauri.lesson-chat-qa.conf.json', app), 'utf8'));
const channels = JSON.parse(await readFile(new URL('distribution/desktop-channels.json', app), 'utf8'));

test('lesson chat QA has a distinct macOS origin, identity and no updater or native key permission', async () => {
  const select = value => desktopReleaseIdentity('public', value, channels, {platform: 'darwin'});
  const release = select(config);
  assert.equal(release.channel, 'qa-lesson-chat');
  assert.equal(release.port, 49324);
  assert.equal(release.chatgptPort, 49325);
  const capability = config.app.security.capabilities[0];
  assert.deepEqual(capability.remote.urls, ['http://127.0.0.1:49324/*', 'http://127.0.0.1:49325/*']);
  assert.ok(!capability.permissions.includes('allow-manage-ai-connection'));
  for (const change of [
    value => { value.identifier = channels.personal.identifier; },
    value => { value.plugins['tafelraum-qa'].port = channels.personal.port; },
    value => { value.plugins['tafelraum-qa'].chatgptPort = value.plugins['tafelraum-qa'].port; },
    value => { value.app.security.capabilities[0].remote.urls.pop(); },
    value => { value.plugins.updater = {}; },
    value => { value.bundle.createUpdaterArtifacts = true; },
    value => { value.app.security.capabilities[0].remote.urls.push('http://127.0.0.1:49317/*'); },
  ]) {
    const changed = structuredClone(config);
    change(changed);
    assert.throws(() => select(changed));
  }
  assert.throws(() => desktopReleaseIdentity('public', config, channels, {platform: 'win32'}));
  if (process.platform === 'darwin') {
    assert.equal((await readDesktopRelease(fileURLToPath(new URL('../', import.meta.url)), config)).channel, 'qa-lesson-chat');
  }
});
