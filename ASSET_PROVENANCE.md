# Project asset provenance

JUJIES maintains Tafelraum. Contact: mail@jujies.app.

| Asset | Source and provenance |
| --- | --- |
| macOS app icon | [B · Dock](prototypes/surface-shell-a-b/src-tauri/app-icon-macos.svg) adapts the project intro’s handwritten TR and layered cards in SVG. [Tauri generates the ICNS](prototypes/surface-shell-a-b/src-tauri/APP_ICON.md) from this vector source. |
| Other native app icons | The maintainer confirmed ImageGen as the source of `prototypes/surface-shell-a-b/src-tauri/app-icon.png`. Tauri generates the platform icon sizes under `src-tauri/icons/`. |
| Web icons | The maintainer confirmed the project icon group, including `prototypes/surface-shell-a-b/public/tafelraum-icon.svg` and the PNGs under `public/icons/`. Earlier vectorisation steps were not reconstructed. |
| Transport illustration | Created with ImageGen without a reference picture. The [asset note](prototypes/surface-shell-a-b/src/assets/demo/README.md) records the prompt and purpose. |
| Worksheet references | The HTML references include local illustrations, icons and accompanying licence texts. Their [provenance record](docs/agent-references/PROVENANCE.md) distinguishes project originals from third-party material. |
| Preview lessons | The eclipse diagram, survey map and harbour illustration are original inline SVGs from [illustrations.mjs](preview/lessons/illustrations.mjs). The starter pictures are original vector scenes from [pictures.mjs](preview/lessons/pictures.mjs). The routes, reports and teaching prompts were invented for the demo. |
| Agent onboarding fixtures | The [test fixtures](scripts/fixtures/agent-media/) are an original two-page PDF with simple vector shapes and a generated silent blue clip encoded with FFmpeg/x264. They contain synthetic content and ship as source tests. |

The [public asset manifest](prototypes/surface-shell-a-b/public/licenses/tafelraum/provenance.json) records hashes for the core project assets. The build checks the files against that manifest. The maintainer’s ImageGen statement records provenance and does not establish exclusive rights to generated output. Original generation sessions for the ImageGen icons are unavailable.

The [README wordmark](docs/media/tafelraum.png) comes from the Tafelraum logo animation. The [English](docs/media/product-en.png) and [German](docs/media/product-de.png) README images pair the teacher and classroom windows captured from the public condensation demo. Both use the same synthetic lesson and sample conversation. The earlier [English](docs/media/welcome-en.jpg) and [German](docs/media/welcome-de.jpg) video previews combine a teacher view from the [welcome video](https://youtu.be/WEj4NcAyuJ8) with the opening slide of the synthetic condensation lesson. The [German transcript](docs/welcome.de.md) follows the narration and chapter times of that video.

The [preview browser check](preview/check-condensation.mjs) checks the teacher and Room windows for the condensation lesson. The optional NASA video streams from its original [YouTube publication](https://www.youtube.com/watch?v=hyf5JF_VxwM) after activation. No video bytes or third-party thumbnails are bundled.

The [project licence](LICENSE) applies to the project’s own assets where rights exist. Fluent and Lucide controls, fonts and other third-party components keep their [original notices and terms](THIRD_PARTY_NOTICES.md).
