import {useRef, useState, type DragEventHandler} from 'react';
import {AudioLines, Download, Pause, Play} from 'lucide-react';
import {invoke, isTauri} from '@tauri-apps/api/core';
import {t} from './i18n';
import {chatAction, type LessonChat} from './lesson-chat-client';

const formats = new Map([
  ['audio/wav', 'wav'], ['audio/mpeg', 'mp3'], ['audio/mp4', 'm4a'], ['audio/aac', 'aac'],
  ['audio/ogg', 'ogg'], ['audio/webm', 'webm'], ['audio/flac', 'flac'],
]);
type Clip = {name?: string; type: string; data: string};
type Props = {title: string; id: string; chat: Pick<LessonChat, 'connectionId' | 'conversation' | 'isCurrent'>; speech?: boolean;
  onLocate?: () => void; draggable?: boolean; onDragStart?: DragEventHandler<HTMLDivElement>};

function time(value: number) {
  return Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0');
}

async function download(audio: HTMLAudioElement, name: string) {
  if (isTauri() && /Macintosh|Mac OS X/.test(navigator.userAgent)) {
    await invoke('save_chat_audio', {name, data: audio.src.split(',')[1]});
    return;
  }
  const link = document.createElement('a');
  link.href = audio.src;
  link.download = name;
  link.click();
}

export function ChatAudio({title, id, chat, speech, onLocate, draggable, onDragStart}: Props) {
  const player = useRef<HTMLAudioElement>(null);
  const pendingSeek = useRef<number | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState('');
  const conversationId = chat.conversation?.id;
  const connectionId = chat.connectionId;
  const format = name.split('.').pop() || (speech ? 'wav' : title.match(/\.(wav|mp3|m4a|aac|ogg|opus|oga|webm|flac)$/i)?.[1]);
  const label = playing ? t('Pausieren') : t('Anhören');

  async function act(action: 'play' | 'seek' | 'save') {
    const audio = player.current;
    if (!audio || !chat.isCurrent(conversationId, connectionId)) return;
    if (action === 'play' && !audio.paused) return audio.pause();
    if (loading) return;
    setError('');
    let filename = name;
    try {
      if (!audio.src) {
        setLoading(true);
        const clip = speech
          ? await chatAction<Clip>('media-preview', {id, conversationId}, connectionId)
          : await chatAction<Clip>('artifact-preview', {conversationId, artifactId: id}, connectionId);
        if (audio !== player.current || !chat.isCurrent(conversationId, connectionId)) return;
        const ext = formats.get(clip.type);
        if (!ext || (speech && ext !== 'wav')) throw Error();
        const base = (clip.name?.split('/').pop() || title).replace(/[\\/:*?"<>|]/g, '-');
        filename = base.replace(/\.(wav|mp3|m4a|aac|ogg|opus|oga|webm|flac)$/i, '') + '.' + ext;
        setName(filename);
        audio.src = 'data:' + clip.type + ';base64,' + clip.data;
      }
      if (action === 'play') await audio.play();
      if (action === 'save') {
        setLoading(true);
        await download(audio, filename);
      }
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError' && audio.paused) return;
      pendingSeek.current = null;
      setError(action === 'save' ? t('Download fehlgeschlagen') : t('Vorschau nicht verfügbar'));
    } finally {
      setLoading(false);
    }
  }

  return <div className="chat-audio" role="group" aria-label={title}>
    <div className="chat-result-title" draggable={draggable} onDragStart={onDragStart}>
      <span className="chat-audio-icon"><AudioLines aria-hidden="true"/></span>
      <div className="chat-audio-name">
        {onLocate ? <button type="button" className="chat-audio-locate" onClick={onLocate}
          title={t('{0} in der Stunde zeigen', title)} aria-label={t('{0} in der Stunde zeigen', title)}>
          <bdi>{title}</bdi>
        </button> : <bdi title={title}>{title}</bdi>}
        <small>{format ? t('{0}-Audiodatei', format.toUpperCase()) : t('Audio')}</small>
      </div>
      <button className="action-button chat-audio-toggle" type="button" aria-busy={loading}
        aria-label={label} title={label} onClick={() => void act('play')}>
        {playing ? <Pause/> : <Play/>}
      </button>
      <button className="action-button" type="button" disabled={loading} aria-label={t('Audio herunterladen')}
        title={t('Audio herunterladen')} onClick={() => void act('save')}><Download/></button>
    </div>
    <audio ref={player} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onEnded={() => setPlaying(false)} onError={() => {setPlaying(false); setError(t('Vorschau nicht verfügbar'));}}
      onTimeUpdate={e => setPosition(e.currentTarget.currentTime)}
      onLoadedMetadata={({currentTarget: audio}) => {
        if (!Number.isFinite(audio.duration)) return;
        setDuration(audio.duration);
        if (pendingSeek.current !== null) audio.currentTime = pendingSeek.current * audio.duration;
        pendingSeek.current = null;
      }}/>
    <div className="chat-audio-track">
      <input type="range" min="0" max={duration || 1} step={duration ? 0.1 : 0.01}
        aria-label={t('Wiedergabeposition')} aria-valuetext={time(position)}
        value={duration ? Math.min(position, duration) : pendingSeek.current ?? 0}
        onChange={event => {
          const value = event.currentTarget.valueAsNumber;
          if (!duration) {
            pendingSeek.current = value;
            void act('seek');
          } else if (player.current) {
            player.current.currentTime = value;
            setPosition(value);
          }
        }}/>
      <span>{time(position)} / {duration ? time(duration) : '–:––'}</span>
    </div>
    {error && <small role="alert">{error}</small>}
  </div>;
}
