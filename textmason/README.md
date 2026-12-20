# Token Minimizer for TextMason

Install: **Extensions → Install from .zip…** and choose `token-minimizer-textmason-<version>.zip`.
It asks for the **clipboard** permission (to copy the minimized text) and nothing else.

| Feature | How |
|---|---|
| Copy the selection or file, minimized | `Ctrl+Alt+M`, or right-click → **Copy Minimized for AI** |
| Copy as a Markdown code block with the file name | right-click → **Copy Minimized as Markdown** |
| Minimize the file itself (undoable) | right-click → **Minimize in Place** |
| Token count before and after | status bar; click it for a breakdown |
| Change preset | **Token Minimizer: Choose Preset…** (until restart), or `"tokenMinimizer.preset": "logs"` in settings.json |

Works in both the Electron and the Rust/Tauri builds of TextMason 0.2 and later.
