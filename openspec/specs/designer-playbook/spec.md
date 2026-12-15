# Designer Playbook & Knowledge Compounding

## Purpose

Turn raw Vault inspirations and finished prototypes into a compounding personal design system of knowledge: structured Pattern/Feature Cards, parameterized SQLite Prompt Recipes, six-dimensional bilingual tags, private-by-default Taste Memory (`TASTE.md`), an Approve-Before-Apply Distill Inbox, Reverse Prompting, and 1-click Domain Knowledge Synthesis.

## Requirements

### Requirement: Persistent playbook schema and mutex-safe default seeding (Migration 013)

Migration `013_prototype_and_playbook.{up,down}.sql` SHALL define `pattern_cards`, `prompt_recipes`, `taste_rules`, `distill_inbox`, and `tag_aliases` with matching down-migration rollback. `playbook.Service.EnsureDefaults` SHALL guard initial seeding with a `sync.Mutex` so concurrent API requests never create duplicate starter patterns, recipes, aliases, or taste rules.

#### Scenario: Concurrent requests to Taste Memory seed starter rules once

- **WHEN** Studio mounts `TasteMemoryPanel` and requests `GET /api/v1/playbook/taste` and `GET /api/v1/playbook/taste.md` simultaneously on an empty database
- **THEN** both responses succeed and exactly the 2 built-in starter taste rules exist with zero duplicates

### Requirement: Structured pattern cards and parameterized prompt recipes

Weft SHALL persist Pattern Cards (user flow, state matrix, layout notes, acceptance checklist, optional CAS HTML snippet, and Vault/screen provenance) and SQLite Prompt Recipes (`{{variable}}` slots, defaults/options, negative constraints, visual proof links, and usage counters). `POST /api/v1/playbook/prompts/{id}:render` SHALL substitute supplied or default variables, append negative constraints, and increment `use_count`.

#### Scenario: Fill variables and render a stored prompt recipe

- **WHEN** a designer invokes `POST /api/v1/playbook/prompts/{id}:render` with `values` overriding `{{topic}}` and `{{audience}}`
- **THEN** Weft returns the rendered prompt text, the resolved `used_vars`, and an incremented `use_count`

### Requirement: Six-dimensional designer tag taxonomy and bilingual alias normalization

Weft SHALL support six canonical scoped namespaces (`feature:`, `pattern:`, `component:`, `style:`, `domain:`, `platform:`) alongside freeform `#tag` entries, backed by 31 seeded bilingual `tag_aliases` (e.g., `#定价页` / `pricing-page` -> `feature:pricing`) and CRUD endpoints under `/api/v1/playbook/taxonomy`.

#### Scenario: Normalize bilingual synonym tags on create

- **WHEN** a creator creates a Pattern Card or Prompt Recipe tagged with `定价页` and `pricing-page`
- **THEN** taxonomy normalization deduplicates and stores the canonical key `feature:pricing`

### Requirement: Private Taste Memory (`TASTE.md`), Distill Inbox, Reverse Prompting and Synthesis

Weft SHALL persist `taste_rules` (`prefer`, `avoid`, `craft`) with `private_only = 1` by default, compile enabled rules at `GET /api/v1/playbook/taste.md`, exclude private rules from public exports, queue `:distill` and `:reverse-prompt` proposals in `distill_inbox` for explicit `:approve` or `:dismiss`, and synthesize domain playbooks via `:synthesize` with optional `/build` project persistence (`save_as_build: true`).

#### Scenario: Approve a distilled proposal and synthesize a domain brief into Build

- **WHEN** a designer approves a pending `pattern_card` proposal in `distill_inbox` and runs `POST /api/v1/playbook:synthesize` with `save_as_build: true`
- **THEN** the proposal commits to `pattern_cards` with status `approved`
- **AND** synthesis creates a linked Build project returning its `project_id` and Markdown brief

### Requirement: Studio Playbook workbench (`/playbook`) and Agent Prompt Library integration

Studio SHALL expose `/playbook` with Pattern Cards, Prompt Recipes (interactive `Fill & Render` modal), Taste Memory (`TASTE.md` preview), Distill Inbox (pending badge), 6-dimensional namespace chips, Reverse Prompt, and Synthesis Brief modal. `AgentPromptLibrary` SHALL surface stored SQLite Prompt Recipes alongside built-in templates with graceful offline fallback.

#### Scenario: Render a Playbook prompt recipe and view Taste Memory in Studio

- **WHEN** a designer opens `/playbook`, renders a Prompt Recipe via Fill & Render, and switches to Taste Memory
- **THEN** the rendered prompt displays substituted variable values and negative constraints
- **AND** Taste Memory renders the compiled `TASTE.md` alongside private-only rules

> See also: [Prototype Studio and Playbook guide](../../../docs/prototype-studio-and-playbook.md) · [AI skills and MCP spec](../ai-skills-and-mcp/spec.md) · [Change design](../../changes/prototype-playbook-studio/design.md)
