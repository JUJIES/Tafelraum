import {canvasDrop} from './material-motion';
import {useRef, useState, type DragEvent} from 'react';
import {chatMaterialDragMime, type ChatMaterialOffer} from './chat-material-transfer';
import type {LessonMaterial} from './lesson-materials';
import {materialDropSize} from './canvas/material-drop-size';
import type {CanvasViewportPoint} from './canvas/canvas-port';

type DropEvent = DragEvent<HTMLElement>;
type Outline = {left: number; top: number; width: number; height: number};

type Size = NonNullable<ChatMaterialOffer['dropSize']>;
function dropOutline(size: Size, event: DropEvent, zoom: number): Outline {
  const bounds = event.currentTarget.getBoundingClientRect();
  const width = size.width * zoom, height = size.height * zoom;
  return {left: event.clientX - bounds.left - width / 2, top: event.clientY - bounds.top - height / 2, width, height};
}

// The app shell owns the archive and fullscreen targets. Only a drop on the
// underlying canvas has viewport coordinates. Both routes use the same offer.
export function useChatMaterialDrop(zoom: () => number, canTransfer: (offer: ChatMaterialOffer) => boolean,
  transfer: (offer: ChatMaterialOffer, archiveOnly: boolean, point?: CanvasViewportPoint) => Promise<void>) {
  const dragged = useRef<ChatMaterialOffer | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  // The target follows the pointer without re-rendering the teacher shell.
  const outline = useRef<HTMLDivElement>(null);
  function setOutline(bounds?: Outline) {
    const node = outline.current;
    if (!node) return;
    node.hidden = !bounds;
    if (bounds) {
      node.style.width = bounds.width + 'px';
      node.style.height = bounds.height + 'px';
      node.style.transform = `translate3d(${bounds.left}px,${bounds.top}px,0)`;
    }
  }

  const picked = useRef<LessonMaterial | undefined>(undefined);
  const traySize = useRef<Size | undefined>(undefined);
  function startTray(material: LessonMaterial, row: Element) {
    picked.current = material;
    traySize.current = materialDropSize(material, row);
  }
  function showTray(event?: DropEvent) {
    const size = traySize.current;
    setOutline(event && size && event.target instanceof Element && event.target.closest('.canvas-engine')
      ? dropOutline(size, event, zoom()) : undefined);
  }
  function endTray() {
    picked.current = undefined;
    traySize.current = undefined;
    setOutline();
  }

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
      setOutline(destination === 'canvas' && offer.dropSize ? dropOutline(offer.dropSize, event, zoom()) : undefined);
      return;
    }
    if (event.dataTransfer.getData(chatMaterialDragMime) !== offer.artifactId) return;
    const point = destination === 'canvas' ? {clientX: event.clientX, clientY: event.clientY} : undefined;
    const result = point ? canvasDrop(event.nativeEvent, point, target => transfer(offer, false, target))
      : transfer(offer, destination === 'archive');
    void result.catch(() => {});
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
  return {dragging, outline, picked, startTray, showTray, endTray, onDrag, onTarget, onCanvas};
}
