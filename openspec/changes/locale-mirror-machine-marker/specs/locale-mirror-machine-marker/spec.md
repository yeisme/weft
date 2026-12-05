## ADDED Requirements

### Requirement: Machine-Readable Locale Mirror Marker Syntax
The system SHALL recognize an optional single-line HTML comment marker `<!-- weft:source role=<role> digest=sha256:<hex> -->` inside `docs/template-zh-CN.md`, where `<role>` is a valid companion role identifier and `<hex>` is a 64-character lowercase hexadecimal SHA-256 digest of `prompts/<role>.en.md`.

#### Scenario: Single-role review mirror contains a valid marker
- **WHEN** `docs/template-zh-CN.md` contains the mandatory `locale-policy.md` notice followed by `<!-- weft:source role=main digest=sha256:<hex> -->` matching the live bytes of `prompts/main.en.md`
- **THEN** the reader parses the marker without error and binds it to role `main`

#### Scenario: Multi-role review mirror anchors multiple roles
- **WHEN** `docs/template-zh-CN.md` contains distinct valid `weft:source` markers for `role=project-intent` and `role=shot-prompt`
- **THEN** each role resolves its own anchored digest independently

### Requirement: Deterministic Staleness Detection With Graceful Fallback
The system SHALL evaluate `LocaleMirror` freshness by comparing a valid `weft:source` marker digest against the live SHA-256 digest of `prompts/<role>.en.md` (`basis=marker`), and SHALL fall back to Git commit timestamp comparison (`basis=git_timestamp`) when no marker is present.

#### Scenario: Canonical English prompt changes after review
- **WHEN** `prompts/main.en.md` is edited so its live SHA-256 digest differs from the marker digest in `docs/template-zh-CN.md`
- **THEN** the mirror state immediately reports `stale` with `basis=marker`, even before a Git commit is created or in a shallow clone

#### Scenario: Legacy review mirror has no machine marker
- **WHEN** `docs/template-zh-CN.md` exists without any `weft:source` comment for `<role>`
- **THEN** the reader falls back to Git timestamp comparison (`basis=git_timestamp`) without emitting a parse failure

#### Scenario: Malformed or duplicate marker fails safely
- **WHEN** `docs/template-zh-CN.md` contains an invalid digest format or duplicate `weft:source` markers for the same `<role>`
- **THEN** the reader reports `stale` with `basis=marker_invalid` and continues loading the repository and solution without error

### Requirement: Strict Preservation of Locale Policy Non-Template Invariants
Adding or updating a `weft:source` marker in `docs/template-zh-CN.md` MUST NOT register the review document in `solution.json.templates`, MUST NOT include it in `catalog.json`, MUST NOT alter `solutionDigest`, `template_digest`, or `contract.digest`, and MUST preserve the mandatory human review notice.

#### Scenario: Updating a review marker does not perturb catalog or digests
- **WHEN** an author inserts or refreshes `<!-- weft:source role=main digest=sha256:<hex> -->` in `docs/template-zh-CN.md`
- **THEN** `solution.json`, `contracts/main.en.json`, `catalog.json`, and `template-registry catalog validate` remain completely unchanged and valid

#### Scenario: Legacy registered zh-CN templates remain read-only
- **WHEN** a solution still registers a legacy `zh-CN` template in `solution.json.templates`
- **THEN** the system continues to report `legacy_registered_zh` as read-only and does not silently alter template registrations

### Requirement: Lossless Human-File Marker Updates
Updating a `weft:source` marker in `docs/template-zh-CN.md` SHALL occur only as an explicit human-file write protected by `If-Match` optimistic locking and MUST NOT re-serialize surrounding Markdown prose or alter `prompts/*.md`.

#### Scenario: Author confirms review sync in Studio
- **WHEN** an author explicitly refreshes the review marker on `docs/template-zh-CN.md` with a valid `If-Match` ETag
- **THEN** only the marker comment line is inserted or replaced atomically, leaving all review headings, whitespace, and prose bytes unchanged
