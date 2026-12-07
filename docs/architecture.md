# Weft architecture

## From capture to a search result

1. Studio, the CLI or an MCP adapter submits a file, clip, snippet or thought. Capture services turn text into a document and pass bytes and metadata to the same vault ingest service.
2. The content-addressed store hashes the stream with SHA-256. Under the data directory, `vault/objects/sha256/aa/bb/<digest>` stores one object per digest. Staging uses `vault/tmp`. Derivatives go under `vault/derived`. Matching an existing active asset by blob digest can return that asset as a duplicate.
3. SQLite in WAL mode stores the durable asset, tags, collections, project links and analysis metadata in `vault/weft.db`. Foreign keys are enabled. A writable store uses one database connection and starts write transactions with `BEGIN IMMEDIATE`. Media analysis can populate image dimensions, palette, thumbnail and perceptual hash after ingest.
4. The daemon hydrates its index from SQLite at startup. Mutations update affected in-memory documents or collection/project mappings. SQLite and the CAS survive a restart. Ordinals, search postings and response caches can be rebuilt.

`WEFT_DATA` selects the data directory. Defaults include `~/Library/Application Support/weft` on macOS, the XDG data directory on Linux and the local app data directory on Windows. See [path resolution](../internal/platform/paths.go) and the [storage capability](../openspec/specs/vault-and-bitset-index/spec.md).

### What migration 005 adds

Existing assets gain a stage (initially `spark`), 0–5 rating, provenance, summary, excerpt, language and last-used timestamp. Collections gain a saved expression and display metadata. Four seeded Smart Folders cover high ratings, untagged items, AI captures and realized assets. New tables store tag groups and metadata, creator projects, ordered role-bearing project links and a capped change log. The migration seeds five built-in skills. [Migration SQL](../internal/vault/migrate/migrations/005_creator_workbench.up.sql)

## Why browsing stays fast

Each indexed asset has an ordinal. A dense `[]uint64` encodes membership in a tag, stage, source, aspect, QA or collection bucket with one bit per ordinal. Intersection, union and exclusion operate a machine word at a time. A color query narrows candidates by RGB bucket and checks actual swatches. Size and date ranges visit active documents.

The text index lowercases title, note, summary, excerpt, URL and tag keys. Unique 1-rune, 2-gram and 3-gram postings support both `AI` and `灵感`. Longer terms intersect overlapping trigrams and check the surviving text for the substring. Search intersects the result with visibility filters and collects a page in the requested sort order. [Index](../internal/vault/index/index.go) · [Query reference](sooty-query-syntax.md)

Facets and Insights cache both a DTO and serialized JSON. A read at the same generation reuses the bytes, giving O(1) cache lookup. The first reader after invalidation rebuilds the snapshot under a lock. Insights also tracks telemetry generation. Smart Folder counts are computed during a facet rebuild. Opening a folder evaluates its expression to retrieve actual rows. [Snapshot implementation](../internal/vault/index/snapshots.go)

The M8 report measured 0.0055 ms for a warm facet response, 0.0150 ms for insights and 0.2236 ms for the wide/color filter on 10k assets. Cold hydration took 208.31 ms. To exercise the checked-in 10k fixtures and see counts and timings on your machine, run the following from the root.

```sh
CGO_ENABLED=0 go test -count=1 -v -run 'Test10kSubMillisecondPerformance|TestPostM8HTTP10kSpeedupReport' ./internal/vault/index ./internal/httpapi
```

## Daemon, desktop and Studio

One writable server holds the per-vault leader lock and advertises its endpoint in the run directory. Headless `weft serve` defaults to the control socket on Unix. `weft up` serves Studio over loopback HTTP on an available port. The CLI discovers the leader for interactive capture, search and tag operations. Explicit local operations open the store themselves and pay the index hydration cost. The daemon lock governs server leadership. SQLite transactions also matter to standalone writers. [Daemon entry points](../internal/app/app.go) · [CLI modes](cli-and-mcp.md)

The MyGo shell attaches to a compatible daemon or spawns one, serves an embedded renderer under its application protocol and proxies API requests. A second launch focuses the existing window. A capsule window handles quick capture and search. Native file-drop handling keeps host paths out of renderer JavaScript. [Desktop entry point](../desktop/main.go)

Studio uses Preact/Compat, TanStack Query for server data and Zustand for UI state. Feature routes and heavier previews load on demand. The virtual grid calculates columns from available width, maps scroll position to a visible row window and renders that window with overscan within the full scroll height. The default overscan is three rows on each side. [Vite configuration](../studio/vite.config.ts) · [Grid window](../studio/src/features/vault/useVirtualGrid.ts)

## Security boundaries

| Boundary | Enforcement |
| --- | --- |
| Local browser → API | Accept loopback Hosts and matching or explicitly allowed local Origins. Check cross-site fetch metadata. On token-protected endpoints, mutating operations require a valid session cookie or `X-Weft-Token`, subject to explicit auth/preview and MCP dispatch rules. |
| Local app → media | Short-lived signed media capabilities bind asset, variant and expiry. Byte-range reads support seeking with HTTP 206. HTML and SVG receive `nosniff` and a sandbox CSP with an opaque origin. Active previews may run inline scripts. The storefront uses a separate, script-free policy. |
| Web clipper → network | Accept public HTTP(S) URLs, reject embedded user information, validate redirects, resolve and check addresses at dial time and connect to a checked IP. The fetch client disables proxies, limits read size to 2 MiB and times out after 8 seconds. An unavailable page can still become a bookmark. |
| Thought → storage | Redact recognized credentials and host paths in thought text and titles before hashing. Uploaded media retain their original bytes. Review the rights and sensitivity flags before sharing. |
| Provider → credential file | API keys live outside SQLite in `provider_credentials.json`. Atomic replacement uses mode `0600`. Reads require an owner-only regular file. Provider responses expose key presence as `has_api_key`. A configured provider receives the selected prompt/context. |
| Project → buyer | Public pack asset selection excludes user-private rights and non-normal sensitivity. Review authored blueprint text as well as linked items. The M9 storefront applies the same selection rule and validates external checkout URLs. |

[Request middleware](../internal/httpapi/middleware.go) · [Media server](../internal/httpapi/media.go) · [Clipper](../internal/capture/capture.go) · [Credential storage](../internal/agent/credentials.go) · [Commercial contract](../openspec/specs/commercial-pack-and-showcase/spec.md)
