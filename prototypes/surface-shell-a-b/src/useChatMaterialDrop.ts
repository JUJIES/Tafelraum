import {useRef, useState, type DragEvent} from 'react';
import {chatMaterialDragMime, type ChatMaterialOffer} from './chat-material-transfer';
import {audioPlayerHeight, audioPlayerWidth} from './canvas/audio-embed';
import {videoPlayerHeight, videoPlayerWidth} from './canvas/video-embed';
import {displaySize} from './canvas/material-elements';
import type {CanvasViewportPoint} from './canvas/canvas-port';

type DropEvent = DragEvent<HTMLElement>;
type Outline = {left: number; top: number; width: number; height: number};

function dropOutline(offer: ChatMaterialOffer, event: DropEvent, zoom: number): Outline {
  const bounds = event.currentTarget.getBoundingClientRect();
  const size = offer.kind === 'audio' ? {width: audioPlayerWidth, height: audioPlayerHeight}
    : offer.kind === 'video' ? {width: videoPlayerWidth, height: videoPlayerHeight}
    : offer.imageSize ? displaySize({pixelWidth: offer.imageSize.width, pixelHeight: offer.imageSize.height})
    : offer.kind === 'worksheet' || offer.pdf ? {width: 480, height: 680} : {width: 480, height: 320};
  const width = size.width * zoom, height = size.height * zoom;
  return {left: event.clientX - bounds.left - width / 2, top: event.clientY - bounds.top - height / 2, width, height};
}

// The app shell owns the archive and fullscreen targets. Only a drop on the
// underlying canvas has viewport coordinates. Both routes use the same offer.
export function useChatMaterialDrop(zoomPercent: number, canTransfer: (offer: ChatMaterialOffer) => boolean,
  transfer: (offer: ChatMaterialOffer, archiveOnly: boolean, point?: CanvasViewportPoint) => Promise<void>) {
  const dragged = useRef<ChatMaterialOffer | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const [outline, setOutline] = useState<Outline>();

  function onDrag(offer?: ChatMaterialOffer) {
    dragged.current = offer;
    setDragging(Boolean(offer));
    setOutline(undefined);
  }

  function accept(event: DropEvent, destination: 'archive' | 'board' | 'canvas') {
    event.preventDefault();
    event.stopPropagation();
    const offer = dragged.current;
    const dropping = event.type === 'drop';
    if (dropping) onDrag();
    if (!offer || !canTransfer(offer)) {
      event.dataTransfer.dropEffect = 'none';
      setOutline(undefined);
      return;
    }
    event.dataTransfer.dropEffect = 'copy';
    if (!dropping) {
      setOutline(destination === 'canvas' ? dropOutline(offer, event, zoomPercent / 100) : undefined);
      return;
    }
    if (event.dataTransfer.getData(chatMaterialDragMime) !== offer.artifactId) return;
    const point = destination === 'canvas' ? {clientX: event.clientX, clientY: event.clientY} : undefined;
    void transfer(offer, destination === 'archive', point).catch(() => {});
  }

  function onTarget(event: DropEvent) {
    if (!event.dataTransfer.types.includes(chatMaterialDragMime) || !(event.target instanceof Element)) return;
    const target = event.target.closest('.lesson-material-panel[data-state="open"], [data-chat-archive], [data-chat-board]');
    if (target && !target.closest('[inert]')) accept(event, target.hasAttribute('data-chat-board') ? 'board' : 'archive');
  }

  function onCanvas(event: DropEvent) {
    if (!event.dataTransfer.types.includes(chatMaterialDragMime)) return false;
    if (event.type === 'dragleave') {
      if (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest('.canvas-engine')) setOutline(undefined);
    } else if (event.target instanceof Element && event.target.closest('.canvas-engine')
      && !event.target.closest('[inert], button, input, textarea, select, [role=dialog], [contenteditable=true]')) {
      accept(event, 'canvas');
    } else {
      setOutline(undefined);
      if (event.type === 'drop') {
        event.preventDefault();
        event.stopPropagation();
        onDrag();
      }
    }
    return true;
  }
  return {dragging, outline, onDrag, onTarget, onCanvas};
}
