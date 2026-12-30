# ![Tafelraum](docs/media/tafelraum.png)

<p align="center">
  <a href="README.de.md"><img src="docs/media/buttons/language-de.svg" alt="Deutsch"></a>
  <a href="README.md"><img src="docs/media/buttons/language-en-active.svg" alt="English (current)"></a>
</p>

Tafelraum is a digital whiteboard you can use without an account or AI. On your Mac, you can save lessons locally and choose which part of the board your class sees.

**With your ChatGPT account**, you can ask the teaching assistant in the Mac app to create worksheets, answer keys, presentations and interactive HTML exercises and simulations. If your account supports image generation, you can also create illustrations. None of these tasks require a separate API key.

**With an OpenAI API key**, you can also turn text into audio files for listening exercises, dialogues or narration. OpenAI bills this text-to-speech (TTS) usage separately.

---

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><img src="docs/media/buttons/lesson-en.svg" alt="Try the lesson"></a>
  <a href="https://youtu.be/WEj4NcAyuJ8"><img src="docs/media/buttons/video-en.svg" alt="Watch the video"></a>
  <a href="#download-tafelraum"><img src="docs/media/buttons/mac-en.svg" alt="Download for Mac"></a>
  <a href="#under-the-hood"><img src="docs/media/buttons/developers-en.svg" alt="For developers"></a>
</p>

[![Watch the walkthrough. The teacher has three slides, a worksheet and its solution. The class sees only the ice glass and the opening question.](docs/media/welcome-en.jpg)](https://youtu.be/WEj4NcAyuJ8)

*Whiteboard meets ChatGPT · 7:14 · German narration · [German transcript](docs/welcome.de.md)*

[Continue with the same lesson in your browser](https://tafelraum-demo.jujies.app/?lesson=kondensation) · German · No account or installation needed. Reload to reset the lesson.

## Why I built Tafelraum

For a long time, I planned my lessons in OneNote. What I missed most was being able to see the whole lesson on my screen while showing the class just the part I wanted them to see.

When I started using ChatGPT, my teaching materials ended up scattered across conversations, sometimes mixed in with personal chats. Codex could automate much of the work, but I found it too technical for everyday classroom use.

That’s why I built Tafelraum. It brings my lesson archive, a digital whiteboard and an optional teaching assistant together in one app.

## In your classroom

| | What you can do |
| --- | --- |
| Prepare | Put pictures, PDFs and videos together on one board. |
| Teach | Write, highlight and uncover answers as you go. |
| Present | Frame a task and switch to the next one with a numbered clip. |
| Explore | Work through an interactive worksheet or simulation together. |
| Get help | In supported desktop builds, ask the teaching assistant to create an activity and place it on the board. |
| Come back | Open the lesson from your local archive and pick up where you left off. |

## Download Tafelraum

**[Download for Mac · Apple Silicon · 1.0.0](https://github.com/JUJIES/Tafelraum/releases/download/v1.0.0/Tafelraum-Public-1.0.0-macOS-arm64.zip)** · [First-open guide](https://github.com/JUJIES/Tafelraum/blob/v1.0.0/prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [All releases](https://github.com/JUJIES/Tafelraum/releases)

The Mac app is self-signed and has no Apple notarization. Read the guide in the ZIP before opening it. For a managed Mac, check with your school’s IT team.

[Your first lesson and updates](docs/GETTING_STARTED.md#1-choose-how-to-start) · [Data and backups](docs/DATA_AND_PRIVACY.md)

## Teaching assistant

Sign in under **Settings → Teaching assistant → ChatGPT**. Open a lesson with a sample photo and try this request.

> Create a worksheet for Year 8 based on the photo of the cold glass. Start by asking where the droplets might have come from. Put the answers on a separate sheet.

Even drafts can send messages, attachments and lesson content to ChatGPT. Use sample material without personal data while you try it out.

[Sign-in and permissions](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac) · [Optional Media API and costs](docs/AGENT_WORKFLOW.md#which-tasks-need-a-key)

## Under the hood

The teacher edits a React and Excalidraw scene. A [projection plan](prototypes/surface-shell-a-b/src/live/public-projection-plan.ts) determines what the classroom window receives. The local archive keeps the lesson and its materials together. You can also build [interactive HTML activities](docs/agent-examples/README.md).

[Architecture](docs/ARCHITECTURE.md#change-map) · [Contributing](CONTRIBUTING.md) · [Documentation](docs/README.md)

### Try it on your computer

<details>
<summary>Run from source with Git, Node.js 22.18+ and npm</summary>

```sh
git clone https://github.com/JUJIES/Tafelraum.git
cd Tafelraum/prototypes/surface-shell-a-b
npm ci
npm start
```

Open the address printed in the terminal. For live reload, use `npm run dev`. Keep the full checkout for the bundled Excalidraw fork. Back up `local-data/public-lessons/` at the repository root before deleting the checkout.

</details>

## Help shape Tafelraum

What would you like to try in your classroom? Which part would you like to build? [Share an idea or report a problem](https://github.com/JUJIES/Tafelraum/issues) using an example that is safe to share publicly.

Source available under the [MIT License with Commons Clause 1.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
