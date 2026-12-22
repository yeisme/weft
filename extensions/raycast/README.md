# Weft Raycast Extension

Zero-config local-first Raycast companion for **Weft Creator Workbench** — search your visual & spark Vault with SOOTY queries, filter by color palette, capture sparks or clipboard items in one keystroke, and browse recent captures.

零配置本地优先的 **Weft 创作者工作台** Raycast 扩展：自动读取本机守护进程发现文件与令牌，支持 SOOTY 检索、按色找图、一键灵感速记、剪贴板秒存与最近采集回看。

---

## Zero-Config Local Discovery / 零配置自动发现

By default, the extension requires **no manual endpoint or token entry**:

1. Resolves `${WEFT_DATA}` in exact parity with the Weft Go daemon:
   - Preference `WEFT_DATA Directory Override` (if set)
   - `WEFT_DATA` environment variable
   - macOS: `~/Library/Application Support/weft`
   - Linux: `$XDG_DATA_HOME/weft` or `~/.local/share/weft`
   - Windows: `%LOCALAPPDATA%\weft` or `%APPDATA%\weft`
2. Reads `${WEFT_DATA}/run/weftd.json` (and also supports `${WEFT_DATA}/run/discovery.json`).
3. Parses `endpoint` (supports both `http://127.0.0.1:<port>` and `unix://.../weftd.sock`) and automatically loads the owner-only `X-Weft-Token` from `token_path` (falling back to `run/token` or `local_auth_token`).
4. If connecting to a **remote or custom** daemon, set **Custom Weft Endpoint** and **Custom API Token** in Raycast Extension Preferences.

---

## Commands / 5 条核心命令

| Command | Mode | Highlights |
| :--- | :--- | :--- |
| **Search Weft Vault** (`search-assets`) | View (Grid / List) | Full SOOTY query syntax + inline `color:#HEX` or dropdown filter, Grid/List toggle (`⌘⇧L`), Copy Image, Copy `weft://asset/<id>`, Open in Weft (`weft://open`), Quick Tag (`⌘T`), Quick Look Details (`⌘Y`). |
| **Quick Capture Spark** (`quick-spark`) | Form | Capture Thought Sparks, URL Bookmarks, Prompts, or Code Snippets with live Target Folder dropdown, Stage picker, and Vault tag suggestions. |
| **Save Clipboard to Weft** (`save-clipboard`) | No-View HUD | One-keystroke capture of Finder files, macOS clipboard PNG screenshots, URLs, HEX/OKLCH colors, code snippets, or text notes with HUD confirmation. |
| **Search by Color Palette** (`color-search`) | View (Grid) | Auto-detects clipboard `#HEX` color on open, shows Vault `top_colors` + Editorial Atelier swatches, and matches visually similar references. |
| **Recent Captures** (`recent-captures`) | View (List) | Latest 30 Vault items sorted newest-first with primary action to paste `weft://asset/<id>` directly into the active editor or Agent chat. |

---

## Development & Verification

```sh
cd extensions/raycast
bun install --frozen-lockfile

# Typecheck & unit tests (runs cleanly even without Raycast.app installed)
bun run typecheck
bun run test

# Build / load in Raycast Developer Mode
bun run build
bun run dev
```
