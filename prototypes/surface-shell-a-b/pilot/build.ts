import { defineConfig } from 'vite';
import { localExcalidrawFonts } from '../excalidraw-fonts-plugin';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
export default defineConfig({
  plugins: [react(), localExcalidrawFonts()],
  define: { __TAFELRAUM_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
  publicDir: false,
  build: { rolldownOptions: { input: 'pilot/index.html' }, chunkSizeWarningLimit: 7000 },
});
