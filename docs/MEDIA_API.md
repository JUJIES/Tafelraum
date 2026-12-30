# Set up an OpenAI API key on Mac

[Back to Tafelraum](../README.md) · [Deutsch](MEDIA_API.de.md)

You can skip this guide if you only use the teaching assistant for worksheets, interactive exercises, presentations or image generation where available. Signing in to ChatGPT covers those tasks.

You need an **OpenAI API key** to generate speech files or run direct sentence and translation checks in activities that support them. Do not enter keys from ElevenLabs or other providers. Tafelraum only supports OpenAI here.

## 1. Check costs and create a key

1. Sign in to the [OpenAI platform](https://platform.openai.com/). Select the organisation and project you intend to bill. For a school account, check with your administrator first.
2. Review [billing](https://platform.openai.com/settings/organization/billing/overview) and [pricing](https://openai.com/api/pricing/). OpenAI [bills API usage separately from ChatGPT](https://help.openai.com/en/articles/9039756). Tafelraum sets no spending limit.
3. Open [API Keys](https://platform.openai.com/api-keys), select **Create new secret key** and give it a name such as “Tafelraum Mac”. Copy the key directly into the app’s secure field. Keep it out of chats, lesson materials and screenshots.

## 2. Save the key in Tafelraum

In the Mac app, open **Settings → Teaching assistant → Media API**. Paste the key and select **Save**. Tafelraum stores it in macOS Keychain. Saving checks the format locally without contacting OpenAI.

**Optional in development builds** · If you see **Test connection**, you can test the entered key before saving. Tafelraum requests the [OpenAI model list](https://developers.openai.com/api/reference/resources/models/methods/list) without sending lesson data or generating speech. This checks neither credit nor access to specific models. A restricted key may lack permission to list models.

The browser demo has no key field. If the field is missing on Mac, check your installed version. Signing in to ChatGPT is a separate step. An API key cannot enable sign-in in Public 0.1.98.

## 3. Control usage and access

Leave automatic media generation off at first. Review the text that will go to OpenAI before approving a request. Try a short example without personal information. Generating even a single speech file can incur charges.

To replace the key, enter a new one in the same dialog. **Remove** deletes the local Keychain entry. To disable the key everywhere, revoke it on the [API Keys](https://platform.openai.com/api-keys) page. If you shared it accidentally, revoke it immediately and create a replacement.
