## ADDED Requirements

### Requirement: Scheduled Research CLI parity (`weft research`) and automation/insights wiring

The CLI SHALL provide `weft research <list|add|run|digests>` supporting `--topic <id>`, `--asset <id>`, `--name <name>`, repeatable `--url <url>`, `--schedule <manual|6h|daily|weekly>`, `--force`, `--no-daemon` and `--json`, working through the discovered leader daemon or direct local vault fallback.

Completed research digests SHALL trigger `research.digest` rules in `internal/engine/` (including the disabled-by-default `research-digest-to-canvas` template) and feed `research_watches_active`, `research_digests_total` and `research_unread` into `GET /api/v1/insights` `studio_pulse` and `research_watches` into `weft doctor --json`.

#### Scenario: List research watches and digests from the CLI

- **WHEN** an operator runs `weft research list --no-daemon --json` and `weft research digests --no-daemon --json` against a seeded vault
- **THEN** both commands exit `0` and output valid JSON containing the seeded research watch and digest
