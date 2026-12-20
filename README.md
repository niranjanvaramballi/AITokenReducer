# Token Minimizer

One engine (`core/core.js`), three ways to use it:

| Package | Install | Output of `npm run build` |
|---|---|---|
| VS Code extension | Extensions view → `…` → **Install from VSIX…** | `dist/token-minimizer-1.0.0.vsix` |
| TextMason extension (Electron and Rust builds, 0.2+) | Extensions → **Install from .zip…** | `dist/token-minimizer-textmason-1.0.0.zip` |
| Web page | open `index.html` | `dist/web/` |

## Commands (both editors)

| Command | Default key |
|---|---|
| Copy Minimized for AI (selection, or whole file) | `Ctrl+Alt+M` / `Cmd+Alt+M` |
| Copy Minimized as Markdown (code fence with file name and lines) | |
| Minimize in Place (one undo step) | |
| Choose Preset… (code, logs, prompt, json, max) | |
| Show Token Savings (also: click the status bar) | |
| VS Code only: Open Minimized Version Beside, Explorer right-click, `@minify` in Copilot Chat | |

## Build and test

    npm run build                     # needs network once for npx @vscode/vsce
    npm test                          # core + VS Code + TextMason
    TEXTMASON_DIR=../TextMason npm run test:textmason
    npm i && npm run test:ui          # web page in jsdom

| Suite | What it proves |
|---|---|
| `tests/run.js` (906 checks) | 50 fixtures across 32 language families: comments removed, strings kept byte-for-byte, idempotent, detection; original and minimized programs give identical output under node, tsc, gcc, g++, java, go, rustc, php, python, bash, perl, ruby, sqlite, PyYAML, make and nasm |
| `tests/vscode.test.js` (40) | the packaged `.vsix` loaded against a stand-in `vscode` API: every command, selections, settings, status bar, `@minify` with references, model streaming and failures |
| `tests/textmason.test.mjs` (35) | the built `.zip` validated by TextMason's manifest checker, installed with TextMason's `ExtensionService` and run in its real extension host (Electron path), then run through the Rust build's `crates/tm-ext/host` launcher over JSON lines |
| `tests/ui.js` (11) | the web page driven like a user |
