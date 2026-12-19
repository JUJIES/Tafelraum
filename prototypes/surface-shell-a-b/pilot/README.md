# Material placement pilot

Run `node pilot/start.mjs` from the shell project with the project's Node runtime and dependencies. Open the loopback link. Only this preview loads the German guide. Each launch creates disposable sample data. The ordinary desktop app and production entry remain unchanged.

## Interaction brief

A first-time teacher watches a sunrise illustration move from the material panel to the board. The pointer disappears. “Jetzt bist du dran” invites the teacher to place the night illustration by dragging or using the plus button. Count the result only when the panel shows both in use. Keep the teaching tools unchanged. The guide should yield focus, offer replay, stop speech on exit and respect reduced motion. Check short windows, a wrong drag, restart and cancellation in a desktop browser. Touch hardware is outside this pilot.

## Checks and boundaries

With the preview running, use `node pilot/check.mjs` in a second terminal and `node_modules/.bin/tsc -p pilot/tsconfig.json`. The two local PNG landscapes were drawn for this exercise. Optional narration uses a German local browser voice if available. The demonstration dispatches drag events through the existing material row and workspace. Success follows both rows' in-use state, independent of the exact drop position. The guide does not confirm a durable save.

This is a desktop browser study with disposable, synthetic data only. Reopening the launcher or reloading starts over. The launcher expires idle sessions after an hour and removes temporary files on normal shutdown. Use the sample images only. Agent, mobile capture and native services are absent. This is not a packaged desktop mode.
