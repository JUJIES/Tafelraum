import {useEffect, useLayoutEffect, useState} from 'react';
import {chatAction} from './lesson-chat-client';

// A suggestion is transient. Only an explicit acceptance may edit the draft.
export function useChatSuggestion(scope: string, empty: boolean, idle: boolean,
  conversationId?: string, connectionId?: string) {
  const [source, setSource] = useState<{scope: string; turnId: string}>();
  const [text, setText] = useState('');
  const turnId = source?.scope === scope && empty ? source.turnId : undefined;
  useLayoutEffect(() => {
    if (!turnId) {
      setSource(undefined);
      setText('');
    }
  }, [turnId, scope, empty]);
  useEffect(() => {
    if (!turnId || !idle || !connectionId || !conversationId) return;
    const controller = new AbortController();
    const {signal} = controller;
    void chatAction<{text?: string}>('suggest', {conversationId, turnId}, connectionId, signal)
      .then(result => { if (!signal.aborted && result.text) setText(result.text); })
      .catch(() => {}); // Optional. A failed suggestion should never block typing.
    return () => controller.abort();
  }, [turnId, idle, conversationId, connectionId]);
  return {
    text: turnId && idle ? text : '',
    request: (id: string) => setSource({scope, turnId: id}),
    dismiss: () => setSource(undefined),
  };
}
