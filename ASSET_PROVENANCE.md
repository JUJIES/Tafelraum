# Project asset provenance

JUJIES maintains Tafelraum. Contact: mail@jujies.app.

| Asset | Source and provenance |
| --- | --- |
| macOS app icon | [B · Dock](prototypes/surface-shell-a-b/src-tauri/app-icon-macos.svg) adapts the project intro’s handwritten TR and layered cards in SVG. [Tauri generates the ICNS](prototypes/surface-shell-a-b/src-tauri/APP_ICON.md) from this vector source. |
| Other native app icons | The maintainer confirmed ImageGen as the source of `prototypes/surface-shell-a-b/src-tauri/app-icon.png`. Tauri generates the platform icon sizes under `src-tauri/icons/`. |
| GitHub link in About | [GitHub Invertocat](prototypes/surface-shell-a-b/src/icons/GitHub_Invertocat_Black.svg) from the [GitHub Brand Toolkit](https://brand.github.com/foundations/logo). Used to identify the project repository. |
| Web icons | The maintainer confirmed the project icon group, including `prototypes/surface-shell-a-b/public/tafelraum-icon.svg` and the PNGs under `public/icons/`. Earlier vectorisation steps were not reconstructed. |
| Transport illustration | Created with ImageGen without a reference picture. The [asset note](prototypes/surface-shell-a-b/src/assets/demo/README.md) records the prompt and purpose. |
| Worksheet references | The HTML references include local illustrations, icons and accompanying licence texts. Their [provenance record](docs/agent-references/PROVENANCE.md) distinguishes project originals from third-party material. |
| Earlier preview sources (excluded from the current demo) | The eclipse diagram, survey map and harbour illustration are original inline SVGs from [illustrations.mjs](preview/lessons/illustrations.mjs). The starter pictures are original vector scenes from [pictures.mjs](preview/lessons/pictures.mjs). The routes, reports and teaching prompts were invented for the demo. |
| Agent onboarding fixtures | The [test fixtures](scripts/fixtures/agent-media/) are an original two-page PDF with simple vector shapes and a generated silent blue clip encoded with FFmpeg/x264. They contain synthetic content and ship as source tests. |

The [public asset manifest](prototypes/surface-shell-a-b/public/licenses/tafelraum/provenance.json) records hashes for the core project assets. The build checks the files against that manifest. The maintainer’s ImageGen statement records provenance and does not establish exclusive rights to generated output. Original generation sessions for the ImageGen icons are unavailable.

The [README wordmark](docs/media/tafelraum-intro-banner.png) comes from the Tafelraum logo animation. The [About dialog mark](prototypes/surface-shell-a-b/src/tafelraum-folders.svg) redraws its three folders as a project SVG. The [English](docs/media/condensation-en.png) and [German](docs/media/condensation-de.png) README images pair the teacher and classroom windows captured from the public condensation demo. Both use the same synthetic lesson and sample conversation. The [teacher](docs/images/condensation-teacher.jpg) and [Room](docs/images/condensation-room.png) screenshots show the same session after framing the presentation as clip 2. The [German transcript](docs/welcome.de.md) follows the narration and chapter times of the [German welcome video](https://youtu.be/1XvslVFzTSQ).

The [English preview materials](prototypes/surface-shell-a-b/pilot/tutorials/welcome/assets/en/) adapt the German welcome lesson for the English walkthrough. The two slides reuse the original glass photograph with English prompts. The worksheet, answer key, presentation and [sample conversation](prototypes/surface-shell-a-b/pilot/tutorials/welcome/en/chat.json) are localised examples. No live chat is required.

The [preview browser check](preview/check-condensation.mjs) checks the teacher and Room windows for the condensation lesson. The current demo blocks external video frames. The [earlier board source](preview/lessons/boards.mjs) references a [NASA video](https://www.youtube.com/watch?v=hyf5JF_VxwM). No video bytes or third-party thumbnails are bundled.

The [project licence](LICENSE) applies to the project’s own assets where rights exist. Fluent and Lucide controls, fonts and other third-party components keep their [original notices and terms](THIRD_PARTY_NOTICES.md).

## Tutorial and Agent Kit media

On 2026-12-31 the maintainer confirmed that Tafelraum was developed
independently, without a school commission, that the project images
and teaching materials are original or AI-assisted, and that all tutorial
and example voices were generated via the OpenAI API. This records the
maintainer’s account of the files listed below. Third-party credits in
[reference provenance](docs/agent-references/PROVENANCE.md) still apply.

The [OpenAI Services Agreement, section 4.1](https://openai.com/policies/services-agreement/)
assigns output rights to the customer as between the parties to the extent
permitted by law. These recordings are separate from ChatGPT voice
conversations. Keep the AI voice disclosure with the tutorial and dialogue.
The [project grant](docs/implementation/55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md)
covers the rights held by contributors. It does not imply that every generated
element has exclusive copyright.

Paths for the first five groups are relative to [tutorials](prototypes/surface-shell-a-b/pilot/tutorials/).

| Files | Provenance and distribution |
| --- | --- |
| `welcome/audio/` (35 MP3s) | The [pilot guide](prototypes/surface-shell-a-b/pilot/README.md#voice) identifies the German narration as GPT-Live with the Flitz AI voice. The [voice profile](scripts/voiceover/welcome-flitz.json) and [script](prototypes/surface-shell-a-b/pilot/tutorials/welcome/narration.json) document direction and text. The lesson picker identifies AI narration before playback. |
| `welcome/en/audio/` (35 MP3s), `welcome/assets/en/` | The [English script](prototypes/surface-shell-a-b/pilot/tutorials/welcome/en/narration.json) uses the GPT-Live Flitz AI voice. The English sample chat, slides, worksheet, answer key and particle model adapt the German examples directly. The slides reuse the original glass image with a generated background patch behind the English text. |
| `welcome/effects/` (5 MP3s) | The maintainer confirmed that all five effects were generated with Sound in ChatGPT. [Review of redistribution terms](#welcome-sound-effects). |
| `welcome/assets/` (3 PNGs and 2 PDFs), `welcome/cover.png` | The [synthetic example](prototypes/surface-shell-a-b/pilot/tutorials/welcome/chat.json) illustrates an assistant workflow. The [seed](prototypes/surface-shell-a-b/pilot/tutorials/welcome/seed.mjs) uses `einstieg.png`, `beobachtung.png`, `glasbogen/blatt.png` and `loesungen.pdf`. [Staging](prototypes/surface-shell-a-b/pilot/samples.mjs) copies the whole assets folder, including `uebung.pdf`. The separate cover is outside that folder. The maintainer’s confirmation includes the glass imagery. |
| `materials/audio/` (16 MP3s), `materials/assets/{Morgen,Nacht}.png` | The pilot guide identifies the authoring reference voice as OpenAI Marin via Realtime. The standard web build excludes the reference lesson and its audio. Public sample staging selects Welcome only. |
| [Agent Kit dialogue](docs/agent-examples/dialogue/README.md) (3 MP3s) | The editing history identifies Marin as Mia and Cedar as Ben in the fictional exchange. `change-of-plans.mp3` is the final dialogue. `ben-abc.mp3` and `mia-cde.mp3` compare takes. The API origin applies to the final dialogue and the comparison clips. |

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
