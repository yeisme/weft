# Product Prototype Studio

## Purpose

Enable creators and designers to turn Vault inspirations, `DESIGN.md` design systems, and PRDs into clickable, offline-first interactive product prototypes, magazine decks, decision rooms, launch visual kits, and micro-tools inside Weft.

## Requirements

### Requirement: Persistent prototype and design-system schema (Migration 013)

Migration `013_prototype_and_playbook.{up,down}.sql` SHALL define `design_systems`, `prototypes`, `prototype_screens`, `prototype_revisions`, and `prototype_annotations` tables with matching down-migration rollback. Screen HTML blobs SHALL be stored in the SHA-256 content-addressed store (CAS) with immutable revision references rather than duplicated inline in SQLite.

#### Scenario: Persist a multi-screen prototype with immutable CAS revisions

- **WHEN** a creator creates a prototype and edits its primary screen HTML
- **THEN** each screen revision stores its SHA-256 blob digest in `prototype_revisions`
- **AND** `prototype_screens.revision` increments without overwriting prior snapshots

### Requirement: Portable design systems, Vault WCAG extraction and 0ms token swap

Weft SHALL idempotently seed 5 bundled design systems (`swiss-warm-paper`, `obsidian-darkroom`, `linear-precision`, `stripe-crisp`, `sage-archive`) under a concurrency mutex, support offline WCAG 2.1 palette extraction (`>= 4.5:1`) via `POST /api/v1/design-systems:extract` and `DESIGN.md` import, and apply design-system switches to live previews via nonce-authenticated `postMessage` (`weft:host:apply-tokens`) in 0ms without reloading the iframe.

#### Scenario: Extract a WCAG-checked design system from Vault assets offline

- **WHEN** a creator invokes `POST /api/v1/design-systems:extract` against analyzed Vault assets with no external LLM configured
- **THEN** Weft persists a new design system with compiled `DESIGN.md` and `tokens.css`
- **AND** primary foreground/background token pairs satisfy WCAG 2.1 contrast thresholds

### Requirement: Isolated opaque loopback prototype preview sandbox

Weft SHALL serve compiled screens via short-lived capability URLs at `GET /api/v1/prototype-preview/{cap}` enforcing `sandbox allow-scripts; default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'` with zero `allow-same-origin` and without weakening Studio's `DefaultCSP`. The compiler SHALL strip external `<script>`/`<link>` tags, report `stripped_external_scripts`, rewrite `weft://asset/<id>` URIs, and inline `compat.css`, `tokens.css`, and nonce-gated `bridge.js`.

#### Scenario: Sandboxed preview isolates untrusted scripts and strips external CDNs

- **WHEN** a prototype screen contains an external CDN script tag and attempts `fetch('/api/v1/vault/assets')`
- **THEN** the compiler strips the external script tag and reports `stripped_external_scripts >= 1`
- **AND** the preview iframe uses `sandbox="allow-scripts"` without `allow-same-origin` under `connect-src 'none'`

### Requirement: Multi-screen flows, tweaks, variants, pins, critique, Canvas sync and handoff

Weft SHALL support 5 artifact kinds (`prototype`, `deck`, `decision_room`, `visual_kit`, `micro_tool`) across HTTP, CLI (`weft design`, `weft proto`), and MCP (`weft_design_system`, `weft_prototype_manage`), providing iterative `:edit` with batch pin resolution (`apply_queued_pins`), live `weft-tweaks` controls, `:variants` (`refine`/`explore`/`reimagine`) with `:promote`, 5-axis deterministic `:critique` (`0–10`), `:sync-canvas`, and `:handoff` bundle export.

#### Scenario: Export an IDE-ready engineering handoff bundle

- **WHEN** a creator invokes `POST /api/v1/prototypes/{id}:handoff` on a two-screen prototype bound to a design system
- **THEN** the response includes `PROTOTYPE.md`, `DESIGN.md`, `tokens.css`, `flow.json`, and each screen's compiled HTML file

### Requirement: Studio Prototype Workbench (`/prototypes` and `/prototypes/:id`)

Studio SHALL expose `/prototypes` (Artifacts grid + Design Systems Studio with live Component Specimen preview) and `/prototypes/:id` (`ScreenTreeRail`, `SandboxedPreviewStage`, Desktop/Tablet/Mobile viewports, 4-state switcher, 0ms Design System switcher, Pin Comment mode, Play Flow mode, `PrototypeInspectorTabs`, and `HandoffExportModal`), keeping every non-test `.tsx` file `<= 400` lines with zero native `<select>` elements.

#### Scenario: Inspect a prototype screen in the Studio workbench

- **WHEN** a creator opens `/prototypes/:id` and clicks Run Critique Audit and Handoff
- **THEN** the sandboxed preview iframe renders without `allow-same-origin`, the 5-axis critique card displays scores on the `0–10` scale, and the handoff modal presents copyable `PROTOTYPE.md` and `DESIGN.md` files

> See also: [Prototype Studio and Playbook guide](../../../docs/prototype-studio-and-playbook.md) · [Designer Playbook spec](../designer-playbook/spec.md) · [Change design](../../changes/prototype-playbook-studio/design.md)
