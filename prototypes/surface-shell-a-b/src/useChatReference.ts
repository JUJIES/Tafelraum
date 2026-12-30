import {useEffect, useEffectEvent, useState} from 'react';
import type {Viewport} from '../../../shared/live-canvas/protocol';
import type {CanvasPort} from './canvas/canvas-port';
import type {ChatReference} from './lesson-chat-client';
import {t} from './i18n';

type Pending = {reference: ChatReference; signal: AbortSignal; resolve(): void; reject(reason: unknown): void};

export function useChatReference({lessonId, canvasPort, open, focusArea, showMaterial}: {
  lessonId: string; canvasPort: CanvasPort | null;
  open(id: string): Promise<boolean>;
  focusArea(bounds: Viewport): void;
  showMaterial(id: string, path: string): void;
}) {
  const [pending, setPending] = useState<Pending>();
  const focus = useEffectEvent((port: CanvasPort, reference: ChatReference) => {
    if (reference.kind === 'material' && reference.archivePath) {
      if (!port.focusArchiveMaterial(reference.archivePath, reference.legacyFileName)) {
        showMaterial(reference.lessonId, reference.path);
      }
    } else if (reference.kind === 'clip') {
      const clip = port.inspectAgentCanvas().clips.find(item => item.id === reference.clipId);
      if (!clip) throw Error(t('Dieser Clip ist nicht mehr verfügbar.'));
      if ('elementId' in clip) {
        if (!port.focusMaterialElement(clip.elementId)) throw Error(t('Dieses Clipmaterial ist nicht mehr verfügbar.'));
      } else focusArea(clip);
    }
  });

  useEffect(() => {
    if (!pending) return;
    const {reference, signal, resolve, reject} = pending;
    if (lessonId !== reference.lessonId) {
      reject(Error(t('Die Stunde wurde gewechselt.')));
      return;
    }
    if (!canvasPort) return;
    let current = true;
    void canvasPort.initialScene.waitUntilReady(8000).then(ready => {
      if (!current || signal.aborted) return;
      if (!ready) throw Error(t('Die Fläche ist noch nicht bereit.'));
      focus(canvasPort, reference);
      resolve();
    }).catch(reject);
    return () => { current = false; };
  }, [lessonId, canvasPort, pending]);

  return async (reference: ChatReference, signal: AbortSignal) => {
    if (!await open(reference.lessonId)) throw Error(t('Stundenwechsel wurde nicht ausgeführt.'));
    if (signal.aborted || reference.kind === 'lesson') return;
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => resolve(), {once: true});
      setPending({reference, signal, resolve, reject});
    }).finally(() => setPending(current => current?.signal === signal ? undefined : current));
  };
}
