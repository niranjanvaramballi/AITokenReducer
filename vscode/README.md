# Token Minimizer for Claude and Copilot

Shrinks code, logs and prompts before they go to an AI assistant. It strips comments, extra indentation,
blank lines, log timestamps, repeated lines and library stack frames, and never changes the text inside
string literals.

| Feature | How |
|---|---|
| Copy the selection or file, minimized | `Ctrl+Alt+M` (`Cmd+Alt+M` on Mac), or right-click → **Copy Minimized for AI** |
| Copy as a Markdown code block with the file name | right-click → **Token Minimizer** → **Copy Minimized as Markdown** |
| See the result next to the original | **Token Minimizer: Open Minimized Version Beside** |
| Minimize the file itself (undoable) | **Token Minimizer: Minimize in Place** |
| Token count before and after | status bar; click it for a breakdown |
| Ask Copilot with less context | in Copilot Chat type `@minify explain this`; it minimizes your selection or `#file` references and forwards your question. `@minify /show` only shows the minimized context |
| Copy a file from the Explorer | right-click a file → **Copy Minimized for AI** |

## Presets

| Preset | What it removes |
|---|---|
| `code` (default) | comments, indentation (kept as one space per level), blank lines |
| `logs` | timestamps, UUIDs and hashes, repeated lines, library stack frames |
| `prompt` | greetings, filler words, smart punctuation |
| `json` | whitespace, null and empty fields |
| `max` | everything in `code` plus Python docstrings and double spaces |

With `tokenMinimizer.autoPreset` on, `.log` files use `logs` and `.txt` files use `prompt` automatically.

## Languages

C, C++, C#, Java, JavaScript, TypeScript, Go, Dart, Rust, Swift, Kotlin, Scala, PHP, Python, Ruby, Shell,
PowerShell, Batch, Perl, R, Lua, Julia, Nim, SQL, YAML, TOML, INI, Terraform, Nix, Makefile, CSS, SCSS,
HTML, XML, Vue, Svelte, Markdown, Haskell, Elm, OCaml, F#, Lisp, Clojure, LaTeX, Erlang, MATLAB, Visual
Basic, Pascal, Fortran, Ada, NASM and more.

Token counts are estimates. Everything runs locally; nothing is sent anywhere except the request you make
with `@minify`, which goes to the Copilot model you have selected.
