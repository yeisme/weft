## ADDED Requirements

### Requirement: Read-only agents do not write

Under `sandbox_mode` `read_only` the built-in agent MUST NOT run a tool call that writes, while tool calls that only read SHALL keep working. Under `confirm_all` its writes SHALL become proposals.

#### Scenario: A read-only built-in agent is asked to write

- **WHEN** the built-in agent is `read_only` and a prompt asks it to fix a prototype screen
- **THEN** the screen keeps its revision and the tool result has status `blocked_read_only`

### Requirement: Headless CLI permission flags

On every launch path Weft SHALL start `claude`, `codex` and `agy` with flags that enforce `sandbox_mode`. `read_only` and `confirm_all` MUST leave the tool no way to change files, run commands or call an MCP tool that writes, whatever the creator's own settings for that tool allow. The setting MUST win over conflicting arguments, and Weft MUST NOT add a flag that bypasses permissions or sandboxing.

#### Scenario: Conflicting arguments on a read-only CLI

- **WHEN** a `claude` agent has `--dangerously-skip-permissions` in its arguments and `sandbox_mode` `read_only`
- **THEN** the process starts without that flag, and only reading and searching tools are available to it

#### Scenario: The tool's own settings approve everything

- **WHEN** a read-only `agy` agent runs for a creator whose Antigravity settings say `always-proceed`, and the prompt insists on creating a file
- **THEN** the file is not created, and the saved Antigravity settings are unchanged

### Requirement: External agents do not run beside the vault

An ACP or headless agent without a configured `workdir` SHALL run in a folder of its own under the data directory. It MUST NOT run in the directory that holds the database, the login token and the provider keys.

#### Scenario: An agent without a working directory

- **WHEN** a `codex` agent without a `workdir` receives its first prompt
- **THEN** it starts in `agents/<agent id>` under the data directory and answers

### Requirement: Discovered CLIs start and answer once

An agent registered from the discovered list SHALL start with its default arguments, and its reply SHALL contain each message once, with separate messages in separate paragraphs.

#### Scenario: Claude Code from the discovered list

- **WHEN** a creator adds the discovered Claude Code agent and sends a prompt
- **THEN** the process is started with `--verbose` beside `stream-json`, and the final answer is not repeated

### Requirement: Attached pictures reach the model

When a creator attaches an image asset to a prompt for the built-in agent and a model provider is configured, the request to the model SHALL contain the image.

#### Scenario: Ask about a picture

- **WHEN** an image asset is attached and the creator asks what is in it
- **THEN** the request to the provider has an image part beside the text

### Requirement: Permission support is reported

The agent DTO SHALL expose `permission_support` as `enforced`, `on_request`, `unsupported` or `remote_policy`, and Studio SHALL say so when Weft cannot enforce the setting itself.

#### Scenario: A tool Weft cannot control

- **WHEN** a custom headless command is registered
- **THEN** it runs with unchanged arguments and its settings say that this tool has no permission control

### Requirement: ACP peer requests are answered

The ACP stdio client SHALL tell requests, responses and notifications apart by the presence of `method` and `id`, SHALL accept string and numeric request IDs, and SHALL answer every request with the ID it was given. A request it does not implement SHALL receive JSON-RPC error `-32601`.

#### Scenario: The request reuses a pending ID

- **WHEN** a peer sends `session/request_permission` with the same ID as the client's pending `session/prompt`
- **THEN** the client answers the request, the turn continues, and the final answer contains the text the peer sent afterwards

#### Scenario: An unknown request

- **WHEN** a peer sends `fs/read_text_file`, which the client did not advertise
- **THEN** it receives error `-32601` and the turn does not wait for the timeout

### Requirement: ACP permission answers follow the setting

A `session/request_permission` that changes something SHALL be rejected under `read_only` and `confirm_all` and allowed once under `workspace_write`. The client MUST NOT choose an `allow_always` option by itself. A refusal SHALL appear in the run timeline.

#### Scenario: Only a permanent grant is offered

- **WHEN** a peer offers `allow_always` and `reject_once` under `workspace_write`
- **THEN** the client answers with the `reject_once` option

### Requirement: One tool call is one step

The announcement, the permission request and the updates that share a `toolCallId` SHALL be shown as one step. A call that has only been announced MUST NOT look finished, and a refused call MUST stay refused whatever the agent reports afterwards.

#### Scenario: Announce, ask, be refused

- **WHEN** a read-only ACP agent announces an edit, asks for permission, is refused, and then reports the call as failed
- **THEN** the timeline has one step for it, with status `denied`
