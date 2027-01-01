# Tafelraum app icons

[Ordner · A](app-icon-macos.svg) is the source for the three folders from the intro, without the cursor. It replaces the TR cards and the separate startup artwork. Edit the SVG here and regenerate the whole set together.

From `prototypes/surface-shell-a-b/` on macOS with the locked dependencies and Playwright Chromium installed, run

```sh
node generate-app-icons.mjs
```

The generator renders the SVG at ten macOS sizes and thickens the folder outlines at 16 and 32 logical pixels. Apple’s iconutil packages the ICNS. Tauri generates the remaining platform sizes from the 1024 px PNG before the generator installs the approved Mac and small browser sizes. Running Tauri icon alone overwrites them.

The startup page uses `desktop-shell/icon.png` before the web app loads. Vite’s browserIcons plugin serves native sizes for tabs and the web manifest. The generator also refreshes the static SVG and PNGs in `public/`.

Review the artwork in `desktop-shell/index.html` and extract the Mac sizes into a fresh directory with `iconutil -c iconset src-tauri/icons/icon.icns -o "$(mktemp -d)/preview.iconset"`. Update the reviewed hashes in `public/licenses/tafelraum/provenance.json` and run `npm run build` to check the source and packaged notices.
