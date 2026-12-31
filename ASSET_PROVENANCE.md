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

## Tutorial and Agent Kit media

The five welcome sound effects have a [documented assessment](#welcome-sound-effects).
For the other groups, confirm the applicable terms and permissions for sharing
the files in source and packaged form, including downstream reuse and attribution.
Replace or exclude files whose rights cannot be established.

Paths for the first four groups are relative to [tutorials](prototypes/surface-shell-a-b/pilot/tutorials/).

| Files | Evidence and remaining questions |
| --- | --- |
| `welcome/audio/` (35 MP3s) | The [pilot guide](prototypes/surface-shell-a-b/pilot/README.md#voice) identifies the German narration as GPT-Live with the Flitz AI voice. The [voice profile](scripts/voiceover/welcome-flitz.json) and [script](prototypes/surface-shell-a-b/pilot/tutorials/welcome/narration.json) document direction and text. Confirm which speech output terms applied to the recorded takes. |
| `welcome/effects/` (5 MP3s) | The maintainer confirmed that all five effects were generated with Sound in ChatGPT. [Review of redistribution terms](#welcome-sound-effects). |
| `welcome/assets/` (3 PNGs and 2 PDFs), `welcome/cover.png` | The [synthetic example](prototypes/surface-shell-a-b/pilot/tutorials/welcome/chat.json) illustrates an assistant workflow. The [seed](prototypes/surface-shell-a-b/pilot/tutorials/welcome/seed.mjs) uses `einstieg.png`, `beobachtung.png`, `glasbogen/blatt.png` and `loesungen.pdf`. [Staging](prototypes/surface-shell-a-b/pilot/samples.mjs) copies the whole assets folder, including `uebung.pdf`. The separate cover is outside that folder. Confirm authorship and source permissions for the files and embedded imagery, including the glass photo. The example conversation cannot establish ownership. |
| `materials/audio/` (16 MP3s), `materials/assets/{Morgen,Nacht}.png` | The pilot guide identifies the authoring reference voice as OpenAI Marin via Realtime. Confirm speech output terms and the origin of both images. The standard web build excludes the reference lesson and its audio. Public sample staging selects Welcome only. |
| [Agent Kit dialogue](docs/agent-examples/dialogue/README.md) (3 MP3s) | The editing history identifies Marin as Mia and Cedar as Ben in the fictional exchange. `change-of-plans.mp3` is the final dialogue. `ben-abc.mp3` and `mia-cde.mp3` compare takes. Confirm speech output terms for both the final recording and the edited comparisons. |

### Welcome sound effects

Reviewed on 2026-12-31. The maintainer confirmed the origin of
`click.mp3`, `drop.mp3`, `key1.mp3`, `key2.mp3` and `key3.mp3`
in the [effects folder](prototypes/surface-shell-a-b/pilot/tutorials/welcome/effects/).
The files entered this repository in commit `70fcfdd` on 2026-12-24.
That date records inclusion, not generation.

OpenAI describes [Sound](https://help.openai.com/en/articles/20001764-generating-sound-in-chatgpt-and-codex)
as a tool for creating effects for projects. Under the
[European Terms of Use](https://openai.com/policies/eu-terms-of-use/)
(updated 2026-01-16), OpenAI assigns its rights in output to the user to
the extent permitted by law. Section 8 of the
[Service Terms](https://openai.com/policies/service-terms/) (updated 2026-12-14)
restricts recordings from ChatGPT voice conversations. These five non-speech
effects were generated separately with Sound.

**Assessment.** We found no Sound-specific restriction preventing distribution
of these effects in the app, demo or source repository as individual MP3s,
including commercial reuse. We plan to retain them. This is an interpretation
of the published terms, not an express GPL grant from OpenAI or a claim of
exclusive copyright. It does not cover narration, dialogue or music.
