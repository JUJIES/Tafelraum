import { invoke, isTauri } from "@tauri-apps/api/core";

/** Call only after a canvas shortcut has claimed the key, including repeats. */
export function restoreToolCursor() {
  if (!isTauri() || !/Macintosh|Mac OS X/.test(navigator.userAgent)) return;
  // WebKit can hide the pointer after the DOM handler returns. Let keydown
  // finish before clearing that state, even when rendering is throttled.
  window.setTimeout(() => {
    void invoke("restore_pan_cursor").catch(error => {
      console.warn("Werkzeugcursor konnte nicht eingeblendet werden", error);
    });
  }, 0);
}
