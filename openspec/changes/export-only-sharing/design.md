# Export-only sharing design

## Context and constraints

- Weft has never been published. There are no external users, so APIs, CLI flags and formats change without compatibility shims. The owner's own vaults still upgrade through additive, reversible migrations.
- Weft's developers operate no server, and Weft never uploads anything. Every share is a set of files that the creator publishes on a host of their choice or sends directly.
- Repository guards stay in force:
  - `CGO_ENABLED=0`.
  - Zero new Go modules; `crypto/aes`, `crypto/cipher`, `crypto/hkdf` and `crypto/ed25519` are standard library.
  - Zero new npm dependencies.
  - Every non-test `.tsx` at or below 400 lines.
  - `desktop/main.go` at or below 150 lines.
  - An MCP catalog of exactly ten tools.
- `main` (`742c464`) includes M21–M24 work, including Migration `012_project_share_links` and the `/s/:token` reader in `studio/src/features/share/SharedDocumentPage.tsx`. This change reuses that reader UI and replaces its server delivery. Migration `013_prototype_and_playbook` is owned by `prototype-playbook-studio`.

## Goals and non-goals

**Goals:**
- One export layout for all sharing.
- Public, link-only and sealed visibility.
- Open a share in a browser without installing anything, or import it into Weft.
- Versioned shares with per-recipient revocation.
- Delete the deploy and licensing subsystems.

**Non-goals:**
- Copy protection; a recipient who can read the content can copy it.
- Payments, orders or buyer accounts.
- Uploading to any host.
- Analytics or view counts.
- Revoking versions that have already been downloaded.
- Recipient public-key encryption (a follow-up).

## Decisions

### 1. One layout, two carriers

An export is a directory. Uploading the directory publishes a website. Zipping it with the Store method produces a `.weftpack`. Both carry identical bytes, so one writer and one reader serve every path, and `weft share export` may write both in one run.

```text
<export>/
  index.html                      static teaser and viewer boot; inlines weft/site.json and the content block
  robots.txt                      public: allow; unlisted and sealed: disallow all
  _headers                        optional host hints (X-Robots-Tag, sandbox CSP for weft/objects/*)
  UPLOAD.md                       how to publish this folder (generated, localized)
  weft/
    site.json                     public envelope, schema "weft.pack.v3"
    site.json.sig                 base64url Ed25519 signature over the exact site.json bytes
    viewer/<hash>.js|.css         viewer bundle copied from the binary
    preview/<id>.jpg|.webp|.png   teaser images, derived variants only
    content.json                  public/unlisted: inner manifest
    objects/<aa>/<sha256>.<ext>   public/unlisted: original files, extension from MIME
    sealed/content.enc            sealed: encrypted inner manifest
    sealed/keys.json              sealed: wrapped content keys
    sealed/o/<object-id>/<n>.bin  sealed: encrypted chunks
```

`weft pack export` keeps writing `weft.pack.v2` for whole-vault backups and migration. Those archives may include private items and carry no viewer. The importer reads v1, v2 and v3. Folding backups into v3 is a follow-up.

### 2. `site.json` envelope and inner manifest

```json
{
  "schema": "weft.pack.v3",
  "pack_id": "<32 hex characters, stable across versions>",
  "version": 1,
  "exported_at": "<RFC 3339>",
  "visibility": "public | unlisted | sealed",
  "locale": "zh-CN | en | bilingual",
  "teaser": {
    "title": {"zh-CN": "…", "en": "…"},
    "summary": {"zh-CN": "…", "en": "…"},
    "cover": "weft/preview/<id>.jpg",
    "previews": ["weft/preview/<id>.jpg"],
    "cta": {"label": {"zh-CN": "…", "en": "…"}, "url": "https://…", "qr": "weft/preview/<id>.png"},
    "attribution": true,
    "footer": "…"
  },
  "content": {"path": "weft/content.json", "sha256": "<hex>", "bytes": 1234},
  "sealed": {"alg": "weft-a256gcm-hkdf-sha256-v1", "chunk_bytes": 4194304, "keys": "weft/sealed/keys.json"},
  "creator": {"public_key": "<base64url>", "fingerprint": "XXXX-XXXX-XXXX-XXXX"},
  "generator": "weft <version>"
}
```

`sealed` is present only for sealed exports, and `content.path` then points at `weft/sealed/content.enc`.

The inner manifest is `content.json`, or the plaintext of `content.enc`. It has schema `weft.content.v3`:
- It reuses the v2 manifest shapes (`projects`, `collections`, `assets`, `translations`, `blobs`), so the existing ID-remapping and translation import path still applies.
- It adds `entry`, the exported project or collection.
- It adds `objects`: `{id, sha256, bytes, mime}`. Sealed objects also carry `chunks` and `key`.
- Public objects use their SHA-256 as `id`. Sealed objects use 16 random bytes, so file names never confirm known content.

The integrity chain is:
1. The signature covers `site.json`.
2. `site.json` pins the hash of the content block.
3. The content block lists each object's plaintext SHA-256.

Importers verify the whole chain.

### 3. Visibility

| Level | Content on the host | Index hints | Who can read |
| --- | --- | --- | --- |
| `public` | plaintext | allowed | anyone |
| `unlisted` | plaintext | `robots.txt` disallow, `noindex` meta, `X-Robots-Tag` hint | anyone who has or guesses the URL |
| `sealed` | ciphertext except the teaser | disallow | holders of a valid code |

Studio copy states plainly that `unlisted` is not encryption. For unlisted shares, export suggests a random folder name (`share-<6 chars>`).

### 4. Sealed cryptography

**Primitives.** AES-256-GCM, HKDF-SHA256 and SHA-256, all available in Go's standard library and in WebCrypto.

**Byte conventions.** Labels are ASCII bytes. `pack_id` and object IDs enter derivations as raw 16-byte values. `‖` is plain concatenation.

**Content key (CEK).** 32 random bytes per exported version. It encrypts only the inner manifest:

```text
content.enc = nonce(12, random) ‖ AES-GCM(HKDF(CEK, salt="", info="weft.v3.content"),
                                          aad = "weft.v3.content" ‖ pack_id ‖ u32be(version))
```

**Objects.**
- Each object has a random 32-byte `key` and a random 16-byte `id`. Both are stored only inside the encrypted inner manifest.
- Plaintext is split into `chunk_bytes` chunks (4 MiB). An empty object is one empty chunk.
- Chunk `i` of `n` uses nonce `u64be(i) ‖ u32be(0)` and AAD `"weft.v3.chunk" ‖ id ‖ u64be(i) ‖ u64be(n)`. Each `.bin` file holds ciphertext ‖ tag.
- Keys are unique per object, so counter nonces never repeat.
- The AAD rejects reordered, swapped or truncated chunks.
- A decrypted object must match its manifest `sha256`.
- A later exporter may reuse an object's `id`, `key` and chunk files only for byte-identical plaintext within the same series. That enables incremental re-uploads without a format change, and a revoked recipient still cannot read the new inner manifest, which holds the keys of new objects. Phase 1 always generates fresh objects.

**Access codes.**
- A code is 16 random bytes, shown as Crockford base32: 26 characters in groups of four.
- Parsing ignores case, spaces and hyphens, and maps `I` and `L` to `1` and `O` to `0`.
- `code_id = hex(SHA-256("weft.v3.code-id" ‖ 0x00 ‖ code)[:8])`.

**Wrapping.**
- `KEK = HKDF(ikm=code, salt=pack_id, info="weft.v3.kek")`.
- Every active code gets `keys.json.entries[code_id] = base64url(nonce(12) ‖ AES-GCM(KEK, CEK, aad="weft.v3.wrap" ‖ pack_id ‖ u32be(version)))`.
- Random 60-byte decoys under random IDs pad the table to a multiple of 8, so its size does not reveal the recipient count.
- A missing entry and a failed unwrap produce the same "invalid or revoked" result.

**No chosen passwords.** Wrapped keys sit on a public host where attempts cannot be rate-limited. Codes are therefore always 128-bit random values, and the M23 passcode model does not carry over.

**Links.** `<site_url>/#c=<code>`. The fragment is never sent to the host, and the viewer removes it with `history.replaceState` after unlocking.

### 5. Creator identity, signature and pinning

The first export creates an Ed25519 key pair in `${WEFT_DATA}/creator_identity.json` (mode `0600`).
- The private key never appears in exports, backups, API responses, MCP output or logs.
- The fingerprint is Crockford base32 of `SHA-256(public_key)[:10]`. It appears in the teaser footer so recipients can compare it with what the creator posts elsewhere.

On import:
- Importers verify `site.json.sig` and pin the key per `pack_id` in `imported_shares`.
- A later import with a different key is refused unless the user confirms, with `--accept-new-key` or a Studio confirmation.
- The browser viewer does not verify signatures. A host that can change files can also change the viewer, so the check would add nothing there.

### 6. Teaser

The teaser is what a sealed share shows before unlocking:
- a localized title and summary;
- an optional cover and up to eight previews;
- an optional call to action: an HTTPS URL, a QR image (for example a private-channel invite), or both;
- the footer.

Rules:
- Teaser images are always derived variants (`preview1024`, `thumb256`), never original bytes.
- A sealed share defaults to title plus summary only. Adding images shows a warning that they are public.
- `index.html` renders the teaser as escaped static HTML with `<meta name="description">`, so it reads correctly without JavaScript and in link previews.

### 7. Static viewer

**Build.**
- A dedicated `studio/vite.viewer.config.ts` builds it: entry `viewer.html`, `base: './'`, output `internal/share/viewerdist/`.
- `scripts/stage-ui.sh` runs it after the Studio build, and the binary embeds it with `//go:embed`.
- A committed placeholder keeps `go build` working before staging. Export fails with a clear error when the bundle is missing.
- The Studio's absolute-path SPA build is unchanged.

**Reuse.** Extract a presentational `ShareReader` (document, outline, asset gallery, audio player) from `SharedDocumentPage`. The viewer mounts it with the i18n provider, the UI store's default theme and the browser host. It never calls `/api/v1`.

**Boot.**
- `index.html` inlines `site.json` and the content block: JSON for public shares, base64 ciphertext for sealed ones.
- Public shares therefore also work when opened from disk.
- Sealed chunks are fetched from the same origin, so sealed shares need HTTP(S) hosting or the Weft client.

**Secure context.** Sealed shares require `isSecureContext` and `crypto.subtle`. Without them, the viewer explains that the page must be opened over HTTPS.

**Asset resolution.**
- Public objects resolve to relative URLs.
- Sealed objects decrypt on demand, three at a time, into blob URLs. A 256 MiB LRU cache revokes the URLs it evicts.
- Objects over 256 MiB are not decrypted in the browser; the viewer points to the Weft client instead.

**Code storage.** Codes stay in memory by default. "Remember on this device" is opt-in and uses `localStorage`.

**CSP (meta tag).**

```text
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self';
connect-src 'self'; base-uri 'none'; form-action 'none'
```

- Public and unlisted shares add `https:` to `img-src`, so external Markdown images still load.
- Sealed shares load nothing from third parties.
- No third-party frames are used.
- `_headers` sets `Content-Security-Policy: sandbox` on `weft/objects/*` for hosts that honour it. An SVG opened directly then runs in an opaque origin and cannot reach anything stored by the viewer.

**Budget.** The entry chunk is at most 250 KB gzip, excluding lazily loaded KaTeX. A test enforces this. A lane that exceeds it reports the measurement instead of raising the limit.

### 8. Import

**Sources.** `internal/share` opens a directory, a `.weftpack` or `.zip`, or an HTTPS base URL.

**Fetch limits.** URL fetches go through `internal/ssrftransport`:
- HTTPS only; loopback HTTP is allowed in tests.
- 60 s per request.
- Four parallel requests.
- A 4 GiB default total cap.

**Reader.** It verifies the signature and the pin, unlocks sealed content with the supplied code, checks every hash, and returns the v2 manifest shapes plus a blob opener.

**Import core.** `pack.ImportFromReaderAt` is split into a v2 archive reader and a shared import core. v3 imports then reuse:
- ID remapping;
- cover remapping;
- `weft://` rewriting;
- translation persistence.

Dry runs are supported. Every successful import records `imported_shares`.

### 9. Share ledger and secret handling

Migration `014_share_exports`:

```text
share_series(id, source_kind, source_id, title, visibility, locale, teaser_json, site_url,
             latest_version, created_at, updated_at)
share_versions(series_id, version, exported_at, content_sha256, asset_count, bytes,
               PRIMARY KEY (series_id, version))
share_codes(id, series_id, code, code_id, label, created_at, revoked_at,
            UNIQUE (series_id, code_id))
imported_shares(pack_id PRIMARY KEY, source_url, creator_public_key, version, imported_at)
DROP TABLE deployments
```

`share_series.id` is the `pack_id`.

Codes are secrets:
- They are returned only when created and by an explicit reveal call.
- They never appear in list responses, logs, SSE payloads, MCP output, integration evidence or any export.

Revocation:
- Revoking a code removes it from every later version.
- Versions already published keep working until the creator replaces or deletes them on the host, and Studio says so.

### 10. Interfaces

**HTTP** (local daemon; the existing Host/Origin and write protections apply):

| Route | Purpose |
| --- | --- |
| `POST /api/v1/shares:audit` | eligibility, exclusions, size and warnings for a source and visibility |
| `POST /api/v1/shares:export` | export a new series or its next version; streams a ZIP or writes to `output_dir` |
| `GET /api/v1/shares`, `GET /api/v1/shares/{id}` | series and versions; codes without secrets |
| `PATCH /api/v1/shares/{id}` | title, `site_url` and teaser defaults |
| `DELETE /api/v1/shares/{id}` | forget a series locally; published files are untouched |
| `POST /api/v1/shares/{id}/codes` | add labelled codes; returns the new secrets once |
| `POST /api/v1/shares/{id}/codes:reveal` | return codes and links on explicit request |
| `POST /api/v1/shares/{id}/codes/{code_id}:revoke` | revoke a code |
| `POST /api/v1/shares:import` | inspect (`dry_run`) or import a URL or an uploaded file, with an optional code |

`output_dir` must be absent, empty, or a previous export of the same `pack_id`. It is disabled when the daemon runs headless.

**CLI:**

```text
weft share export (--project ID | --collection ID) [--series ID] --visibility public|unlisted|sealed
                  [--codes N | --code-label LABEL ...] [--locale zh-CN|en|bilingual]
                  [--cover] [--preview ASSET_ID ...] [--cta-url URL] [--no-attribution]
                  [--out DIR] [--zip FILE] [--json]
weft share ls [--json]
weft share show SERIES [--json]
weft share codes SERIES [--add N] [--label LABEL ...] [--revoke CODE_ID] [--reveal] [--csv FILE] [--json]
weft share link SERIES --site-url URL [--json]
weft share open SOURCE [--code CODE] [--dry-run] [--accept-new-key] [--json]
```

- `export` requires at least one of `--out` or `--zip`.
- `--csv` writes `label,code,link` rows for platforms that deliver pre-generated codes automatically.
- `weft pack import` accepts public and unlisted v3 packs and points sealed ones to `weft share open`.

**MCP.**
- `weft_pack_export` gains `visibility` (`public` or `unlisted`, default `public`) and loses `include_private`.
- Sealed exports and every code operation stay off MCP, because their output would land in model context.
- The catalog stays at ten tools.

### 11. Removals

| Area | Remove | Notes |
| --- | --- | --- |
| Deploy backend | `internal/deploy/` (auth, deployer, bundle), `internal/httpapi/deploy.go`, `/api/v1/deploy/*`, the `deploy.progress` event, deploy DTOs in `pkg/apitypes/m12.go` | The Creator Hub template is not ported; a multi-project share page is a follow-up |
| Deploy CLI | `runDeploy` in `cmd/weft/deploy_tasks.go` | Move `runTask` and `daemonRawBytes` to `cmd/weft/tasks_cli.go` |
| Licensing | `internal/license/`, `internal/httpapi/license.go`, `/api/v1/license/*`, the `license.updated` event, `domain.ErrProRequired`, `cmd/weft/m16_license_cli.go`, `pkg/apitypes/m16_license.go`, wiring in `internal/app/app.go` | — |
| Gates | entitlement checks in `research.go`, `sync.go`, `auth_oauth.go`, `remote_acp.go`, `showcase.go`, `projects_changes.go` | Former limits become unlimited |
| Studio | `CloudDeployPanel`, `DeployQuickModal`, `DeployHistoryCard`, `DeployProviderCard`, `BrandingControlsCard`, `AuthLicenseTab`, `api/endpoints/deploy.ts`, `api/endpoints/license.ts`, deploy and license SSE handlers, Pro branches in `UserSyncFooter`, `RemoteAcpPanel`, `RemoteNodeEnrollModal`, `AccountOAuthPanel`, `MultiDeviceSyncPanel`, `ResearchWatchModal` | AuthModal keeps two tabs; footer settings move into the share dialog |
| M23 links (if open question 1 is "drop") | `internal/httpapi/shares.go`, `internal/vault/store/shares.go`, Migration `012`, `pkg/apitypes/shares.go`, `api/endpoints/shares.ts`, `BuildShareModal`, `ShareLinkRow`, the `/s/:token` route | `SharedDocumentPage` becomes `ShareReader` |
| Docs and scripts | `docs/deploy-vercel-cloudflare.md`, `docs/licensing-and-auth-modal.md`, the deploy and license checks in `scripts/release-verify.sh` | `weft doctor` notes a stale `license.json` and deploy credentials without deleting them |

`/monetize` becomes `/share`, with a redirect from the old route. The page lists share series, versions and codes, and offers "Open a share" for recipients.

### 12. Attribution

- The default footer reads "Made with Weft" (用 Weft 制作) and links to `WeftHomepageURL`.
- That constant stays empty until the public repository exists, and no link is rendered while it is empty.
- Every creator can turn the footer off or replace it with escaped custom text.
- Nothing in a share tracks readers or reports to anyone.

## Threat model

**Protected:**
- Hosts, crawlers and link scanners cannot read sealed content.
- Nobody without a valid code can open a sealed version.
- A revoked code cannot open later versions.
- Tampering with anything imported into Weft is detected (signature, pin, hashes, GCM tags).
- Per-recipient codes attribute a leaked code to one recipient.

**Not protected:**
- Recipients copying content they can read.
- Traffic analysis, and the number and sizes of files.
- The teaser, which is public by design.
- A malicious host serving a modified viewer that captures typed codes. Recipients of high-value shares should import with the Weft client.
- Versions that were already downloaded.

## Risks and trade-offs

- **Manual publishing.** Publishing is manual. Mitigation: a generated `UPLOAD.md` and a host guide covering drag-and-drop static hosts, Git-based pages, object storage behind an HTTPS custom domain, and cloud drives for `.weftpack` files.
- **In-app browsers.** WebCrypto support in mainland in-app browsers must be checked on real devices, as a manual QA gate. The `.weftpack`-plus-code path works without any browser.
- **Browser memory.** Large sealed media is capped in the browser.
- **Format lock-in.** The v3 format is documented in `docs/share-format-v3.md`, so anyone can write a reader.
- **Photo metadata.** Public originals can carry location metadata. Stripping it on export is a follow-up; until then the audit reminds the creator.

## Migration and rollback

- **Up:** Migration `014` creates the four tables and drops `deployments`.
- **Down:** recreates an empty `deployments` and drops the new tables.
- **Left in place:** `license.json` and deploy credentials stay on disk, unused.
- **Rollback:** reverting the change restores the previous binaries. Existing exports stay readable by any v3 reader.

## Open questions

1. Drop the M23 daemon-served share links (recommended), or keep them as a LAN-only preview? This decides Lane C's file lease (Migration is fixed at `014_share_exports` after `013_prototype_and_playbook`).
2. Rename `/monetize` to `/share` (分享) in navigation? Recommended.
3. Which homepage URL should attribution link to? To be set once the public repository exists.

Each follow-up below is its own change:
- a single-file HTML share replacing `showcase.html`;
- multi-project share pages;
- update-in-place import;
- incremental sealed export;
- recipient public keys;
- location-metadata stripping;
- Sign in with ChatGPT.
