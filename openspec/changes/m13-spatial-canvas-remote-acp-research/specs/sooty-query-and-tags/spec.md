## ADDED Requirements

### Requirement: Unified cross-entity search endpoint and dedicated `/search` center

The daemon SHALL expose `GET /api/v1/search?q=&scope=all|assets|tasks|topics|projects|digests|tags&stage=&media_kind=&source=&min_rating=&color=&tag=&limit=40` returning `{query, scope, total, counts: {assets, tasks, topics, projects, digests, tags}, hits: [{entity_kind, id, title, snippet, matched_terms, meta, route}]}` across vault assets (using the RAM SOOTY engine), tasks, topics, projects, research digests and tags.

Studio SHALL upgrade `TopQueryBar` into a macOS Spotlight capsule showing an opaque downward instant-preview popover (top hits via `GET /api/v1/search?q=...&limit=6` with a footer jump to `/search?q=...`), and provide a dedicated `/search` page (`SearchPage`) with entity `SegmentedPill` counts, zero-shift downward `SearchFilterPopover`, highlighted `SearchResultCard` results, persisted recent searches and a 1-click **Save as Smart Folder** action.

#### Scenario: Search Chinese terms across all workspace entities

- **WHEN** a client requests `GET /api/v1/search?q=瑞士` on a seeded Chinese workspace
- **THEN** the response returns HTTP `200` with non-empty `hits` carrying `entity_kind`, `title`, `snippet`, `matched_terms` and `route`, plus per-entity `counts`
