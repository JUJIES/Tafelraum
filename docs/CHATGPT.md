# Can Tafelraum read my private ChatGPT chats?

[Deutsch](CHATGPT.de.md) · [Back to overview](../README.md)

**The Mac teaching assistant does not fetch your previous ChatGPT chats or saved ChatGPT memories.** It uses your account to make its own requests through Codex. If you paste a private conversation into a message or attach it as a file, that content can be sent with your request.

You can use the board, materials and Room without ChatGPT. Choose **Cancel** if you are unsure. Opening the sign-in choices alone does not start a login.

## Where do I enter my password?

Under **Settings → Teaching assistant → ChatGPT**, choose the browser or a device code. Both routes take you to OpenAI, possibly via your identity provider. Check for `auth.openai.com`. Enter the device code only there and never share it. Tafelraum does not ask for your ChatGPT password.

Codex receives tokens that let it make requests on your behalf and renew access. Signing in and reconnecting can contact OpenAI. Tafelraum checks the account, workspace and available models. The account response can include your email and plan. Your email may appear in Settings. This check does not upload your lesson archive.

The browser flow also requests permission to read and invoke connectors. Tafelraum disables built-in Codex apps and plugins. Requested permissions alone cannot establish everything OpenAI allows or processes on its servers. This guide describes the behaviour of the Mac app reviewed below.

## What can reach OpenAI while I work?

- **Even with archive search off**, messages, attachments, class and lesson names, prior conversation context and content retrieved from the starting lesson can be sent to OpenAI. This includes boards and materials. The assistant uses a restricted working folder and tools. Signing in does not grant it general access to your Mac’s files.
- **With archive search on**, other lessons, saved context and eligible earlier Tafelraum conversations can also be used. Search excludes private student notes. Review **Agent permissions**. Draft mode still allows data transfers. Even an empty composer can trigger another request for **Message suggestions**.
- **With web access**, searches and actions can reach external websites. Page content may reach OpenAI. Speech generation and direct sentence or translation checks use a separate, billable API key.

Check filenames, photos and earlier messages too. Share only what your school permits. Review your account’s [data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt) for OpenAI’s handling of Codex conversations.

**What can my class see?** Room receives a presentation of the board. It excludes login details, the device code and the assistant chat. Content you put on the board can become visible. Clips and covers do not protect confidential content. Sharing your entire screen can expose the teacher window.

## What stays on my Mac?

- Codex stores the login in macOS Keychain. A separate profile outside the archive pairs a random identifier with a digest of the user and workspace IDs. Tafelraum uses its own profile, separate from your personal Codex app. It can reconnect after a restart.
- Conversations, drafts and attachment copies remain in the lesson archive and full backups. Anyone with archive access can read local records without signing in to ChatGPT. Continuing a conversation can send eligible earlier text to a newly connected account.
- **Learn from my work** starts off. If enabled, Codex can retain conversations, tool results and derived memories in Tafelraum’s own profile. OpenAI can process them and receive summaries in later requests. Switching it off stops new learning and recall. Existing records remain until reset or disconnection.

## How do I disconnect?

Choose **Disconnect ChatGPT** under **Settings → Teaching assistant**. Quitting the app preserves the login. On successful disconnection Tafelraum removes the local binding and associated learning profile. It asks Codex to clear credentials and Codex attempts to revoke access at OpenAI. **Successful local logout does not confirm server-side revocation.** [Active sessions](https://help.openai.com/en/articles/20001257-managing-active-sessions-in-chatgpt) excludes Codex CLI sessions.

Disconnecting cannot recall content already sent. The archive, backups and independent teaching materials remain. To remove saved **Website logins**, do so with the same account before disconnecting. Manage the API key separately. On shared devices, sign out in the browser too.

[Data, backups and detailed permissions](DATA_AND_PRIVACY.md#can-an-ai-assistant-read-my-data)

## Technical evidence

Reviewed Public Mac 1.0.0 and the post-release source. These are client-side findings. They do not determine the full authority of a token, provider-side personalization or retention.

- [Runtime pin](../scripts/prepare-chat-runtime.mjs) and Codex 0.180.0 [browser request](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/server.rs#L691-L705). Requested scopes are `openid profile email offline_access api.connectors.read api.connectors.invoke`. The [device flow](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/device_code_auth.rs) uses separate endpoints. Do not infer its exact grant from the browser URL.
- [OpenAI authentication](https://developers.openai.com/codex/auth/) · [Tafelraum session and identity checks](../experiments/agent-integration/codex-session.mjs) · [Codex revocation](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/auth/revoke.rs)
- [Dedicated profile and tool restrictions](../experiments/agent-integration/app-server.mjs) · [Lesson context](../experiments/agent-integration/chat-host.mjs) · [Local memory](../experiments/agent-integration/native-memory.mjs) · [Account lifecycle](../experiments/agent-integration/LESSON_CHAT.md#chatgpt-account-continuity)
