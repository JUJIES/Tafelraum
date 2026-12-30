import { extname } from 'node:path';
import { streamMaterialFile } from './archive-server.mjs';

// Only runtime resources are public on a practice origin. Its entry document
// is selected by the session handler, never by a user-supplied HTML path.
const runtimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.mp3', 'audio/mpeg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.wasm', 'application/wasm'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);
const desktopTypes = new Map([
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
]);

// Decode once, before each host checks its filesystem boundary and HTML rules.
export function decodeBuildPath(pathname) {
  try {
    const path = decodeURIComponent(pathname);
    return path.includes('\0') ? null : path;
  } catch {
    return null;
  }
}

// The caller resolves the file inside its own build and authorizes the route.
// Practice sets no-store for the entire session, including streamed resources.
export function sendBuildAsset(request, response, filePath, { practice = false, size } = {}) {
  const extension = extname(filePath).toLowerCase();
  const html = extension === '.html';
  let type = html ? 'text/html; charset=utf-8' : runtimeTypes.get(extension);
  if (!type && practice) {
    response.writeHead(404);
    response.end();
    return;
  }
  type ??= desktopTypes.get(extension) ?? 'application/octet-stream';
  response.setHeader('Content-Type', type);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', practice || html ? 'no-store' : 'public, max-age=31536000, immutable');
  return streamMaterialFile(request, response, filePath, size);
}
