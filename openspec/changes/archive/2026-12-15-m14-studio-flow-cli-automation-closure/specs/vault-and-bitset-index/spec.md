## ADDED Requirements

### Requirement: Perceptual and tag visual similarity (`GET /api/v1/vault/assets/{id}/similar`)

The daemon SHALL expose `GET /api/v1/vault/assets/{id}/similar?limit=8` (default `8`, maximum `20`), excluding the target asset itself and scoring active vault assets on a `[0.0, 1.0]` composite scale:

- perceptual hash (`phash`) Hamming similarity when both assets carry non-empty `phash` (weight `0.60`)
- normalized shared-tag Jaccard overlap (weight `0.30`)
- dominant palette / same `media_kind` affinity (weight `0.10`)

The endpoint SHALL return HTTP `200` with `{"asset_id": string, "items": [{"asset": AssetDTO, "similarity_score": number, "reason": "visual_phash" | "shared_tags" | "same_kind_palette"}]}` sorted descending by `similarity_score`.

#### Scenario: Query similar assets for a seeded visual reference

- **WHEN** a client requests `GET /api/v1/vault/assets/<id>/similar?limit=5`
- **THEN** the daemon returns HTTP `200` with `items` sorted descending by `similarity_score`, excluding `<id>` and tagging each item with a deterministic `reason`

### Requirement: Insights `studio_pulse` telemetry and upgraded `weft doctor --json`

- `GET /api/v1/insights` SHALL include an additive `studio_pulse` object populated via fast nil-safe store count queries over Migration `008` tables (zero new migration required): `tasks_total`, `tasks_done`, `tasks_in_progress`, `canvas_boards`, `canvas_nodes`, `canvas_edges`, `research_watches_active`, `research_digests_total`, `research_unread`, `remote_acp_nodes`, `remote_acp_online`, `remote_acp_redactions` and `automation_runs_7d`.
- `weft doctor --json` SHALL additionally report `schema_version` (`008`), `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes` without emitting raw host home paths.

#### Scenario: Audit M14 operational telemetry via Insights and `weft doctor --json`

- **WHEN** a client requests `GET /api/v1/insights` and runs `weft doctor --json` against a seeded vault
- **THEN** `/api/v1/insights` returns `studio_pulse` with `canvas_nodes >= 1` and `research_watches_active >= 1`
- **AND** `weft doctor --json` exits `0` with `agy_local_only_locked: true` and zero host home-path leaks
