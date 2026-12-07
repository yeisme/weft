# Weft

A local-first **Creator Inspiration, Realization & Monetization Workbench**. Save a reference image, a code sketch or a thought from an AI session. Find it by color, tag or a few characters of text. Give it a role in a project, then turn the finished work into a portable kit.

**Sparks → Curated → Build → Realize → Monetize**

把灵感收进本地素材库，整理成作品，再打包交付。

## First five minutes

From a source checkout with Go and Bun installed, build the Studio assets and put the CLI on your path for this shell.

```sh
bash scripts/stage-ui.sh
mkdir -p bin
CGO_ENABLED=0 go build -o bin/weft ./cmd/weft
export PATH="$PWD/bin:$PATH"
weft up
```

In the empty Library, choose **Load Curated Creator Workspace**. Open the Swiss editorial image, inspect its palette and follow it into the starter project. The button calls `POST /api/v1/vault/starter:seed`. Leave Studio running and try these commands in a second shell with `bin` on its path.

```sh
weft capture thought "Try a warmer paper stock for the cover" --tags editorial,纸张
weft find 'tag:editorial OR #纸张' --limit 8
weft find 'type:image aspect:wide color:#FF6B35'
weft skill run distill-sparks --query 'stage:spark' --json
weft insight
```

The skill returns proposed edits for review. To connect an assistant, run `weft mcp setup --client claude`. Substitute `cursor`, `codex` or `agy` for the corresponding client configuration.

## How the pieces fit

```mermaid
flowchart LR
  Studio["Browser Studio / MyGo desktop"] --> HTTP["Local HTTP API"]
  CLI["weft CLI"] --> HTTP
  AI["AI clients"] --> MCP["MCP tools, resources and prompts"]
  MCP --> Vault["Vault services"]
  HTTP --> Vault
  Vault --> CAS["SHA-256 media objects"]
  Vault --> SQL["SQLite WAL metadata"]
  SQL --> Index["RAM bitsets and text index"]
  HTTP --> Index
  Vault --> Pack["Portable .weftpack"]
```

Studio and the daemon run locally. Web clipping fetches the URL you specify. A configured AI provider can receive selected context. Thought capture redacts recognized credentials and host paths. Provider keys live in an owner-only file. The HTTP API checks Host and Origin, protects writes, and sandboxes active previews. Public pack exports skip private and restricted asset content by default.

## What changed on the way to v1.0

The M8 final benchmark compared M7 (`4bdff53`) with the shipping M8 build (`4ec6e6b`) on one Apple M6. HTTP figures are warm in-process handler medians over 10,000 assets and 50,000 tag assignments. These are the measured baseline for the v1.0 release.

| Measure | M7 | M8 | Change |
| --- | ---: | ---: | ---: |
| Core Go + Studio TS/TSX, including tests | 103,117 LOC | 41,779 LOC | −59.48% |
| `GET /api/v1/vault/facets` | 2,685.41 ms | 0.0055 ms | 488,257× |
| Insights overview | 2,638.72 ms | 0.0150 ms | 175,915× |
| Wide aspect + palette color | 2,571.24 ms | 0.2236 ms | 11,499× |
| Raw Studio dist JS | 7,590.58 KiB | 421.03 KiB | −94.45% |
| Single binary with Studio, macOS arm64 | ≈28.60 MiB | 22.60 MiB | ≈6 MiB smaller |

The 10k index took 208 ms to hydrate at startup. With a running daemon, the measured end-to-end CLI queries took about 7–9 ms. See the [architecture and benchmark guide](docs/architecture.md).

## Documentation

| To… | Read |
| --- | --- |
| Trace an ingest, query or media request | [Architecture](docs/architecture.md) |
| Find assets, save a Smart Folder or rate with the keyboard | [SOOTY query syntax](docs/sooty-query-syntax.md) |
| Script captures, connect an assistant or review a skill diff | [CLI and MCP reference](docs/cli-and-mcp.md) |
| Prepare a buyer's archive and standalone storefront | [Monetization and .weftpack](docs/monetization-and-weftpack.md) |
| Build the single binary or package and sign the desktop app | [Desktop release](docs/desktop-release.md) |

The [living capability specs](openspec/specs/) define observable behavior. The [M9 proposal](openspec/changes/m9-commercial-v1-release/proposal.md) and [release checklist](openspec/changes/m9-commercial-v1-release/tasks.md) track the move from the M8 base to the commercial contract. See the [changelog](CHANGELOG.md) for release scope.
