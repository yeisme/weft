# Weft

A local-first **Creator Inspiration, Realization & Sharing Workbench**. Save a reference image, a code sketch or a thought from an AI session—or drop files anywhere onto `/library` from Finder. Find anything across assets, tasks, topics, blueprints, research digests and tags via Spotlight, `/search` or `weft search`. Browse Library with Apple Photos continuous adaptive zoom (`120–420px`), macOS Spacebar Quick Look, floating multi-select Batch Action Dock, perceptual/tag Similar Assets and zero-shift filters; plan visually on a Multi-Board Infinite Spatial Canvas (`/tasks`) with Topic auto-hydration, deterministic tidy layout, `⌘F` node search, 1-click Canvas -> Build project export and Compact Checklist; schedule SSRF-safe autonomous Agent research watches wired straight into the Dynamic Automation Engine (`research.digest`, `creator.task`, `canvas.updated`); author blueprints in a hybrid Live Preview Markdown editor with readable `@[Title](weft://...)` mentions; dispatch built-in BYOK, local ACP/headless or remote `acp.remote.v1` (`lares-node`) agents backed by an interactive R0–R4 & RE2 Security Lab and Session Switcher; keep Chinese and English versions aligned without breaking code or internal links; and ship finished work as a portable `.weftpack` or standalone bilingual static share. **The local-first core is fully free and MIT-licensed, with no login, trial or paywall required.** **M17 adds a pure-Go audio library with a Sosu-inspired `/music` player (HI-RES badges, synced `.lrc` lyrics, A–B loop, MediaSession), a mobile-first installable Studio, Notion × Obsidian Markdown (`/` blocks, `==highlight==`, `[[wikilink]]`, collapsible callouts, inline audio, backlinks) and one reversible history across bidirectional Undo/Redo, Trash Restore and project revisions.** **Prototype Studio (`/prototypes`) & Designer Playbook (`/playbook`) add local-first multi-screen interactive prototypes, decks, decision rooms, launch kits and micro-tools powered by `DESIGN.md` tokens and an opaque zero-CDN loopback sandbox, alongside compounding Pattern Cards, parameterized SQLite Prompt Recipes, six-dimensional bilingual tags, private `TASTE.md` memory, an Approve-Before-Apply Distill Inbox, and a 22-tool MCP 2.0 catalog.**

**[Templates, watch skills and review](docs/studio-review-and-templates.md).** Start from Playbook templates, send watched material to the inbox, and compare or undo local Agent drafts.

**Read a file in Quick Look.** Press Space on a PDF, note or table. For documents with both a cover and extracted text, switch between **Cover** and **Text** to read or copy the words. [Search inside files](docs/sooty-query-syntax.md) with `text:"warm post"` to find “warm poster”.

**Compare assets locally.** Choose **Compare** in Library or type `/compare` in the Agent composer. Pick two to six assets to open a saved, interactive [comparison](docs/agent-streaming-and-dispatch.md#compare-assets-locally) without configuring a model. Change the pair, show only differences, export CSV or save the view to the canvas.

**Keep the result you chose.** Each Agent turn shares one sheet for the question, reply and generated controls. [Copy the visible result](docs/agent-streaming-and-dispatch.md#keep-a-generated-result), save a note to Canvas, or insert it into the open Build document. The [static viewer](docs/sharing-and-export.md#read-only-results) shows the saved choices without interactive controls.

**Sparks → Curated → Build → Realize → Share**

收集参考、多画板空间画布、定期自动调研、动态引擎闭环、远程安全 ACP、实时双语写作、可审计的静态分享交付。

## Quick Install (Prebuilt Binary)

```sh
curl -fsSL https://raw.githubusercontent.com/yeisme/weft/main/scripts/install.sh | sh
weft init && weft up
```

Or connect Weft to Claude Code, Cursor, Codex, and external MCP tools (Figma, Stitch, Firecrawl, GitHub):

```sh
weft mcp setup --client claude --install
weft mcp client presets
weft mcp client add --preset figma
```

Browse the static **Weft Hub** showcase in [`site/index.html`](site/index.html) or build/import the 5 free MIT `.weftpack` starter kits in [`kits/README.md`](kits/README.md) (also attached to every [GitHub Release](https://github.com/yeisme/weft/releases/latest)).

## First five minutes (Build from Source)

From a source checkout with Go and Bun installed, build the Studio assets and put the CLI on your path for this shell.

```sh
bash scripts/stage-ui.sh
mkdir -p bin
CGO_ENABLED=0 go build -o bin/weft ./cmd/weft
export PATH="$PWD/bin:$PATH"
weft up
```

In the empty Library, choose **Start with examples** (**先放一套示例** in `zh-CN`). The button calls `POST /api/v1/vault/starter:seed?locale=zh-CN|en`, seeding native starter assets, 3 HI-RES starter tracks with synced lyrics and a starter playlist (listen in `/music`), projects (with readable `@[Title](weft://asset/<id>)` blueprints), 2 topics, 6 modules, 6 tasks, the `default` Spatial Canvas board (2 topic frames, linked task/asset/digest cards and 4 cubic-bezier edges), 1 scheduled research watch with a diff-highlighted digest, and counterpart language entries in `content_translations`. Choose one of the five themes under **Settings → Appearance** (`⌘,`), find anything with `⌘K`, use each sidebar's single pin control to dock or collapse it (`⌘B` for the left, `⌘.` for the right), press `Alt+N` for Quick-Create, `⌘Z`/`⇧⌘Z` for global Undo/Redo (backed by a durable change log, a Trash that keeps things until you empty it and project revisions), or type directly into the bottom Floating Agent bar with `@` and `/`.

Leave Studio running and try these commands in a second shell with `bin` on its path:

```sh
weft capture thought "Try a warmer paper stock for the cover" --tags editorial,纸张
weft find 'tag:editorial OR #纸张' --limit 8
weft search "瑞士" --json
weft task list
weft research list --json
weft canvas boards --json
weft canvas export-md --board default
weft remote engines --json
weft sync status --no-daemon --json
weft skill run distill-sparks --query 'stage:spark' --json
weft agent list
weft deploy bundle --target hub --out creator-hub.zip
weft insight --json
weft music ls --no-daemon --json
weft trash ls --no-daemon --json
weft design list --json
weft proto create --title "SaaS Pricing Flow" --kind prototype --device desktop --json
weft playbook patterns --json
weft playbook taste
weft doctor --json
```

Skills and agents return reviewable Approve-Before-Apply proposals rather than mutating your library silently. To connect an MCP assistant, run `weft mcp setup --client claude` (or `cursor`, `codex`, `agy`).

### Portable sharing

Export a project as a static share archive that can be extracted onto any static host. Public shares can be read and downloaded by anyone with the URL. Unlisted shares add crawler protection, while sealed shares keep the project pack encrypted and unlock locally with a recipient code.

```sh
weft share export --project PROJECT_ID --visibility public --out share.weftpack
weft share export --project PROJECT_ID --visibility sealed --series SERIES_ID --out sealed.weftpack
weft share open sealed.weftpack --code RECIPIENT_CODE --dry-run
```

The real daemon, archive, revocation and Chromium smoke path is available at `scripts/share-e2e.sh`.

## How the pieces fit

```mermaid
flowchart LR
  Studio["Browser Studio / MyGo desktop / installable phone web app (5 themes, Spatial Canvas, /prototypes, /playbook, /music, /search, ZH/EN)"] --> HTTP["Local HTTP & SSE API"]
  CLI["weft CLI"] --> HTTP
  AI["MCP clients"] --> MCP["22-tool MCP 2.0 (stdio / HTTP)"]
  MCP --> Vault["Vault services"]
  HTTP --> Vault
  HTTP --> Proto["Prototype Studio (DESIGN.md, opaque zero-CDN sandbox, Tweaks, Critique, Handoff)"]
  HTTP --> Playbook["Designer Playbook (Patterns, Prompt Recipes, 6-dim Tags, TASTE.md, Distill Inbox)"]
  HTTP --> Sync["Paired LAN devices / headless sync hub"]
  HTTP --> Agents["Unified Agent runtime (BYOK / ACP stdio / Headless / acp.remote.v1)"]
  HTTP --> Research["Research: pasted links and scheduled watches, one safe page reader"]
  HTTP --> Translate["Lossless translation & glossary"]
  HTTP --> Audio["Pure-Go audio library (HI-RES, 48-point waveform, LRC, byte ranges)"]
  HTTP --> Share["Portable static shares (public / unlisted / sealed)"]
  Proto --> Vault
  Playbook --> Vault
  Research --> Vault
  Research --> Agents
  Audio --> Vault
  Vault --> CAS["SHA-256 media & prototype HTML objects"]
  Vault --> SQL["SQLite WAL metadata (Migrations 001–024)"]
  Vault --> History["Bidirectional change_log, Trash & project revisions"]
  SQL --> Index["RAM bitsets and text index"]
  HTTP --> Index
  Vault --> Events["EventHub SSE"]
  Events --> Engine["Dynamic rules engine (${WEFT_DATA}/engine/)"]
  Engine --> Agents
  Engine --> Translate
  Vault --> Pack["Bilingual showcase.html & .weftpack"]
  Pack --> Deploy
```

By default the desktop starts an embedded backend. You can also run a headless server on a NAS or VPS, and a phone can open its LAN or headless URL and use Add to Home Screen for the mobile `/music` player. Open the user and sync capsule at the foot of the left rail to manage identity, pair devices or resolve conflicting edits. Clipping, link research and scheduled watches open only public HTTP and HTTPS addresses, checked again after every redirect; loopback, private, link-local and cloud-metadata addresses are refused. Thought capture redacts recognized credentials and host paths before storage. LLM and remote ACP node tokens live in an owner-only `0600` file (`provider_credentials.json`) outside SQLite and are never returned in API list responses or `.weftpack` exports. Local ACP and headless CLI agents (`claude`, `codex`, `agy`, custom stdio) are opt-in under `read_only`/`workspace_write`/`confirm_all` sandboxes with minimal environment allowlists and process-group cleanup. Remote `acp.remote.v1` nodes (`lares-node`) enforce a locked 6-engine SHA-256 catalog, strict `agy-acp` local-only compliance (`agy_reverse_proxy_prohibited`), deterministic R0–R4 tool risk gating, a 14-rule RE2 pre-transmission secret scrubber and instant `4003` revocation. The HTTP API validates Host and Origin, protects writes, and sandboxes HTML/SVG previews, storefronts and compiled Creator Hubs with zero `allow-same-origin`. Public pack exports, storefronts and deploy bundles exclude `user-private` and non-normal sensitivity items by default.

## Measured performance baseline

The M8 final benchmark compared M7 (`4bdff53`) with the M8 SOOTY build (`4ec6e6b`) on one Apple M6. HTTP figures are warm in-process handler medians over 10,000 assets and 50,000 tag assignments, establishing the speed baseline carried forward into `v1.0.0`, `v1.1.0`, `v1.2.0`, `v1.3.0` and `v1.4.0`.

| Measure | M7 | M8 | Change |
| --- | ---: | ---: | ---: |
| Core Go + Studio TS/TSX, including tests | 103,117 LOC | 41,779 LOC | −59.48% |
| `GET /api/v1/vault/facets` | 2,685.41 ms | 0.0055 ms | 488,257× |
| Insights overview | 2,638.72 ms | 0.0150 ms | 175,915× |
| Wide aspect + palette color | 2,571.24 ms | 0.2236 ms | 11,499× |
| Raw Studio dist JS | 7,590.58 KiB | 421.03 KiB | −94.45% |
| Single binary with Studio, macOS arm64 | ≈28.60 MiB | 22.60 MiB | ≈6 MiB smaller |

The 10k index took 208 ms to hydrate at startup. With a running daemon, measured end-to-end CLI queries took about 7–9 ms. See the [architecture and benchmark guide](docs/architecture.md).

## Documentation

| To… | Read |
| --- | --- |
| Reference workspace objects, switch models, review history sharing and follow Agent runs | [Streaming and dispatch](docs/agent-streaming-and-dispatch.md) |
| Deploy a headless server, configure OAuth, pair devices or merge offline edits | [Headless server and sync](docs/headless-server-and-sync.md) |
| Trace an ingest, query, SSE stream or security boundary | [Architecture](docs/architecture.md) |
| Use the 5 Studio themes, Hybrid Live Markdown (`@`/`/`), tags & insights | [Creator workflow and Studio craft](docs/creator-workflow.md) |
| Look up the colours of the five themes and their contrast, type sizes, layers, motion, the Agent layer and the shared controls | [Visual design system](docs/visual-design-system.md) |
| Use Multi-Board Spatial Canvas (`/tasks`, `:auto-layout`, Canvas->Build, `⌘F`), Library Spacebar Quick Look / Batch Dock / Similar Assets, `/search`, `Alt+N`, `⌘Z`/`⇧⌘Z` & Research Watches | [Spatial canvas and research watches](docs/spatial-canvas-and-research.md) |
| Build interactive multi-screen prototypes, decks & launch kits with `DESIGN.md` and compound assets into Pattern Cards, parameterized Prompt Recipes, six-dim tags & `TASTE.md` | [Prototype Studio and Designer Playbook](docs/prototype-studio-and-playbook.md) |
| Work with the timeline, the board and the lanes, review task runs, sync checklists and inspect tags | [Tasks, topics and modules](docs/tasks-and-topics.md) |
| Pair `acp.remote.v1` (`lares-node`) workers, run the interactive R0–R4 & RE2 Security Lab, `weft remote` CLI & `4003` revoke | [Remote ACP (`acp.remote.v1`)](docs/remote-acp.md) |
| Export and publish public, unlisted, or sealed static shares | [Sharing and export](docs/sharing-and-export.md) |
| Package creator work, configure storefront metadata and export `.weftpack` archives | [Monetization and `.weftpack`](docs/monetization-and-weftpack.md) |
| Listen in `/music` (HI-RES, `.lrc` lyrics, A–B loop, playlists, `weft music`), install the phone web app and play over LAN or a headless server | [Audio library and mobile UX](docs/audio-library-and-mobile-ux.md) |
| Write with `/` blocks, `==highlight==`, `[[wikilink]]`, collapsible callouts and backlinks, or recover work with Undo/Redo, Trash (`weft trash`) and project revisions | [Markdown and undo history](docs/markdown-and-undo-history.md) |
| Read the full V1 as-built summary, 2026 market research, UX audit & V2 ecosystem blueprint (Skills / MCP / CLI / Agent 2.0) | [Creator Workbench summary & V2 strategy](docs/creator-workbench-summary-and-v2-strategy.md) · [Multi-wave roadmap](.plans/creator-workbench-v2-roadmap.md) |
| Plan the MIT open-source commercial model (Weft Cloud, AI Credits, `.weftpack` Hub, Team) and 90-day GTM | [Open ecosystem and commercial strategy](docs/open-ecosystem-and-commercial-strategy.md) |
| Find assets, build Smart Folders or navigate with the keyboard | [SOOTY query syntax](docs/sooty-query-syntax.md) |
| Configure BYOK, ACP stdio, headless CLI & remote agents, Session Switcher or M13/M14 `${WEFT_DATA}/engine/` rules | [ACP agents and dynamic engine](docs/acp-and-engine.md) |
| Version ZH/EN content, lock glossary terms and run `[[WEFT_KEEP_N]]` lossless AI translation | [Bilingual versioning and translation](docs/bilingual-and-translation.md) |
| Script captures, `weft search`, `weft research`, `weft canvas`, `weft remote`, `weft doctor`, connect an MCP assistant or review diffs | [CLI and MCP reference](docs/cli-and-mcp.md) |
| Audit privacy, export `.weftpack` archives and host single-language or bilingual storefronts | [Monetization and .weftpack](docs/monetization-and-weftpack.md) |
| Build the single binary, package/sign the desktop app or run `scripts/release-verify.sh` | [Desktop release](docs/desktop-release.md) |

The [living capability specs](openspec/specs/) define observable behavior, including [Visual Craft System](openspec/specs/visual-craft-system/spec.md), [Prototype Studio](openspec/specs/prototype-studio/spec.md) and [Designer Playbook](openspec/specs/designer-playbook/spec.md) (tracked in [prototype-playbook-studio](openspec/changes/archive/2026-12-15-prototype-playbook-studio/proposal.md)). Active upcoming work is tracked in [export-only-sharing](openspec/changes/export-only-sharing/proposal.md). Completed milestone proposals and checklists are archived under [openspec/changes/archive/](openspec/changes/archive/) and summarized in the [changelog](CHANGELOG.md).
