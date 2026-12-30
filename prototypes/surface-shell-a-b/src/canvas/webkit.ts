// WKWebView reports AppleWebKit without a Safari version. Chromium also
// reports AppleWebKit but makes different raster and compositing tradeoffs.
export function isWebKitCanvas() {
  const agent = globalThis.navigator?.userAgent ?? "";
  return /AppleWebKit\//.test(agent) && !/(?:Chrome|Chromium|Edg)\//.test(agent);
}
