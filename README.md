# Weft

A local-first **Creator Inspiration, Realization & Monetization Workbench**. Save a reference image, a code sketch or a thought from an AI session. Find it by color, tag or a few characters of text. Author blueprints in a hybrid Live Preview Markdown editor with readable `@[Title](weft://...)` mentions, organize work across first-class Tasks, Topics and Modules, dispatch built-in BYOK or local ACP/headless agents, keep Chinese and English versions aligned without breaking code or internal links, and ship finished work as a portable `.weftpack`, standalone bilingual storefront, or one-click Vercel / Cloudflare Pages site.

**Sparks → Curated → Build → Realize → Monetize**

收集参考、整理标签、规划任务与话题、实时双语写作、一键部署交付。

## First five minutes

From a source checkout with Go and Bun installed, build the Studio assets and put the CLI on your path for this shell.

```sh
bash scripts/stage-ui.sh
mkdir -p bin
CGO_ENABLED=0 go build -o bin/weft ./cmd/weft
export PATH="$PWD/bin:$PATH"
weft up
```

In the empty Library, choose **Load Curated Creator Workspace** (or **加载示例工作台** in `zh-CN`). The button calls `POST /api/v1/vault/starter:seed?locale=zh-CN|en`, seeding native starter assets, projects (with readable `@[Title](weft://asset/<id>)` blueprints), 2 topics, 6 modules, 6 tasks (including an agent-assigned task) and counterpart language entries in `content_translations`. Switch themes (`light`, `dark`, `sage`, `sand`) from the top bar, collapse the right drawer to its edge hover-peek handle, or press `⌘J` / `⌘/` to open the bottom floating Agent bar.

Leave Studio running and try these commands in a second shell with `bin` on its path:

```sh
weft capture thought "Try a warmer paper stock for the cover" --tags editorial,纸张
weft find 'tag:editorial OR #纸张' --limit 8
weft find 'type:image aspect:wide color:#FF6B35'
weft task list
weft skill run distill-sparks --query 'stage:spark' --json
weft agent list
weft deploy bundle --target hub --out creator-hub.zip
weft insight --json
```

Skills and agents return reviewable Approve-Before-Apply proposals rather than mutating your library silently. To connect an MCP assistant, run `weft mcp setup --client claude` (or `cursor`, `codex`, `agy`).

## How the pieces fit

```mermaid
flowchart LR
  Studio["Browser Studio / MyGo desktop (4 themes, Live MD, ZH/EN)"] --> HTTP["Local HTTP & SSE API"]
  CLI["weft CLI"] --> HTTP
  AI["MCP clients"] --> MCP["10-tool MCP 2.0 (stdio / HTTP)"]
  MCP --> Vault["Vault services"]
  HTTP --> Vault
  HTTP --> Agents["Unified Agent runtime (BYOK / ACP stdio / Headless CLI)"]
  HTTP --> Translate["Lossless translation & glossary"]
  HTTP --> Deploy["Cloud Deploy (Vercel / Cloudflare / offline ZIP)"]
  Vault --> CAS["SHA-256 media objects"]
  Vault --> SQL["SQLite WAL metadata (Migrations 001–007)"]
  SQL --> Index["RAM bitsets and text index"]
  HTTP --> Index
  Vault --> Events["EventHub SSE"]
  Events --> Engine["Dynamic rules engine (${WEFT_DATA}/engine/)"]
  Engine --> Agents
  Engine --> Translate
  Vault --> Pack["Bilingual showcase.html & .weftpack"]
  Pack --> Deploy
```

Studio and the daemon run locally. Web clipping fetches only validated public URLs. Thought capture redacts recognized credentials and host paths before storage. LLM and Vercel/Cloudflare deploy tokens live in an owner-only `0600` file (`provider_credentials.json`) outside SQLite and are never returned in API responses or `.weftpack` exports. Local ACP and headless CLI agents (`claude`, `codex`, `agy`, custom stdio) are opt-in and run under `read_only`/`workspace_write`/`confirm_all` sandboxes with minimal environment allowlists and process-group cleanup. The HTTP API validates Host and Origin, protects writes, and sandboxes HTML/SVG previews, storefronts and compiled Creator Hubs with zero `allow-same-origin`. Public pack exports, storefronts and deploy bundles exclude `user-private` and non-normal sensitivity items by default.

## Measured performance baseline

The M8 final benchmark compared M7 (`4bdff53`) with the M8 SOOTY build (`4ec6e6b`) on one Apple M6. HTTP figures are warm in-process handler medians over 10,000 assets and 50,000 tag assignments, establishing the speed baseline carried forward into `v1.0.0`, `v1.1.0` and `v1.2.0`.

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
| Trace an ingest, query, SSE stream or security boundary | [Architecture](docs/architecture.md) |
| Use the 4 Studio themes, Hybrid Live Markdown (`@`/`/`), hover-peek drawer, Tags Gallery & SVG charts | [Creator workflow and Studio craft](docs/creator-workflow.md) |
| Manage `/tasks` Kanban, 2-way checklist sync, Agent task dispatch, `/topics` modules & cross-entity tags | [Tasks, topics and modules](docs/tasks-and-topics.md) |
| Authenticate Vercel & Cloudflare (CLI OAuth or `0600` Token), deploy hubs/packs or export offline ZIPs | [Deploy to Vercel and Cloudflare](docs/deploy-vercel-cloudflare.md) |
| Find assets, build Smart Folders or navigate with the keyboard | [SOOTY query syntax](docs/sooty-query-syntax.md) |
| Configure BYOK, ACP stdio & headless CLI agents or hot-reload `${WEFT_DATA}/engine/` rules | [ACP agents and dynamic engine](docs/acp-and-engine.md) |
| Version ZH/EN content, lock glossary terms and run `[[WEFT_KEEP_N]]` lossless AI translation | [Bilingual versioning and translation](docs/bilingual-and-translation.md) |
| Script captures, run `weft agent`, connect an MCP assistant or review diffs | [CLI and MCP reference](docs/cli-and-mcp.md) |
| Audit privacy, export `.weftpack` archives and host single-language or bilingual storefronts | [Monetization and .weftpack](docs/monetization-and-weftpack.md) |
| Build the single binary, package/sign the desktop app or run `scripts/release-verify.sh` | [Desktop release](docs/desktop-release.md) |

The [living capability specs](openspec/specs/) define observable behavior across storage, capture, queries/tags, tasks/topics, skills/MCP, ACP/dynamic engine, bilingual translation, cloud deploy, commercial delivery and Studio craft. The [M12 proposal](openspec/changes/m12-live-md-tasks-topics-deploy/proposal.md), [design](openspec/changes/m12-live-md-tasks-topics-deploy/design.md) and [checklist](openspec/changes/m12-live-md-tasks-topics-deploy/tasks.md) track `v1.2.0`; see [M10](openspec/changes/m10-flagship-craft-acp-bilingual/proposal.md), [M9](openspec/changes/m9-commercial-v1-release/proposal.md) and the [changelog](CHANGELOG.md) for release history.
