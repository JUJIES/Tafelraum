import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, success, put, lesson, chat, upload, note, bundle } from './sandbox.mjs';
import { createDesktopServer } from '../../prototypes/surface-shell-a-b/desktop-server.mjs';

async function failed(task, pattern) {
  const result = await task.done;
  assert.equal(result.code, 1, result.output + result.errors);
  if (pattern) assert.match(result.errors, pattern);
}
async function paused(job) {
  if (!(await job.ready)) throw Error((await job.done).errors);
  return job;
}
const scenario = (name, fn) => test(name, { timeout: 60000 }, () => fixture(fn));
const text = (root, name) => readFile(join(root, name), 'utf8');

scenario(
  'encrypted round trip, new session, old session refused, real desktop archive endpoints',
  async ({ root, archive, run }) => {
    const files = [note, chat, upload, lesson + '/.history/board/old.json', lesson + '/material/Example.pdf'];
    const originals = await Promise.all(files.map((p) => readFile(join(archive, p))));
    await success(run('backup'));
    const encrypted = await readFile(join(root, bundle));
    for (const name of [chat, 'private note', 'manifest.json', 'synthetic private conversation'])
      assert.ok(!encrypted.includes(name));
    await failed(run('backup'), /destination exists/);
    assert.deepEqual(await readFile(join(root, bundle)), encrypted);
    await put(archive, '_history/newer', 'after');
    await success(run('restore'));
    await success(run('recover'));
    assert.equal(await text(root, 'previous/_history/newer'), 'after');
    assert.equal(
      (await readdir(root)).filter((name) => name.startsWith('safety-') && name.endsWith('.tafelraum-backup'))
        .length,
      1,
    );
    assert.ok((await stat(join(archive, lesson, 'material/empty'))).isDirectory());
    await assert.rejects(stat(join(archive, '_private/lesson-agent/native-threads')), { code: 'ENOENT' });
    await failed(run('writer'), /stale session/);
    const writer = await paused(run('writer', { generation: await text(root, 'generation') }));
    try {
      for (const [i, p] of files.entries()) {
        assert.deepEqual(await readFile(join(archive, p)), originals[i]);
        assert.equal((await stat(join(archive, p))).mode & 0o777, 0o600);
      }
      await put(root, 'web/index.html', 'test');
      const server = await createDesktopServer({ archiveRoot: archive, webRoot: join(root, 'web') });
      try {
        const api = 'http://127.0.0.1:' + server.address().port + '/api/archive';
        const get = async (path) => {
          const res = await fetch(api + path, { headers: { 'X-Tafelraum-Lesson-Notes': '1' } });
          assert.equal(res.status, 200, path);
          return res.json();
        };
        assert.equal((await get('')).catalog.lessons.length, 1);
        assert.equal((await get('/lessons/lesson-start/lesson-notes')).text, 'private note');
        assert.equal((await get('/lessons/lesson-start/board')).elements[0].id, 'one');
        assert.equal((await get('/lessons/lesson-start/materials')).materials[0].path, 'Example.pdf');
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    } finally {
      writer.child.stdin.end();
      await success(writer);
    }
  },
);

scenario(
  'invalid password, damaged file, insufficient space, untouched original',
  async ({ root, archive, run }) => {
    const original = await text(archive, 'archive.json');
    await failed(run('backup', { quota: 1 }), /insufficient/);
    await success(run('backup'));
    await success(run('verify', { quota: 1 }));
    await failed(run('restore', { quota: 1 }), /insufficient/);
    await failed(run('restore', { secret: 'wrong-password-123' }));
    const content = await readFile(join(root, bundle));
    content[Math.floor(content.length / 2)] ^= 1;
    await put(root, bundle, content);
    await failed(run('restore'));
    await put(root, bundle, content.subarray(0, 120));
    await failed(run('restore'));
    assert.equal(await text(archive, 'archive.json'), original);
    assert.ok(!(await readdir(root)).includes('incoming'));
  },
);

scenario(
  'simultaneous jobs, cooperative writer and external modification',
  async ({ root, archive, run }) => {
    const active = await paused(run('writer'));
    await failed(run('backup'), /busy/);
    active.child.stdin.end();
    await success(active);
    const packing = await paused(run('backup', { pause: 'packing' }));
    await Promise.all(Array.from({ length: 12 }, () => failed(run('writer'), /busy/)));
    await failed(run('backup'), /busy/);
    await put(archive, '_history/new', 'unexpected');
    await put(root, 'resume', 'ok');
    await failed(packing, /source changed/);
    await rm(join(root, 'resume'));
    const verifying = await paused(run('backup', { pause: 'verify' }));
    const writer = await paused(run('writer'));
    await put(archive, '_history/new', 'later');
    writer.child.stdin.end();
    await success(writer);
    await put(root, 'resume', 'ok');
    await success(verifying);
    await success(run('restore'));
    assert.equal(await text(archive, '_history/new'), 'unexpected');
    assert.equal(await text(root, 'previous/_history/new'), 'later');
  },
);

scenario(
  'cancel, missing chat attachment, symlink, unclassified private data',
  async ({ root, archive, run }) => {
    const job = await paused(run('backup', { pause: 'stream' }));
    await put(root, 'cancel', 'stop');
    await failed(job, /cancelled/);
    await rm(join(root, 'cancel'));
    await symlink('archive.json', join(archive, 'linked'));
    await failed(run('backup'), /links/);
    await rm(join(archive, 'linked'));
    await put(archive, '_private/unknown/session', 'sensitive');
    await failed(run('backup'), /unknown private/);
    await rm(join(archive, '_private/unknown'), { recursive: true });
    await rm(join(archive, upload));
    await failed(run('backup'), /validation failed/);
    assert.ok(!(await readdir(root)).includes(bundle));
  },
);

async function kill(task) {
  await paused(task);
  task.child.kill('SIGKILL');
  assert.equal((await task.done).signal, 'SIGKILL');
}
for (const phase of ['stream', 'verify', 'publish']) {
  scenario('kill backup at ' + phase, async ({ root, run }) => {
    await kill(run('backup', { pause: phase }));
    await success(run('recover'));
    assert.ok(!(await readdir(root)).some((name) => name === bundle || name.startsWith('writing-')));
  });
}
for (const phase of [
  'stream',
  'safety',
  'ready',
  'journal',
  'old-moved',
  'new-live',
  'generation',
  'committed',
]) {
  scenario('kill restore at ' + phase, async ({ root, archive, run }) => {
    await success(run('backup'));
    await put(archive, '_history/new', 'post-backup');
    await put(archive, lesson + '/board/scene.json', { elements: [{ id: 'later' }] });
    await kill(run('restore', { pause: phase }));
    await success(run('recover'));
    await success(run('recover'));
    const committed = phase === 'committed';
    assert.equal((await text(root, 'generation')) !== 'initial', committed);
    assert.equal(
      JSON.parse(await text(archive, lesson + '/board/scene.json')).elements[0].id,
      committed ? 'one' : 'later',
    );
    assert.equal(await text(committed ? join(root, 'previous') : archive, '_history/new'), 'post-backup');
    assert.ok(!(await readdir(root)).some((name) => name === 'incoming' || name === 'restoring'));
  });
}

scenario('a new external change after the safety copy prevents switching', async ({ root, archive, run }) => {
  await success(run('backup'));
  const ready = await paused(run('restore', { pause: 'ready' }));
  await failed(run('writer'), /busy/);
  await put(archive, '_history/last-minute', 'accepted');
  await put(root, 'resume', 'ok');
  await failed(ready, /archive changed/);
  assert.equal(await text(archive, '_history/last-minute'), 'accepted');
  assert.equal(await text(root, 'generation'), 'initial');
});

scenario(
  'second process death in rollback, restart before initializing desktop',
  async ({ archive, root, run }) => {
    await success(run('backup'));
    await put(archive, '_history/last-minute', 'accepted');
    await kill(run('restore', { pause: 'new-live' }));
    await failed(run('writer'), /stale session/);
    await kill(run('recover', { pause: 'rolling-back' }));
    await success(run('recover'));
    assert.equal(await text(archive, '_history/last-minute'), 'accepted');
    assert.equal(await text(root, 'generation'), 'initial');
  },
);

scenario(
  'atomic desktop catalog replacement is detected before opening the catalog',
  async ({ root, archive, run }) => {
    await put(root, 'web/index.html', 'test');
    const server = await createDesktopServer({ archiveRoot: archive, webRoot: join(root, 'web') });
    const api = 'http://127.0.0.1:' + server.address().port + '/api/archive';
    const packing = await paused(run('backup', { pause: 'stream' }));
    try {
      const { catalog } = await (await fetch(api)).json();
      catalog.lessons[0].title = 'Parallel';
      const response = await fetch(api, { method: 'PUT', body: JSON.stringify({ catalog }) });
      assert.equal(response.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await put(root, 'resume', 'ok');
    }
    await failed(packing, /source replaced/);
    assert.equal(JSON.parse(await text(archive, 'archive.json')).catalog.lessons[0].title, 'Parallel');
    assert.ok(!(await readdir(root)).includes(bundle));
  },
);

scenario('cancel just before swap and ignore cancellation during swap', async ({ root, archive, run }) => {
  await success(run('backup'));
  await put(archive, '_history/last-minute', 'accepted');
  const ready = await paused(run('restore', { pause: 'ready' }));
  await put(root, 'cancel', 'ok');
  await failed(ready, /cancelled/);
  assert.equal(await text(archive, '_history/last-minute'), 'accepted');
  await rm(join(root, 'cancel'));
  const swap = await paused(run('restore', { pause: 'old-moved' }));
  await put(root, 'cancel', 'ok');
  await success(swap);
  assert.equal(await text(root, 'previous/_history/last-minute'), 'accepted');
  assert.notEqual(await text(root, 'generation'), 'initial');
});

scenario(
  'a new profile restores the single file and the rescue copy independently',
  async ({ root, archive, secret, run }) => {
    await put(archive, '_history/source-only', 'original');
    await success(run('backup'));
    await fixture(async (target) => {
      await put(target.archive, '_history/target-only', 'rescue');
      await put(target.root, bundle, await readFile(join(root, bundle)));
      await failed(target.run('verify'));
      await success(target.run('restore', { secret }));
      assert.equal(await text(target.archive, '_history/source-only'), 'original');
      assert.equal(await text(target.archive, chat), await text(archive, chat));
      await assert.rejects(stat(join(target.archive, '_history/target-only')), { code: 'ENOENT' });
      const rescue = (await readdir(target.root)).find(
        (name) => name.startsWith('safety-') && name.endsWith('.tafelraum-backup'),
      );
      await fixture(async (other) => {
        await put(other.root, bundle, await readFile(join(target.root, rescue)));
        await failed(other.run('verify', { secret }));
        await success(other.run('restore', { secret: target.rescue }));
        assert.equal(await text(other.archive, '_history/target-only'), 'rescue');
        await assert.rejects(stat(join(other.archive, '_history/source-only')), { code: 'ENOENT' });
      });
    });
  },
);

scenario(
  'reject a bad new catalogue after activation and roll back immediately',
  async ({ root, archive, run }) => {
    await success(run('backup'));
    await put(archive, '_history/local', 'unchanged');
    const restore = await paused(run('restore', { pause: 'new-live' }));
    await put(archive, 'archive.json', 'invalid');
    await put(root, 'resume', 'ok');
    await failed(restore, /archive validation failed/);
    assert.equal(await text(archive, '_history/local'), 'unchanged');
    assert.equal(await text(root, 'generation'), 'initial');
    await success(run('recover'));
  },
);

scenario('loss of temporary output before verification leaves no published backup', async ({ root, run }) => {
  const backup = await paused(run('backup', { pause: 'verify' }));
  const pending = (await readdir(join(root, '.lab-work'))).find((name) => name.startsWith('writing-'));
  await rm(join(root, '.lab-work', pending));
  await put(root, 'resume', 'ok');
  await failed(backup);
  assert.ok(!(await readdir(root)).includes(bundle));
});

if (process.platform === 'darwin') {
  const clean = async (root) => assert.deepEqual(await readdir(join(root, '.lab-work')), ['owner']);
  scenario(
    'APFS isolates later edits while the encrypted stream is still pending',
    async ({ root, archive, run }) => {
      const pdf = lesson + '/material/Example.pdf';
      const board = lesson + '/board/scene.json';
      const files = [board, pdf, chat, note, upload];
      const before = await Promise.all(files.map((name) => readFile(join(archive, name))));
      const job = await paused(run('backup-clone', { pause: 'detached' }));
      try {
        const snapshot = (await readdir(join(root, '.lab-work'))).find((name) =>
          name.startsWith('snapshot-'),
        );
        assert.equal((await stat(join(root, '.lab-work', snapshot))).mode & 0o777, 0o700);
        assert.notEqual(
          (await stat(join(root, '.lab-work', snapshot, pdf))).ino,
          (await stat(join(archive, pdf))).ino,
        );
        await assert.rejects(
          stat(join(root, '.lab-work', snapshot, '_private/lesson-agent/native-threads')),
          {
            code: 'ENOENT',
          },
        );
        await failed(run('restore'), /busy/);
        const writer = await paused(run('writer'));
        try {
          await put(archive, board, { elements: [{ id: 'later' }] });
          await put(archive, pdf, 'changed');
          await put(archive, chat, { messages: [{ text: 'after' }] });
          await rm(join(archive, upload));
          await rm(join(archive, note));
          await put(archive, '_history/later', 'new');
        } finally {
          writer.child.stdin.end();
          await success(writer);
        }
      } finally {
        await put(root, 'resume', 'ok');
      }
      await success(job);
      await clean(root);
      await success(run('restore'));
      for (const [index, name] of files.entries())
        assert.deepEqual(await readFile(join(archive, name)), before[index]);
      await assert.rejects(stat(join(archive, '_history/later')), { code: 'ENOENT' });
      assert.equal(await text(root, 'previous/' + pdf), 'changed');
    },
  );

  scenario(
    'APFS holds writer guard through the last comparison, refuses an external change',
    async ({ root, archive, run }) => {
      const job = await paused(run('backup-clone', { pause: 'cloned' }));
      try {
        await failed(run('writer'), /busy/);
        await put(archive, '_history/parallel', 'changed');
      } finally {
        await put(root, 'resume', 'ok');
      }
      await failed(job, /source changed during clone/);
      await clean(root);
      await assert.rejects(stat(join(root, bundle)), { code: 'ENOENT' });
    },
  );

  for (const phase of ['files', 'cloned', 'detached', 'stream']) {
    scenario('APFS restart removes private scratch after kill at ' + phase, async ({ root, run }) => {
      await kill(run('backup-clone', { pause: phase }));
      await success(run('recover'));
      await clean(root);
      await assert.rejects(stat(join(root, bundle)), { code: 'ENOENT' });
    });
  }
  scenario('APFS cancellation and space check never publish partial data', async ({ root, run }) => {
    await failed(run('backup-clone', { quota: 1 }), /insufficient/);
    const job = await paused(run('backup-clone', { pause: 'detached' }));
    await put(root, 'cancel', 'stop');
    await failed(job, /cancelled/);
    await clean(root);
    await assert.rejects(stat(join(root, bundle)), { code: 'ENOENT' });
  });
}

scenario(
  'real desktop host holds lease, rejects stale windows and drains concurrent saves',
  async ({ root, run, archive }) => {
    await put(root, 'web/index.html', 'test');
    const open = async (generation = 'initial') => {
      const host = await paused(run('host', { generation }));
      const api = 'http://127.0.0.1:' + host.port + '/api/archive';
      return {
        host,
        request: (path, body, revision, session = generation) =>
          fetch(api + path, {
            method: body ? (path.endsWith('links') ? 'POST' : 'PUT') : 'GET',
            headers: {
              'X-Lab-Generation': session,
              'X-Tafelraum-Lesson-Notes': '1',
              ...(revision && { 'If-Match': revision }),
            },
            body: body && JSON.stringify(body),
          }),
      };
    };
    const { host, request } = await open();
    const base = '/lessons/lesson-start/';
    try {
      await failed(run('backup'), /busy/);
      await failed(run('host'), /busy/);
      const board = await request(base + 'board');
      const note = await (await request(base + 'lesson-notes')).json();
      const { catalog } = await (await request('')).json();
      catalog.lessons[0].title = 'Parallel';
      const results = await Promise.all([
        request('', { catalog }),
        request(base + 'lesson-notes', { text: 'saved' }, note.revision),
        request(base + 'board', { elements: [{ id: 'changed' }] }, board.headers.get('etag')),
        request(base + 'materials/links', { url: 'https://example.org/lesson' }),
        ...Array.from({ length: 8 }, () => request('', { catalog }, null, 'obsolete')),
      ]);
      assert.deepEqual(
        results.map((r) => r.status),
        [200, 200, 200, 201, ...Array(8).fill(409)],
      );
    } finally {
      host.child.stdin.end();
      await success(host);
    }
    await success(run('backup'));
    const active = await open();
    try {
      await success(run('verify'));
      await failed(run('restore'), /busy/);
    } finally {
      await kill(active.host);
    }
    await success(run('restore'));
    await failed(run('host'), /stale session/);
    const fresh = await open(await text(root, 'generation'));
    try {
      assert.equal((await fresh.request('', null, null, 'initial')).status, 409);
      assert.equal((await (await fresh.request(base + 'lesson-notes')).json()).text, 'saved');
      assert.equal(JSON.parse(await text(archive, lesson + '/board/scene.json')).elements[0].id, 'changed');
    } finally {
      fresh.host.child.stdin.end();
      await success(fresh.host);
    }
  },
);

scenario(
  'invalid live catalog retained, missing archive and repeated restore',
  async ({ root, run, archive, secret }) => {
    await success(run('backup'));
    await put(archive, 'archive.json', 'damaged secret');
    await success(run('verify'));
    await failed(run('restore', { rescue: secret }), /independent/);
    await success(run('restore'));
    assert.equal(await text(root, 'previous/archive.json'), 'damaged secret');
    await success(run('restore'));
    const keep = (await readdir(root)).find((name) => name.startsWith('retained-'));
    assert.equal(await text(root, keep + '/archive.json'), 'damaged secret');
    await rm(archive, { recursive: true });
    await success(run('verify'));
    await kill(run('restore', { pause: 'new-live' }));
    await failed(run('recover'), /validation failed/);
    await assert.rejects(stat(archive), { code: 'ENOENT' });
    await success(run('restore'));
    await success(run('recover'));
  },
);
scenario('legacy roster, links, worksheet history, HTML package and removals', async ({ archive, run }) => {
  const timestamp = new Date().toISOString();
  const dates = { createdAt: timestamp, updatedAt: timestamp };
  await put(archive, '_private/student-notes/classes/class-start.json', {
    schemaVersion: 1,
    classId: 'class-start',
    students: [{ id: 'a', displayName: 'Synthetic', archivedAt: null, ...dates }],
  });
  await put(archive, note, {
    schemaVersion: 1,
    lessonId: 'lesson-start',
    classId: 'class-start',
    notes: [{ studentId: 'a', text: 'ok', ...dates }],
    scheduledForAtFirstNote: null,
  });
  const material = lesson + '/material/';
  await put(archive, '.material-removals.json', { schemaVersion: 1, removals: [] });
  await put(archive, '.history/worksheet-styles/old.json', { example: true });
  await put(archive, material + 'links.json', {
    schemaVersion: 1,
    links: [{ id: 'link', title: 'Example', url: 'https://example.org' }],
  });
  await put(archive, material + 'interaktiv/quiz/manifest.json', {
    format: 'tafelraum-interactive-html',
    schemaVersion: 1,
    id: 'quiz',
    title: 'Quiz',
    entry: 'index.html',
  });
  await put(archive, material + 'interaktiv/quiz/index.html', '<html>Test</html>');
  await put(archive, lesson + '/board/scene.json', {
    elements: ['interaktiv/quiz', '@links/link'].map((p) => ({
      customData: { archiveMaterialPath: material + p },
    })),
  });
  await success(run('backup-auto'));
  await rm(archive, { recursive: true });
  await success(run('restore'));
  await stat(join(archive, '.history/worksheet-styles/old.json'));
  await stat(join(archive, '.material-removals.json'));
  await rm(join(archive, material + 'links.json'));
  await failed(run('recover'), /validation failed/);
});
scenario(
  'foreign scratch names survive cleanup even with a corrupt catalog',
  async ({ root, run, archive }) => {
    await put(root, 'writing-other', 'keep');
    await put(root, 'snapshot-other/x', 'keep');
    await kill(run('backup-clone', { pause: 'detached' }));
    await put(archive, 'archive.json', 'invalid');
    await failed(run('recover'));
    assert.deepEqual(await readdir(join(root, '.lab-work')), ['owner']);
    assert.equal(await text(root, 'writing-other'), 'keep');
    assert.equal(await text(root, 'snapshot-other/x'), 'keep');
  },
);
scenario('unsupported clone falls back explicitly', async ({ archive, run }) => {
  await put(archive, lesson + '/material/big.mp4', Buffer.alloc(9 << 20));
  assert.match(
    (await success(run('backup-auto', { fault: 'unsupported' }))).output,
    /fallback unsupported\nstrategy direct/,
  );
});
for (const fault of [
  'file-sync',
  'publish-write',
  'publish-sync',
  'extract-sync',
  'swap-sync',
  'commit-sync',
]) {
  scenario('I/O failure ' + fault, async ({ root, archive, run }) => {
    const restore = /extract|swap|commit/.test(fault);
    const uncertain = /publish-sync|commit-sync/.test(fault);
    if (restore) {
      await success(run('backup'));
      await put(archive, '_history/later', 'local');
    }
    await failed(
      run(restore ? 'restore' : 'backup', { fault }),
      uncertain ? /durability uncertain/ : /simulated I\/O/,
    );
    await success(run('recover'));
    if (restore) {
      assert.equal((await text(root, 'generation')) === 'initial', !uncertain);
      assert.equal(await text(uncertain ? join(root, 'previous') : archive, '_history/later'), 'local');
    }
    if (restore || uncertain) await success(run('verify'));
    else await assert.rejects(stat(join(root, bundle)), { code: 'ENOENT' });
  });
}

scenario('isolated extraction works without catalog, never overwrites', async ({ archive, root, run }) => {
  await success(run('backup'));
  await rm(join(archive, 'archive.json'));
  await success(run('extract'));
  await failed(run('extract'), /destination exists/);
  await assert.rejects(stat(join(archive, 'archive.json')), { code: 'ENOENT' });
  assert.equal(await text(root, 'isolated/' + chat), await text(archive, chat));
  await success(run('restore'));
  await success(run('recover'));
});
scenario('loss of rescue output never replaces a healthy original', async ({ archive, run }) => {
  await success(run('backup'));
  await put(archive, '_history/pending', 'safe');
  await failed(run('restore', { fault: 'publish-write' }), /simulated/);
  assert.equal(await text(archive, '_history/pending'), 'safe');
});
scenario(
  'bad legacy note and chat context are rejected without leaking content',
  async ({ archive, run }) => {
    const original = await text(archive, note);
    await put(archive, note, { schemaVersion: 1, lessonId: 'lesson-start', classId: 'class-start' });
    await failed(run('backup'), /validation failed/);
    await put(archive, note, original);
    const key = 'a'.repeat(64);
    await put(archive, '_private/lesson-agent/' + key + '/context-' + key + '.json', {
      data: 'secret-string',
    });
    const result = await run('backup').done;
    assert.equal(result.code, 1);
    assert.doesNotMatch(result.errors + result.output, /secret-string/);
  },
);

scenario('lost rollback tree blocks startup and never relabels incoming data', async ({ root, run }) => {
  await success(run('backup'));
  await kill(run('restore', { pause: 'new-live' }));
  const { rename } = await import('node:fs/promises');
  await rename(join(root, 'previous'), join(root, 'displaced'));
  await failed(run('recover'), /missing rollback/);
  await failed(run('host'), /stale session/);
  await rename(join(root, 'displaced'), join(root, 'previous'));
  await success(run('recover'));
});
scenario(
  'real desktop resumes during detached packing, later edits stay local',
  async ({ root, archive, run }) => {
    await put(root, 'web/index.html', 'test');
    const job = await paused(run('backup-auto', { pause: 'detached' }));
    try {
      const host = await paused(run('host'));
      try {
        const api = 'http://127.0.0.1:' + host.port + '/api/archive';
        const headers = { 'X-Lab-Generation': 'initial' };
        const { catalog } = await (await fetch(api, { headers })).json();
        catalog.lessons[0].title = 'Only live';
        assert.equal(
          (await fetch(api, { headers, method: 'PUT', body: JSON.stringify({ catalog }) })).status,
          200,
        );
        await put(root, 'resume', 'ok');
        await success(job);
      } finally {
        host.child.stdin.end();
        await success(host);
      }
    } finally {
      await put(root, 'resume', 'ok');
    }
    await success(run('extract'));
    assert.equal(JSON.parse(await text(archive, 'archive.json')).catalog.lessons[0].title, 'Only live');
    assert.notEqual(
      JSON.parse(await text(root, 'isolated/archive.json')).catalog.lessons[0].title,
      'Only live',
    );
  },
);
