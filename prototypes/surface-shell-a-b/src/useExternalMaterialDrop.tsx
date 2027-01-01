import {useEffect, useRef, useState, type DragEvent} from 'react';
import {FileAudio, FileText, FileVideo2, Image, Files} from 'lucide-react';
import {materialFileKind} from './clipboard-import';
import {lessonMaterialDragMime} from './lesson-materials';
import {t} from './i18n';
import type {CanvasViewportPoint} from './canvas/canvas-port';

const icons = {audio: FileAudio, video: FileVideo2, pdf: FileText, image: Image, file: Files};
type Hint = {kind: keyof typeof icons; archive: boolean};
const archiveTarget = '.lesson-material-panel[data-state="open"], button[data-chat-archive]';

// The OS owns the native drag image. File bytes and names may be protected until drop.
export function useExternalMaterialDrop(importFiles: (files: File[], point: CanvasViewportPoint, archiveOnly: boolean) => void) {
  const [hint, setHint] = useState<Hint>();
  const badge = useRef<HTMLDivElement>(null);
  const position = useRef('');
  useEffect(() => {
    const clear = () => setHint(undefined);
    window.addEventListener('blur', clear);
    document.addEventListener('drop', clear, true);
    document.addEventListener('dragend', clear, true);
    return () => {
      window.removeEventListener('blur', clear);
      document.removeEventListener('drop', clear, true);
      document.removeEventListener('dragend', clear, true);
    };
  }, []);

  function handle(event: DragEvent<HTMLElement>) {
    const data = event.dataTransfer;
    if (!data.types.includes('Files') || data.types.includes(lessonMaterialDragMime)) return;
    const target = event.target instanceof Element ? event.target : null;
    const archive = !!target?.closest(archiveTarget);
    const canvas = target?.closest('.canvas-engine');
    if (!archive && !canvas) { if (hint) setHint(undefined); return; }
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'drop') {
      setHint(undefined);
      importFiles(Array.from(data.files), {clientX:event.clientX, clientY:event.clientY}, archive);
      return;
    }
    data.dropEffect = 'copy';
    const items = Array.from(data.items).filter(item => item.kind === 'file');
    const kind = (items.length === 1 && materialFileKind('', items[0].type)) || 'file';
    const x = event.clientX + 16;
    const y = event.clientY + 24;
    const next = `translate3d(clamp(8px, ${x}px, 100vw - 100% - 8px),clamp(8px, ${y}px, 100vh - 100% - 8px),0)`;
    if (position.current !== next) {
      position.current = next;
      if (badge.current) badge.current.style.transform = next;
    }
    if (hint?.kind !== kind || hint.archive !== archive) setHint({kind, archive});
  }
  const Icon = hint && icons[hint.kind];
  return {
    destination: hint && (hint.archive ? 'archive' : 'canvas'),
    handlers: {
      onDragEnterCapture: handle, onDragOverCapture: handle, onDropCapture: handle,
      onDragLeaveCapture(event: DragEvent<HTMLElement>) {
        if (hint && (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))) setHint(undefined);
      },
    },
    preview: hint && Icon && <div className="external-material-hint" ref={badge} aria-hidden="true" style={{transform:position.current}}>
      <Icon size={17}/>{hint.kind === 'pdf' && <strong>PDF</strong>}
      {hint.archive ? t('Materialarchiv') : t('Auf der Tafel platzieren')}
    </div>,
  };
}
