# Three-source capture

## Purpose

Give creators one searchable library for local media, public web references and reusable ideas from AI sessions, with localized onboarding data and event-driven automation hooks.

## Requirements

### Requirement: Ingest local originals and code

The vault SHALL accept supported image, video, audio, document and interactive files through `POST /api/v1/vault/assets:ingest`. `POST /api/v1/capture/snippet` SHALL preserve snippet content after outer whitespace trimming, record language when supplied and support tags, notes and target collections.

#### Scenario: Capture code from a pipe

- **WHEN** a creator sends code to `weft capture snippet - --lang go`
- **THEN** the vault stores a document searchable with `lang:go`
- **AND** an unqualified capture starts in `spark`

### Requirement: Clip public web and social URLs

`POST /api/v1/capture/url` SHALL accept public HTTP(S) URLs, remove supported tracking parameters and fragments, and capture a supplied snapshot or fetch a bounded page. Outbound fetching MUST validate redirects, check resolved addresses at connection time and reject private or loopback destinations.

#### Scenario: A public article is unavailable

- **WHEN** a valid public article URL cannot be fetched due to an ordinary upstream failure
- **THEN** capture can save a bookmark with its normalized URL
- **AND** the response distinguishes the bookmark from fetched content through `fetched` and `fetch_note`

#### Scenario: A URL identifies a private host

- **WHEN** the address fails public URL validation
- **THEN** capture rejects it before requesting the page

### Requirement: Capture thoughts with provenance and redaction

`POST /api/v1/capture/thought` SHALL accept AI chat, CLI, MCP and skill text. It SHALL redact recognized credential strings and host paths from title and content before storing the thought, derive an excerpt and preserve source provenance. Capture SHALL deduplicate matching content by blob digest.

#### Scenario: Save the same CLI session note twice

- **WHEN** both submissions produce the same redacted bytes and an active copy exists
- **THEN** capture returns that asset with `deduplicated` true
- **AND** a requested local summary uses the redacted text

### Requirement: Localized starter workspace seed

`POST /api/v1/vault/starter:seed` SHALL accept a `locale` query parameter or JSON body field (`zh-CN` or `en`, defaulting to `en`) and idempotently seed curated starter assets, Tag Groups, complementary Smart Folders and starter projects in the requested language. It SHALL also populate counterpart translations (`en` when seeded in `zh-CN`, or `zh-CN` when seeded in `en`) in `content_translations`.

#### Scenario: Seed a Chinese starter workspace

- **WHEN** an authenticated client calls `POST /api/v1/vault/starter:seed?locale=zh-CN` on an empty vault
- **THEN** the starter assets, Tag Groups and projects are created with native Chinese titles, summaries and Markdown blueprints
- **AND** counterpart English records are stored in `content_translations` for immediate bilingual switching

### Requirement: Capture event broadcast for automation

Each newly captured asset SHALL publish a `vault.asset` event on `events.Hub` so enabled dynamic automation rules (for example, tagging untagged web clips) can evaluate the new item without blocking the capture response.

#### Scenario: Clip an untagged web page while auto-tag rule is enabled

- **WHEN** a creator captures a public URL with no tags while the `source:web -has:tag` automation rule is enabled
- **THEN** capture returns immediately with the created asset
- **AND** the dynamic engine evaluates the event asynchronously under its dedupe and recursion guards
