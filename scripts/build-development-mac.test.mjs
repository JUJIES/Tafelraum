import test from 'node:test';
import assert from 'node:assert/strict';
import {developmentEnv} from './build-development-mac.mjs';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stageAssistantNotices} from './prepare-assistant-notices.mjs';

test('development drops release settings, secrets, inherited runtimes and compiler overrides', () => {
  const keys = ['APPLE_ID','GITHUB_TOKEN','TAURI_SIGNING_PRIVATE_KEY','TAURI_CONFIG','OPENAI_API_KEY',
    'RUSTC_WRAPPER','TAFELRAUM_LESSON_CHAT_RUNTIME_DIR'];
  const env = developmentEnv({HOME:tmpdir(), PATH:'/usr/bin', ...Object.fromEntries(keys.map(k => [k,'private']))});
  for (const key of keys) assert.equal(env[key], undefined);
  assert.match(env.CARGO_ENCODED_RUSTFLAGS,/--remap-path-prefix=/);
  assert.match(env.CARGO_TARGET_DIR,/development-target$/);
});

test('rejects unknown Codex source pins before any voice download', async t => {
  const dir = await mkdtemp(join(tmpdir(),'voice-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const voice = join(dir,'@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-resources/voice');
  await mkdir(voice,{recursive:true});
  await writeFile(join(voice,'manifest.json'), JSON.stringify({buildCommit:'cc8ab2ea5654c15673ca3095fee461c88429a0c3'}));
  await writeFile(join(voice,'sources.json'),'{}');
  await assert.rejects(stageAssistantNotices(dir,dir),/Review voice sources/);
});
