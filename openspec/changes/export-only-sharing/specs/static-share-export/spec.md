## ADDED Requirements

### Requirement: Export-only sharing layout

Weft SHALL share content only by writing files. An export SHALL be a `weft.pack.v3` directory whose `index.html` works as a static website, or that same directory as a Store-mode ZIP `.weftpack`. Weft SHALL NOT upload, deploy or serve shares on the creator's behalf. Export SHALL apply the pack-audit public-selection rule, excluding `user-private` and non-`normal` sensitivity assets.

#### Scenario: Publish a folder and send the same version as a file

- **WHEN** a creator exports one version of a project with both `--out site/` and `--zip kit.weftpack`
- **THEN** every ZIP entry is byte-identical to the file at the same path in `site/`
- **AND** private and sensitive assets are absent from both outputs

#### Scenario: Export makes no network request

- **WHEN** a creator exports a share with networking disabled
- **THEN** the export completes and Weft performs no network request

### Requirement: Visibility levels

Export SHALL support exactly three visibility levels: `public`, `unlisted` and `sealed`.
- Unlisted output SHALL be plaintext, with a `robots.txt` that disallows every path and a `noindex` meta tag.
- Studio SHALL state that unlisted shares are not encrypted.
- Sealed output SHALL contain no plaintext project, asset or document content outside the teaser fields.

#### Scenario: Unlisted share is plaintext but not indexable

- **WHEN** a creator exports an unlisted share
- **THEN** `robots.txt` disallows all paths and `index.html` carries `<meta name="robots" content="noindex">`
- **AND** the objects under `weft/objects/` are the original plaintext files

#### Scenario: Sealed share leaks nothing beyond the teaser

- **WHEN** a project titled `Atlas` with the document sentence `Brass hinge study` and an asset titled `Blue ledger` is exported sealed with a teaser showing only the title
- **THEN** no output file contains `Brass hinge study` or `Blue ledger`
- **AND** no sealed object file name equals the SHA-256 of its plaintext

### Requirement: Sealed encryption and access codes

Sealed exports SHALL encrypt the inner manifest under a fresh per-version content key, and every object under its own random key. Encryption SHALL use AES-256-GCM in authenticated 4 MiB chunks whose AAD binds the object ID, chunk index and chunk count. The content key SHALL be wrapped once per active access code. Codes SHALL be generated 128-bit random values, and user-chosen passcodes SHALL NOT be accepted.

#### Scenario: Open a sealed share with a valid code

- **WHEN** a recipient supplies one of the share's active codes
- **THEN** the inner manifest decrypts and every object matches its recorded SHA-256

#### Scenario: Reject tampered ciphertext

- **WHEN** one byte of a chunk is flipped, or two chunks of an object are swapped
- **THEN** decryption fails with an integrity error and nothing is imported or displayed

#### Scenario: Wrong and revoked codes are indistinguishable

- **WHEN** a recipient supplies a random code, or a code revoked before this version was exported
- **THEN** unlock fails with the same "invalid or revoked code" message

### Requirement: Versioned shares and revocation

A share series SHALL keep one `pack_id` across versions. Each export of a series SHALL increment its version and wrap the new content key only for codes that are not revoked. Studio SHALL state that versions already published stay readable until the creator replaces them on the host.

#### Scenario: Revoke one recipient

- **WHEN** a series has codes `A` and `B`, the creator revokes `A` and exports version 2
- **THEN** `B` opens version 2 and `A` does not
- **AND** `A` still opens the version 1 files that remain wherever they were published

### Requirement: Creator signature and key pinning

Every export SHALL carry an Ed25519 signature over the exact `site.json` bytes, made with the vault's creator key held in an owner-only file. Import SHALL verify the signature and the hash chain from `site.json` to every object. Import SHALL refuse a pack signed by a key other than the one pinned for its `pack_id`, unless the user explicitly accepts the new key.

#### Scenario: Refuse a modified envelope

- **WHEN** any byte of `weft/site.json` changes after export
- **THEN** import fails with a signature error and writes nothing

#### Scenario: Creator key changes between versions

- **WHEN** a recipient imports a newer version of a pinned `pack_id` signed by a different key
- **THEN** import stops and asks for confirmation (`--accept-new-key` on the CLI)

### Requirement: Static viewer

The exported `index.html` SHALL render the teaser without JavaScript. It SHALL load a viewer that requests nothing outside the export's own origin and never calls `/api/v1`. A sealed viewer SHALL require a secure context, SHALL accept a code from the `#c=` fragment or an input field, and SHALL remove the fragment after unlocking. Sealed content SHALL load nothing from third parties.

#### Scenario: Open a public share from disk

- **WHEN** a recipient double-clicks `index.html` of an exported public share
- **THEN** the document, images and audio render without a server

#### Scenario: Unlock a sealed share from a link

- **WHEN** a recipient opens `https://host/share/#c=<code>`
- **THEN** the content unlocks and the address bar no longer contains the code

#### Scenario: Sealed share over plain HTTP

- **WHEN** a sealed share is opened from a non-secure origin
- **THEN** the viewer explains that the page must be opened over HTTPS and attempts no decryption

### Requirement: Import shared packs

Weft SHALL import `weft.pack.v3` exports from a directory, a `.weftpack` or `.zip` file, or an HTTPS URL. Import SHALL reuse the v2 rules for remapping asset IDs, covers, `weft://` references and translations, and SHALL support a dry run. It SHALL record the source URL, creator key and version of every imported `pack_id`. URL fetches SHALL use the SSRF-safe transport with explicit size and time limits.

#### Scenario: Import a sealed share from a URL into a fresh vault

- **WHEN** a recipient runs `weft share open https://host/share/ --code <code>` against an empty vault
- **THEN** the project, its linked assets and its translations are imported with readable `@[Title](weft://asset/<newID>)` mentions

#### Scenario: Dry run writes nothing

- **WHEN** a recipient runs `weft share open <source> --dry-run`
- **THEN** the teaser, counts and pending rewrites are reported and the vault is unchanged

### Requirement: Share ledger and secret handling

Weft SHALL record share series, versions, labelled codes and revocations locally. Access codes SHALL be returned only at creation and on an explicit reveal request. Codes SHALL NOT appear in list responses, logs, SSE payloads, MCP output, integration evidence or any export. The creator private key SHALL NOT leave `${WEFT_DATA}/creator_identity.json`.

#### Scenario: Listing shares hides codes

- **WHEN** Studio requests `GET /api/v1/shares/{id}`
- **THEN** each code appears only as `code_id`, label and timestamps

#### Scenario: Export codes for automatic delivery

- **WHEN** a creator runs `weft share codes <series> --reveal --csv codes.csv`
- **THEN** the file lists `label,code,link` for active codes, with links only when a site URL is recorded

### Requirement: Agent-safe export

The `weft_pack_export` MCP tool SHALL accept only `public` or `unlisted` visibility and SHALL NOT export private or sensitive items. Sealed exports and access-code operations SHALL NOT be exposed over MCP. The MCP catalog SHALL remain exactly ten tools.

#### Scenario: Agent requests a sealed export

- **WHEN** an MCP client calls `weft_pack_export` with `visibility: "sealed"` or `include_private: true`
- **THEN** the call fails with `INVALID_ARGUMENT` and writes nothing

### Requirement: Free attribution footer

Every export SHALL include a default "Made with Weft" footer, which any creator can turn off or replace with escaped custom text, with no entitlement check. The footer SHALL link only to the project homepage, and SHALL render no link while that homepage is unset. Exports SHALL contain no tracking code.

#### Scenario: Replace the footer

- **WHEN** a creator exports with attribution off and the custom footer `<b>Studio North</b>`
- **THEN** the page shows the literal escaped text and no "Made with Weft" link
