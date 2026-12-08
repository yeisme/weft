# Creator workflow and Studio craft

Weft organizes local creative work across five stages—**Sparks → Curated → Build → Realize → Monetize**—inside a calm desktop interface built with zero heavy frontend charting or editor libraries.

## 1. Four low-saturation Studio themes

Open the 4-swatch theme popover in the top bar (`TopQueryBar`) to switch themes at any time. Selection persists in `localStorage` and applies immediately via `data-theme`:

| Theme | Palette character | Canvas / Rail / Surface | Ink / Primary Accent |
| --- | --- | --- | --- |
| `light` | Swiss Warm Paper (default) | `#f7f7f5` / `#f1f1ee` / `#ffffff` | `#141413` / `#2563eb` |
| `dark` | Obsidian Darkroom | `#111110` / `#161615` / `#191918` | `#ededea` / `#60a5fa` |
| `sage` | Sage Paper (low-glare archival green) | `#f3f6f3` / `#ebf0eb` / `#fbfdfb` | `#17211b` / `#1f6f5c` |
| `sand` | Warm Sand Archive (book-paper sepia) | `#f6f2ea` / `#eee8dc` / `#fdfbf7` | `#241e18` / `#9a5b25` |

Every theme defines calibrated `--chart-1..5` data-visualization colors and `--syn-{keyword,string,number,comment,fn}` code syntax variables checked against WCAG AA contrast. Cards use uniform `1px solid var(--line)` borders without neon accents or left colored stripes.

## 2. Right edge hover-peek drawer and bottom floating Agent bar

To give the media canvas full width without losing instant access to details or agents, M10 splits AI interaction into two coordinated surfaces:

- **Right drawer (`RightDrawerHost`):**
  - **`pinned` mode:** Flush 312px right rail with **Details** and **AI** (Thread / Skills / Headless Jobs) tabs plus a header button to collapse to the edge.
  - **`collapsed` mode:** Full-width main canvas with a `6px` right-edge hover zone and a centered `20px × 64px` vertical handle showing an idle/busy indicator dot.
  - **`hover-peek` state:** Moving the pointer into the right edge slides out a `340px` translucent `weft-glass` drawer after `120ms`; leaving retracts it after `260ms`. **Focus and stream lock** keeps the drawer open while an input inside it is focused, a menu is open or an agent is actively streaming chunks. Clicking **Pin** snaps cleanly back to `pinned`.
- **Bottom floating Agent bar (`FloatingAgentBar`):**
  - Rests centered `16px` above the bottom of `<main>` (`pointer-events-none` outer wrapper so surrounding canvas clicks pass through cleanly).
  - Starts as a `36px` slim pill; clicking or pressing `⌘J` / `⌘/` expands it (up to `620px` wide) with:
    - a live **context pill** showing the selected asset, active query or current project (removable in one click)
    - `@` autocomplete to insert `weft://asset/<id>` references
    - `/` autocomplete to launch built-in or custom skills
    - an **Agent switcher** choosing `weft-byok` or any enabled local ACP / Headless agent
  - Submitting sends the prompt to `POST /api/v1/agent/sessions` + `:prompt` and streams the live thread and any Approve-Before-Apply diff cards directly into the right Agent drawer via SSE.

## 3. Tags Visual Gallery and governance table

`TagsPage` (`/tags`) opens in **Gallery** view by default and switches cleanly to a compact **Table** view, with sorting by usage or name:

- **Visual Gallery cards (`TagGalleryCard`):** Powered by `GET /api/v1/tags` single-query `preview_assets` (up to 4 items) and `palette` (up to 5 hex swatches). Each card shows an adaptive 1-, 2-, 3- or 4-tile collage (real thumbnails for images; clean typographic specimen tiles for code, Markdown, audio or interactive assets), a `3px` dominant palette strip, `#tag`, pin star, `tabular-nums` count and hover quick actions (Filter, Rename, Merge, Delete).
- **Atomic cleanup:** Rename and Merge run transactionally and log before-states to `change_log` for `⌘Z` undo.

## 4. Magazine-grade Markdown in Build & Lightbox

`WeftMarkdown` renders project blueprints (`ProjectEditor`) and Markdown documents (`AssetLightbox`) with editorial clarity and zero external editor packages:

- **YAML frontmatter pills:** Leading `--- ... ---` metadata renders as a compact key/value bar (locale, stage, version, tags).
- **Interactive task checklists:** Clicking `- [ ]` or `- [x]` checkboxes in `ProjectEditor` preview writes the toggled state straight back into the Markdown source via `onToggleTask`.
- **Collapsible blocks & callouts:** Supports native `<details><summary>...</summary>...</details>` disclosures and `:::note`, `:::tip`, `:::warn` semantic callouts with matching 1.5px icons.
- **Visual `weft://asset/<id>` cards:** Standalone `weft://asset/<id>` lines expand into horizontal preview cards (thumbnail, asset title, media kind and tags; click to open Lightbox), while inline `weft://asset/<id>` links remain compact titled chips.
- **Editorial meta strip & code blocks:** Displays word/CJK character counts, estimated reading time and a heading outline jump menu; code blocks (`WeftMarkdownCodeBlock`) support optional line numbers, language labels, collapse toggles for long snippets and 4-theme `--syn-*` highlighting.

## 5. Interactive pure-SVG Insights charts

`InsightsPage` (`/insights`) visualizes your vault in a 2×2 pure-SVG grid backed by `GET /api/v1/insights?locale=zh-CN|en`:

- **Interactive Ring Chart:** Switch breakdown between Media Kind, Stage and Capture Source; hover any slice for live center totals and percentages; click a slice to jump to `/library` with the corresponding SOOTY filter.
- **30-Day Stacked Velocity Chart:** Smooth trend curve with a hover crosshair and precision tooltip (zero layout shift).
- **Tag Co-occurrence Matrix:** Low-saturation heatmap of top co-occurring tag pairs; hover to inspect joint frequency and click any pair to open `/library` filtered by `tag:a tag:b`.
- **Localized Next Actions:** Actionable suggestions returned in natural Chinese or English with direct query links.

## 6. 100% Chinese and English localization

In `zh-CN` mode, all built-in Smart Folders (`高分精选`, `待打标`, `AI 采集`, `待上架变现`), built-in skills, starter workspace data, insights next actions, monetization tier summaries, agent modes and sandbox labels render in grounded Chinese desktop-tool wording with zero English leaks and zero raw internal enum names (`acp_stdio`, `read_only`, `offline_glossary`). Switching locale updates both interface labels and API requests (`?locale=zh-CN|en`).

See also: [SOOTY query syntax](sooty-query-syntax.md) · [ACP agents and dynamic engine](acp-and-engine.md) · [Bilingual and translation](bilingual-and-translation.md) · [Studio craft spec](../openspec/specs/studio-craft-and-themes/spec.md)
