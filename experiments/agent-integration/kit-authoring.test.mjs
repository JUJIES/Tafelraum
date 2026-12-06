import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKitAuthoring} from './kit-authoring.mjs';

test('reads only indexed Kit documents and checks their bytes before giving them to the agent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tafelraum-kit-read-'));
  try {
    const bytes = 'Canonical synthetic kit instructions.';
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(root, 'README.md'), bytes);
    await writeFile(join(root, 'agent-kit.json'), JSON.stringify({
      revision: 'synthetic', files: [{path: 'README.md', bytes: bytes.length, sha256}],
    }));
    const provider = await createKitAuthoring({kit: {root, revision: 'synthetic'}});
    await assert.rejects(() => provider.call('read_kit', {paths: ['../other.md']}), /freigegebenen Auswahl/);
    const [{text}] = await provider.call('read_kit', {paths: ['README.md']});
    assert.match(text, /Canonical synthetic kit instructions/);
    assert.deepEqual(provider.evidence().filesRead, ['README.md']);
    await writeFile(join(root, 'README.md'), 'Changed on disk');
    await assert.rejects(() => provider.call('read_kit', {paths: ['README.md']}), /verändert/);
    await assert.rejects(() => provider.call('place_worksheet', {}), /kein geprüfter Entwurf/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
