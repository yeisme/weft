## MODIFIED Requirements

### Requirement: Project lifecycle and public selection

Projects SHALL track Build, Realize and Monetize with pricing, license, cover and sales metadata. `GET /api/v1/projects/{id}/pack-audit` SHALL apply the public export rule to all selected items. Assets with user-private rights or non-normal sensitivity MUST be excluded. The response SHALL include item reasons for exclusion, eligible size and count, skipped count, cover/summary/checkout indicators, warnings and readiness.

#### Scenario: Assess readiness before charging for a kit

- **WHEN** a project has a summary, one eligible deliverable and one private reference
- **THEN** the public pack includes the eligible asset content
- **AND** the M9 audit reports one eligible and one excluded item and `ready_to_ship` true

#### Scenario: Audit an empty project

- **WHEN** a project has no linked assets or cover
- **THEN** `eligible_count` and `total_bytes` are zero, `ready_to_ship` is false, and `items` and `warnings` serialize as arrays

#### Scenario: Audit an eligible item and private cover

- **WHEN** the project has a summary, one eligible item and a private cover
- **THEN** `eligible_count` is one, `skipped_private_count` is one and `has_cover` is false
- **AND** readiness is true regardless of checkout, with the exclusion available for review locally

### Requirement: Portable project import

The archive SHALL use Store-mode ZIP with a `weft.pack.v2` manifest and SHA-256 objects. The importer MUST hash object bytes and map source IDs to new or deduplicated destination assets. It SHALL rewrite mapped `weft://asset/<id>` tokens in the blueprint, remap the cover, preserve every imported role and position, and trigger analysis for supported new media. `rewritten_refs` SHALL count changed occurrences and MAY be omitted when zero.

#### Scenario: Import into another vault

- **WHEN** a project references an original the buyer already owns and another that is new
- **THEN** both linked assets resolve to destination IDs, retaining their respective roles and positions
- **AND** supported newly imported media can produce local previews

#### Scenario: A repeated reference maps to a pre-existing asset

- **WHEN** the same asset URI appears twice in a blueprint and import resolves it to a different destination ID
- **THEN** both URIs resolve to the destination asset, contributing two to `rewritten_refs`
- **AND** the link's role and position survive independently of deduplication

### Requirement: Standalone product page

The storefront SHALL use the public export selection, escape headings, lists and paragraphs, replace inline asset references with display text and render license details. It SHALL embed eligible JPEG, PNG or SVG data URIs, with a 160 KiB per-image limit, at most eight item thumbnails and a combined media budget of 768 KiB. It SHALL draw its palette from eligible image swatches and include a checkout CTA only for HTTPS with a host.

#### Scenario: Download a public product page

- **WHEN** a creator requests M9 HTML with `download=1`
- **THEN** the response is an attachment named `<slug>-storefront.html`
- **AND** opening it needs no Weft backend to render the eligible media and product information

#### Scenario: Download the standalone storefront

- **WHEN** the client requests `GET /api/v1/projects/{id}/showcase.html` with `download=1` or `download=true`
- **THEN** it receives `Content-Disposition: attachment; filename="<slug>-storefront.html"` and `Content-Type: text/html; charset=utf-8`
- **AND** the response includes `nosniff`, `no-store` and `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:`

#### Scenario: Clear or reject a checkout URL

- **WHEN** `PATCH /api/v1/projects/{id}` receives a nonempty checkout URL without a valid HTTPS scheme and host
- **THEN** it returns 400 `INVALID_ARGUMENT`
- **AND** an empty string is accepted to clear checkout, leaving the rendered page without a CTA

## ADDED Requirements

### Requirement: Reproducible v1.0 release packaging

The release SHALL build a pure-Go CLI with embedded Studio, a desktop bundle, a macOS disk image and a portable tarball from repository inputs. The macOS signing plan MUST sign the bundled CLI, desktop executable and outer app in that order. Release verification SHALL exercise the starter project through public export and fresh-vault import.

#### Scenario: Verify a clean buyer delivery

- **WHEN** the v1.0 build is staged with real UI assets and the release verifier runs
- **THEN** it verifies the ten-tool catalog, seeds a project, reads the audit and storefront, exports the pack and checks rewritten blueprint links in the buyer vault
