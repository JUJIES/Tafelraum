# ![Tafelraum](docs/media/tafelraum-intro-banner.png)

<p align="center">
  <a href="README.de.md"><img src="docs/media/buttons/language-de.svg" alt="Deutsch"></a>
  <a href="README.md"><img src="docs/media/buttons/language-en-active.svg" alt="English (current)"></a>
</p>

**Tafelraum is an open-source digital whiteboard with a local lesson archive.** Keep tasks, answers and notes together on your screen. Choose which part of the board the class sees on the projector.

The board works without an account or AI. In the Mac app, you can also use ChatGPT to prepare teaching materials.

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=condensation"><img src="docs/media/buttons/lesson-en.svg" alt="Try the lesson"></a>
  <a href="https://youtu.be/_qb59liJ1io"><img src="docs/media/buttons/video-en.svg" alt="Watch the video"></a>
  <a href="#download-tafelraum"><img src="docs/media/buttons/mac-en.svg" alt="Download for Mac"></a>
  <a href="#under-the-hood"><img src="docs/media/buttons/developers-en.svg" alt="For developers"></a>
</p>

*The browser demo opens an English sample lesson with a read-only chat. Reloading resets your changes.*

[![Watch the video. The teacher sees the lesson archive, board, worksheet and teaching assistant. The class sees only the selected slide about water in three states.](docs/media/condensation-en.png)](https://youtu.be/_qb59liJ1io)

**[Watch the video](https://youtu.be/_qb59liJ1io)** · Welcome to Tafelraum · 7:08 · English captions · [German transcript](docs/welcome.de.md)

## Try a lesson

**Why does the outside of a glass of ice water get wet?** Open the [Year 8 physics lesson](https://tafelraum-demo.jujies.app/?lesson=condensation) to try the classroom display.

1. Zoom in on the worksheet and choose the hand tool. Type an answer next to “Ice is”.
2. Select **Start room view**, then click **1** on the worksheet. The second window shows just the worksheet. Type another answer and watch it appear there.
3. To show the presentation pictured above, select **Fit to content**, then **Capture clip**. Draw a frame around the blue presentation and click **2**.

A **clip** is a numbered area of the board. Switch between clips to change what the class sees while keeping your materials in place.

## Download Tafelraum

**[Download for Mac · Apple Silicon · 1.1.0](https://github.com/JUJIES/Tafelraum/releases/download/v1.1.0/Tafelraum-Public-1.1.0-macOS-arm64.zip)** · [First-open guide](https://github.com/JUJIES/Tafelraum/blob/v1.1.0/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [All releases](https://github.com/JUJIES/Tafelraum/releases)

Extract the ZIP, move **Tafelraum Public.app** to a permanent folder you can write to and open it there. The app is self-signed and has no Apple notarization. On a managed Mac, follow your school’s IT guidance.

**To prepare your own lesson**, choose a class, subject and unit, then create a lesson. Drop images or PDFs onto the board, add notes and frame tasks as clips. Reopen the lesson from your local archive to pick up where you left off with the board, materials and notes together.

[Your first lesson and updates](docs/GETTING_STARTED.md#1-choose-how-to-start) · [Data and backups](docs/DATA_AND_PRIVACY.md)

## Teaching assistant

In the Mac app, open **Settings → Teaching assistant → ChatGPT** and sign in with a ChatGPT account that includes Codex access. You can create worksheets, answer keys, presentations, interactive HTML exercises and simulations. Image generation depends on your account. Your account’s usage limits apply. The bars show how much Codex usage remains. Expand the row to see local reset times when available or refresh the values.

**Which model should I choose?** We recommend **Astra 6.3**, especially for creating listening exercises from a recording. You can choose another model in the chat. [What changes when I switch?](docs/CHATGPT.md#which-model-should-i-choose)

[Can Tafelraum read my private ChatGPT chats?](docs/CHATGPT.md) See what signing in shares, what stays on your Mac and how to disconnect.

Even drafts can send messages, attachments and lesson content to ChatGPT. Use only material you have permission to share.

**Try it** by attaching a sample photo of a cold glass and asking the assistant for a worksheet.

> Create a Year 8 worksheet based on this photo. Ask where the droplets might have come from. What could the class observe to check whether the glass is leaking? Put the answers on a separate sheet.

Signing in is enough for the materials above. **A separate OpenAI API key** is required for text-to-speech and for direct sentence or translation checks in exercises that support them. This usage is billed separately.

[Sign-in and permissions](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac) · [Set up an API key and check costs](docs/MEDIA_API.md)

## Why I built Tafelraum

For a long time, I planned my lessons in OneNote. What I missed most was being able to see the whole lesson on my screen while showing the class just the part I wanted them to see.

When I started using ChatGPT, my teaching materials ended up scattered across conversations, sometimes mixed in with personal chats. Codex could automate much of the work, but I found it too technical for everyday classroom use.

Now when I open a lesson before class, the board, worksheet and answer key are all in one place.

## Under the hood

The board uses React and Excalidraw. A [projection plan](prototypes/surface-shell-a-b/src/live/public-projection-plan.ts) determines what the class sees in the second window. The local archive stores the board and lesson materials together. You can also build [interactive HTML activities](docs/agent-examples/README.md).

[Architecture](docs/ARCHITECTURE.md#change-map) · [Documentation](docs/README.md)

### Try it on your computer

<details>
<summary>Run from source with Git, Node.js 22.18+ and npm</summary>

```sh
git clone https://github.com/JUJIES/Tafelraum.git
cd Tafelraum/prototypes/surface-shell-a-b
npm ci
npm start
```

`npm start` runs the browser version without the built-in Mac teaching assistant. Open the address printed in the terminal. For live reload, use `npm run dev`.

Keep the full checkout for the bundled Excalidraw fork. Back up `local-data/public-lessons/` at the repository root before deleting the checkout.

</details>

[Build the Mac app with the teaching assistant](docs/DEVELOPMENT_MAC.md)

## Get involved

I built Tafelraum for my own classes. If you try it, I’d like to hear what works, what’s missing and what gets in the way while you teach.

You can [suggest an improvement or report a bug](https://github.com/JUJIES/Tafelraum/issues/new/choose) in English or German. To work on the code or documentation, see the [contribution guide](CONTRIBUTING.md).

Please [report security issues privately](SECURITY.md).

## Licence

Copyright © 2026 JUJIES and contributors. You may use, modify and redistribute Tafelraum under the [GNU GPL version 3 or later](LICENSE) (`GPL-3.0-or-later`). Tafelraum comes without warranty.

[Licence scope](docs/implementation/55_PROJECT_LICENSE_AND_PUBLIC_IDENTITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)
