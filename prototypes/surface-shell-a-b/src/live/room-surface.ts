import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { bindSentenceCheckFrame } from '../canvas/interactive-html-sentence-check';

// The outer WKWebView owns native actions. The inner document owns all
// layout, pointer coordinates, drawing and Room messages in logical pixels.
function nativeRoom() {
  const room = getCurrentWindow();
  return {
    isFullscreen: () => room.isFullscreen(),
    setFullscreen: (active:boolean) => room.setFullscreen(active),
    onResized: (changed:()=>void) => room.onResized(changed),
  };
}
type Surface = HTMLIFrameElement & {
  roomHost?: ReturnType<typeof nativeRoom>;
  bindWorksheet?: typeof bindSentenceCheckFrame;
};
const surface = window.frameElement as Surface | null;
export const roomHost = surface?.roomHost ?? (window === window.top && location.pathname === '/room.html' && isTauri() ? nativeRoom() : null);
export const bindRoomWorksheet = surface?.bindWorksheet ?? bindSentenceCheckFrame;

export function mountRoomSurface() {
  const density = (window as Window & { __TAFELRAUM_ROOM_DENSITY__?: number }).__TAFELRAUM_ROOM_DENSITY__;
  if (window !== window.top || density !== 2) return false;

  const frame: Surface = document.createElement('iframe');
  const url = new URL(location.href);
  url.searchParams.set('surface', '1');
  frame.src = url.href;
  frame.title = document.title;
  frame.allowFullscreen = true;
  frame.style.cssText = 'position:fixed;inset:0;border:0;width:200%;height:200%;transform-origin:0 0;transform:scale(.5)';
  if (roomHost) {
    frame.roomHost = roomHost;
    frame.bindWorksheet = (worksheet, source) => {
      if (worksheet.ownerDocument !== frame.contentDocument) return () => {};
      return bindSentenceCheckFrame(worksheet, source);
    };
  }
  window.addEventListener('tafelraum-board-disconnect', () => {
    frame.contentWindow?.dispatchEvent(new Event('tafelraum-board-disconnect'));
  });
  document.getElementById('root')!.append(frame);
  return true;
}
