# Diagnose a lesson assistant turn

The personal desktop host stores a small summary in `messages[].diagnostics`
in the private conversation. Use only the requested conversation and turn.
Read the active archive path from the running teacher app. Do not copy the full
conversation into reports. For an authorized local investigation, set
`conversation` to the corresponding file under
`_private/lesson-agent/conversations/<conversation-id>.json` and `turn` to its turn ID.

```sh
jq --arg id "$turn" '.messages[] | select(.turnId == $id) |
  {status, failure, diagnostics}' "$conversation"
```

- Check the message status first. After a crash a recovered message may be
  interrupted while its last diagnostic checkpoint still says running.
- Check version, model, continuation, timing and token counts when available.
  A resumed thread may lack a reliable usage baseline. Missing counts are unknown.
- Follow native events, tool results and effect receipts in order. A tool response
  alone does not confirm a write. Verify uncertain effects before retrying.
  The native host observes events directly. No model traffic is intercepted.
- Only the most recent 24 observed turns per conversation retain summaries.
  Each keeps up to 64 events, preserving both ends and counting omissions.
  The host drops summaries if required by the conversation byte limit.
  Older conversations need no migration.

Treat identifiers and timing as private. Summaries omit prompts, generated
text, arbitrary arguments, attachment data and raw errors. The host strips
summaries from the chat response. The underlying private record and native
history can still contain sensitive content. See [data and privacy](DATA_AND_PRIVACY.md).
