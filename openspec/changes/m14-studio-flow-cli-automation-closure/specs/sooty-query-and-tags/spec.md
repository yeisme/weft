## ADDED Requirements

### Requirement: Cross-entity CLI search parity (`weft search`) and Insights `studio_pulse`

The CLI SHALL expose `weft search "<query>" [--scope all|assets|tasks|topics|projects|digests|tags] [--limit 20] [--no-daemon] [--json]`, querying the running daemon's `GET /api/v1/search` endpoint or running direct local cross-entity search when `--no-daemon` is set or no leader is running.

`GET /api/v1/insights` SHALL preserve `tag_cooccurrence` and localized `funnel.next_actions` while adding optional `studio_pulse` telemetry across tasks, spatial canvas, research watches, remote ACP and 7-day automation runs.

#### Scenario: Run cross-entity search from the CLI in `--no-daemon` mode

- **WHEN** an operator runs `weft search "瑞士" --no-daemon --json` against a seeded Chinese vault
- **THEN** the command exits `0` and prints JSON containing non-empty `hits` and per-entity `counts`
