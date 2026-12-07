# Vault and bitset index

## Purpose

Preserve original media and metadata across restarts and keep common Library queries interactive as the vault grows.

## Requirements

### Requirement: Content-addressed persistence

The vault SHALL address original bytes by SHA-256 and keep authoritative asset metadata and relationships in SQLite WAL. It SHALL rebuild its RAM index from durable records at startup.

#### Scenario: Capture the same original twice

- **WHEN** a creator ingests bytes that already belong to an active asset
- **THEN** ingest returns the existing asset and identifies the duplicate
- **AND** both reads resolve the same SHA-256 object after restart

### Requirement: Indexed search

The engine SHALL assign asset ordinals to pure-Go dense `[]uint64` facet bitsets and combine them by intersection, union and exclusion. Text lookup SHALL index single runes, 2-grams and 3-grams, including CJK, and verify candidate substrings for longer terms.

#### Scenario: Find a short Chinese reference

- **WHEN** a creator searches a single Chinese character or a two-rune phrase with a media-kind predicate
- **THEN** the matching postings intersect the media bucket and visibility filters before pagination
- **AND** the total counts all matching assets independently of the page limit

### Requirement: Snapshot reads and latency objectives

Facets and Insights SHALL reuse serialized snapshots at an unchanged generation in O(1). Changes to indexed data SHALL invalidate affected snapshots, and Insights SHALL observe telemetry changes. The warm median objective for facets, insights and the wide/color query SHALL be under 1 ms on the reference 10k workload. Cold hydration and process startup are measured separately.

#### Scenario: Repeat a warm read

- **WHEN** a client repeats `GET /api/v1/vault/facets` or `GET /api/v1/insights` without an intervening change
- **THEN** the response reuses the computed snapshot
- **AND** the 10k benchmark measures handler time and checks the returned counts

### Requirement: Seekable, sandboxed media

The media service SHALL support valid HTTP byte ranges on original content and apply a sandbox Content Security Policy with an opaque origin to HTML and SVG. Media capability URLs SHALL bind the asset, variant and expiry.

#### Scenario: Seek within an original file

- **WHEN** a request for an authorized media object includes a satisfiable byte range
- **THEN** the service returns 206 Partial Content with the requested bytes and a Content-Range header

#### Scenario: Open an interactive asset

- **WHEN** a client requests an HTML or SVG preview
- **THEN** the response sets `nosniff` and a sandbox CSP that restricts network access and same-origin privileges
