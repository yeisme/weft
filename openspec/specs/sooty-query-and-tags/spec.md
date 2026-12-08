# SOOTY query and tags

## Purpose

Let creators use the same expression for interactive search, visual tag curation, automation rules, insights exploration and continually updated Smart Folders.

## Requirements

### Requirement: Query language and recovery

The parser SHALL support words, double-quoted phrases, `#tag` shorthand, `field:value` predicates, comma alternatives, grouping, implicit AND, and the OR operators `OR`, `或`, `|` and `｜`. Unary `NOT` and a minus prefixed to a word SHALL bind before adjacency, which SHALL bind before OR.

#### Scenario: Resolve a grouped search

- **WHEN** a creator searches `(type:image OR type:video) rating:>=4 -qa:rejected`
- **THEN** each result belongs to either media kind, has the minimum rating and passes the exclusion

#### Scenario: Continue typing an incomplete expression

- **WHEN** an expression contains an unknown field, an empty known predicate or an unclosed group
- **THEN** the parser treats an unknown field as text, skips an empty known predicate and accepts the available group contents without a syntax exception

### Requirement: Search fields

The complete field set SHALL be `tag`, `stage`, `type`, `format`, `source`, `folder`, `project`, `rating`, `qa`, `color`, `aspect`, `shape`, `size`, `added`, `has`, `title`, `note`, `url` and `lang`.

#### Scenario: Filter by typed values

- **WHEN** a creator supplies a typed predicate
- **THEN** numeric comparisons, inclusive ranges, binary size suffixes, UTC date forms, color tones and tag prefixes follow the [operator reference](../../../docs/sooty-query-syntax.md).

### Requirement: Unicode tags, Tag Groups and visual previews

Tags SHALL support flat values in the default namespace and scoped `namespace:value` keys, normalized to lowercase. Namespaces SHALL use ASCII identifiers and values SHALL accept Unicode letters and digits, including CJK. Tag Groups SHALL support organizing keys with optional group, color and pin metadata. `GET /api/v1/tags` SHALL attach up to 4 `preview_assets` (`id`, `title`, `media_kind`, `mime_type`, `thumb_url`, `palette`) and up to 5 aggregated hex `palette` colors per tag using a single batched aggregate query without N+1 round trips.

#### Scenario: Group a scoped tag

- **WHEN** a creator assigns `style:水墨` to a Tag Group
- **THEN** the tag listing associates the group with the same searchable key and its asset count

#### Scenario: Render Tags Visual Gallery

- **WHEN** Studio loads `GET /api/v1/tags` on a populated vault
- **THEN** each tag item returns up to 4 `preview_assets` and dominant `palette` swatches
- **AND** the Tags view can switch between a visual collage gallery and a compact governance table

### Requirement: Atomic rename and merge

Rename and merge SHALL update asset tag assignments transactionally, deduplicate the destination on each affected asset and log the previous assignments for undo.

#### Scenario: Merge overlapping source tags

- **WHEN** two source keys on one asset merge into an existing target key
- **THEN** that asset has one target assignment and the logged undo restores its prior assignments

### Requirement: Live Smart Folder counts and localized built-ins

A Smart Folder SHALL persist its SOOTY expression and expose its live count by collection ID in the facet snapshot. At the same generation the stored count SHALL be accessible in O(1). Built-in seeded Smart Folders (`col_smart_high_rated`, `col_smart_untagged`, `col_smart_ai_captures`, `col_smart_ready_monetize`) SHALL render localized labels in `zh-CN` and `en` unless renamed by the creator.

#### Scenario: Rate an asset into a saved search

- **WHEN** a writable client rates an asset from three to four and a Smart Folder contains `rating:>=4`
- **THEN** the next refreshed snapshot includes it in the count and the saved query returns it

### Requirement: Localized insights, tag co-occurrence and Studio Pulse

`GET /api/v1/insights` SHALL accept a `locale` query parameter or `Accept-Language` header (`zh-CN` or `en`), localize `funnel.next_actions` into natural Chinese or English, include `tag_cooccurrence` (`{tag_a, tag_b, count}`) across the top 8 tags so creators can pivot directly to `tag:a tag:b` queries, and include additive `studio_pulse` operational counts (`tasks_*`, `canvas_*`, `research_*`, `remote_acp_*`, `automation_runs_7d`).

#### Scenario: Request Chinese insights with tag pairs

- **WHEN** a client requests `GET /api/v1/insights?locale=zh-CN` on a seeded vault
- **THEN** any returned `next_actions` titles are in Chinese without English placeholders
- **AND** `tag_cooccurrence` reports shared tag pairs with positive counts

### Requirement: Cross-entity tag aggregation

`GET /api/v1/tags/{key}/entities` SHALL return `{tag, assets, tasks, topics, modules}` aggregating every vault asset, `creator_tasks` item, `topics` entry and `topic_modules` item linked to the normalized tag key. Studio's `TagPreviewDrawer` SHALL provide `Assets`, `Tasks` and `Topics & Modules` segments via `SegmentedPill` backed by this endpoint.

#### Scenario: Inspect all entities sharing a tag

- **WHEN** a creator opens a `#tag` drawer or requests `GET /api/v1/tags/{key}/entities`
- **THEN** the response includes matching `assets`, `tasks`, `topics` and `modules` arrays so creators can pivot across media, tasks and topic workspaces from one tag

### Requirement: Unified cross-entity search, Spotlight preview, dedicated `/search` center and `weft search` CLI

The daemon SHALL expose `GET /api/v1/search?q=&scope=all|assets|tasks|topics|projects|digests|tags&stage=&media_kind=&source=&min_rating=&color=&tag=&limit=40` returning `{query, scope, total, counts: {assets, tasks, topics, projects, digests, tags}, hits: [{entity_kind, id, title, snippet, matched_terms, meta, route}]}` across vault assets, tasks, topics, projects, research digests and tags. The CLI SHALL expose `weft search "<query>" [--scope all|assets|tasks|topics|projects|digests|tags] [--limit 20] [--no-daemon] [--json]` supporting both daemon and `--no-daemon` local execution.

Studio SHALL provide an instant downward Spotlight preview popover in `TopQueryBar` (top hits via `GET /api/v1/search?q=...&limit=6` with a direct jump to `/search?q=...`) and a dedicated `/search` center (`SearchPage`) with entity `SegmentedPill` counts, zero-shift downward `SearchFilterPopover`, highlighted `SearchResultCard` items, persisted recent search pills and 1-click **Save as Smart Folder**.

#### Scenario: Search across assets, tasks, topics and digests from HTTP and CLI

- **WHEN** a client requests `GET /api/v1/search?q=瑞士` or runs `weft search "瑞士" --no-daemon --json` on a seeded Chinese workspace
- **THEN** both surfaces return non-empty `hits` and per-entity `counts` spanning matched workspace entities
