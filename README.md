# ![Tafelraum](docs/media/tafelraum.png)

[Deutsch](README.de.md) · English

**Keep the whole lesson in front of you. Show the class one question at a time.**

I built Tafelraum for my classroom and for other teachers. You can use the whiteboard without an account.

**Already have a ChatGPT account?** In the desktop version shown in the video, sign in to create worksheets, answer keys and presentations right inside your lesson. You don’t need an API key or a separate Codex window for these tasks. Your plan’s usage limits apply.

The public Mac download (0.1.98) doesn’t yet include the built-in assistant. The browser demo shows a read-only sample chat.

**[Try the lesson](https://tafelraum-demo.jujies.app/?lesson=kondensation)** · [Watch the video](https://youtu.be/Ly3m2V8xdV0) · [Download for Mac](#download-tafelraum) · [For developers](#under-the-hood)

[![Watch the walkthrough. The teacher has three slides, a worksheet and its solution. The class sees only the ice glass and the opening question.](docs/media/welcome-en.jpg)](https://youtu.be/Ly3m2V8xdV0)

*Whiteboard meets ChatGPT · 7:14 · German narration · [German transcript](docs/welcome.de.md)*

**Why does a cold glass get wet on the outside?** Ask for predictions, mark the droplets with your pen and reveal the explanation when the class is ready.

[Continue with the same lesson in your browser](https://tafelraum-demo.jujies.app/?lesson=kondensation) · German · No account or installation needed. Reload to reset the lesson. Prefer English? [Try the volcanoes lesson](https://tafelraum-demo.jujies.app/?lesson=volcanoes).

## Why I built Tafelraum

I liked organising lessons in OneNote. In class, I wanted to see the worksheet, the answers and my next question while the projector showed just one photo.

When I started using ChatGPT, I had another question. How do I get the worksheet out of the chat and onto my board? I didn’t want to hunt for a lesson among my personal chats or keep a developer tool like Codex open while teaching. If you need an activity for tomorrow, you shouldn’t have to learn your way around a developer’s settings first.

That’s why the assistant sits alongside the board, inside the lesson. I can ask it to “make a worksheet and answer key for these slides.” When I reopen the lesson, the materials are right there. I decide what the class sees and when.

I use Tafelraum in my own classroom and change the things that get in the way.

## In your classroom

| | What you can do |
| --- | --- |
| Prepare | Put pictures, PDFs and videos together on one board. |
| Teach | Write, highlight and uncover answers as you go. |
| Present | Frame a task and switch to the next one with a numbered clip. |
| Explore | Work through an interactive worksheet or simulation together. |
| Get help | In supported desktop builds, ask the assistant to create an activity and place it on the board. |
| Come back | Open the lesson from your local archive and pick up where you left off. |

## Download Tafelraum

**[Download for Mac · Apple Silicon · 0.1.98](https://github.com/JUJIES/Tafelraum/releases/download/v0.1.98/Tafelraum-Public-0.1.98-macOS-arm64.zip)** · [First-open guide](prototypes/surface-shell-a-b/distribution/public/INSTALLATIONSANLEITUNG.txt) · [All releases](https://github.com/JUJIES/Tafelraum/releases)

The Mac app is ad-hoc signed and has no Apple notarization. Read the guide before opening it. [Connect an external assistant in 0.1.98](https://github.com/JUJIES/Tafelraum/blob/v0.1.98/README.md#what-you-can-ask-your-ai-agent-to-do).

[Your first lesson](docs/GETTING_STARTED.md) · [Data and backups](docs/DATA_AND_PRIVACY.md) · [Optional assistant](docs/AGENT_WORKFLOW.md)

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

Open the address printed in the terminal. For live reload, use `npm run dev`. Keep the full checkout for the bundled Excalidraw fork. Back up `local-data/public-lessons/` in the app directory before deleting the checkout.

</details>

## Help shape Tafelraum

What would you like to try in your classroom? Which part would you like to build? [Share an idea or report a problem](https://github.com/JUJIES/Tafelraum/issues) using an example that is safe to share publicly.

Source available under the [MIT License with Commons Clause 1.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
