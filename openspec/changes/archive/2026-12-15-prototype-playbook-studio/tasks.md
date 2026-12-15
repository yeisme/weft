# Tasks

## Phase 0 · Contracts & Schema
- [x] Author OpenSpec proposal, design, tasks, and capability specs
- [x] Add pure Go domain types (`internal/domain/prototype.go`, `internal/domain/playbook.go`) and canvas/event extensions
- [x] Add API DTOs (`pkg/apitypes/prototype.go`, `pkg/apitypes/playbook.go`)
- [x] Add Migration `013_prototype_and_playbook.{up,down}.sql` and update `migrate_test.go`

## Phase 1 · Core Dual-Track MVP
- [x] Implement SQLite store & CAS helpers (`internal/vault/store/prototype.go`, `playbook.go`) + tests
- [x] Implement `internal/prototype/` (5 bundled design systems, Vault palette extractor, `DESIGN.md` importer, HTML compiler + `bridge.js` + offline utility compat CSS, multi-screen generator, variants, annotations, hybrid critique, handoff exporter) + tests
- [x] Implement `internal/playbook/` (pattern cards, SQLite prompt recipes + `{{var}}` renderer, 6-dim taxonomy + bilingual aliases, reverse prompting, taste memory `TASTE.md`, distill inbox, synthesis brief) + tests
- [x] Wire HTTP routes, loopback `/api/v1/prototype-preview/{cap}` opaque sandboxed preview server, CLI (`weft design`, `weft proto`, `weft playbook`), and 14-tool MCP catalog + tests

## Phase 2 · Studio UI, Spatial Canvas & Build Integration
- [x] Build `/prototypes` workbench (`PrototypesPage`, `PrototypeWorkbenchPage`, `DesignSystemStudio`, `ScreenTreeRail`, `SandboxedPreviewStage`, `PrototypeInspectorTabs`, `HandoffExportModal`)
- [x] Build `/playbook` studio (`PlaybookPage`, `PatternCardList`, `PromptRecipeList`, `TasteMemoryPanel`, `DistillInboxPanel`, `SynthesisBriefModal`)
- [x] Upgrade `AgentPromptLibrary` to SQLite `prompt_recipes` (`PlaybookPromptSection`), add `prototype` nodes in `CanvasNodeBody`, and wire left-rail Studio entries

## Verification
- [x] Pass `go vet`, `CGO_ENABLED=0 go build`, full Go test packages, and `openspec validate prototype-playbook-studio --strict`
- [x] Pass `cd studio && bun run typecheck && bun run test && bun run build`
- [x] Stage embedded UI (`bash scripts/stage-ui.sh`) and complete real Chromium visual QA via `agent-browser`
