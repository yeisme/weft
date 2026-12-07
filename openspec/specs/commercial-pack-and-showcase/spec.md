# Commercial pack and showcase

## Purpose

Carry a project from a creator's Build workspace to a buyer's vault and a public, standalone product page. The M9-specific acceptance criteria are tracked in the [active change](../../changes/m9-commercial-v1-release/design.md).

## Requirements

### Requirement: Project lifecycle and public selection

Projects SHALL support Build, Realize and Monetize with a Markdown blueprint, cover, license tier, price, currency and local sales figures. Public pack export SHALL exclude assets with `rights == "user-private"` or `sensitivity != "normal"`. The v1.0 privacy audit at `GET /api/v1/projects/{id}/pack-audit` SHALL apply that same rule.

#### Scenario: Assess readiness before charging for a kit

- **WHEN** a project has a summary, one eligible deliverable and one private reference
- **THEN** the public pack includes the eligible asset content
- **AND** the M9 audit reports one eligible and one excluded item and `ready_to_ship` true

### Requirement: Portable project import

Export SHALL produce a Store-mode ZIP with a `weft.pack.v2` manifest and SHA-256-addressed objects. Import SHALL verify object checksums and map source asset IDs to destination IDs. The v1.0 importer SHALL also remap the cover and `weft://asset/<id>` references and preserve link roles and numeric positions.

#### Scenario: Import into another vault

- **WHEN** a project references an original the buyer already owns and another that is new
- **THEN** both linked assets resolve to destination IDs, retaining their respective roles and positions
- **AND** supported newly imported media can produce local previews

### Requirement: Standalone product page

`GET /api/v1/projects/{id}/showcase.html` SHALL render a standalone sandboxed page. The v1.0 page SHALL use eligible media for embedded data-URI thumbnails, cover and palette bar, render escaped blueprint highlights and license details, and allow a checkout CTA only for a valid HTTPS URL with a host. Its CSP MUST grant zero `allow-same-origin` privileges.

#### Scenario: Download a public product page

- **WHEN** a creator requests M9 HTML with `download=1`
- **THEN** the response is an attachment named `<slug>-storefront.html`
- **AND** opening it needs no Weft backend to render the eligible media and product information
