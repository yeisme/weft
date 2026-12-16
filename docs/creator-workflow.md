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

## 2. Right edge hover-peek drawer and bottom floating Agent bar

The top bar is a single 48px row on desktop (56px on phones) split into three zones: a contextual title, one centered search capsule and the global actions. It is the only boxed control at rest; every other icon action is borderless until hovered. `⌘K` and `⌘P` open the two-pane command palette with a preview, and `/` focuses the inline query. A read-only vault shows a compact pill inside the bar rather than a full-width banner, so the page body never moves.

For a new creator the right drawer starts **collapsed** and the gallery owns the full stage. Opening it with nothing selected shows a vault overview (type breakdown and top tags from the existing facets) instead of an empty panel; selecting an asset replaces it with the inspector.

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

## 3. Tags Visual Gallery, cross-entity drawer and governance table

`TagsPage` (`/tags`) opens in **Gallery** view by default and switches cleanly to a compact **Table** view, with sorting by usage or name:

- **Visual Gallery cards (`TagGalleryCard`):** Powered by `GET /api/v1/tags` single-query `preview_assets` (up to 4 items) and `palette` (up to 5 hex swatches). Each card shows an adaptive 1-, 2-, 3- or 4-tile collage (real thumbnails for images; clean typographic specimen tiles for code, Markdown, audio or interactive assets), a `3px` dominant palette strip, `#tag`, pin star, `tabular-nums` count and hover quick actions (Filter, Rename, Merge, Delete).
- **Cross-entity tag drawer (`TagPreviewDrawer`):** Clicking a tag slides out an inline drawer with `Assets`, `Tasks` and `Topics & Modules` segments backed by `GET /api/v1/tags/{key}/entities`, uniting vault media with planning tasks and topic modules under one `#tag`.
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

- **Task Center (`/tasks`):** Kanban / List / Today Focus views, 4-column drag-and-drop status transitions, P0–P3 priorities, due dates, 2-way Build checklist sync and one-click Agent execution (`POST /api/v1/tasks/{id}:run-agent`).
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
