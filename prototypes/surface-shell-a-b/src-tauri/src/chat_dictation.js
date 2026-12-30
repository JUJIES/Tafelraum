// Runs once in a named WebKit content world, in the main frame only.
(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:__TEACHER_PORT__' || !['/', '/index.html'].includes(location.pathname)) return;
  const channel = window.webkit?.messageHandlers?.tafelraumChatDictation;
  if (!channel) return;

  // React focuses the textarea before the click reaches this document listener.
  let requesting = false;
  document.addEventListener('click', async event => {
    if (!event.isTrusted || requesting || !document.hasFocus()) return;
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button.chat-dictation:not(:disabled)');
    const composer = button?.closest('form.lesson-chat-composer');
    if (!composer) return;

    const field = document.activeElement;
    const fail = () => button.dispatchEvent(new Event('tafelraum:native-chat-dictation-failed', {bubbles: true}));
    if (!(field instanceof HTMLTextAreaElement) || field.form !== composer || field.readOnly || field.disabled) {
      fail();
      return;
    }
    requesting = true;
    try {
      const deadline = performance.now() + 500;
      do {
        if (!document.hasFocus() || document.activeElement !== field || field.form !== composer ||
            field.readOnly || field.disabled || !button.isConnected || button.disabled) return;
        const result = await channel.postMessage('start');
        if (result === true) return;
        if (result !== 'waiting') break;
        await new Promise(resolve => setTimeout(resolve, 25));
      } while (performance.now() < deadline);
      if (document.hasFocus() && document.activeElement === field) fail();
    } catch {
      fail();
    } finally {
      requesting = false;
    }
  });

  document.documentElement.setAttribute('data-native-chat-dictation', '');
  document.dispatchEvent(new Event('tafelraum:native-chat-dictation-ready'));
})();
