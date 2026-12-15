# AI skills and MCP

## Purpose

Expose the creator vault to local assistants and give the creator explicit approval control over changes proposed by built-in skills, BYOK models or local ACP/Headless agents.

## Requirements

### Requirement: Built-in and custom Creator Skills

Weft SHALL seed `distill-sparks`, `auto-tagger`, `realize-blueprint`, `monetize-pack` and `ai-session-digest`. It SHALL support custom skill profiles with a system prompt, provider/model choices and allowlisted tool names, as well as file-backed skill definitions under `${WEFT_DATA}/engine/skills/*.{json,yaml}`. A run (`POST /api/v1/skills/{slug}:run`) SHALL accept `locale` (or `Accept-Language`), return its mode (`live_llm` or `offline_fallback`), localized response Markdown and proposed changes, and support deterministic offline fallback in both `zh-CN` and `en`.

#### Scenario: Run the tagger without a provider in Chinese

- **WHEN** a creator runs `auto-tagger` with `locale: "zh-CN"` on matching untagged assets with no available provider
- **THEN** the run reports `offline_fallback` and returns Chinese Markdown guidance and proposals for review without untranslated English headers

### Requirement: BYOK credentials stay local

The credential store MUST use a regular `0600` file outside SQLite and reject unsafe file permissions. Provider DTOs SHALL return only `has_api_key` for credential presence. Portable pack manifests MUST exclude provider secrets.

#### Scenario: Inspect a configured provider

- **WHEN** a client lists providers after a key has been stored
- **THEN** the response exposes presence alongside public configuration and withholds the key value

### Requirement: Approve before apply and retain batch undo

Skills and registered ACP/Headless agents SHALL present a before/after proposal before changing target assets or projects, except when the caller explicitly requests application. The batch mutation service SHALL preview a matched count and sample changes and maintain a 20-entry undo log for supported asset mutations.

#### Scenario: Approve one proposed tag batch

- **WHEN** the creator approves a specific run and proposal
- **THEN** the target tag batch is applied and its change ID can be used to restore prior asset state while retained

### Requirement: Fourteen-tool MCP surface

MCP 2.0 SHALL expose exactly 14 tools over stdio and Streamable HTTP at `POST /api/v1/mcp`: the 10 core vault tools (`weft_asset_get`, `weft_capture`, `weft_collection_manage`, `weft_find`, `weft_insights`, `weft_pack_export`, `weft_project_get`, `weft_skill_run`, `weft_tag_list`, `weft_tag_mutate`) plus 4 Prototype Studio & Designer Playbook tools (`weft_design_system`, `weft_prototype_manage`, `weft_playbook_query`, `weft_playbook_distill`). The shared JSON-RPC implementation in `internal/mcpserver` MUST have zero `net/http` imports. The [schema and authorization matrix](../../../docs/cli-and-mcp.md) defines invocation-level access, ensuring read-only queries work without `--allow-write` while mutating actions (`create`, `extract`, `edit`, `variants`, `promote`, `approve`, `distill` write commits) require write permission or authenticated HTTP access.

#### Scenario: Try a tag preview and then apply

- **WHEN** a read-permission client calls `weft_tag_mutate` with default arguments for `dry_run`
- **THEN** it can inspect the preview
- **AND** a subsequent `dry_run:false` call requires stdio write permission or authenticated access on token-protected HTTP

#### Scenario: Query playbook patterns without write permission and gate prototype creation

- **WHEN** a read-only MCP client calls `weft_playbook_query`
- **THEN** it returns matching workspace Pattern Cards and Prompt Recipes while excluding private-only Taste Memory rules unless authorized
- **AND** calling `weft_prototype_manage` with `action: "create"` without write permission returns `MCP_WRITE_DISABLED` or HTTP `403`

### Requirement: Resources and prompts

MCP SHALL advertise insights, tags, available project and Smart Folder resources, design systems (`weft://design-system/<id>`), prototypes (`weft://prototype/<id>`), and playbook summaries (`weft://playbook/taste`, `weft://playbook/taxonomy`), support asset reads by URI (`weft://asset/<id>`), and expose enabled skills as prompts with a `skill/` prefix.

#### Scenario: Inspect an enabled custom skill

- **WHEN** a client lists prompts and gets an enabled skill's prompt by name
- **THEN** the response supplies the skill instructions without applying a proposal

> See also: [ACP and dynamic engine](../acp-and-dynamic-engine/spec.md) for local ACP JSON-RPC stdio agents, headless CLI runners, sandboxing and event-driven automation rules.
