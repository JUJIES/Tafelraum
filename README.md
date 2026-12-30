# ![Tafelraum](docs/media/tafelraum.png)

[🇩🇪 Deutsch](README.de.md) · 🇬🇧 English

Tafelraum is a digital whiteboard you can use without AI or an account.

Tafelraum 1.0 for Mac saves lessons locally and includes the optional teaching assistant shown in the video. The browser demo lets you try the lesson and read a sample chat.

**With your own ChatGPT account**, Tafelraum for Mac can create worksheets, answer keys and presentations inside your lesson. Sign-in goes through Codex. You don’t need a separate Codex window or API key for these tasks. Your account limits also apply to image generation where available.

---

<p align="center">
  <a href="https://tafelraum-demo.jujies.app/?lesson=kondensation"><strong>🧪&nbsp;Try&nbsp;the&nbsp;lesson</strong></a>&emsp;
  <a href="https://youtu.be/WEj4NcAyuJ8"><strong>▶️&nbsp;Watch&nbsp;the&nbsp;video</strong></a>&emsp;
  <a href="#download-tafelraum"><strong>⬇️&nbsp;Download&nbsp;for&nbsp;Mac</strong></a>&emsp;
  <a href="#under-the-hood"><strong>🛠️&nbsp;For&nbsp;developers</strong></a>
</p>

[![Watch the walkthrough. The teacher has three slides, a worksheet and its solution. The class sees only the ice glass and the opening question.](docs/media/welcome-en.jpg)](https://youtu.be/WEj4NcAyuJ8)

*Whiteboard meets ChatGPT · 7:14 · German narration · [German transcript](docs/welcome.de.md)*

**Why does a cold glass get wet on the outside?** Ask for predictions, mark the droplets with your pen and reveal the explanation when the class is ready.

[Continue with the same lesson in your browser](https://tafelraum-demo.jujies.app/?lesson=kondensation) · German · No account or installation needed. Reload to reset the lesson. Prefer English? [Try the volcanoes lesson](https://tafelraum-demo.jujies.app/?lesson=volcanoes).

## Why I built Tafelraum

I liked organising lessons in OneNote. In class, I wanted to see the worksheet, the answers and my next question while the projector showed just one photo.

When I started using ChatGPT, I had another question. How do I get the worksheet out of the chat and onto my board? I didn’t want to hunt for a lesson among my personal chats or keep a developer tool like Codex open while teaching. If you need an activity for tomorrow, you shouldn’t have to learn your way around a developer’s settings first.

That’s why the teaching assistant sits alongside the board, inside the lesson. I can ask it to “make a worksheet and answer key for these slides.” When I reopen the lesson, the materials are right there. I decide what the class sees and when.

I use Tafelraum in my own classroom and change the things that get in the way.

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

[Your first lesson and materials](docs/GETTING_STARTED.md) · [Data and backups](docs/DATA_AND_PRIVACY.md) · [Connect ChatGPT](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac)

Public versions through 0.1.98 require one manual installation. Keep the previous school app until your archive has been migrated and verified.

## Teaching assistant in the video

In Tafelraum 1.0 for Mac, open **Settings → Teaching assistant → ChatGPT**. After signing in, check **Agent permissions**. Try **Draft** with a sample lesson first. Even with archive search off, ChatGPT can receive messages, attachments and content retrieved from that lesson.

The optional **Media API** uses a separate OpenAI API key for directed speech generation and supported direct sentence or translation checks. These can incur additional charges. Tafelraum sets no spending limit.

[Connect your account, choose permissions and try a worksheet](docs/AGENT_WORKFLOW.md#built-in-assistant-on-mac)

## Under the hood

How does the glass reach the projector while the answer stays on your laptop?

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
