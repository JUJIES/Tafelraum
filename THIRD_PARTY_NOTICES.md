# Third-party notices

Tafelraum’s own contributions use [GPL-3.0-or-later](LICENSE) within the [project scope](docs/implementation/55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md). Dependencies, fonts and third-party illustrations retain their own terms. The table lists direct app dependencies as recorded in the public source inventory. Consult the [app lockfile](prototypes/surface-shell-a-b/package-lock.json) for resolved packages and the original notices for their terms.

| Package | Recorded version | Package licence | Use |
| --- | --- | --- | --- |
| [@cortex-js/compute-engine](https://github.com/cortex-js/compute-engine) | 0.27.0 | MIT | App, dependencies, offline scientific calculator |
| [@excalidraw/excalidraw](https://github.com/excalidraw/excalidraw) | 0.18.1 | MIT | App, dependencies, [Tafelraum fork R30](docs/ENGINE_LAB.md) |
| [@fluentui/svg-icons](https://github.com/microsoft/fluentui-system-icons) | 1.1.348 | MIT | App, dependencies |
| [@tauri-apps/api](https://github.com/tauri-apps/tauri) | 2.13.0 | Apache-2.0 OR MIT | App, dependencies |
| [@zip.js/zip.js](https://github.com/gildas-lormeau/zip.js) | 2.33.0 | BSD-3-Clause | App, dependencies, local lesson exchange |
| [lucide-react](https://github.com/lucide-icons/lucide) | 1.96.0 | ISC | App, dependencies |
| `marked` | 16.4.2 | MIT | App, dependencies |
| [pdfjs-dist](https://github.com/mozilla/pdf.js) | 6.5.438 | Apache-2.0 | App, dependencies |
| `polygon-clipping` | 0.15.7 | MIT | App, dependencies |
| `qrcode` | 1.5.4 | MIT | App, dependencies |
| [react](https://github.com/react/react) | 19.3.1 | MIT | App, dependencies |
| [react-dom](https://github.com/react/react) | 19.3.1 | MIT | App, dependencies |
| `rrweb` | 2.2.0 | MIT | App, dependencies |
| [@tauri-apps/cli](https://github.com/tauri-apps/tauri) | 2.13.1 | Apache-2.0 OR MIT | App, devDependencies |
| [@types/qrcode](https://github.com/DefinitelyTyped/DefinitelyTyped) | 1.5.6 | MIT | App, devDependencies |
| [@types/react](https://github.com/DefinitelyTyped/DefinitelyTyped) | 19.3.4 | MIT | App, devDependencies |
| [@types/react-dom](https://github.com/DefinitelyTyped/DefinitelyTyped) | 19.3.0 | MIT | App, devDependencies |
| [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) | 6.1.1 | MIT | App, devDependencies |
| [jsqr](https://github.com/cozmo/jsQR) | 1.4.0 | Apache-2.0 | App, devDependencies, offline QR reading in lesson chat |
| [playwright](https://github.com/microsoft/playwright) | 1.66.1 | Apache-2.0 | App, devDependencies |
| [pngjs](https://github.com/lukeapage/pngjs) | 5.0.0 | MIT | App, devDependencies, PNG decoding in lesson chat |
| [typescript](https://github.com/microsoft/TypeScript) | 7.0.2 | Apache-2.0 | App, devDependencies |
| [vite](https://github.com/vitejs/vite) | 8.2.6 | MIT | App, devDependencies |

## Notices and source material

| Component | Notice or source | Scope |
| --- | --- | --- |
| Lesson chat QR tools | The desktop staging step includes the original package notices in `qrcode/license`, `dijkstrajs/LICENSE.md`, `pngjs/LICENSE` and `jsqr/LICENSE` under the chat runtime’s `node_modules`. | Includes the transitive dependency `dijkstrajs` 1.0.3 (MIT). |
| Fluent icons | [Original MIT notice](prototypes/surface-shell-a-b/src/icons/NOTICE.md) | Preserve the notice when distributing the icon geometry. |
| Calculator | [MIT notices](prototypes/surface-shell-a-b/public/licenses/calculator/) | Compute Engine, complex-esm and decimal.js. |
| rrweb | [Original MIT text](prototypes/surface-shell-a-b/public/licenses/rrweb-2.2.0-MIT.txt) | The recorded version is 2.2.0. |
| DocRes adapter | [Included licence](prototypes/surface-shell-a-b/document-image/LICENSE.DocRes), [upstream project](https://github.com/ZZZHANG-jx/DocRes) | The public source does not include the private Python runtime or model weights. |
| Project icons and demo illustrations | [Asset provenance](ASSET_PROVENANCE.md) | Includes the public preview illustrations and the original transport demo. |
| Web fonts | [Web licence inventory](prototypes/surface-shell-a-b/public/licenses/) | Retain font-specific terms. Liberation Sans 1.05 includes GPL v2 and an exception. Its original source and patch are identified in the source evidence. |
| PDF.js and WASM | [Notice manifest](prototypes/surface-shell-a-b/public/licenses/pdfjs-dist/provenance.json) | Nine original licence texts are checked as part of the build. |
| Worksheet references | [Reference provenance](docs/agent-references/PROVENANCE.md) | Some engine illustrations are CC BY-SA; the Lucide icons retain their ISC notices. |

## Verify an inventory

The native dependency declarations and resolution are in [Cargo.toml](prototypes/surface-shell-a-b/src-tauri/Cargo.toml) and [Cargo.lock](prototypes/surface-shell-a-b/src-tauri/Cargo.lock). The optional mobile capture relay has no external npm dependencies. The private remote participant service is outside this public edition.

The [source distribution guide](SOURCE_DISTRIBUTION.md) describes the hash checks for the third-party material actually shipped in Git. Build checks cover the web notices, project licence copies and declared asset hashes. An inventory of a source tree is distinct from an inventory of a packaged desktop application, its fonts, native runtimes and transitive libraries.

When updating a dependency, check the resolved version and licence, update affected notices and rerun the build checks. When adding an illustration or another copied asset, record its source, licence and modifications alongside it. Original notices and licence texts remain authoritative.

## macOS ARM64 desktop build

The [Mac preparation step](prototypes/surface-shell-a-b/scripts/prepare-desktop-resources.sh)
runs [the notice collector](scripts/mac-notices/collect.mjs) through
`prepare-runtime-notices.mjs` after staging Node and lesson chat. Inspect
`desktop-resources/runtime/licenses/dependencies/` in the finished bundle.

- `NOTICES.txt` preserves package texts, including Marked’s Markdown notice
  for John Gruber, polygon-clipping’s attribution for the Martinez code and
  the Playwright third-party notices. Paths to source archives are relative to this file.
- `inventory.json` records SHA-256 for the aggregate and individual texts.
  npm entries correspond to installed lockfile locations after `npm ci`, including
  nested and development packages. Missing optional packages are skipped.
  `chatRuntime` identifies matching copies in the staged lesson chat, including
  Playwright, Playwright Core, qrcode, dijkstrajs, pngjs and jsQR.
- Cargo uses locked metadata for `aarch64-apple-darwin` with
  `tauri/custom-protocol`. Roles follow normal, build and procedural macro
  dependencies. Development-only edges are excluded. Both inventories are
  conservative and include tools and code that may be removed by bundling or linking.
- `sources/*.crate` contains the unmodified MPL-2.0 Cargo packages from the
  standard Cargo registry cache, checked against `Cargo.lock`. Extract each
  with `tar -xzf`. The npm MPL entries link to the corresponding upstream
  sources, including the Lightning CSS build tool.

Some archives omit the grant or refer to standard terms. The
[reviewed supplements](scripts/mac-notices/supplemental.mjs) identify matching
project texts, README sections, original URLs and checksums, and distinguish
standard terms from author attribution. Review these mappings when updating
packages, including the objc2 upstream notes on Apple SDKs. The collector
rejects missing evidence and mismatched versions. It does not decide licence
compatibility or check external runtimes supplied separately.

Run `node --test scripts/mac-notices.test.mjs scripts/distribution-notices.test.mjs scripts/license-evidence.test.mjs`
from the repository root. For a full check, use a fresh Mac staging directory,
compare the inventory and hashes with the final package and inspect the source
archives. Keep the separately staged Node, chat runtime and web notices together.

The Mac menu opens `desktop-resources/runtime/licenses/`. For builds with
the bundled Python helper, [assistant evidence](prototypes/surface-shell-a-b/runtime-licenses/assistant/README.txt)
includes the original Codex LICENSE and NOTICE, Ratatui, ripgrep and Python
notices. The build also copies the upstream voice manifest, notices and build
recipe and verifies source archives for GLib, proxy-libintl, GStreamer and its
base and good plugins. These are separate from the npm/Cargo inventory.
Review the upstream binary distribution and any library replacement or
relinking requirements separately before licensing or distributing a new build.

## Encrypted archive backups

The macOS desktop and the [synthetic lab](scripts/backup-lab/Cargo.lock)
share the [archive container](prototypes/surface-shell-a-b/src-tauri/src/archive-container/Cargo.toml).
Use the desktop lockfile for shipped versions. Direct crates age 0.13.0,
anyhow 1.0.106, fs2 0.4.3, serde 1.0.230, serde_json 1.0.158, sha2 0.10.9
and tempfile 3.27.0 are offered under MIT or Apache-2.0. rustix 1.1.x is
available under Apache-2.0 WITH LLVM-exception, Apache-2.0 or MIT. unicode-normalization
0.1.26 also requires Unicode-3.0. zip 9.9.0 uses MIT.

The Mac inventory includes the project licence for the local archive container.
For crates without licence files in the registry archive, the [notice collector](scripts/mac-notices/supplemental.mjs)
pins upstream MIT texts for age, age-core, cookie-factory, fluent-langneg and
intl_pluralrules. It includes the Apache-2.0 terms for io_tee.
