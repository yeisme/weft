# Commercial pack and showcase

## Purpose

Carry a project from a creator's Build workspace to a buyer's vault, a standalone single-language or bilingual product page, and one-click Vercel/Cloudflare or offline ZIP deployment. Historical v1.0 acceptance is tracked in [M9](../../changes/m9-commercial-v1-release/design.md), bilingual storefronts and v1.1 verification in [M10](../../changes/m10-flagship-craft-acp-bilingual/design.md), and readable `@[Title](weft://asset/<id>)` pack rewrites plus cloud deploy verification in [M12](../../changes/m12-live-md-tasks-topics-deploy/design.md).

## Requirements

### Requirement: Project lifecycle and public selection

Projects SHALL support Build, Realize and Monetize with a Markdown blueprint, cover, license tier, price, currency and local sales figures. Public pack export SHALL exclude assets with `rights == "user-private"` or `sensitivity != "normal"`. The privacy audit at `GET /api/v1/projects/{id}/pack-audit` SHALL apply that same rule.

#### Scenario: Assess readiness before charging for a kit

- **WHEN** a project has a summary, one eligible deliverable and one private reference
- **THEN** the public pack includes the eligible asset content
- **AND** the audit reports one eligible and one excluded item and `ready_to_ship` true

### Requirement: Portable project import with translations

Export SHALL produce a Store-mode ZIP with a `weft.pack.v2` manifest, SHA-256-addressed objects and a `translations` array carrying eligible project and asset translations from `content_translations`. Import SHALL verify object checksums, map source asset IDs to destination IDs, remap the cover and rewrite `weft://asset/<oldID>` references inside BOTH readable `@[Title](weft://asset/<oldID>)` links and legacy bare `weft://asset/<oldID>` URIs (in primary and translated blueprints), preserve link roles and numeric positions, and persist imported translations under the remapped entity IDs.

#### Scenario: Import a bilingual pack with readable asset mentions into another vault

- **WHEN** a project with `zh-CN` primary content and an `en` translation uses `@[Title](weft://asset/<id>)` to reference an original the buyer already owns and another that is new
- **THEN** both linked assets resolve to destination IDs, retaining their respective roles, positions and readable `@[Title](weft://asset/<newID>)` labels
- **AND** supported newly imported media can produce local previews
- **AND** the buyer vault receives the remapped `en` translation records in `content_translations`

### Requirement: Standalone single-language and bilingual product page

`GET /api/v1/projects/{id}/showcase.html` SHALL accept `?locale=zh-CN|en|bilingual` (defaulting to the project's primary locale or `en`) and render a standalone sandboxed page. It SHALL use eligible media for embedded data-URI pictures, cover and colours (160 KiB per image, max 8 pictures beside the cover, 768 KiB total budget), set the project document as text with every mark escaped before it becomes markup, show the prices or the licence, and allow a checkout CTA only for a valid HTTPS URL with a host. The page a project deploys and the hub SHALL come from the same renderer. When `locale=bilingual`, the standalone HTML SHALL embed both Chinese and English content with a self-contained header `中 / EN` toggle requiring zero network requests. Its CSP MUST start with `sandbox` and grant zero `allow-same-origin` privileges.

#### Scenario: Download a bilingual public product page

- **WHEN** a creator requests `GET /api/v1/projects/{id}/showcase.html?locale=bilingual&download=1`
- **THEN** the response is an attachment named `<slug>-storefront.html` with `nosniff`, `no-store` and a sandbox CSP without `allow-same-origin`
- **AND** opening the downloaded HTML offline renders both languages and switches between Chinese and English with the built-in `中 / EN` toggle

### Requirement: Reproducible release packaging and verification

The release SHALL build a pure-Go (`CGO_ENABLED=0`) CLI with embedded Studio, a desktop bundle (`desktop/main.go <= 150` lines), a macOS disk image and a portable tarball from repository inputs. The macOS signing plan MUST sign the bundled CLI, desktop executable and outer app in that order. `scripts/release-verify.sh` SHALL verify structural guards, the exact ten-tool MCP catalog, localized Chinese starter seed with counterpart EN translations, lossless `POST /api/v1/translate:run` (including readable `@[Title](weft://asset|task|topic|module/<id>)` links), bilingual `showcase.html`, ACP agents API and CLI, dynamic rule dry-run, tag previews, localized insights co-occurrence, seeded topics/modules (`GET /api/v1/topics`), tasks CRUD + `:sync-tasks`, cross-entity `GET /api/v1/tags/{key}/entities`, redacted `GET /api/v1/deploy/providers`, offline `GET /api/v1/deploy/bundle.zip` integrity, `POST /api/v1/deploy/run` (`provider="bundle"`) history recording, public `.weftpack` export and fresh-vault buyer import with readable `@[Title](weft://asset/<id>)` ID rewriting.

#### Scenario: Run the M12 release verification gate

- **WHEN** `bash scripts/release-verify.sh` runs on an integrated checkout
- **THEN** all structural, Go, desktop, MCP, ACP, engine, translation, bilingual showcase, tasks/topics, cross-entity tag, cloud deploy bundle/history and pack round-trip checks pass with zero `-race`, zero `allow-same-origin`, zero plaintext tokens and zero host path leaks
