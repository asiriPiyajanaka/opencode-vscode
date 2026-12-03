# OpenCode Sidebar

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A Codex-style chat sidebar for [OpenCode](https://opencode.ai) inside VS Code.

This is an **unofficial**, local-first extension. It runs a private `opencode serve`
process for the current workspace and talks to its HTTP API, so you get a native
chat panel with streaming replies, tool calls, approvals, and file context instead
of a terminal running the TUI.

## Features

- Chat sidebar in the Activity Bar (`OpenCode`).
- Streaming assistant text, reasoning blocks, and tool calls.
- Tool cards with input/output and status (running, done, failed).
- Permission approval cards (allow once / always / reject).
- Model and agent pickers.
- Session history, restored across editor restarts.
- Attach the current selection or a whole file with `+ Context`.
- "Review changes" friendly file chips: changed files are clickable.
- Keyboard shortcut: `Cmd+Alt+O` / `Ctrl+Alt+O` opens the panel,
  `Cmd+Alt+K` / `Ctrl+Alt+K` attaches the current selection.

## Requirements

- VS Code 1.95 or newer (also works in Cursor and other forks that support VS Code extensions).
- OpenCode **v2** CLI on your machine.
- At least one model provider configured in OpenCode.

Install and sign in to the CLI:

```sh
curl -fsSL https://opencode.ai/v2/install | bash
# or: brew install anomalyco/tap/opencode-v2
# or: npm install -g @opencode/cli

opencode auth login
```

If the extension cannot find `opencode` (common when VS Code is launched from the
Dock and does not inherit your shell `PATH`), set `opencode.binaryPath` in settings
to the absolute path printed by `which opencode`. On macOS the extension also
auto-detects the CLI bundled inside `/Applications/OpenCode.app`.

## Run it

1. Open this folder in VS Code.
2. `npm install`
3. Press `F5` (Run Extension) to launch an Extension Development Host.
4. Open a project folder in the new window, click the OpenCode icon in the Activity Bar.
5. Pick a model and start chatting.

To build without launching:

```sh
npm run compile
npm test             # webview syntax + render tests + integration smoke test
```

`npm test` runs four checks:

- `npm run compile` — type-checks the extension.
- `npm run check:webview` — parses the webview script.
- `npm run test:webview` — renders the webview in jsdom with mock state
  (streaming, tools, permissions, history, offline) and asserts the DOM.
- `npm run smoke` — starts a real `opencode serve` and exercises sessions,
  models, agents, and permissions. Set `OPENCODE_BIN=/path/to/opencode` to
  override auto-detection.

Package a `.vsix` you can install with `Extensions → … → Install from VSIX`:

```sh
npm run package
```

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `opencode.binaryPath` | auto-detect | Absolute path to the `opencode` CLI. |
| `opencode.server.args` | `[]` | Extra arguments for `opencode serve`. |
| `opencode.autoApprove` | `false` | Automatically answer permission requests with `once`. Use carefully. |
| `opencode.showReasoning` | `true` | Show reasoning blocks in the transcript. |

## How it works

```text
VS Code extension host
  └─ OpenCodeServer  ──spawn──>  opencode serve --hostname 127.0.0.1 --port <free>
  └─ OpenCodeApi     ──HTTP───>  /api/session, /api/session/:id/prompt, /api/event ...
  └─ ChatViewProvider ──posts──> webview (media/main.js)
```

- The server is private to the workspace window and stops when the extension is deactivated.
- Auth is HTTP Basic with the per-process password printed by `opencode serve`; the
  password never reaches the webview.
- Events (`session.text.delta`, `session.tool.*`, `permission.asked`, `session.idle`, …)
  are streamed over SSE and rendered incrementally. When a run goes idle, the
  extension reloads the canonical message list from the API.
- Attachments are sent as `file:` URLs with `?start=N&end=M` line ranges.

## Known limitations

- This is an MVP, not a full clone of the Codex extension. There is no inline diff
  review/accept UI yet; use VS Code's source control view and the clickable changed-file chips.
- The transcript loads the newest 200 messages for a session (the API's page
  limit). Older history is not paged in yet.
- One server per editor window. Sessions live in OpenCode's normal on-disk store, so
  they are visible to other OpenCode clients in the same directory, but a session
  started in the TUI will not stream live into this panel.
- Windows is not tested.
- This extension is not published to the Marketplace. Package it yourself.

## Contributing

Issues and pull requests are welcome at
[asiriPiyajanaka/opencode-vscode](https://github.com/asiriPiyajanaka/opencode-vscode).
Run `npm test` before sending a change; the smoke test needs a working OpenCode
v2 CLI and at least one configured provider.

## License

MIT. See [LICENSE](LICENSE). Not affiliated with OpenCode or OpenAI.
