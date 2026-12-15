# Export-only sharing acceptance

Phases follow the delivery phase contract: CONTRACT, then BACKEND and FRONTEND in parallel lanes against the contract, then INTEGRATION. Lane leases and worker tiers are listed in [`.plans/export-only-sharing.md`](../../../.plans/export-only-sharing.md).

## 0. Contract (design owner)

- [ ] 0.1 Commit or branch-save the uncommitted `prototype-playbook-studio` work (M21–M24 is already merged on `main` at `742c464`), so worker worktrees start from a clean commit that contains Migration `013`.
- [x] 0.2 Resolve open questions 1 (drop M23 daemon-served links) and 2 (use `/share` consistently) in `design.md`. Migration is fixed at `014_share_exports` (after `013_prototype_and_playbook`).
- [x] 0.3 Write `docs/share-format-v3.md`: the byte-level layout, the JSON schemas for `site.json`, `content.json` and `keys.json`, every derivation label, and the nonce and AAD layouts from design §4.
- [x] 0.4 Add `pkg/apitypes/share.go` with the request and response DTOs for the routes in design §10. Regenerate `studio/src/api/types.gen.ts`.
- [x] 0.5 Add stub entry points `runShare` in `cmd/weft/share_cli.go` and `registerShareRoutes` in `internal/httpapi/share_export.go`, so Lane C can wire them before Lane B fills them in.
- [x] 0.6 Add a hand-written public fixture export under `studio/src/viewer/__fixtures__/public/` that Lane D can develop against.

## 1. Lane A: share core (`internal/share`)

- [x] 1.1 Codes: generation, Crockford formatting and parsing (ambiguity mapping, hyphens, case) and `code_id`. Table tests cover each rule.
- [ ] 1.2 Crypto:
  - content encryption, per-object chunked AEAD, and key wrap/unwrap with decoys;
  - tests for a wrong code, a revoked code, a flipped byte, swapped chunks, a dropped final chunk, a mismatched version AAD, and an empty object.
- [ ] 1.3 Golden vectors in `internal/share/testdata/vectors.json`, built from a fixed CEK, code, pack ID and object and regenerated with `go test -run Vectors -update`. **Gate:** Lane D task 4.3 starts only after this lands.
- [ ] 1.4 Creator identity: an owner-only `creator_identity.json`, the fingerprint, `site.json` signing and verification, and per-`pack_id` pinning with explicit acceptance of a new key.
- [ ] 1.5 Writer:
  - the public, unlisted and sealed layouts, `robots.txt`, `_headers` and a localized `UPLOAD.md`;
  - teaser derivatives from `preview1024` and `thumb256` only, and the `index.html` template with inlined JSON and per-visibility CSP;
  - viewer files copied from the embed;
  - the `output_dir` safety rule and deterministic file order.
- [ ] 1.6 Reader:
  - directory, ZIP and HTTPS sources through `internal/ssrftransport` with the limits in design §8;
  - signature, pin and hash-chain checks, then unlock and decrypt;
  - an adapter that returns v2 manifest shapes plus a blob opener.
- [x] 1.7 Migration (`share_series`, `share_versions`, `share_codes`, `imported_shares`) with up and down scripts, and store methods that never return code secrets from list queries.
- [ ] 1.8 Leak test: a sealed export of a seeded project contains none of its document text or asset titles outside the teaser, and no sealed object file is named after a plaintext hash.

## 2. Lane B: backend surface

- [ ] 2.1 Split `pack.ImportFromReaderAt` into a v2 archive reader and a shared import core. `weft pack import` accepts public and unlisted v3 packs and points sealed ones to `weft share open`. The existing pack tests stay green.
- [ ] 2.2 Fill in `internal/httpapi/share_export.go` with the routes from design §10:
  - Host/Origin protection on every route;
  - secrets only on create and reveal;
  - ZIP streaming;
  - the `output_dir` rules, disabled in headless mode.
- [ ] 2.3 Fill in `cmd/weft/share_cli.go`: `export`, `ls`, `show`, `codes` (including `--csv`), `link` and `open`, with `--json` on each. Non-zero exit codes cover tampering, a wrong code and a key change.
- [ ] 2.4 `weft_pack_export`: add `visibility` (`public` or `unlisted`) and remove `include_private`. Sealed requests fail with `INVALID_ARGUMENT`. The MCP catalog test still reports ten tools.
- [ ] 2.5 Emit export and import progress on the existing event hub as `share.progress`, with no secrets in any payload.

## 3. Lane C: removals (owns shared wiring files)

- [ ] 3.1 Deploy:
  - delete `internal/deploy/` and `internal/httpapi/deploy.go`;
  - remove the deploy routes, options and the `deploy.progress` event;
  - remove the deploy DTOs from `pkg/apitypes/m12.go`;
  - move `runTask` and `daemonRawBytes` from `cmd/weft/deploy_tasks.go` into `cmd/weft/tasks_cli.go`, then delete `runDeploy`.
- [ ] 3.2 Licensing:
  - delete `internal/license/`, `internal/httpapi/license.go`, `cmd/weft/m16_license_cli.go` and `pkg/apitypes/m16_license.go`;
  - remove `domain.ErrProRequired`, the `license.updated` event and the wiring in `internal/app/app.go`;
  - remove every entitlement check in `research.go`, `sync.go`, `auth_oauth.go`, `remote_acp.go`, `showcase.go` and `projects_changes.go`, so former limits become unlimited.
- [ ] 3.3 If open question 1 is "drop", delete the M23 server share links: `internal/httpapi/shares.go`, `internal/vault/store/shares.go`, Migration `012` and `pkg/apitypes/shares.go`.
- [ ] 3.4 Wire `registerShareRoutes` in `internal/httpapi/server.go` and the `share` command in `cmd/weft/main.go`. Remove the `deploy` and `license` commands. Regenerate `studio/src/api/types.gen.ts`.
- [ ] 3.5 `weft doctor` reports a stale `license.json` and stale deploy credentials as informational and deletes nothing.
- [ ] 3.6 Remove the deploy and license checks from `scripts/release-verify.sh`. `bash -n scripts/release-verify.sh` passes.

## 4. Lane D: static viewer

- [ ] 4.1 Extract a presentational `ShareReader` from `SharedDocumentPage` that takes its data through props and makes no API calls.
- [ ] 4.2 Add `studio/viewer.html`, `studio/vite.viewer.config.ts` (`base: './'`, output `internal/share/viewerdist/`), a `build:viewer` script, and a viewer step in `scripts/stage-ui.sh`. Commit a placeholder so `go build` works before staging.
- [ ] 4.3 WebCrypto module: HKDF, unwrap, content decrypt and chunk decrypt. It must pass the Lane A golden vectors under Vitest.
- [ ] 4.4 Viewer app:
  - boot from inlined JSON, with a bilingual toggle;
  - unlock from `#c=` with the fragment stripped afterwards, or from an input field;
  - the secure-context guard, the file:// message for sealed shares, and the 256 MiB object guard;
  - an LRU blob-URL cache;
  - codes held in memory unless the user opts in.
- [ ] 4.5 Guards:
  - the bundle contains no `/api/v1` string;
  - the entry chunk is at most 250 KB gzip, excluding KaTeX (report the measurement if it is exceeded);
  - every viewer `.tsx` is at most 400 lines.

## 5. Lane E: Studio

- [ ] 5.1 Share export dialog, covering:
  - source, and visibility with honest copy for unlisted;
  - a teaser editor that warns when images will be public;
  - one shared code or one per recipient, with labels;
  - locale and footer;
  - an audit summary;
  - export as a ZIP, or to a folder where the host supports it.
- [ ] 5.2 Share page (replaces `/monetize`, which redirects to `/share`):
  - the series list and versions;
  - a codes table with labels, revoke, reveal, copy link and CSV;
  - a site URL field that produces per-code links and QR codes with the existing `qrcode` dependency.
- [ ] 5.3 "Open a share" flow: URL or file input, teaser preview, code entry, dry-run summary, import, and confirmation of a new creator key.
- [ ] 5.4 Remove:
  - the deploy UI, `BrandingControlsCard`, `AuthLicenseTab`, `api/endpoints/deploy.ts`, `api/endpoints/license.ts`, and the deploy and license SSE handlers;
  - the Pro branches in `UserSyncFooter`, `RemoteAcpPanel`, `RemoteNodeEnrollModal`, `AccountOAuthPanel`, `MultiDeviceSyncPanel` and `ResearchWatchModal`.

  AuthModal ends with two tabs.
- [ ] 5.5 Keep zh-CN and en strings at parity, and every non-test `.tsx` at most 400 lines. The existing Vitest suite stays green.

## 6. Integration and docs

- [ ] 6.1 `scripts/share-e2e.sh` runs this sequence in a temporary vault under `/tmp`:
  1. Seed the vault.
  2. Export a sealed share with codes A and B.
  3. Serve the folder over loopback.
  4. Unlock with A in a real browser (agent-browser).
  5. Revoke A and export version 2.
  6. Confirm A fails and B works.
  7. Import into a second fresh vault with `weft share open`.
  8. Compare asset counts and rewritten mentions.

  Write redacted evidence (codes masked) under `temp/integration-test-runs/<timestamp>/`.
- [ ] 6.2 Tamper checks: a modified `site.json` is refused, a flipped chunk byte surfaces an integrity error, and a changed creator key needs confirmation.
- [ ] 6.3 Manual QA of a sealed HTTPS share in desktop Safari, Chrome and Firefox, and in mobile in-app browsers (iOS and Android). Record the results in the evidence directory.
- [ ] 6.4 Docs:
  - add `docs/sharing-and-export.md` (replacing the monetization guide), with a host upload guide;
  - finalize `docs/share-format-v3.md`;
  - rewrite the README sharing sections and the CLI/MCP reference, and update the architecture diagram;
  - add a CHANGELOG entry;
  - delete the deploy and licensing guides;
  - rewrite the commercial strategy for the open-source model.
- [ ] 6.5 `openspec validate export-only-sharing --strict` passes. After merge, archive the change and update the `commercial-pack-and-showcase` purpose text, which still mentions Vercel and Cloudflare.
