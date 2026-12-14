import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction, type KeyboardEvent} from 'react';
import {Minus, PanelRightOpen, Plus, RotateCcw, X} from 'lucide-react';
import {t} from './i18n';
import {readBrowserCache, writeBrowserCache} from './browser-cache';

const sizeKey = 'tafelraum.chat.workspace.fontSize';
const defaultSize = 18;
const min = 14, max = 26;

export function useChatZoom() {
  const [size, setSize] = useState(() => {
    const stored = Number(readBrowserCache(sizeKey));
    return Number.isInteger(stored) && stored >= min && stored <= max ? stored : defaultSize;
  });
  function change(step: number) {
    const next = step ? Math.min(max, Math.max(min, size + step)) : defaultSize;
    setSize(next);
    writeBrowserCache(sizeKey, String(next));
  }
  function handleKey(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || !['+', '=', '-', '0'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    change(event.key === '0' ? 0 : event.key === '-' ? -1 : 1);
  }
  return {size, change, handleKey};
}

export function ChatZoom({size, change}: ReturnType<typeof useChatZoom>) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  return <div ref={root} className="chat-zoom" onClick={event => {
    // WebKit can leave focus on the document after a pointer click.
    if (!event.currentTarget.contains(document.activeElement)) event.currentTarget.querySelector('button')?.focus();
  }} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    }
  }}>
    <button className="action-button" type="button" aria-expanded={open} aria-label={t('Chat-Schriftgröße')}
      title={t('Chat-Schriftgröße')} onClick={() => setOpen(!open)}>Aa</button>
    {open && <div className="chat-zoom-controls">
      <button className="action-button icon-only" type="button" disabled={size === min} aria-label={t('Schrift verkleinern')} onClick={() => change(-1)}><Minus size={17}/></button>
      <output>{size} px</output>
      <button className="action-button icon-only" type="button" disabled={size === max} aria-label={t('Schrift vergrößern')} onClick={() => change(1)}><Plus size={17}/></button>
      <button className="action-button icon-only" type="button" aria-label={t('Zurücksetzen')} title={t('Zurücksetzen')} onClick={() => change(0)}><RotateCcw size={16}/></button>
    </div>}
  </div>;
}

type Source = {path: string; defaultViewport?: {width: number; height: number}};
type Material = {title: string; kind: 'image' | 'video' | 'interactive'; load(signal: AbortSignal): Promise<Source>};
export type ChatSelection = Material & {trigger: HTMLButtonElement};
export const ChatWorkspace = createContext<Dispatch<SetStateAction<ChatSelection | undefined>> | undefined>(undefined);

export function ChatPreviewButton(props: Material) {
  const select = useContext(ChatWorkspace);
  const button = useRef<HTMLButtonElement>(null);
  // Revoked results lose their trigger. Drop the open preview with it, even
  // if the conversation itself is still selected.
  useLayoutEffect(() => {
    const trigger = button.current;
    if (select && trigger) return () => select(current => current?.trigger === trigger ? undefined : current);
  }, [select, props.title, props.kind]);
  if (!select) return null;
  const label = t('„{0}“ neben dem Chat öffnen', props.title);
  return <button type="button" ref={button} className="action-button chat-side-open" aria-label={label} title={label}
    onClick={event => select({...props, trigger: event.currentTarget})}>
    <PanelRightOpen size={17} aria-hidden="true"/><span>{t('Vorschau')}</span>
  </button>;
}

// Render the authored viewport even when the available column is narrower.
// Scaling the existing frame preserves its media clock and form state.
function InteractivePreview({source, title}: {source: Source; title: string}) {
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const viewport = source.defaultViewport;
  useLayoutEffect(() => {
    if (!viewport || !stage.current) return;
    const observer = new ResizeObserver(([{contentRect}]) => {
      setScale(Math.min(1, contentRect.width / viewport.width, contentRect.height / viewport.height));
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [viewport]);
  return <div className="chat-side-stage" ref={stage}>
    <iframe title={title} src={source.path} sandbox="allow-scripts" referrerPolicy="no-referrer"
      allow="camera 'none'; microphone 'none'; geolocation 'none'"
      style={viewport ? {width: viewport.width, height: viewport.height, transform: 'scale(' + scale + ')'} : undefined}/>
  </div>;
}

export function ChatSidePreview({selection, close}: {selection: ChatSelection; close(): void}) {
  const [source, setSource] = useState<Source>();
  const [failed, setFailed] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    setSource(undefined);
    setFailed(false);
    closeButton.current?.focus({preventScroll: true});
  }, [selection]);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    void selection.load(signal).then(result => {
      if (!signal.aborted) setSource(result);
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [selection]);
  return <section className="chat-side" aria-label={t('Materialvorschau')}>
    <header><strong title={selection.title}>{selection.title}</strong>
      <button type="button" ref={closeButton} className="action-button icon-only" aria-label={t('Materialvorschau schließen')} onClick={close}><X size={18}/></button>
    </header>
    {failed ? <p role="alert">{t('Vorschau nicht verfügbar')}</p>
      : !source ? <p role="status">{t('Vorschau wird geladen…')}</p>
      : selection.kind === 'interactive' ? <InteractivePreview source={source} title={selection.title}/>
      : selection.kind === 'video' ? <video controls playsInline preload="metadata" aria-label={selection.title} src={source.path} onError={() => setFailed(true)}/>
      : <img alt={selection.title} src={source.path} onError={() => setFailed(true)}/>}
  </section>;
}
