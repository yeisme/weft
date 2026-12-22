# Weft macOS Finder Quick Actions & Shortcuts Recipes

Ready-to-use shell and AppleScript recipes wiring **macOS Finder right-click Quick Actions**, **Apple Shortcuts**, and **`weft://` deep links** directly into your local **Weft Creator Workbench**.

开箱即用的 **macOS Finder 右键快速操作**、**快捷指令（Shortcuts）** 与 **`weft://` 深链** 配方，让文件归档、剪贴板秒存、区域截屏与全库搜索无需切回主窗口即可完成。

---

## Included Recipes / 配方清单

| File | Purpose / 用途 | Entry Point |
| :--- | :--- | :--- |
| [send-to-weft.sh](./send-to-weft.sh) | Finder Quick Action shell script: ingests 1–N selected files into Weft Vault (`weft capture file`) with macOS notification feedback. | Finder right-click → Quick Actions → **Send to Weft** |
| [send-to-weft.applescript](./send-to-weft.applescript) | AppleScript Finder selection / drag-and-drop droplet for Script Editor or Automator. | Script Menu / Finder Toolbar Droplet |
| [clip-clipboard-to-weft.sh](./clip-clipboard-to-weft.sh) | Saves clipboard images (PNG), URLs, or text sparks via `weft clip --clipboard` (with automatic `weft capture` & `weft://capture` fallback). | macOS Shortcuts / Menu Bar / Global Shortcut |
| [clip-screenshot-to-weft.sh](./clip-screenshot-to-weft.sh) | Interactive region screenshot directly into Vault via `weft clip --screenshot` (fallback: `/usr/sbin/screencapture -i -s -x`). | macOS Shortcuts / Global Shortcut |
| [quick-search-weft.applescript](./quick-search-weft.applescript) | Prompts for a SOOTY query (pre-filling short clipboard text) and opens `weft://search?q=...` in `Weft.app`. | macOS Shortcuts / Spotlight / FastScripts |

---

## Recipe 1: Finder Right-Click "Send to Weft" / Finder 右键发送到 Weft

### Option A — Shortcuts.app (macOS 13+ Recommended)

1. Open **Shortcuts** (`快捷指令`) → click **+** to create a new shortcut named **Send to Weft** (`发送到 Weft`).
2. Open the right-hand **Shortcut Details** (`ⓘ`) panel:
   - Check **Use as Quick Action** (`用作快速操作`)
   - Check **Finder**
3. Set the top **Receive** block to: **Receive Files and Images from Quick Actions**.
4. Add action **Run Shell Script** (`运行 Shell 脚本`):
   - **Shell**: `/bin/bash`
   - **Input**: `Shortcut Input`
   - **Pass Input**: `as arguments` (`作为自变量`)
   - **Script**:
     ```sh
     /path/to/weft/packaging/macos/shortcuts/send-to-weft.sh "$@"
     ```
     *(Tip: you may also copy the script body directly into the Shortcuts editor and optionally prefix `WEFT_TAGS="finder,reference" WEFT_COLLECTION="<folder_id>"`.)*
5. In **Finder**, right-click any image, PDF, audio, or design file → **Quick Actions → Send to Weft**.

### Option B — Automator.app Quick Action

1. Open **Automator** → **New Document** → **Quick Action**.
2. Set **Workflow receives current**: `files or folders` in `Finder.app`.
3. Drag **Run Shell Script** into the workflow, set **Pass input**: `as arguments`, and invoke `send-to-weft.sh "$@"`.
4. Save as **Send to Weft** (stored under `~/Library/Services/`).

---

## Recipe 2: Global Clipboard & Screenshot Shortcuts / 剪贴板与截屏快捷指令

1. Create a Shortcut named **Save Clipboard to Weft** (`保存剪贴板到 Weft`):
   - Add **Run Shell Script** (`/bin/bash`):
     ```sh
     /path/to/weft/packaging/macos/shortcuts/clip-clipboard-to-weft.sh
     ```
   - In **Shortcut Details (`ⓘ`)**, check **Pin in Menu Bar** and assign a keyboard shortcut (e.g. `⌃⌥⌘V`).
2. Create a Shortcut named **Screenshot to Weft** (`区域截屏到 Weft`):
   - Add **Run Shell Script** (`/bin/bash`):
     ```sh
     /path/to/weft/packaging/macos/shortcuts/clip-screenshot-to-weft.sh
     ```
   - Assign a keyboard shortcut (e.g. `⌃⌥⌘4`). Press `Esc` anytime to cancel cleanly.

---

## Recipe 3: `weft://` Deep Link Reference / 深链速查

When `Weft.app` is installed, any macOS Shortcut (**Open URLs** action), Alfred workflow, Raycast script, or terminal command can invoke:

```sh
# Open a specific asset (and optional Region Pin) in Weft Studio
open "weft://open?route=/library&asset=ast_01ABC&region=reg_01"

# Jump directly into SOOTY search
open "weft://search?q=stage%3Acurated%20color%3A%23A8482A"

# Capture a URL bookmark or Thought Spark via Weft.app
open "weft://capture?kind=url&url=https%3A%2F%2Feooo.me&tags=shortcuts,reference"
open "weft://capture?kind=thought&text=Warm%20tactile%20paper%20folder&tags=shortcuts,spark"

# Open a Companion Pairing approval dialog directly
open "weft://pair?challenge=chg_01ABC"
```

---

## Optional: Zero-Touch Screenshot Folder Watch / 目录自动监听

To automatically ingest every macOS system screenshot into Weft without pressing any extra shortcut:

```sh
weft watch add ~/Desktop/Screenshots --tags screenshot,macos
```

*(Watch folder rules are persisted host-locally under `${WEFT_DATA}/watch_folders.json` with `0600` permissions and never leave your machine.)*

---

## Environment Variables / 可选环境变量

| Variable | Default | Description |
| :--- | :--- | :--- |
| `WEFT_BIN` | auto-detected | Explicit path to `weft` binary (scripts automatically check `/opt/homebrew/bin` and `/usr/local/bin`). |
| `WEFT_TAGS` | `finder` / `shortcuts,...` | Comma-separated tags applied on ingest. |
| `WEFT_STAGE` | `spark` | Creator stage (`spark`, `curated`, `building`, `realized`). |
| `WEFT_COLLECTION` / `WEFT_FOLDER` | *(empty)* | Target Vault folder ID or name. |
| `WEFT_RECURSIVE` | `0` | Set to `1` in `send-to-weft.sh` to recursively ingest dropped folders (max depth 3, ignores dotfiles). |
| `WEFT_NOTIFY` | `1` | Set to `0` to suppress macOS notification banners. |
