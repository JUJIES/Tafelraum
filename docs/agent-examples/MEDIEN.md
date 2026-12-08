# Images and speech

Use the section relevant to the task. Local files are enough. Keep the agent kit read-only and run the commands below in your own writable working directory. For CLI use, set `NODE` to the absolute path of the runtime in the starting prompt and `KIT` to the absolute path of the folder containing the kit README. On Windows set the same paths in PowerShell and invoke the runtime with `& $NODE`.

## Media tools in the Tafelraum assistant

Use these tools when they are listed for the current conversation and the
requested material benefits from a generated image or voice. The teacher authorizes specific requests or enables
automatic media for the current connection. Provider charges can apply to each request.
Keep student data and private recordings out of tool inputs. Use only material
cleared for external processing. Never ask for a key or call a provider from
the assistant shell.

| Tool | Input | Local result |
| --- | --- | --- |
| `generate_image` | `{prompt, size}`. Prompt up to 1800 characters. Size `1024x1024`, `1536x1024` or `1024x1536`. | One PNG. |
| `synthesize_speech` | `{voice, segments}`. Voice `marin` or `cedar`. Provide 1–6 non-empty strings in order, at most 500 characters each and 1800 in total. | Ordered mono PCM16 WAVs at 24 kHz. |

Use the returned `files[].path` relative to the writable working directory.
Keep the files local and review the result before including it in a package.
Use `offer_material` for a durable result with an adoption button.
For a requested archive handoff
of an HTML material, include the selected files in the local package and use
the confirmed package import. For a separate generated PNG or WAV in the
integrated assistant, use `archive_request` with action `import_media`.
Pass `optionsJson` with the open lesson ID as `lesson`, the exact returned
`path` and a descriptive `name` without extension. Only unchanged files
from the current runtime qualify. The teacher confirms each archival write.
Individual approval allows one batch per media type per turn. Automatic
approval allows distinct, task-relevant revisions. Submit the intended
segments together, with the exact words to speak. A dialogue can use approved
local recordings or separate voice batches when needed. After a denial,
failure or unclear result, disclose which files are available and leave any new
attempt to the teacher’s decision. If the tools are unavailable, work with
cleared local material or state which media are missing.

## Images and illustrations

- Use a cleared existing image or `generate_image` if an illustration helps. Describe the subject, perspective, background and intended use. Keep private recordings and student data out of external services.
- Use local SVG for precise geometry or moving parts. Keep measurements, labels and answers editable in HTML or SVG. Check the image at its intended size and transparent images on light and dark backgrounds. Record the source, reuse rights and, where generated, the tool and prompt in the working project.
- With the connected standalone kit, import a standalone PNG or JPEG through the lesson workflow. If placing it on the canvas, check the aspect ratio and crop. In HTML materials, keep selected files in `assets/` and provide meaningful alt text. For print, check grayscale and space.
- The explanation generator takes one local PNG, JPEG or WebP per `--image`. Reference it from the scene as `assets/boot.png`. Use a unique filename with ASCII letters, digits, dots, hyphens or underscores. Pass regular files only. Check decoding, transparency and content in the browser.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" fahrt.js fahrt-film "Die Überfahrt" --image boot.png
```

## Recording, speaking and listening

For one listening exercise, try recording a short direction in a local file
such as `route.wav`. Play it back and check whether the listener can identify
the turn on a map. With the connected standalone kit, deliver the recording
and prompt directly. For a requested addition to a lesson use [lesson import](../../.agents/skills/tafelraum-unterricht-organisieren/SKILL.md)
with `import --file route.wav`.

Choose speech when hearing pronunciation, rhythm or a dialogue adds something learners need. A short replay can help learners listen for a specific cue. A pause can give them time to repeat or respond. When both the audio and a transcript are useful, decide when to show the transcript based on what learners should attend to.

Use your own recordings, a local speech model or `synthesize_speech` when
available. Follow the [format and synchronization rules](../agent-video/FORMAT.md)
for explanations. For short prompts or dialogues, keep a separate script and
check the speaker order. Listen for every required word, pronunciation,
natural pauses, background noise and cut-off endings. Use the tool’s
`transcriptCheck` as an additional check. Listen against the requested text,
especially when the status is `review` or `unavailable`.

### Standalone speech CLI

Outside the integrated assistant, an authorized operator can use the separate
speech adapter. A standalone listening script can be a UTF-8 `.txt` file with
one WAV per non-empty line, up to 200 lines of 210 characters each. For dialogue,
use separate working directories for each voice and number the checked clips
in speaking order. The adapter reads the selected provider's environment
variable from its protected process context. Keep it out of chat, command
arguments, packages, archives and version control. The local preview needs no key.

| Provider | Variable | Voice | Output |
| --- | --- | --- | --- |
| [OpenAI](https://developers.openai.com/api/docs/guides/realtime-conversations) | `OPENAI_API_KEY` | `marin` or `cedar` | Realtime, PCM 24 kHz |
| [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) | `ELEVENLABS_API_KEY` | Available voice ID | `eleven_multilingual_v2`, PCM 24 kHz |

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" --text fahrt.js
"$NODE" "$KIT/scripts/lesson-speech.mjs" openai fahrt.js sprache marin
"$NODE" "$KIT/scripts/lesson-speech.mjs" elevenlabs hoertext.txt hoerprobe VOICE_ID
```

These previews stay local. Review the text, pronunciation, provider and cost.
Add `--send` to the chosen speech command only after explicit authorization
for external synthesis. The adapter writes one numbered mono WAV per section
to a new directory. Completed files stay available if a subsequent section
fails. Review them and seek approval for a new attempt on any missing sections.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" fahrt.js fahrt-mit-ton "Die Überfahrt · KI-Stimme" sprache --image boot.png
```

Use individual WAVs as imported audio or in a local HTML package. Label AI-generated voices and identify silent explanations as text versions. Listen to the full audio before handoff and check that switching media leaves only the intended output audible. Follow the [teaching workflow](../../.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md) (German) for preparation, import and canvas placement.
