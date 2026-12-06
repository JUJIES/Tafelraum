# Images and speech

Use the section relevant to the task. Local files are enough. Keep the agent kit read-only and run the commands below in your own writable working directory. For CLI use, set `NODE` to the absolute path of the runtime in the starting prompt and `KIT` to the absolute path of the folder containing the kit README. On Windows set the same paths in PowerShell and invoke the runtime with `& $NODE`.

## Images and illustrations

- Use an existing image or a tool such as ImageGen if an illustration helps. Describe the subject, perspective, background and intended use. Keep private recordings and student data out of external services.
- Use local SVG for precise geometry or moving parts. Keep measurements, labels and answers editable in HTML or SVG. Check the image at its intended size and transparent images on light and dark backgrounds. Record the source, reuse rights and, where generated, the tool and prompt in the working project.
- Import a standalone PNG or JPEG through the lesson workflow. If placing it on the canvas, check the aspect ratio and crop. In HTML materials, keep selected files in `assets/` and provide meaningful alt text. For print, check grayscale and space.
- The explanation generator takes one local PNG, JPEG or WebP per `--image`. Reference it from the scene as `assets/boot.png`. Use a unique filename with ASCII letters, digits, dots, hyphens or underscores. Pass regular files only. Check decoding, transparency and content in the browser.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" fahrt.js fahrt-film "Die Überfahrt" --image boot.png
```

## Recording, speaking and listening

For one listening exercise, try recording a short direction in a local file
such as `route.wav`. Play it back and check whether the listener can identify
the turn on a map. Deliver the recording and prompt directly. Only if asked
to add it to a lesson, use [lesson import](../../.agents/skills/tafelraum-unterricht-organisieren/SKILL.md)
with `import --file route.wav`. No player package or provider is needed.

Choose speech when hearing pronunciation, rhythm or a dialogue adds something learners need. A short replay can help learners listen for a specific cue. A pause can give them time to repeat or respond. When both the audio and a transcript are useful, decide when to show the transcript based on what learners should attend to.

Use your own recordings, a local speech model or an authorized provider. Follow the [format and synchronization rules](../agent-video/FORMAT.md) for explanations. For the speech adapter, a standalone listening text can be a UTF-8 `.txt` file with one WAV per non-empty line, up to 200 lines of 210 characters each. For dialogue, use separate working directories for each voice and number the checked clips in speaking order.

The adapter reads only the selected provider's environment variable. Supply the key in the protected process context. Keep it out of chat, command arguments, packages, archives and version control. The app's sentence-checking key is separate. Local preview needs no key.

| Provider | Variable | Voice | Output |
| --- | --- | --- | --- |
| [OpenAI](https://developers.openai.com/api/docs/guides/text-to-speech) | `OPENAI_API_KEY` | e.g. `alloy` | `gpt-4o-mini-tts`, PCM |
| [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) | `ELEVENLABS_API_KEY` | Available voice ID | `eleven_multilingual_v2`, PCM 24 kHz |

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" --text fahrt.js
"$NODE" "$KIT/scripts/lesson-speech.mjs" openai fahrt.js sprache alloy
"$NODE" "$KIT/scripts/lesson-speech.mjs" elevenlabs hoertext.txt hoerprobe VOICE_ID
```

These commands stay local. Review the text, pronunciation, provider and cost. Add `--send` to the chosen speech command only when external synthesis has been authorized. Each section sends its text, voice and format settings to one provider. Use only material cleared for that provider and keep private information out. Preview and send require UTF-8 without null characters, including in decoded scene text.

The adapter writes one numbered mono WAV per section to a new directory. It stops on invalid responses, including recognized error pages, JSON and PCM shorter than 10 ms. Completed WAVs stay available. Review them and generate only missing sections after an error. Avoid automatic retries or provider changes.

```sh
"$NODE" "$KIT/scripts/create-explanation.mjs" fahrt.js fahrt-mit-ton "Die Überfahrt · KI-Stimme" sprache --image boot.png
```

Use individual WAVs as imported audio or in a local HTML package. Label AI-generated voices and identify silent explanations as text versions. Listen to the full audio before handoff and check that switching media leaves only the intended output audible. Follow the [teaching workflow](../../.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md) (German) for preparation, import and canvas placement.
