## ADDED Requirements

### Requirement: Provider model catalogue preview

`POST /api/v1/agent/providers:models` SHALL list the models of a provider that is not saved yet. The body SHALL be `{provider_id}` or `{kind, base_url?, api_key?}`; mixing `provider_id` with `kind`, `base_url` or `api_key` SHALL answer `400`, so a stored key never goes to an endpoint chosen in the request. The key SHALL be used for that call only and never stored, logged or echoed, and the response SHALL be `no-store`. Endpoint rules of saved providers apply.

#### Scenario: Pick a model for a provider that is not saved yet

- **WHEN** a creator chooses a provider kind and enters an API key in the provider form, then asks for models
- **THEN** Studio calls `POST /api/v1/agent/providers:models` with `kind` and `api_key`, lists the returned IDs in the model dropdown and preselects the preferred one
- **AND** the key is not persisted by that request, and the response is `no-store`

#### Scenario: Refuse to mix a saved provider with an arbitrary endpoint

- **WHEN** a request sends `provider_id` together with `base_url`
- **THEN** the daemon answers `400` and makes no outbound request

### Requirement: ACP agent model probe

`POST /api/v1/acp/agents/{id}:models` SHALL return `{id, slug, source, current?, models[], message?, checked_at?}` with `source` one of `probe`, `cache`, `preset` or `unavailable`. For an `acp_stdio` agent it SHALL start the peer under the `:health` guards (enabled, command lookup, validated workdir, sanitized environment), open a session with no prompt and no MCP servers, read the advertised model options and stop the peer within eight seconds.

#### Scenario: Probe the models an ACP agent advertises

- **WHEN** a creator opens the model menu and selects an enabled `acp_stdio` agent
- **THEN** Studio calls `POST /api/v1/acp/agents/{id}:models` once, lists the advertised models and shows the agent's current model

#### Scenario: Other agent kinds are not started

- **WHEN** the agent is a BYOK, headless CLI or remote ACP agent
- **THEN** the response has `source: "preset"` and an empty `models` list, and no process is started

### Requirement: ACP model probe caching and fallback

Successful probes SHALL be cached in memory for ten minutes per agent and launch configuration, at most 64 entries, with concurrent probes of one agent sharing one process; failures SHALL NOT be cached. A disabled agent, missing command, refused workdir, timeout or peer without a model option SHALL answer `200` with `source: "unavailable"`, a user-safe `message` and an empty `models` list.

#### Scenario: Reopen the menu within ten minutes

- **WHEN** a creator reopens the model menu for the same agent within ten minutes of a successful probe
- **THEN** the response has `source: "cache"` and no process is started

#### Scenario: Only selectable IDs are listed

- **WHEN** a peer advertises a `model` select option, flat or grouped
- **THEN** every listed ID is one that the later session negotiation can apply, in the peer's own order
- **AND** a peer that offers models in another way is reported as `unavailable`, and only an unknown agent or the caller's cancellation is an error

#### Scenario: An agent that cannot be probed still works

- **WHEN** the probe times out or the peer advertises no model option
- **THEN** the response is `200` with `source: "unavailable"` and a short message
- **AND** Studio shows "Agent default" and any presets, and the creator can still send with the agent's default model or a custom ID

### Requirement: Model IDs are chosen, not typed

Studio SHALL offer a catalogue wherever a model is chosen: the composer's model menu, the provider form and the agent form. Built-in preset IDs SHALL be hints that fill gaps in a catalogue and SHALL NOT gate a choice. One explicit "Use “…”" or "Custom…" entry SHALL remain for an ID that is not listed, and a provider SHALL NOT be saved without a model.

#### Scenario: Use an ID that no catalogue lists

- **WHEN** a creator types an unlisted ID in the model menu search field
- **THEN** one "Use “…”" row appears and choosing it applies that ID immediately
