import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {stageLessonChatScripts} from './stage-desktop.mjs';

for (const personal of [true, false]) {
  test(`stage lesson chat scripts for ${personal ? 'personal use' : 'synthetic QA'}`, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lesson-chat-stage-'));
    t.after(() => rm(dir, {recursive: true, force: true}));
    await stageLessonChatScripts(dir, personal);
    const entries = new Set(await readdir(dir));
    for (const name of ['request-json.mjs', 'sandbox-check.mjs', 'codex-session.mjs', 'app-server.mjs']) {
      assert.ok(entries.has(name), name);
    }
    for (const name of ['fixtures', 'model-fixture.mjs', 'qa-provider.mjs', 'qa-lesson.mjs', 'start.mjs']) {
      assert.equal(entries.has(name), !personal, name);
    }
    assert.equal(entries.has('personal-preview.mjs'), personal);
  });
}
