import {useLayoutEffect, useRef, useState, type DragEvent, type ReactNode} from 'react';
import {Pencil, RotateCcw, Trash2} from 'lucide-react';
import {t, uiLanguageTag} from './i18n';
import {reorderSiblingIds, type CatalogDropPosition} from './lesson-catalog';
import type {Conversation, LessonChat} from './lesson-chat-client';
import {navigateMenu} from './menu-navigation';

type Target = {id: string; position: CatalogDropPosition};
type Anchor = {item: Conversation; trigger: HTMLButtonElement; x: number; y: number};
type Props = {
  chat: LessonChat;
  runningLabel?: string;
  canManage(item: Conversation): boolean;
  onSelect(item: Conversation): void;
  onRename(item: Conversation): void;
  onManage(item: Conversation, op: 'restore' | 'trash' | 'purge'): void;
  onOrder(previous: string[], ids: string[]): void;
  editor?: {id: string; form: ReactNode};
};

function position(event: DragEvent) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
}

export function ChatConversationList({chat, runningLabel, canManage, onSelect, onRename, onManage, onOrder, editor}: Props) {
  const [anchor, setAnchor] = useState<Anchor>();
  const menu = useRef<HTMLDivElement>(null);
  const source = useRef<string | undefined>(undefined);
  const [drop, setDrop] = useState<Target>();
  const items = chat.conversations.filter(item => item.status !== 'trash');
  const trash = chat.conversations.filter(item => item.status === 'trash');
  const target = anchor && chat.conversations.find(item => item.id === anchor.item.id
    && item.revision === anchor.item.revision && item.status === anchor.item.status);

  useLayoutEffect(() => {
    const node = menu.current;
    if (!anchor) return;
    if (!node) { setAnchor(undefined); return; }
    node.style.left = Math.max(8, Math.min(anchor.x, window.innerWidth - node.offsetWidth - 8)) + 'px';
    node.style.top = Math.max(8, Math.min(anchor.y, window.innerHeight - node.offsetHeight - 8)) + 'px';
    (node.querySelector<HTMLElement>('button:enabled') ?? node).focus({preventScroll: true});
    function close(event: Event) {
      if (!(event.target instanceof Node && node?.contains(event.target))) setAnchor(undefined);
    }
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor, !!target]);

  function dismiss() {
    setAnchor(undefined);
    anchor?.trigger.focus({preventScroll: true});
  }
  function finish() {
    source.current = undefined;
    setDrop(undefined);
  }
  function move(id: string, to: string, edge: CatalogDropPosition) {
    const previous = items.map(item => item.id);
    const ids = reorderSiblingIds(previous, id, to, edge);
    if (!chat.changing && ids.some((value, i) => value !== previous[i])) onOrder(previous, ids);
  }
  function rows(entries: Conversation[]) {
    return <ul className="lesson-chat-list">
      {entries.map((item, index) => {
        const date = item.updatedAt && new Date(item.updatedAt);
        const sortable = item.status !== 'trash' && !chat.changing && !editor && entries.length > 1;
        if (editor?.id === item.id) return <li key={item.id}>{editor.form}</li>;
        // WebKit can release immediately after entering a child, before another dragover.
        function markDrop(event: DragEvent<HTMLLIElement>) {
          if (!sortable || !source.current || source.current === item.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const edge = position(event);
          if (drop?.id !== item.id || drop.position !== edge) setDrop({id: item.id, position: edge});
        }
        return <li key={item.id} className={sortable ? 'archive-sortable' : undefined}
          data-drop-position={drop?.id === item.id ? drop.position : undefined}
          onDragEnter={markDrop} onDragOver={markDrop}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDrop(undefined);
          }}
          onDrop={event => {
            if (!source.current) return;
            event.preventDefault();
            event.stopPropagation();
            if (sortable) move(source.current, item.id, position(event));
            finish();
          }}>
          <button type="button" className="action-button lesson-chat-row" aria-current={item.id === chat.conversation?.id || undefined}
            data-context-target={target?.id === item.id || undefined}
            data-conversation-id={item.id} data-status={item.status} aria-disabled={chat.changing || undefined}
            title={item.title} onClick={() => { if (!chat.changing) onSelect(item); }}
            draggable={sortable} onDragStart={event => {
              if (!sortable) return event.preventDefault();
              setAnchor(undefined);
              source.current = item.id;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('application/x-tafelraum-chat-row', 'move');
            }} onDragEnd={finish}
            onContextMenu={event => {
              event.preventDefault();
              event.stopPropagation();
              setAnchor({item, trigger: event.currentTarget, x: event.clientX, y: event.clientY});
            }}
            onKeyDown={event => {
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                event.stopPropagation();
                const bounds = event.currentTarget.getBoundingClientRect();
                setAnchor({item, trigger: event.currentTarget, x: bounds.left + 12, y: bounds.top + 8});
              } else if (sortable && event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
                event.preventDefault();
                event.stopPropagation();
                const up = event.key === 'ArrowUp';
                const next = entries[index + (up ? -1 : 1)];
                if (next) move(item.id, next.id, up ? 'before' : 'after');
              }
            }}>
            <span className="lesson-chat-row-title">{item.title}</span>
            <span className="lesson-chat-row-meta">
              {date && Number.isFinite(date.getTime()) && <time dateTime={item.updatedAt ?? undefined}>
                {date.toLocaleDateString(uiLanguageTag(), {dateStyle: 'medium'})}
              </time>}
              {item.status === 'archived' && <span>{t('Archiviert')}</span>}
              {runningLabel && chat.running?.conversationId === item.id && <span role="status">{t(runningLabel)}</span>}
            </span>
          </button>
        </li>;
      })}
    </ul>;
  }
  return <>
    {rows(items)}
    {!!trash.length && <details className="lesson-chat-trash">
      <summary>{t('Papierkorb')}</summary>
      {rows(trash)}
    </details>}
    {target && <div ref={menu} className="archive-context-menu chat-row-menu" role="menu" tabIndex={-1}
      aria-label={t('Aktionen für {0}', target.title)} data-owns-escape=""
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setAnchor(undefined); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); }
        else navigateMenu(event);
      }}>
      {target.status === 'trash'
        ? <button type="button" role="menuitem" disabled={!canManage(target)} onClick={() => { dismiss(); onManage(target, 'restore'); }}>
          <RotateCcw aria-hidden="true"/>{t('Wiederherstellen')}</button>
        : <button type="button" role="menuitem" disabled={!canManage(target)} onClick={() => { dismiss(); onRename(target); }}>
          <Pencil aria-hidden="true"/>{t('Umbenennen')}</button>}
      <button type="button" role="menuitem" className="is-destructive" disabled={!canManage(target)}
        onClick={() => { dismiss(); onManage(target, target.status === 'trash' ? 'purge' : 'trash'); }}>
        <Trash2 aria-hidden="true"/>{t(target.status === 'trash' ? 'Endgültig löschen' : 'In den Papierkorb')}
      </button>
    </div>}
  </>;
}
