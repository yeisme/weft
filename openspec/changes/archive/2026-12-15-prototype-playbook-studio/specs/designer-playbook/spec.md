## ADDED Requirements

### Requirement: Structured pattern cards and parameterized prompt recipes

Weft SHALL persist structured Pattern/Feature Cards and parameterized Prompt Recipes in SQLite with bidirectional references to Vault assets and prototype screens. Prompt Recipes SHALL support `{{variable}}` slot definitions, visual proof references, negative constraints, and deterministic variable rendering.

#### Scenario: Render a parameterized prompt recipe with variable overrides

- **WHEN** a creator renders a stored prompt recipe containing `{{product_name}}` and `{{tone}}`
- **THEN** Weft substitutes supplied values or declared defaults and increments usage telemetry

### Requirement: Six-dimensional tag taxonomy and bilingual alias normalization

Weft SHALL provide six scoped designer tag namespaces (`feature:`, `pattern:`, `component:`, `style:`, `domain:`, `platform:`) backed by a persisted bilingual `tag_aliases` mapping table while continuing to accept freeform `#tag` entries.

#### Scenario: Normalize bilingual synonym tags to canonical scoped keys

- **WHEN** a tag input or AI proposal supplies `#定价页` or `pricing-page`
- **THEN** taxonomy normalization resolves it to `feature:pricing`

### Requirement: Personal taste memory, distill inbox, and expanded 14-tool MCP

Weft SHALL persist explicit personal taste rules (`prefer`, `avoid`, `craft`) compiled to `TASTE.md`, gate automated knowledge extraction through an Approve-Before-Apply `distill_inbox`, and expose 14 whitelisted MCP tools (`weft_design_system`, `weft_prototype_manage`, `weft_playbook_query`, `weft_playbook_distill` added to the existing 10). Private taste rules and restricted assets SHALL remain excluded from public exports and unauthorized MCP reads.

#### Scenario: Approve a distill inbox proposal into durable playbook knowledge

- **WHEN** a designer approves a pending `pattern_card` or `taste_rule` proposal in `distill_inbox`
- **THEN** Weft creates the durable entity transactionally and marks the inbox item `approved` with its committed ID
