import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Worker} from 'node:worker_threads';
import {bindMaterialDirectory, publishMediaFile, withMaterialSnapshot, withMaterialStaging} from './workspace-material.mjs';

// The codec receives only text or a checked snapshot, never a caller-chosen
// filesystem path. A damaged or noisy page must not block chat cancellation.
async function processQr(workerData, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./qr-codec.mjs', import.meta.url), {
    workerData, env: {}, execArgv: [], resourceLimits: {maxOldGenerationSizeMb: 192},
  });
  const timeout = AbortSignal.timeout(12_000);
  try {
    const [result] = await once(worker, 'message', {signal: AbortSignal.any([signal, timeout])});
    if (result.error) throw Error(result.error);
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (timeout.aborted) throw Error('QR-Prüfung dauerte zu lange. Bitte den Bildausschnitt verkleinern.');
    throw error;
  } finally {
    await worker.terminate();
  }
}

export async function generateQrCode(workspace, staging, args, signal) {
  const {text} = args;
  if (Object.keys(args).length !== 1 || typeof text !== 'string' || !text.trim()
      || !text.isWellFormed() || Buffer.byteLength(text) > 2331) {
    throw Error('Der QR-Code benötigt Text mit maximal 2331 UTF-8-Bytes.');
  }
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const {png, width, height} = await processQr({text}, signal);
  const path = 'media-' + randomUUID() + '.png';
  await withMaterialStaging('qr-', async directory => {
    await writeFile(join(directory, path), png, {mode: 0o600, flag: 'wx', signal});
    await publishMediaFile(directory, path, workspace, checkWorkspace, signal);
  }, staging);
  return {path, width, height};
}

export async function readQrCode(workspace, staging, args, signal, viewProof) {
  const {path, page} = args;
  if (typeof path === 'string' && path && Object.keys(args).length === 1) {
    return withMaterialSnapshot({
      sourceRoot: workspace, sourcePath: path, stagingRoot: staging, signal, maxBytes: 8 * 1024 * 1024, timeout: 15_000,
    }, async file => processQr({png: await readFile(file, {signal})}, signal));
  }
  if (typeof page !== 'string' || !page || Object.keys(args).some(key => !['page', 'number', 'proofId'].includes(key))) {
    throw Error('Wähle entweder einen PNG-Pfad im Arbeitsbereich oder ein Prüfbild wie bei view_proof.');
  }
  const [block] = await viewProof();
  const prefix = 'data:image/png;base64,';
  if (block?.type !== 'inputImage' || !block.imageUrl?.startsWith(prefix)) throw Error('Kein PNG-Prüfbild verfügbar.');
  return processQr({png: Buffer.from(block.imageUrl.slice(prefix.length), 'base64')}, signal);
}
