# Tafelraum app icons

macOS uses [B · Dock](app-icon-macos.svg), the layered cards and handwritten TR from the Tafelraum intro. The editable SVG is the source for `icons/icon.icns`. Other native platforms use [app-icon.png](app-icon.png). Web icons are independent.

Tauri CLI 2.12.6 reproduces all ten extracted PNG sizes of the checked-in ICNS. Container order can vary. The current CLI 2.13.1 rasterizes edges differently. Compare the sizes with `iconutil -c iconset` before replacing the bundle icon.

From `prototypes/surface-shell-a-b/`, generate a candidate in a temporary directory.

```sh
out=$(mktemp -d)
node_modules/.bin/tauri icon src-tauri/app-icon-macos.svg -o "$out"
iconutil -c iconset "$out/icon.icns" -o "$out/candidate.iconset"
iconutil -c iconset src-tauri/icons/icon.icns -o "$out/current.iconset"
diff -qr "$out/current.iconset" "$out/candidate.iconset"
```

After review, use `cp "$out/icon.icns" src-tauri/icons/icon.icns` to accept the candidate. To refresh all native platforms, run `node_modules/.bin/tauri icon src-tauri/app-icon.png` and restore the approved macOS icon because Tauri writes every platform by default. When changing a source, update its SHA-256 in `public/licenses/tafelraum/provenance.json` and run `node scripts/check-project-license.mjs` from the repository root.

The Vite browserIcons plugin uses the generated PNG sizes for browser tabs, home screens and the web manifest. Updating only the macOS ICNS leaves those sizes unchanged.
