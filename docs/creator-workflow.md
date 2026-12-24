# Creator workflow and Studio craft

Weft organizes local creative work across five stages—**Sparks → Curated → Build → Realize → Monetize**—inside a calm desktop interface built with zero heavy frontend charting or editor libraries.

## 1. Five low-saturation Studio themes

Open the theme popover in the top bar (`TopQueryBar`) to switch themes at any time. Selection persists in `localStorage` and applies immediately via `data-theme`:

| Theme | Palette character | Primary Accent | Focus Signal |
| --- | --- | --- | --- |
| `light` | Swiss Warm Paper (default) | ink stone `#161513` | clay red `#a8482a` |
| `dark` | Obsidian Darkroom | paper white `#edece8` | safelight coral `#e8916c` |
| `sage` | Sage Paper (low-glare archival green) | forest green `#1f6f5c` | same as accent |
| `sand` | Warm Sand Archive (book-paper sepia) | ochre brown `#9a5b25` | same as accent |
| `midnight` | Midnight Slate (deep graphite blue) | pale azurite `#c3d0f4` | quiet cobalt `#8fa9f2` |

Every theme defines a five-level surface ladder, calibrated `--chart-1..5` data-visualization colors and `--syn-{keyword,string,number,comment,fn}` code syntax variables, all checked against WCAG 2.1 contrast by a test that parses `index.css` directly. The accent and the focus signal are deliberately different in `light`, `dark` and `midnight`, so what you *do* and what you are *looking at* stay visually apart. Cards use uniform `1px solid var(--line)` borders without neon accents, left colored stripes or nested boxes. Identity colors for topics, smart folders, tags and sticky notes come from the twelve shared paper swatches in `design/swatches.ts`; stage colors come from `design/stageColors.ts`.

## 2. Right sidebar and floating Agent bar

The Library opens with capture, file selection and import options in an empty workspace. Once assets are available, use the media filters above the grid to narrow the current search. **All** clears the positive media filter while retaining other predicates. The statistics control reports the loaded results. The sidebar overview reports totals across the library, with filters for media, colors and tags.

Select **Compare assets** to compare local metadata, switch the active pair and [save a comparison to the canvas](agent-streaming-and-dispatch.md#compare-assets-locally).

The right sidebar opens to **Details** or **Agent**. Drag the divider or focus it and use the arrow keys to resize. Double-click it to return to 340 pixels. On narrow screens the sidebar overlays the workspace. Select a task or tag to open its details. Lock **Agent** to keep the conversation visible and choose when to reference the selection.

Press **Space** or **Enter** on a selected asset to open Quick Look. On desktop it opens beside the sidebar instead of covering it: the file stays on the left and the Agent on the right. The sidebar switches to **Agent** with the asset attached as context, and **Details** shows the asset's inspector, including image regions. Closing Quick Look puts the sidebar back unless you used it in the meantime. On phones Quick Look stays full screen.

Use the floating bar or sidebar to edit the same session draft, insert workspace references with `@`, choose commands with `/` and choose the agent, provider and model from the menu on the model button. Pick models from the list; type an ID only through the **Use “…”** row. Both composers keep one fixed shape. Read [Streaming and dispatch](agent-streaming-and-dispatch.md) for keyboard shortcuts, cross-provider history sharing and task review.

## 3. Tags Visual Gallery, cross-entity drawer and governance table

`TagsPage` (`/tags`) opens in **Gallery** view by default and switches cleanly to a compact **Table** view, with sorting by usage or name:

- **Visual Gallery cards (`TagGalleryCard`):** Powered by `GET /api/v1/tags` single-query `preview_assets` (up to 4 items) and `palette` (up to 5 hex swatches). Each card shows an adaptive 1-, 2-, 3- or 4-tile collage (real thumbnails for images; clean typographic specimen tiles for code, Markdown, audio or interactive assets), a `3px` dominant palette strip, `#tag`, pin star, `tabular-nums` count and hover quick actions (Filter, Rename, Merge, Delete).
- **Cross-entity tag drawer (`TagPreviewDrawer`):** Selecting a tag opens the shared right sidebar with `Assets`, `Tasks` and `Topics & Modules` segments backed by `GET /api/v1/tags/{key}/entities`, uniting vault media with planning tasks and topic modules under one `#tag`.
- **Atomic cleanup:** Rename and drag-to-merge run transactionally and log before-states to `change_log` for `⌘Z` undo.

## 4. Hybrid Live Preview Markdown, `@` / `/` popovers and 2-row Build chrome

Build (`ProjectEditor`) and Lightbox (`AssetLightbox`) render and edit Markdown without external editor packages:

- **Obsidian-style Live Preview (`LiveMarkdownEditor`):** Build defaults to **Live** mode alongside **Split**, **Source** and **Preview** via `SegmentedPill`. Markdown splits cleanly along block boundaries: unfocused blocks render live with `WeftMarkdown` (headings, YAML frontmatter pills, interactive `- [ ]` checklists, `<details>`, `:::note|tip|warn` callouts, visual asset preview cards and syntax-highlighted code blocks); clicking any block activates an auto-growing `<textarea>` for that block and returns to live preview on blur or `⌘/Ctrl+Enter`.
- **Readable `@[Title](weft://...)` mentions and `#tag` chips:** Inserting an asset, task, topic or module writes human-readable syntax—`@[Title](weft://asset/<id>)`, `@[Title](weft://task/<id>)`, `@[Title](weft://topic/<id>)`, `@[Title](weft://module/<id>)`—instead of raw ULID noise, while staying 100% backward-compatible with legacy bare `weft://asset/<id>` URIs. Inline `#tag` tokens render as clickable pills without disturbing `# Heading` lines or hex color codes (`#141413`). Hovering an asset chip opens a macOS Quick Look preview; clicking task/topic/module chips navigates directly to `/tasks` or `/topics`.
- **Universal `@` and `/` cursor popovers (`MarkdownMentionPopover`):**
  - Typing `@` in Build (or inside `AssetInspector` creator notes) opens a viewport-clamped glass popover filtering `All / Assets / Tasks / Topics / Modules / Tags` with keyboard `↑ / ↓ / Enter / Esc`.
  - Typing `/` at the start of a line opens a block command menu (H1, H2, checklist, fenced code block, `:::tip` callout, `<details>` disclosure, asset reference, horizontal rule).
- **2-row Build top chrome (`+130px` writing canvas):** Row 1 combines the project switcher pill, inline editable title, stage `SegmentedPill`, save state and compact actions (**Sync Tasks**, Export `.md`, Save, New Project). Row 2 pairs the compact `BilingualBar` (`Original / 中文 / English / Bilingual Split`, AI Translate, Glossary) with a collapsible **Linked Assets (`N`)** glass popover (replacing a permanent 68px strip) and the `Live / Split / Source / Preview` mode switch.
- **2-way checklist sync:** Clicking **Sync Tasks** (`POST /api/v1/projects/{id}:sync-tasks`) keeps Build `- [ ]`/`- [x]` checklists synchronized with `/tasks`.

## 5. Tasks (`/tasks`), Topics (`/topics`) and Sharing (`/share`)

- **Task Center (`/tasks`):** Canvas, timeline, Kanban and swimlanes share four statuses, priorities, due dates, checklist sync and reviewed Agent dispatch (`POST /api/v1/tasks/{id}:run-agent`).
- **Topics & Modules (`/topics`):** Bento topic cards opening a structured module workspace (`design`, `code`, `content`, `release`, `research`) combining attached asset thumbnails, inline checkable tasks and linked Build blueprints. See [Tasks, topics and modules](tasks-and-topics.md).
- **Sharing (`/share`):** Audit a project before export, choose public, unlisted or sealed delivery, inspect versions, manage labeled recipient codes, revoke access, copy links or QR codes, export metadata-only CSV, and preview remote or local imports before confirmation. See [Sharing and export](sharing-and-export.md). `/monetize` remains a legacy compatibility route for existing deploy workflows.

## 6. Interactive pure-SVG Insights charts

`InsightsPage` (`/insights`) visualizes your vault in a 2×2 pure-SVG grid backed by `GET /api/v1/insights?locale=zh-CN|en`:

- **Interactive Ring Chart:** Switch breakdown between Media Kind, Stage and Capture Source; hover any slice for live center totals and percentages; click a slice to jump to `/library` with the corresponding SOOTY filter.
- **30-Day Stacked Velocity Chart:** Smooth trend curve with 7d / 30d / cumulative toggles and a hover crosshair tooltip (zero layout shift).
- **Tag Co-occurrence Matrix:** Low-saturation heatmap of top co-occurring tag pairs; hover to inspect joint frequency and click any pair to open `/library` filtered by `tag:a tag:b`.
- **Localized Next Actions:** Actionable suggestions returned in natural Chinese or English with direct query links.

## 7. 100% Chinese and English localization

In `zh-CN` mode, all built-in Smart Folders (`高分精选`, `待打标`, `AI 采集`, `待上架变现`), built-in skills, starter workspace data (including seeded topics, modules and tasks), insights next actions, monetization tier summaries, task priorities/statuses, module kinds, cloud deploy states and sandbox labels render in grounded Chinese desktop-tool wording with zero English leaks and zero raw internal enum names (`acp_stdio`, `read_only`, `in_progress`, `offline_glossary`). Switching locale updates both interface labels and API requests (`?locale=zh-CN|en`).

See also: [Tasks and topics](tasks-and-topics.md) · [Vercel and Cloudflare deploy](deploy-vercel-cloudflare.md) · [SOOTY query syntax](sooty-query-syntax.md) · [ACP agents and dynamic engine](acp-and-engine.md) · [Bilingual and translation](bilingual-and-translation.md) · [Studio craft spec](../openspec/specs/studio-craft-and-themes/spec.md)
