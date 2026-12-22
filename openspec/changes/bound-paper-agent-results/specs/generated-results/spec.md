## ADDED Requirements

### Requirement: One sheet per Agent turn

The Agent drawer SHALL place a prompt, its reply, generated UI and its execution details in one shared frame. It SHALL expose one current stop action during a run and keep errors and pending decisions visible with steps collapsed.

#### Scenario: A saved message replaces streamed text

- **WHEN** the last chunk and the committed message arrive for the same run
- **THEN** the reply and its current controls remain in the same turn without duplicating the result

#### Scenario: Reading during generation

- **WHEN** the user scrolls away from the latest content
- **THEN** new text preserves the reading position until the user returns to the bottom or uses the jump action

### Requirement: Declarative source and terminal rendering

Studio SHALL parse the supported MDX aliases, top-level component blocks and `weft-ui` fences as bounded data. Partial recovery SHALL be restricted to an active stream.

#### Scenario: Partial blocks

- **WHEN** a generated block arrives in multiple pieces
- **THEN** complete rows can appear while later rows are pending
- **AND** a failed, cancelled or completed turn with unfinished syntax shows a finite fallback

#### Scenario: A literal example

- **WHEN** a normal code fence contains a component example
- **THEN** display and saving preserve the example as code

### Requirement: Explicit snapshots of choices

Copy SHALL expose the readable result. The original reply and a single block’s source SHALL remain separately accessible. Save to Canvas and insert into Build SHALL store the choices of the active result through the existing undoable operations.

#### Scenario: Preserve selections

- **WHEN** a user checks a row, chooses an option or switches a comparison pair and differences filter, then saves
- **THEN** the saved block reproduces those choices on a fresh read and retains the alternatives
- **AND** the original reply and unrelated Markdown stay unchanged
- **AND** undo reverses the corresponding write

### Requirement: Read-only shared results

The Studio share view and standalone viewer SHALL display saved generated results without interactive inputs, model actions or source controls.

#### Scenario: Local static archive

- **WHEN** an exported document contains a generated result
- **THEN** the reader shows the saved checklist, selected option or compared fields using only archive data
- **AND** unsupported or incomplete blocks display a short notice without exposing their markup

#### Scenario: Untrusted result data

- **WHEN** a component contains script-like values or action URLs
- **THEN** the renderer treats text as data and never executes expressions or requests those URLs
