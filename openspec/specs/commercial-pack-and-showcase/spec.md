# Commercial pack and showcase

## Purpose

Carry a project from a creator's Build workspace to a buyer's vault and a public, standalone single-language or bilingual product page. Historical v1.0 acceptance is tracked in [M9](../../changes/m9-commercial-v1-release/design.md); bilingual storefronts, pack translation portability and v1.1 verification are tracked in [M10](../../changes/m10-flagship-craft-acp-bilingual/design.md).

## Requirements

### Requirement: Project lifecycle and public selection

Projects SHALL support Build, Realize and Monetize with a Markdown blueprint, cover, license tier, price, currency and local sales figures. Public pack export SHALL exclude assets with `rights == "user-private"` or `sensitivity != "normal"`. The privacy audit at `GET /api/v1/projects/{id}/pack-audit` SHALL apply that same rule.

#### Scenario: Assess readiness before charging for a kit

- **WHEN** a project has a summary, one eligible deliverable and one private reference
- **THEN** the public pack includes the eligible asset content
- **AND** the audit reports one eligible and one excluded item and `ready_to_ship` true

### Requirement: Portable project import with translations

Export SHALL produce a Store-mode ZIP with a `weft.pack.v2` manifest, SHA-256-addressed objects and a `translations` array carrying eligible project and asset translations from `content_translations`. Import SHALL verify object checksums, map source asset IDs to destination IDs, remap the cover and `weft://asset/<id>` references (in both primary and translated blueprints), preserve link roles and numeric positions, and persist imported translations under the remapped entity IDs.

#### Scenario: Import a bilingual pack into another vault

- **WHEN** a project with `zh-CN` primary content and an `en` translation references an original the buyer already owns and another that is new
- **THEN** both linked assets resolve to destination IDs, retaining their respective roles and positions
- **AND** supported newly imported media can produce local previews
- **AND** the buyer vault receives the remapped `en` translation records in `content_translations`

### Requirement: Standalone single-language and bilingual product page

`GET /api/v1/projects/{id}/showcase.html` SHALL accept `?locale=zh-CN|en|bilingual` (defaulting to the project's primary locale or `en`) and render a standalone sandboxed page. It SHALL use eligible media for embedded data-URI thumbnails, cover and palette bar (160 KiB per image, max 8 thumbnails, 768 KiB total budget), render escaped blueprint highlights and license details, and allow a checkout CTA only for a valid HTTPS URL with a host. When `locale=bilingual`, the standalone HTML SHALL embed both Chinese and English content with a self-contained header `中 / EN` toggle requiring zero network requests. Its CSP MUST start with `sandbox` and grant zero `allow-same-origin` privileges.

#### Scenario: Download a bilingual public product page

- **WHEN** a creator requests `GET /api/v1/projects/{id}/showcase.html?locale=bilingual&download=1`
- **THEN** the response is an attachment named `<slug>-storefront.html` with `nosniff`, `no-store` and a sandbox CSP without `allow-same-origin`
- **AND** opening the downloaded HTML offline renders both languages and switches between Chinese and English with the built-in `中 / EN` toggle

### Requirement: Reproducible release packaging and verification

The release SHALL build a pure-Go (`CGO_ENABLED=0`) CLI with embedded Studio, a desktop bundle (`desktop/main.go <= 150` lines), a macOS disk image and a portable tarball from repository inputs. The macOS signing plan MUST sign the bundled CLI, desktop executable and outer app in that order. `scripts/release-verify.sh` SHALL verify structural guards, the exact ten-tool MCP catalog, localized Chinese starter seed with counterpart EN translations, lossless `POST /api/v1/translate:run`, bilingual `showcase.html`, ACP agents API and CLI, dynamic rule dry-run, tag previews, localized insights co-occurrence, public `.weftpack` export and fresh-vault buyer import.

#### Scenario: Run the M10 release verification gate

- **WHEN** `bash scripts/release-verify.sh` runs on an integrated checkout
- **THEN** all structural, Go, desktop, MCP, ACP, engine, translation, bilingual showcase and pack round-trip checks pass with zero `-race`, zero `allow-same-origin` and zero host path leaks
