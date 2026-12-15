# M10 flagship craft, ACP/headless agents, dynamic engine and bilingual design

## Context

Weft runs as a local-first single-leader Go daemon (`CGO_ENABLED=0`, SQLite WAL + SHA-256 CAS + RAM bitset index) serving both browser Studio and the MyGo desktop shell. M10 extends this foundation along four technical axes—external agent orchestration, event-driven automation, lossless bilingual publishing and flagship desktop UI craft—without introducing CGO, heavy frontend charting/editor packages or unreviewed database writes.

## Goals

1. Let creators dispatch built-in BYOK models and local ACP / Headless CLI binaries (`claude`, `codex`, `agy`, custom stdio servers) from one session and streaming protocol with explicit sandboxing and Approve-Before-Apply protection.
2. React to vault, tag and project mutations in-process via SOOTY queries evaluated against the RAM bitset index, with loop guards and file-based hot-reload under `${WEFT_DATA}/engine/`.
3. Manage multi-language versions of assets, projects, `.weftpack` archives and standalone HTML storefronts while guaranteeing zero corruption of code blocks, `weft://asset/<id>` references, URLs, frontmatter keys and locked glossary terms.
4. Deliver a calm, low-saturation desktop interface across four themes (`light`, `dark`, `sage`, `sand`) with zero English copy leaks in `zh-CN` mode and zero dependency bloat.

## Decisions

### 1. Unified Agent Runtime (`internal/acp/`)

- **Three agent kinds under one table (`acp_agents`).** `byok` (built-in `weft-byok`, seeded enabled), `acp_stdio` (JSON-RPC 2.0 over stdin/stdout implementing `initialize`, `session/new`, `session/prompt`, `session/cancel` and `session/update` notifications) and `headless_cli` (`claude`, `codex`, `agy` and generic line-stream stdout normalized into `StreamChunk{Kind, Content, Metadata}`).
- **Opt-in local discovery.** `DiscoverLocalCLIs()` checks `exec.LookPath` for `claude`, `codex` and `agy` and surfaces availability in `GET /api/v1/acp/agents` without silently executing or enabling external binaries.
- **Process and credential isolation.** Subprocesses inherit only minimal `PATH`, `HOME`, `LANG` plus explicitly configured `env_allowlist_json`. Working directories are validated against `allowed_dirs_json` or the Vault data directory. Each agent runs behind a per-agent semaphore (`max_concurrency` in `1..8`), a hard `timeout_sec` deadline and Unix process-group termination (`Setpgid`) so timed-out or cancelled sessions leave no orphan children.
- **Approve-Before-Apply boundary.** Default `sandbox_mode` is `read_only` (`read_only`, `workspace_write`, `confirm_all`). Vault tag, stage, summary and blueprint edits returned by any agent enter `agent_messages.proposals_json` as reviewable diffs and write to `change_log` (supporting `⌘Z` undo) only after explicit approval.

### 2. Event-Driven Dynamic Automation Engine (`internal/engine/`)

- **In-process subscription + RAM matching.** The engine subscribes to `events.Hub` (`vault.asset`, `creator.tags`, `creator.project`) and evaluates each enabled rule's SOOTY `filter_query` against the in-memory `index.Engine`.
- **Loop and storm prevention.** Executions deduplicate per `(rule_id, entity_id)` within a 30-second window and cap chained recursion at `depth <= 2`. Actions (`run_skill`, `run_agent`, `auto_translate`, `add_tags`) either emit reviewable proposals or tag writes with `actor="engine:<slug>"` in `change_log`.
- **File-backed hot reload.** `loader.go` reads `${WEFT_DATA}/engine/rules/*.{json,yaml}` and `${WEFT_DATA}/engine/skills/*.{json,yaml}` using pure-Go JSON and simple key-value YAML parsing (zero external C/heavy deps). `POST /api/v1/engine:reload` reconciles file-backed definitions without restarting the daemon.
- **Three disabled-by-default templates.** Seeded idempotently in Migration `006`: web-clip auto-tagging (`vault.asset`, `source:web -has:tag`), high-rated English translation (`vault.asset`, `rating:>=4`) and realized-project release checklist (`creator.project`, `stage:realized`).

### 3. Lossless Bilingual Versioning & Translation (`internal/translate/`)

- **Database versioning (`content_translations` + `glossary_terms`).** Translations key on `(entity_type, entity_id, locale)` where `entity_type IN ('asset','project')`. Each record stores `source_hash` (SHA-256 of canonical source fields); reads compute `stale: bool` by comparing the stored hash to current source content.
- **Sentinel protection (`ProtectTokens` / `RestoreTokens`).** Before invoking any backend, the translator replaces: (1) fenced code blocks, (2) inline code spans, (3) `weft://asset/<id>` references, (4) HTTP(S)/file URLs, (5) YAML frontmatter keys and (6) locked `glossary_terms` with immutable `[[WEFT_KEEP_N]]` tokens, then restores exact substrings after translation and verifies zero residual sentinels.
- **Honest backend cascade.** Execution uses configured BYOK LLM first, an explicit ACP/Headless agent when requested, or falls back to `provider_mode: "offline_glossary"` (applying locked glossary substitutions and preserving structure verbatim rather than fabricating machine prose).
- **Bilingual delivery.** `POST /api/v1/vault/starter:seed?locale=zh-CN|en` seeds native primary content plus the counterpart language in `content_translations`. `GET /api/v1/projects/{id}/showcase.html?locale=zh-CN|en|bilingual` renders localized or self-contained bilingual HTML with a zero-network `中 / EN` toggle and zero `allow-same-origin` CSP. `.weftpack` archives carry `translations` and remap asset IDs on buyer import.

### 4. Studio Craft, 4 Themes & Zero-Bloat Visuals

- **Four low-saturation paper/obsidian themes.** CSS custom properties in `studio/src/index.css` define `light` (Swiss Warm Paper), `dark` (Obsidian Darkroom), `sage` (Sage Paper `#f3f6f3` / accent `#1f6f5c`) and `sand` (Warm Sand Archive `#f6f2ea` / accent `#9a5b25`), plus `--chart-1..5` and `--syn-{keyword,string,number,comment,fn}` syntax tokens calibrated for WCAG AA contrast. No purple/neon accents or left colored card stripes.
- **Hover-peek right drawer + floating bar.** `RightDrawerHost.tsx` manages `pinned` (312px flush) vs `collapsed` (6px edge sensor + 20×64px handle) with `120ms` open / `260ms` close delays and a focus/dropdown/streaming lock. `FloatingAgentBar.tsx` sits centered at `bottom-4` (`pointer-events-none` outer wrapper), expands on click or `⌘J` / `⌘/`, supports `@` asset and `/` skill pickers, and streams directly into the right Agent drawer via SSE.
- **Zero heavy frontend libraries.** Tags Visual Gallery uses `GET /api/v1/tags` single-query `preview_assets` (max 4) + `palette` (max 5); `WeftMarkdown` parses YAML frontmatter, interactive `- [ ]`/`- [x]` checklists, `<details>`, `:::note|tip|warn` callouts, standalone `weft://asset/<id>` visual cards and reading metadata in-tree; Insights charts (`InteractiveRingChart`, `StackedVelocityChart`, `TagCooccurrenceMatrix`) and 1.5px semantic icons (`WeftIcons.tsx`) render in pure SVG.

## Wire Contract

### Migration 006 (`006_m10_acp_engine_i18n.{up,down}.sql`)

- `acp_agents(id, slug UNIQUE, name, kind, command, args_json, workdir, sandbox_mode, max_concurrency, timeout_sec, allowed_dirs_json, env_allowlist_json, enabled, builtin, status, last_health_at, last_error, created_at, updated_at)`
- `agent_sessions(id, agent_id, agent_slug, title, status, asset_ids_json, project_id, query, locale, headless, created_at, updated_at)`
- `agent_messages(id, session_id, role, content_markdown, tool_name, status, duration_ms, provider_mode, proposals_json, created_at)`
- `automation_rules(id, slug UNIQUE, name, description, trigger_event, filter_query, action_kind, action_config_json, source_file, enabled, builtin, run_count, last_run_at, created_at, updated_at)`
- `automation_runs(id, rule_id, rule_name, trigger_event, trigger_ref, status, summary, duration_ms, created_at)`
- `content_translations(entity_type, entity_id, locale, title, summary, note, markdown_doc, source_hash, provider_mode, updated_at, PRIMARY KEY(entity_type, entity_id, locale))`
- `glossary_terms(id, source_term, target_locale, target_term, locked, updated_at)`

### EventHub SSE Events (`GET /api/v1/events`)

- `agent.chunk` — incremental session stream chunk (`text` | `tool` | `proposal` | `status`)
- `agent.status` — agent health or session lifecycle transition (`idle` | `running` | `completed` | `failed` | `cancelled`)
- `engine.run` — completed or failed automation rule execution summary
- `translation.updated` — persisted translation upsert or delete for `(entity_type, entity_id, locale)`

### HTTP Endpoints & CLI Commands

| Surface | Contract |
| --- | --- |
| `GET/POST /api/v1/acp/agents`, `PATCH/DELETE /api/v1/acp/agents/{id}`, `POST /api/v1/acp/agents/{id}:health` | Manage built-in/ACP/Headless agents, return discovered local CLIs (`claude`, `codex`, `agy`) and probe binary availability/latency. |
| `GET/POST /api/v1/agent/sessions`, `GET /api/v1/agent/sessions/{id}`, `POST /api/v1/agent/sessions/{id}:prompt`, `POST /api/v1/agent/sessions/{id}:cancel` | Create and stream conversational or `headless: true` background sessions with context (`asset_ids`, `project_id`, `query`, `locale`). |
| `weft agent list`, `weft agent health <slug>`, `weft agent run <slug> --prompt "..." [--query "..."] [--headless]` | CLI control over registered agents and headless automation runs. |
| `GET/POST /api/v1/engine/rules`, `PATCH/DELETE /api/v1/engine/rules/{id}`, `POST /api/v1/engine/rules/{id}:test`, `GET /api/v1/engine/runs`, `POST /api/v1/engine:reload` | CRUD, hot-reload from `${WEFT_DATA}/engine/`, run history and dry-run (`{rule_id, matched_count, sample_asset_ids, planned_action}`). |
| `GET /api/v1/translations/{entity_type}/{id}`, `PUT/DELETE /api/v1/translations/{entity_type}/{id}/{locale}`, `POST /api/v1/translate:run`, `GET/POST /api/v1/glossary`, `DELETE /api/v1/glossary/{id}` | Manage per-locale translations with `stale` status, run `[[WEFT_KEEP_N]]`-protected translation (`persist: true` optional) and manage locked glossary terms. |
| `GET /api/v1/tags` | Backward-compatible addition of `preview_assets` (up to 4 `{id, title, media_kind, mime_type, thumb_url, palette}`) and `palette` (up to 5 hex colors) via single aggregate query. |
| `GET /api/v1/insights?locale=zh-CN\|en` | Localized `next_actions` plus `tag_cooccurrence` (`{tag_a, tag_b, count}` across top 8 tags). |
| `POST /api/v1/vault/starter:seed?locale=zh-CN\|en`, `POST /api/v1/skills/{slug}:run` | Native Chinese or English starter seed (with automatic counterpart `content_translations`) and localized skill outputs. |
| `GET /api/v1/projects/{id}/showcase.html?locale=zh-CN\|en\|bilingual` | Standalone localized or zero-network `中 / EN` toggle storefront HTML with strict sandbox CSP (zero `allow-same-origin`). |

## Risks and Verification

- **Subprocess leakage or env over-exposure.** Mitigated by minimal env allowlist, `allowed_dirs` checks, `max_concurrency` semaphores and process-group timeout kills; verified with mock stdio/CLI unit tests in `internal/acp`.
- **Automation recursion storms.** Mitigated by 30s `(rule_id, entity_id)` dedupe and `depth <= 2`; verified by `internal/engine` unit tests and `:test` dry-run checks.
- **Syntax corruption during translation.** Mitigated by `[[WEFT_KEEP_N]]` sentinel round-trip tests covering fenced code, inline code, `weft://asset/<id>`, URLs, frontmatter keys and glossary terms, plus end-to-end verification in `scripts/release-verify.sh`.
- **Component bloat and wire drift.** Enforced via automated structural guards (`studio/src/**/*.tsx <= 400` lines, `desktop/main.go <= 150`, `0` `<select>`, `0` `allow-same-origin`, `0` absolute host home-path leaks) and full `1440×900` 4-theme ZH/EN visual QA.
