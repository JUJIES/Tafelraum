import {useLayoutEffect, useRef, useState} from 'react';
import {FileText, Image, PanelsTopLeft} from 'lucide-react';
import './chat-preview-loading.css';

const icons = {image: Image, interactive: PanelsTopLeft, worksheet: FileText};

export type PreviewKind = keyof typeof icons;

export function ChatPreviewLoading({kind, animate = true, ready = false}: {
  kind: PreviewKind; animate?: boolean; ready?: boolean;
}) {
  const layer = useRef<HTMLSpanElement>(null);
  const [finished, setFinished] = useState(false);
  useLayoutEffect(() => {
    if (!ready) return;
    // Keep the original layer through the crossfade. Reduced motion skips it entirely.
    const fade = layer.current?.getAnimations().find(animation =>
      animation instanceof CSSAnimation && animation.animationName === 'preview-out');
    if (!fade) return setFinished(true);
    const remove = () => setFinished(true);
    fade.finished.then(remove, remove);
  }, [ready]);
  if (finished) return null;
  const Icon = icons[kind];
  return <span ref={layer} data-ready={ready || undefined} aria-hidden="true" className="chat-preview-loading" data-kind={kind} data-animate={animate || undefined}>
    <Icon size={28} strokeWidth={1.4}/>
    <svg className="chat-preview-glint" viewBox="0 0 16 16" fill="currentColor">
      <path d="M8 0C9 6 10 7 16 8C10 9 9 10 8 16C7 10 6 9 0 8C6 7 7 6 8 0Z"/>
    </svg>
  </span>;
}
