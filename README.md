# ![Tafelraum](docs/media/tafelraum-folders.png)

<p align="center">
  <a href="README.de.md"><img src="docs/media/buttons/language-de.svg" alt="Deutsch"></a>
  <a href="README.md"><img src="docs/media/buttons/language-en-active.svg" alt="English (current)"></a>
</p>

**Tafelraum is an open-source digital whiteboard with a local lesson archive.** Prepare the full lesson on your screen and choose what to show on the projector. You can use the board without an account or AI.

With your ChatGPT account, you can create worksheets, answer keys, presentations, interactive HTML exercises and simulations in the Mac app. You can also generate illustrations if your account supports it.

---

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><img src="docs/media/buttons/lesson-en.svg" alt="Try the lesson"></a>
  <a href="https://youtu.be/_4mNDGkZZxQ"><img src="docs/media/buttons/video-en.svg" alt="Watch the video"></a>
  <a href="#download-tafelraum"><img src="docs/media/buttons/mac-en.svg" alt="Download for Mac"></a>
  <a href="#under-the-hood"><img src="docs/media/buttons/developers-en.svg" alt="For developers"></a>
</p>
<p align="center"><em>Browser demo in German · Read-only sample chat · Reload to reset the lesson.</em></p>

[![Watch the video. The teacher sees the lesson archive, board, worksheet and teaching assistant. The class sees only the selected slide about water in three states.](docs/media/condensation-en.png)](https://youtu.be/_4mNDGkZZxQ)

*Digitales Whiteboard meets ChatGPT · 7:14 · German narration · [German transcript](docs/welcome.de.md)*

## Why I built Tafelraum

For a long time, I planned my lessons in OneNote. What I missed most was being able to see the whole lesson on my screen while showing the class just the part I wanted them to see.

When I started using ChatGPT, my teaching materials ended up scattered across conversations, sometimes mixed in with personal chats. Codex could automate much of the work, but I found it too technical for everyday classroom use.

Now when I open a lesson before class, the board, worksheet and answer key are all in one place.

## In your classroom

| Step | What you can do |
| --- | --- |
| Start a lesson | Choose a class, subject and unit, then create a lesson. |
| Create materials | Ask the teaching assistant for a worksheet with a separate answer key or an interactive exercise. |
| Prepare the board | Arrange images, PDF pages and videos, then cover the answer. |
| Present | Draw a frame around a task and select its numbered clip to show it on the projector. |
| Work together | Write on the board, explore a simulation and reveal the answer. |
| Continue later | Reopen the saved lesson in your local archive with its materials and notes. |

## Download Tafelraum

**[Download for Mac · Apple Silicon · 1.0.0](https://github.com/JUJIES/Tafelraum/releases/download/v1.0.0/Tafelraum-Public-1.0.0-macOS-arm64.zip)** · [First-open guide](https://github.com/JUJIES/Tafelraum/blob/v1.0.0/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [All releases](https://github.com/JUJIES/Tafelraum/releases)

The Mac app is self-signed and has no Apple notarization. Read the guide in the ZIP before opening it. For a managed Mac, check with your school’s IT team.

[Your first lesson and updates](docs/GETTING_STARTED.md#1-choose-how-to-start) · [Data and backups](docs/DATA_AND_PRIVACY.md)

## Teaching assistant

In the Mac app, sign in under **Settings → Teaching assistant → ChatGPT**. You don’t need a separate API key to create the materials listed above.

Even drafts can send messages, attachments and lesson content to ChatGPT. For your first try, use a sample photo without personal data.

> Create a worksheet for Year 8 based on the photo of the cold glass. Start by asking where the droplets might have come from. Put the answers on a separate sheet.

To generate speech files for listening exercises or dialogues, you need an **OpenAI API key**. OpenAI bills text-to-speech separately.

[Set up an API key and check costs](docs/MEDIA_API.md) · [Sign-in and permissions](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac)

## Under the hood

The board uses React and Excalidraw. A [projection plan](prototypes/surface-shell-a-b/src/live/public-projection-plan.ts) determines what the class sees in the second window. The local archive stores the board and lesson materials together. You can also build [interactive HTML activities](docs/agent-examples/README.md).

[Architecture](docs/ARCHITECTURE.md#change-map) · [Contributing](CONTRIBUTING.md) · [Documentation](docs/README.md)

### Try it on your computer

<details>
<summary>Instructions for Git, Node.js 22.18+ and npm</summary>

```sh
git clone https://github.com/JUJIES/Tafelraum.git
cd Tafelraum/prototypes/surface-shell-a-b
npm ci
npm start
```

`npm start` runs the browser version without the built-in Mac teaching assistant. Open the address printed in the terminal. For live reload, use `npm run dev`. Keep the full checkout for the bundled Excalidraw fork. Back up `local-data/public-lessons/` at the repository root before deleting the checkout.

</details>

[Build the Mac app with the teaching assistant](docs/DEVELOPMENT_MAC.md)

[Report a bug or suggest an idea](https://github.com/JUJIES/Tafelraum/issues). Only include examples you can share publicly.

### Licence

Copyright © 2026 JUJIES and contributors. You may use, modify and redistribute Tafelraum under the [GNU GPL version 3 or later](LICENSE) (`GPL-3.0-or-later`). Tafelraum comes without warranty.

[Licence scope](docs/implementation/55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Contributing](CONTRIBUTING.md)
