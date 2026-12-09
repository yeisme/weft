## ADDED Requirements

### Requirement: Incremental, interruptible Agent turns

Async prompts SHALL acknowledge the turn before completion. Session-scoped SSE `agent.chunk` events SHALL carry labeled step transitions, tool calls, text deltas and proposals. Studio SHALL show a collapsible timeline and append text as it arrives. Compatible BYOK providers SHALL stream tokens. Offline turns SHALL emit incremental text. Stop SHALL cancel the turn and preserve partial output.

#### Scenario: Follow a turn from acknowledgement to cancellation

- **WHEN** an asynchronous turn starts and a step, tool event and text deltas arrive
- **THEN** the matching session displays progress and partial Markdown before the turn completes
- **AND** Stop cancels that turn, retains received text and exposes its terminal status

### Requirement: Follow-up queue and sanitized replies

While a turn is active, the composer SHALL accept follow-up text. Submitting `async: true, queue: true` SHALL enqueue the prompt for the same session, publish its queued count and execute queued turns sequentially. Generated summaries SHALL prefer human-readable notes or descriptions, strip HTML documents, scripts and styles from source excerpts and avoid raw code dumps. The renderer SHALL safely display historical replies that contain source HTML.

#### Scenario: Queue a follow-up on an HTML reference

- **WHEN** the creator queues another instruction while an Agent describes an HTML asset
- **THEN** the active reply contains readable Markdown and an entity reference without raw document markup
- **AND** the queued count updates and the next turn starts after the active turn ends
