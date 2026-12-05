# Locale Mirror Machine-Readable Source Marker

## Why
Under `locale-policy.md`, every newly authored compilable prompt template is authored in `prompts/<role>.en.md`, while human Chinese review mirrors live in `docs/template-zh-CN.md` with only a free-form human header notice. Relying solely on Git commit timestamps (`git log -1 --format=%ct`) to detect whether `docs/template-zh-CN.md` is stale breaks on shallow clones, squashed/rebased commits, uncommitted local edits, and multi-role solutions where one review document covers multiple roles.

## What Changes
- Define an optional, backward-compatible HTML comment marker (`<!-- weft:source role=<role> digest=sha256:<hex> -->`) inside `docs/template-zh-CN.md` binding each reviewed role section to the exact SHA-256 digest of its canonical `prompts/<role>.en.md` source.
- Specify deterministic freshness resolution precedence: marker digest equality first (`basis=marker`), falling back cleanly to Git commit timestamps (`basis=git_timestamp`) when no marker exists.
- Codify strict preservation of all `locale-policy.md` invariants: `docs/template-zh-CN.md` remains a non-template human review artifact excluded from `solution.json.templates`, `catalog.json`, compilation, and content digests.
- Define safe, lossless marker update semantics through human-file writes (`If-Match`) without modifying canonical prompts or Registry metadata.

## Capabilities
### New Capabilities
- `locale-mirror-machine-marker`: Machine-readable HTML comment digest anchoring and deterministic staleness detection for `docs/template-zh-CN.md` review mirrors without altering template registration or catalog digests.

## Impact
- **Contract surface**: Adds an optional HTML comment convention below the existing required review header in `docs/template-zh-CN.md`. Existing review files without markers remain valid and fall back to Git timestamp comparison.
- **Weft read model (`internal/repo`) & Studio (`studio/`)**: Upgrades `LocaleMirror` freshness evaluation to prefer `basis=marker` when present while preserving `legacy_registered_zh` read-only indicators.
- **Template Registry & promptrepo**: Zero schema changes, zero `solution.json` / `catalog.json` / `template_digest` changes, and zero impact on consumer compilation.

## Non-Goals
- Turning `docs/template-zh-CN.md` into a compilable or registered template.
- Automatic paragraph-level diff alignment or AST round-trip rewriting of Markdown.
- Automatic translation or claiming unreviewed machine drafts as verified translations.
- Bulk rewriting existing repositories or migrating `legacy_registered_zh` templates without explicit owner review.
