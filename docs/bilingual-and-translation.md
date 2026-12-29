# Bilingual content versioning and lossless AI translation

Weft `v1.1.0` (M10) stores per-locale versions of assets and projects in SQLite, preserves technical Markdown syntax during AI translation, and publishes single-language or interactive bilingual storefronts and `.weftpack` archives.

## 1. Data model and staleness tracking

Migration `006_m10_acp_engine_i18n` adds two tables:

- **`content_translations`** keyed by `(entity_type, entity_id, locale)` where `entity_type` is `asset` or `project`:
  - `title`, `summary`, `note`, `markdown_doc`
  - `source_hash` — SHA-256 digest of the canonical source text at the time the translation was generated or saved
  - `provider_mode` — backend that produced the revision (`live_llm`, `acp_agent`, `offline_glossary` or `manual`)
  - `updated_at`
- **`glossary_terms`** (`id`, `source_term`, `target_locale`, `target_term`, `locked`, `updated_at`):
  - Stores brand names, technical acronyms and fixed domain translations (for example `Weft -> Weft`, `SOOTY -> SOOTY`, `收集箱 -> Inbox`).

When a client reads `GET /api/v1/translations/{entity_type}/{id}`, the server hashes the entity's current primary text and computes `stale: true` for any locale whose stored `source_hash` no longer matches. Studio shows a small stale indicator dot in `BilingualBar` so you know which language version needs a refresh.

## 2. Placeholder-preserving translation (`[[WEFT_KEEP_N]]`)

Translating technical notes or creator blueprints directly with an LLM frequently corrupts fenced code, inline identifiers, URLs or internal `weft://asset/<id>` links. Before calling any translation backend, `internal/translate/` runs `ProtectTokens` to replace immutable regions with sequential `[[WEFT_KEEP_N]]` sentinels (`[[WEFT_KEEP_0]]`, `[[WEFT_KEEP_1]]`, ...):

1. **Fenced code blocks** (```` ```lang ... ``` ````)
2. **Inline code spans** (`` `...` ``)
3. **Internal Weft asset URIs** (`weft://asset/<id>`)
4. **HTTP(S) URLs and paths**
5. **YAML frontmatter keys** (`--- ... ---` keys stay intact while values can translate safely)
6. **Locked glossary terms** from `glossary_terms`

After translation returns, `RestoreTokens` restores every exact original span (or configured glossary target) and checks that zero `[[WEFT_KEEP_` placeholders remain in the output.

### Backend resolution and honest offline fallback

`POST /api/v1/translate:run` selects a backend in this order:

1. **Selected ACP/Headless agent** if the request passes `agent_id` pointing to an enabled registered agent.
2. **Configured BYOK LLM provider** (`provider_mode: "live_llm"`).
3. **Offline glossary fallback** (`provider_mode: "offline_glossary"`) when no live provider or agent is configured. Offline mode applies locked glossary mappings and preserves every protected block verbatim without inventing synthetic prose, and returns a clear mode indicator so Studio prompts you to bind a model or local agent for full prose translation.

## 3. Translation and glossary HTTP API

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/translations/{entity_type}/{id}` | List all stored translations for an `asset` or `project`, including computed `stale` flags. |
| `PUT /api/v1/translations/{entity_type}/{id}/{locale}` | Save or manually refine a translation (`title`, `summary`, `note`, `markdown_doc`); broadcasts `translation.updated` over SSE. |
| `DELETE /api/v1/translations/{entity_type}/{id}/{locale}` | Remove a stored translation for one locale; broadcasts `translation.updated`. |
| `POST /api/v1/translate:run` | Run lossless translation for an entity (`entity_type`, `entity_id`, `target_locale`, optional `source_locale`, `agent_id`, `persist: true`) or free-text payload. Returns translated fields, `provider_mode` and preserved-token count. |
| `GET /api/v1/glossary` | List locked glossary terms. |
| `POST /api/v1/glossary` | Create or update a glossary entry (`source_term`, `target_locale`, `target_term`, `locked`). |
| `DELETE /api/v1/glossary/{id}` | Delete a glossary entry. |

### Example `translate:run` request

```json
{
  "entity_type": "project",
  "entity_id": "prj_01...",
  "target_locale": "en",
  "persist": true
}
```

When `persist` is `true`, the server writes the result into `content_translations` with the current `source_hash` and broadcasts `translation.updated` on `GET /api/v1/events`.

## 4. Studio bilingual workflow

- **`BilingualBar`** appears in `AssetInspector`, `AssetLightbox` and `ProjectEditor` with four view modes: `Original`, `中文`, `English` and `Bilingual Split`.
- **Side-by-side editing in Build:** Selecting `Bilingual Split` in `ProjectEditor` opens primary and translated Markdown panes side by side with synchronized preview, one-click AI translation and direct access to `GlossaryModal`.
- **Localized starter workspace:** Calling `POST /api/v1/vault/starter:seed?locale=zh-CN` seeds natural Chinese assets, Tag Groups and projects AND populates their counterpart English versions in `content_translations` (and vice versa for `locale=en`), so bilingual switching works out of the box on first launch.

## 5. Bilingual storefronts and `.weftpack` archives

### Standalone `showcase.html?locale=zh-CN|en|bilingual`

`GET /api/v1/projects/{id}/showcase.html` accepts a `locale` query parameter:

- `locale=zh-CN` — Chinese UI labels and Chinese project copy (falling back cleanly to primary content if no `zh-CN` translation exists).
- `locale=en` — English UI labels and English project copy.
- `locale=bilingual` — Embeds both Chinese and English content inside one self-contained HTML file with a header `中 / EN` toggle that switches titles, summaries, documents and labels with zero network requests. What is the same in both languages stands in the page once.

All modes enforce `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` and a strict `sandbox` Content Security Policy with **zero `allow-same-origin`**. Add `&download=1` to save `<slug>-storefront.html` for static hosting on Cloudflare Pages, Netlify or Vercel.

### Portable `.weftpack` translation round-trip

`weft.pack.v2` exports include a `translations` array containing eligible project and asset rows from `content_translations` (excluding private/restricted assets under the same public filter). On `weft pack import` or `POST /api/v1/packs:import`:

1. Source asset IDs map to deduplicated or newly created destination asset IDs.
2. `weft://asset/<oldID>` references are rewritten in both primary and translated `markdown_doc` fields.
3. Imported translations persist into the buyer's `content_translations` table keyed by the destination entity IDs.

See also: [Monetization and .weftpack](monetization-and-weftpack.md) · [Creator workflow](creator-workflow.md) · [Bilingual & translation spec](../openspec/specs/bilingual-and-translation/spec.md)
