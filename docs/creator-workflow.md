# Creator workflow and Studio craft

Weft organizes local creative work across five stages—**Sparks → Curated → Building → Ready → Shipped**—inside a calm desktop interface built with zero heavy frontend charting or editor libraries.

## 1. The look and its five themes

Weft looks like a gallery: a plain ground, pictures without frames, one typeface, one blue for links, focus and what is selected. A shadow is only under things that really float. Documents you read keep their serif text.

| Theme | Character |
| --- | --- |
| `light` Gallery White (default) | White, with a very light cool grey for the side bars |
| `dark` Graphite | Neutral dark grey |
| `sage` Sage | A green so quiet that it reads as white |
| `sand` Sand | Warm off-white |
| `midnight` Midnight | Dark blue |

Change it under **Settings → Appearance**, which opens from the button beside your name at the foot of the side bar, or type its name after `⌘K`. The choice stays in this browser. Every theme meets WCAG AA for text; tests read the values from the stylesheet. Colours, sizes, motion and components are described in the [visual design system](visual-design-system.md).

## 2. The library

**The side bar** holds the pages in one row, and below them what is inside the page you are on: documents in Build, today and the topics in Tasks, playlists in Music, the parts of the settings in Settings. In the library it is everything, what is not filed and what you used last, your pinned folders, all folders as a tree and smart folders. The trash is at its foot.

- Drag a thing onto a folder to file it. From one folder to another it moves; hold `⌥` and it lies in both. Drag folders to put them in order or into each other. Hold something over a closed folder and it opens. Everything is one step for `⌘Z`.
- Make and rename folders in place. Give them a colour, a pin and a note. In the tree the arrow keys walk, open and close.
- [The trash](markdown-and-undo-history.md) takes what you drop on it and says of each thing where it goes back to.

**The wall** shows each kind of file by its own content: a film by its frames, a sound by its waveform, a font by its letters, a PDF by its first page, a table by its first rows. As a list the library is a table that sorts by name, kind, size, stars or date across everything, not only what is loaded.

**What you can read about a thing** stands at the right: exposure of a photo, codec and frame rate of a film, glyphs of a font, sheets of a table, colours, folders, tags, similar things and the text Weft found inside. With nothing selected the panel describes the place you are in: how many things of which kinds, how large, since when, from which sites.

| Keys | |
| --- | --- |
| `Space` or `Enter` | Quick Look. `←` `→` go on; with several things ticked, only through those |
| Arrow keys, `⇧` + arrow, `x` | Walk, tick on the way, tick one |
| `0`–`5`, `F`, `T`, `⌘C`, `⌫` | Stars, file, tag, copy, put in the trash |
| `⌘J` | To the Agent and back |
| `⌘Z`, `⇧⌘Z` | Undo, redo |

**Quick Look** opens every kind of file: films frame by frame, sounds with a stretch that repeats, PDF, Word, tables, fonts and 3D models. Two ticked pictures can be compared. On a desk it opens beside the side bar at the right, so the conversation or the details stay where they are. A saved link shows its cover, its address and the report about it, if there is one.

The Agent lies above all of this in a sheet of its own. Read [Work with the Agent](agent-streaming-and-dispatch.md).

## 3. Tags

`/tags` shows every tag as pictures of what has it, or as an index under the names of the groups.

- Press a tag and the panel at the right says what has it: assets, tasks, topics and their parts (`GET /api/v1/tags/{key}/entities`). The tag that is open is in the address (`?tag=`).
- Rename a tag, give it a colour, a pin or a group from its `⋯` menu. Merging asks which name stays. Both are one step for `⌘Z`.
- **Tidy up** suggests tags for what has none. Nothing changes until you accept it.

## 4. Hybrid Live Preview Markdown, `@` / `/` popovers and 2-row Build chrome

Build (`ProjectEditor`) and Lightbox (`AssetLightbox`) render and edit Markdown without external editor packages:

- **Obsidian-style Live Preview (`LiveMarkdownEditor`):** Build defaults to **Live** mode alongside **Split**, **Source** and **Preview**. Markdown splits cleanly along block boundaries: unfocused blocks render live with `WeftMarkdown` (headings, YAML frontmatter pills, interactive `- [ ]` checklists, `<details>`, `:::note|tip|warn` callouts, visual asset preview cards and syntax-highlighted code blocks); clicking any block activates an auto-growing `<textarea>` for that block and returns to live preview on blur or `⌘/Ctrl+Enter`.
- **Readable `@[Title](weft://...)` mentions and `#tag` chips:** Inserting an asset, task, topic or module writes human-readable syntax—`@[Title](weft://asset/<id>)`, `@[Title](weft://task/<id>)`, `@[Title](weft://topic/<id>)`, `@[Title](weft://module/<id>)`—instead of raw ULID noise, while staying 100% backward-compatible with legacy bare `weft://asset/<id>` URIs. Inline `#tag` tokens render as clickable pills without disturbing `# Heading` lines or hex color codes (`#141413`). Hovering an asset chip opens a macOS Quick Look preview; clicking task/topic/module chips navigates directly to `/tasks` or `/topics`.
- **Universal `@` and `/` cursor popovers (`MarkdownMentionPopover`):**
  - Typing `@` in Build (or inside `AssetInspector` creator notes) opens a list held at the cursor, filtered by `All / Assets / Tasks / Topics / Modules / Tags` with keyboard `↑ / ↓ / Enter / Esc`.
  - Typing `/` at the start of a line opens a block command menu (H1, H2, checklist, fenced code block, `:::tip` callout, `<details>` disclosure, asset reference, horizontal rule).
- **2-row Build top chrome (`+130px` writing canvas):** Row 1 combines the project switcher pill, inline editable title, stage `SegmentedPill`, save state and compact actions (**Sync Tasks**, Export `.md`, Save, New Project). Row 2 pairs the compact `BilingualBar` (`Original / 中文 / English / Bilingual Split`, AI Translate, Glossary) with a collapsible **Linked Assets (`N`)** glass popover (replacing a permanent 68px strip) and the `Live / Split / Source / Preview` mode switch.
- **2-way checklist sync:** Clicking **Sync Tasks** (`POST /api/v1/projects/{id}:sync-tasks`) keeps Build `- [ ]`/`- [x]` checklists synchronized with `/tasks`.

## 5. Tasks (`/tasks`), Topics (`/topics`) and Deliver (`/share`)

- **Tasks:** a timeline, a list, a board, lanes and a canvas of the same tasks, with priorities, due dates, checklist sync and reviewed Agent dispatch (`POST /api/v1/tasks/{id}:run-agent`).
- **Topics:** a wall of what is going on, or columns by how far it is. A topic opens as a page with its parts (`design`, `code`, `content`, `release`, `research`), their tasks and assets, and the sites that are looked at regularly. See [Tasks, topics and modules](tasks-and-topics.md).
- **Deliver:** the works that are ready, what was sent and to whom, publishing to a website, and opening what somebody sent you. See [Sharing and export](sharing-and-export.md). `/monetize` leads here.

## 6. Insights

`/insights` reads `GET /api/v1/insights?locale=zh-CN|en` and says how the collecting and the work go:

- Six figures, each of which leads to what it counts.
- The last 30 days, a bar for each: what came in, what was finished, what was written. Point at a day or walk with the arrow keys; press it to see what came in. A goal for the week can be set below.
- What could be done next, in a sentence that leads there.
- What there is most of: kinds, sources, stages, tags, tags that go together, colours. Everything opens the library with that filter.
- Export as CSV or JSON.

## 7. 100% Chinese and English localization

In `zh-CN` mode, all built-in Smart Folders (`高分精选`, `待打标`, `AI 采集`, `待上架变现`), built-in skills, starter workspace data (including seeded topics, modules and tasks), insights next actions, monetization tier summaries, task priorities/statuses, module kinds, cloud deploy states and sandbox labels render in grounded Chinese desktop-tool wording with zero English leaks and zero raw internal enum names (`acp_stdio`, `read_only`, `in_progress`, `offline_glossary`). Switching locale updates both interface labels and API requests (`?locale=zh-CN|en`).

See also: [Tasks and topics](tasks-and-topics.md) · [Vercel and Cloudflare deploy](deploy-vercel-cloudflare.md) · [SOOTY query syntax](sooty-query-syntax.md) · [ACP agents and dynamic engine](acp-and-engine.md) · [Bilingual and translation](bilingual-and-translation.md) · [Studio craft spec](../openspec/specs/studio-craft-and-themes/spec.md)
