# Signal Max

A standalone OpenClaw Control UI plugin inspired by [Val’s Signal Max](https://x.com/Valen_T_N/status/2128859497191927887). It implements the prompt-shortcut layer, not a verbatim port of the original prompt framework.

Open the **Signal Max** panel to create, edit, or remove a shortcut. Type `!brief your question` or `!challenge your proposal` and select **Preview Signal Max**. **Use** inserts the expansion as an editable draft. Only the normal Send button submits it. Templates substitute literal text for `{{input}}`; there is no script execution or command chaining.

Shortcut edits are account-bound and tab-local, not synced to other browser tabs or devices. Signal Max does not depend on [Experiment Rooms](../experiment-rooms). Use it inside a room as you would in any chat; promotion still belongs to that room’s review workflow. It does not invoke room operations itself.

## Build

Use OpenClaw 2026.12.10 or compatible, and Node.js. From this directory:

```sh
npm install
npx --no-install tsc -p tsconfig.json
openclaw plugins build
npm test
openclaw plugins validate --json
openclaw plugins pack --json
```
