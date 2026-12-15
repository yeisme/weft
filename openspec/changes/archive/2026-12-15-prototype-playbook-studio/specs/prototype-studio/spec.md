## ADDED Requirements

### Requirement: Portable design system extraction and switching

Weft SHALL manage reusable design systems composed of `DESIGN.md`, compiled `tokens.css`, and structured token metadata. Weft SHALL extract WCAG-checked design tokens directly from Vault image palettes without requiring network access, and SHALL apply design-system token changes to live prototype previews via `postMessage` without reloading the iframe.

#### Scenario: Extract a design system from Vault inspiration palettes offline

- **WHEN** a creator invokes design-system extraction with two Vault assets carrying analyzed hex palettes
- **THEN** Weft creates a persisted design system with valid `tokens.css` and `DESIGN.md`
- **AND** primary text and surface tokens meet WCAG 2.1 contrast thresholds

### Requirement: Isolated loopback prototype preview sandbox

Weft SHALL render interactive prototype screens through a capability-gated loopback HTTP endpoint enforcing `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; ...; connect-src 'none'` without `allow-same-origin`. Studio's primary `DefaultCSP` SHALL NOT be weakened. External `<script src="http...">` tags SHALL be stripped during compilation and reported as warnings.

#### Scenario: Sandboxed preview isolates untrusted prototype scripts

- **WHEN** a screen HTML contains an external CDN script and an inline script attempting `fetch('/api/v1/vault/assets')`
- **THEN** the compiled preview strips the external script tag and emits a warning header or metadata notice
- **AND** the HTTP response enforces `sandbox allow-scripts` and `connect-src 'none'` without `allow-same-origin`

### Requirement: Multi-screen flows, variants, annotations, critique, and handoff

Weft SHALL store prototype screen HTML in its SHA-256 CAS with immutable revision snapshots, support multi-screen flow definitions, variant branching (`refine`, `explore`, `reimagine`), element-pinned annotations, deterministic local quality critique, and structured engineering handoff export (`DESIGN.md`, `tokens.css`, `PROTOTYPE.md`, `flow.json`, `screens/*.html`).

#### Scenario: Export an agent-ready engineering handoff bundle

- **WHEN** a creator exports handoff for a two-screen prototype bound to a design system
- **THEN** the output contains `DESIGN.md`, `tokens.css`, `PROTOTYPE.md`, `flow.json`, and each screen HTML file
