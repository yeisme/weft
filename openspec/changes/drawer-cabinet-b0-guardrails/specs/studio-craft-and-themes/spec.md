## ADDED Requirements

### Requirement: Paged documents own their page keys

While Quick Look shows a paged Markdown document, `←`/`→`, `PageUp`/`PageDown`, `Home` and `End` SHALL turn its pages. At the cover or the last page, `←`/`→` SHALL step to the previous or next asset. The reader MUST ignore keys typed in an editable field, in the right sidebar or in an open popover, and keys with a modifier. Its cover SHALL open the first page on click and `Enter`. On-screen hints MUST match what the keys do.

#### Scenario: Read, then move on

- **WHEN** a creator opens a two-page document and presses `→` three times
- **THEN** the reader shows page 1, then page 2, then Quick Look opens the next asset

#### Scenario: Type beside an open document

- **WHEN** a document is open and the creator presses `←` inside the Agent composer
- **THEN** the caret moves and the page does not change

### Requirement: The session bar shows the real permission state

`AgentSessionBar` SHALL show whether the agent is read-only, reviewing or collaborating. It MUST NOT label a read-only agent as collaborating, and for an agent whose permissions Weft cannot apply it MUST say so in the label itself, not only in a tooltip.

#### Scenario: Read-only agent

- **WHEN** the current agent has `sandbox_mode` `read_only`
- **THEN** the control reads 只读, and pressing it switches to 审阅

#### Scenario: A tool Weft cannot control

- **WHEN** the current agent has `permission_support` `unsupported`
- **THEN** the control reads 不受控, and pressing it explains why and changes no setting

### Requirement: Refused actions do not look successful

Studio SHALL show a tool step with status `denied` as refused, both while the run is live and when it is read back from a saved message. It MUST NOT show a success mark for a step status it does not know.

#### Scenario: A read-only agent is refused an edit

- **WHEN** a run contains a tool step with status `denied`
- **THEN** the step reads 已拒绝 and carries no success mark
