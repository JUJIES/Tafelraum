import {useState} from 'react';
import {t} from './i18n';
import {chatAction} from './lesson-chat-client';

type Props = {id: string; kind: string; connectionId?: string; conversationId?: string};

export function GeneratedMedia({id, kind, connectionId, conversationId}: Props) {
  const [source, setSource] = useState('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const image = kind === 'media-image';
  async function toggle() {
    if (source) return setSource('');
    setLoading(true);
    try {
      const {type, data} = await chatAction<{type: string; data: string}>('media-preview', {id, conversationId}, connectionId);
      if (type !== (image ? 'image/png' : 'audio/wav')) throw Error();
      setSource('data:' + type + ';base64,' + data);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }
  if (!connectionId || !conversationId || failed) return <small> {t('Vorschau nicht verfügbar')}</small>;
  return <div>
    <button className="action-button" type="button" disabled={loading} aria-expanded={!!source} onClick={() => void toggle()}>
      {loading ? t('Vorschau wird geladen…') : source ? t('Schließen') : t('Vorschau ansehen')}
    </button>
    {source && (image
      ? <img src={source} alt={t('Vorschau')} style={{display: 'block', maxWidth: '100%', maxHeight: '55vh', objectFit: 'contain'}}/>
      : <audio controls src={source} aria-label={t('Vorschau')} style={{display: 'block', width: '100%'}}/>)}
  </div>;
}
