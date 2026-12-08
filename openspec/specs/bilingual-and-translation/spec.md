# Bilingual content versioning and lossless translation

## Purpose

Store and maintain multi-language versions of creator assets and projects, keep code and internal references intact during AI translation, and publish bilingual kits and storefronts.

## Requirements

### Requirement: Per-entity multi-locale versions and staleness detection

Weft SHALL store localized content in `content_translations` keyed by `(entity_type, entity_id, locale)` where `entity_type IN ('asset', 'project')`, holding `title`, `summary`, `note`, `markdown_doc`, `source_hash`, `provider_mode` and `updated_at`. `GET /api/v1/translations/{entity_type}/{id}` SHALL return all stored translations and compute `stale: true` whenever the current canonical source SHA-256 hash differs from `source_hash`. `PUT` and `DELETE` on `/api/v1/translations/{entity_type}/{id}/{locale}` SHALL upsert or remove manual revisions and broadcast `translation.updated` over SSE.

#### Scenario: Source blueprint changes after translation

- **WHEN** a creator edits a project's primary `markdown_doc` after an `en` translation was saved
- **THEN** `GET /api/v1/translations/project/{id}` marks the `en` entry `stale: true` until re-translated or updated

### Requirement: Locked terminology glossary

Weft SHALL store locked terms in `glossary_terms(id, source_term, target_locale, target_term, locked, updated_at)` exposed via `GET /api/v1/glossary`, `POST /api/v1/glossary` and `DELETE /api/v1/glossary/{id}`. Locked glossary terms MUST be preserved verbatim or substituted deterministically according to the configured target term during translation.

#### Scenario: Lock a brand term before translating

- **WHEN** a creator locks `Weft -> Weft` and `SOOTY -> SOOTY` in the glossary and translates a Chinese blueprint to `en`
- **THEN** both brand tokens survive translation verbatim

### Requirement: Placeholder-preserving translation (`[[WEFT_KEEP_N]]`)

`POST /api/v1/translate:run` SHALL protect technical and structural syntax using immutable `[[WEFT_KEEP_N]]` sentinel placeholders before invoking a translation backend and restore every exact token afterward:

1. Fenced code blocks (` ```lang ... ``` `)
2. Inline code spans (`` `...` ``)
3. Readable Weft entity mentions (`@[Title](weft://asset/<id>)`, `@[Title](weft://task/<id>)`, `@[Title](weft://topic/<id>)`, `@[Title](weft://module/<id>)`) and legacy bare internal URIs (`weft://asset|task|topic|module/<id>`)
4. URLs and paths
5. YAML frontmatter keys
6. Locked `glossary_terms`

Restored output MUST contain zero leftover `[[WEFT_KEEP_` sentinel markers. When `persist: true`, the handler SHALL upsert `content_translations` with the current `source_hash` and emit `translation.updated` over SSE.

#### Scenario: Translate Markdown containing TypeScript code and readable entity mentions

- **WHEN** a client calls `POST /api/v1/translate:run` on a project containing a fenced TypeScript block, `@[Swiss Grid](weft://asset/<id>)` and a bare `weft://asset/<id>` URI
- **THEN** the translated output preserves the exact fenced code block and both `weft://asset/<id>` references intact with zero residual `[[WEFT_KEEP_` tokens

### Requirement: Honest multi-backend translation fallback

Translation SHALL dispatch to a configured BYOK LLM provider by default, to a caller-selected enabled ACP/Headless agent when `agent_id` is supplied, or to `provider_mode: "offline_glossary"` when no live model or agent is available. Offline fallback MUST report `provider_mode: "offline_glossary"` clearly, apply glossary substitutions and preserve protected blocks rather than pretending live translation occurred.

#### Scenario: Translate with no configured LLM provider

- **WHEN** a creator triggers `POST /api/v1/translate:run` in an offline vault without API keys or external agents
- **THEN** the response succeeds with `provider_mode: "offline_glossary"`, preserves all protected code and `weft://asset/<id>` tokens, and signals Studio to inform the user that a provider or agent is needed for full prose translation

### Requirement: Bilingual authoring and delivery

Studio SHALL embed a compact `BilingualBar` (`Original / 中文 / English / Bilingual Split`) in `AssetInspector`, `AssetLightbox` and `ProjectEditor` (with side-by-side editing and live Markdown preview in `ProjectEditor`). Starter seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en`), standalone HTML (`GET /api/v1/projects/{id}/showcase.html?locale=zh-CN|en|bilingual`) and `.weftpack` export/import SHALL carry translations without loss.

#### Scenario: Edit Chinese and English blueprints side by side

- **WHEN** a creator selects Bilingual Split in Build
- **THEN** the editor displays primary and translated Markdown panes side by side and saves edits cleanly to their respective storage layers
