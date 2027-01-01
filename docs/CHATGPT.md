# Can Tafelraum read my private ChatGPT chats?

[Deutsch](CHATGPT.de.md) · [Back to overview](../README.md)

> [!IMPORTANT]
> **Tafelraum does not retrieve your previous ChatGPT chats or saved ChatGPT memories.**
>
> When you use the teaching assistant on Mac, messages, files and lesson content may be sent to OpenAI. This includes private conversations you paste or attach yourself.

You can use the board, materials and Room without ChatGPT. Opening the sign-in choices alone does not start a login.

## Could Tafelraum theoretically access my private chats?

Signing in lets the assistant make requests through Codex using your account. The sign-in permissions we reviewed do not explicitly list read access to private ChatGPT chats or memories. Public code alone cannot establish whether OpenAI blocks every such request on its servers.

**What does OpenAI confirm?**

- **Memories.** [OpenAI describes separate memory stores](https://learn.chatgpt.com/docs/customization/memories) for ChatGPT on the web and local Codex clients. When you enable “Learn from my work” in Tafelraum, the assistant builds its own memories.
- **Chat history.** [OpenAI describes a separate Codex history](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) in the ChatGPT desktop app. That article does not specify the full permissions of Tafelraum’s sign-in method.

## Can I check what Tafelraum does myself?

Yes. Both Tafelraum and the Codex client it uses are open source. You can inspect [sign-in](../experiments/agent-integration/codex-session.mjs), [communication with Codex](../experiments/agent-integration/app-server.mjs) and [how lesson content is selected](../experiments/agent-integration/chat-host.mjs). See the end of this page for further evidence.

## Where do I enter my password?

Under **Settings → Teaching assistant → ChatGPT**, choose the browser or a device code. Both routes take you to OpenAI, possibly via your identity provider. Check for `auth.openai.com`. Enter the device code only there and never share it. Tafelraum does not ask for your ChatGPT password.

Signing in and reconnecting can contact OpenAI to check your account, workspace and available models. The account response can include your email and plan. Your email may appear in Settings. This check does not upload your lesson archive.

## Which model should I choose?

We recommend **GPT-6.3-Astra** if your account offers it. Tafelraum is optimized for this model. Astra can listen to a recording and write comprehension questions about it. Some other models can measure the length of a recording but can’t understand the speech.

Click the model name next to the message box to see your options. The choice is yours. When you switch, you keep the chat and saved materials. The new model starts with an empty workspace. If you want to keep working with a recording, you may need to attach it again.

## What can reach OpenAI while I work?

- **Even with archive search off**, messages, attachments, class and lesson names, prior conversation context and content retrieved from the starting lesson can be sent to OpenAI. This includes boards and materials. The assistant uses a restricted working folder and tools. Signing in does not grant it general access to your Mac’s files.
- **With archive search on**, other lessons, saved context and eligible earlier Tafelraum conversations can also be used. Search excludes private student notes. Review **Agent permissions**. Draft mode still allows data transfers. Even an empty composer can trigger another request for **Message suggestions**.
- **With web access**, searches and actions can reach external websites. Page content may reach OpenAI. Speech generation and direct sentence or translation checks use a separate, billable API key.

Check filenames, photos and earlier messages too. Share only what your school permits. Review your account’s [data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt) for OpenAI’s handling of Codex conversations.

**What can my class see?** Room receives a presentation of the board. It excludes login details, the device code and the assistant chat. Content you put on the board can become visible. Clips and covers do not protect confidential content. Sharing your entire screen can expose the teacher window.

## What stays on my Mac?

- Codex stores the login in macOS Keychain. Tafelraum uses a profile outside the archive, separate from your personal Codex app. It can reconnect after a restart.
- Conversations, drafts and attachment copies remain in the lesson archive and full backups. Anyone with archive access can read local records without signing in to ChatGPT. Continuing a conversation can send eligible earlier text to a newly connected account.
- **Learn from my work** starts off. If enabled, Codex can retain conversations, tool results and derived memories in Tafelraum’s own profile. OpenAI can process them and receive summaries in later requests. Switching it off stops new learning and recall. Existing records remain until reset or disconnection.

## How do I disconnect?

Choose **Disconnect ChatGPT** under **Settings → Teaching assistant**. Quitting the app preserves the login. On successful disconnection Tafelraum removes the local binding and associated learning profile. It asks Codex to clear credentials and Codex attempts to revoke access at OpenAI. **Successful local logout does not confirm server-side revocation.** [Active sessions](https://help.openai.com/en/articles/20001257-managing-active-sessions-in-chatgpt) excludes Codex CLI sessions.

Disconnecting cannot recall content already sent. The archive, backups and independent teaching materials remain. To remove saved **Website logins**, do so with the same account before disconnecting. Manage the API key separately. On shared devices, sign out in the browser too.

[Data, backups and detailed permissions](DATA_AND_PRIVACY.md#can-an-ai-assistant-read-my-data)

<details>
<summary>Technical details and sign-in sources</summary>

We reviewed Tafelraum Public for Mac 1.0.0 and the post-release source with [Codex 0.180.0](../scripts/prepare-chat-runtime.mjs).

- **Sign-in.** Tafelraum uses [Codex App Server’s managed sign-in](https://developers.openai.com/codex/app-server/). Codex receives OAuth tokens to make requests and renew access. The [browser flow](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/server.rs#L691-L705) requests `openid profile email offline_access api.connectors.read api.connectors.invoke`. This includes permission to read and invoke connectors. Tafelraum disables built-in Codex apps and plugins. The browser request does not establish the exact grant for the [device flow](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/device_code_auth.rs).
- **Technical limits.** The [Codex App Server](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/src/request_processors/account_processor.rs#L1142-L1206) can return the access token to a host application under certain conditions. Tafelraum does not ask for it this way. OpenAI determines which requests it accepts with that token.
- **Local profile.** A random profile identifier and a digest of the user and workspace IDs identify the returning account. [Local memory](../experiments/agent-integration/native-memory.mjs) · [Account lifecycle](../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity) · [Codex revocation](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/auth/revoke.rs)

</details>
