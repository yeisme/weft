# Export-only sharing for the open-source edition

## Why

Weft is becoming a fully open-source, local-first tool with no server operated by its developers. Creators decide what to share or sell and with whom; Weft's job ends at producing files they can publish anywhere or send directly. Today sharing is split across five outputs that share no code — the standalone `showcase.html`, the Creator Hub bundle, the offline deploy ZIP, one-click Vercel/Cloudflare deploy and the uncommitted daemon-served `/s/:token` links — and none of them can share full content privately without a running server. The Pro licensing layer gates edge features, accepts keys forged against its placeholder all-zero verification key, and has no role in an open-source build.

## What Changes

- Add one export pipeline that writes a `weft.pack.v3` layout. The folder is a static website; the same folder zipped is an importable `.weftpack`.
- Offer three visibility levels: `public`, `unlisted` (link-only, plaintext, `noindex`) and `sealed` (AES-256-GCM in the client, unlocked by generated access codes — one shared code or one per recipient).
- Ship a static viewer, built from the M23 shared-document reader, that renders public content directly and decrypts sealed content in the browser.
- Import v3 folders, files and HTTPS URLs into Weft with creator-signature verification and key pinning.
- Keep a local share ledger of series, versions, labelled codes and revocations. A revoked code cannot open any version exported after the revocation.
- Add `weft share export|ls|show|codes|link|open`, local HTTP endpoints for Studio, and restrict the `weft_pack_export` MCP tool to public and unlisted exports without private items.
- Make the attribution footer a free, creator-controlled setting.
- **BREAKING (internal, never released):** remove Vercel/Cloudflare deploy, Pro licensing with every entitlement gate and the AuthModal license tab, and supersede the M23 daemon-served share links.

## Capabilities

### New Capabilities

- `static-share-export`: v3 layout, visibility levels, sealed encryption and access codes, signing, static viewer, import and the share ledger.

### Modified Capabilities

- `commercial-pack-and-showcase`: import accepts v3; release verification replaces cloud-deploy checks with an export round trip.
- `licensing-and-auth-modal`: AuthModal keeps OAuth PKCE and Headless Server; license, trial, gates, license CLI and Pro white label are removed.
- `cloud-deploy`: every requirement is removed.

## Impact

- **New code:** `internal/share/`, `internal/httpapi/share_export.go`, `cmd/weft/share_cli.go`, `pkg/apitypes/share.go`, `studio/src/viewer/`, `studio/vite.viewer.config.ts` and the Studio share dialogs.
- **Removed code:** `internal/deploy/`, `internal/license/`, the deploy and license handlers, CLI commands and DTOs, the Studio deploy and license UI, and the Pro branches in six Studio call sites. The full list is in [design.md](design.md#11-removals).
- **Data:** Migration `014` adds `share_series`, `share_versions`, `share_codes` and `imported_shares`, and drops `deployments` (Migration `013` is owned by `prototype-playbook-studio`). `${WEFT_DATA}/license.json` and deploy entries in `provider_credentials.json` are ignored, never deleted. A new owner-only `creator_identity.json` holds the signing key.
- **Docs:** `sharing-and-export.md` and `share-format-v3.md` replace the deploy, licensing and monetization guides. README and the commercial strategy are rewritten for the open-source model.
- **Prerequisites:** M21–M24 (`742c464`) and Migration `012` are already merged on `main`. Commit the current working-tree `prototype-playbook-studio` work (which owns Migration `013`) first, and decide open question 1 in [design.md](design.md#open-questions) (which affects Lane C's file lease for M23 links).
