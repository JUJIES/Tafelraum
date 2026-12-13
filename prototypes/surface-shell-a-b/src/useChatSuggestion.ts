import {useEffect, useLayoutEffect, useState} from 'react';
import {chatAction} from './lesson-chat-client';

// A suggestion is transient. Only an explicit acceptance may edit the draft.
export function useChatSuggestion(scope: string, empty: boolean, idle: boolean,
  confirmedTurnId?: string, conversationId?: string, connectionId?: string) {
  const [source, setSource] = useState<{scope: string; turnId: string}>();
  const [text, setText] = useState('');
  // The send receipt can arrive before its state poll. Wait for the host to
  // confirm it and withdraw even a displayed suggestion on source revocation.
  const requested = source?.scope === scope && empty ? source.turnId : undefined;
  const turnId = requested === confirmedTurnId ? requested : undefined;
  useLayoutEffect(() => {
    if (!requested || (text && !turnId)) setSource(undefined);
    if (!turnId) setText('');
  }, [turnId, requested, text]);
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
