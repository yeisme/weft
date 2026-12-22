# AI skills and MCP

## Purpose

Expose the creator vault to local assistants and give the creator explicit approval control over changes proposed by built-in skills, BYOK models or local ACP/Headless agents.

## Requirements

### Requirement: Built-in and custom Creator Skills

Weft SHALL seed `distill-sparks`, `auto-tagger`, `realize-blueprint`, `monetize-pack` and `ai-session-digest`. Custom profiles SHALL support a system prompt, provider/model, tool allowlists and `${WEFT_DATA}/engine/skills/*.{json,yaml}`. `POST /api/v1/skills/{slug}:run` SHALL accept `locale` or `Accept-Language`, support deterministic offline fallback in `zh-CN` and `en`, and return `live_llm` or `offline_fallback` mode, localized Markdown and proposals.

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

### Requirement: MCP tool profiles

The full MCP catalog SHALL expose 22 tools over stdio and Streamable HTTP at `POST /api/v1/mcp`. The creator profile SHALL contain 14 tools and core SHALL contain eight. Full and creator SHALL expose the read-only `weft_asset_compare` tool. The shared JSON-RPC implementation in `internal/mcpserver` MUST have zero `net/http` imports. [Read operations](../../../docs/cli-and-mcp.md) SHALL work without `--allow-write`. Mutations MUST require write permission or authenticated HTTP access.

#### Scenario: Try a tag preview and then apply

- **WHEN** a read-permission client calls `weft_tag_mutate` with default arguments for `dry_run`
- **THEN** it can inspect the preview
- **AND** a subsequent `dry_run:false` call requires stdio write permission or authenticated access on token-protected HTTP

#### Scenario: Query playbook patterns without write permission and gate prototype creation

- **WHEN** a read-only MCP client calls `weft_playbook_query`
- **THEN** it returns matching workspace Pattern Cards and Prompt Recipes while excluding private-only Taste Memory rules unless authorized
- **AND** calling `weft_prototype_manage` with `action: "create"` without write permission returns `MCP_WRITE_DISABLED` or HTTP `403`

#### Scenario: Compare assets without a model

- **WHEN** an authorized client supplies two to six distinct asset IDs in order
- **THEN** the tool returns a bounded `asset-compare` metadata card in that order without file bodies or source URLs
- **AND** a missing, deleted or restricted asset fails the whole request

### Requirement: Stored local comparison

A writable daemon with the built-in Agent enabled SHALL allow an authenticated Studio client to call `POST /api/v1/agent/asset-comparison` with `asset_ids` and `locale`. It SHALL persist the result as a standalone session with a native tool record and two messages in one transaction without calling a provider.

#### Scenario: Continue a saved comparison

- **WHEN** a creator selects another provider to continue the local thread
- **THEN** the daemon requires an explicit history-sharing decision before sending the comparison to that provider

### Requirement: Resources and prompts

MCP SHALL advertise insights, tags, available project and Smart Folder resources, design systems (`weft://design-system/<id>`), prototypes (`weft://prototype/<id>`), and playbook summaries (`weft://playbook/taste`, `weft://playbook/taxonomy`), support asset reads by URI (`weft://asset/<id>`), and expose enabled skills as prompts with a `skill/` prefix.

#### Scenario: Inspect an enabled custom skill

- **WHEN** a client lists prompts and gets an enabled skill's prompt by name
- **THEN** the response supplies the skill instructions without applying a proposal

> See also: [ACP and dynamic engine](../acp-and-dynamic-engine/spec.md) for local ACP JSON-RPC stdio agents, headless CLI runners, sandboxing and event-driven automation rules.
