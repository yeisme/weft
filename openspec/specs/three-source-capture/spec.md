# Three-source capture

## Purpose

Give creators one searchable library for local media, public web references and reusable ideas from AI sessions.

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
