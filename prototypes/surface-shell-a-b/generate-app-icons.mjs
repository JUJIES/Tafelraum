// Run manually on macOS after editing the folder artwork.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = 'src-tauri/app-icon-macos.svg';
const svg = readFileSync(source, 'utf8');
const icons = 'src-tauri/icons';
const temp = mkdtempSync(join(tmpdir(), 'tafelraum-'));
const set = join(temp, 'Ordner.iconset');
const browser = await chromium.launch();
try {
  mkdirSync(set);
  const page = await browser.newPage();
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const file = join(set, 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png');
      const data = await page.evaluate(async ({ svg, size, scale }) => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
        // Keep the pointer legible at small logical sizes including Retina.
        if (size <= 32) {
          doc.querySelectorAll('.folder').forEach(g => g.setAttribute('stroke-width', '36'));
          doc.getElementById('pointer').setAttribute('transform', 'translate(128 -46) rotate(-22) scale(1.32)');
          doc.querySelector('#pointer path').setAttribute('stroke-width', '24');
        }
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(doc));
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size * scale;
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL().split(',')[1];
      }, { svg, size, scale });
      writeFileSync(file, Buffer.from(data, 'base64'));
    }
  }
  copyFileSync(join(set, 'icon_512x512@2x.png'), 'src-tauri/app-icon.png');
  execFileSync('node_modules/.bin/tauri', ['icon', 'src-tauri/app-icon.png', '-o', icons, '--ios-color', '#103333']);
  execFileSync('iconutil', ['-c', 'icns', set, '-o', icons + '/icon.icns']);
  copyFileSync(join(set, 'icon_32x32.png'), icons + '/32x32.png');
  copyFileSync(join(set, 'icon_32x32@2x.png'), icons + '/64x64.png');
  copyFileSync(icons + '/icon.png', 'desktop-shell/icon.png');
  copyFileSync(source, 'public/tafelraum-icon.svg');
  copyFileSync(icons + '/ios/AppIcon-60x60@3x.png', 'public/icons/apple-touch-icon.png');
  copyFileSync(icons + '/32x32.png', 'public/icons/tafelraum-32.png');
  for (const [size, file] of [[192, 'android/mipmap-xxxhdpi/ic_launcher.png'], [512, 'icon.png']]) {
    copyFileSync(icons + '/' + file, 'public/icons/tafelraum-' + size + '.png');
    copyFileSync(icons + '/' + file, 'public/icons/tafelraum-maskable-' + size + '.png');
  }
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
