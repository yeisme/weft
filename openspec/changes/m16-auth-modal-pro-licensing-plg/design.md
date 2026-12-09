# M16 design

## Context and decisions

**Keep the first run local.** A fresh vault seeds `usr_local_owner` and `ws_default`. Studio can capture, organize, research, write and export without an account. The AuthModal opens only when the creator chooses Account, a gated action or an explicit sign-in action. Closing it never discards local work.

**Use one modal with three explicit paths.** The `OAuth PKCE` tab starts a provider flow with S256 state and keeps credentials in the owner-only store. The `Headless Server` tab accepts a server URL and pairing/session flow without implying that a cloud account is required. The `Offline Pro License` tab accepts a signed key, starts the local trial or displays status. The active tab and the gated feature are deep-linkable so a `402 PRO_REQUIRED` response can open the right path.

**Verify licenses locally.** A key is `WEFT-PRO.<payload>.<sig>`. The payload is canonical JSON encoded with base64url. The signature is an Ed25519 signature over the canonical payload bytes. The payload contains a stable `key_id`, `plan`, `edition`, `product`, `holder`, `seats`, `issued_at`, optional `expires_at` and optional feature claims. The verifier checks the product, plan, dates, key ID and signature before writing a normalized license record. It never stores a private key.

**Make trial state durable and monotonic.** The first `POST /api/v1/license/trial:start` writes `trial_started_at`, `trial_ends_at`, `trial_used` and the greatest observed wall-clock timestamp in the local license state. `trial_days_left` is an integer in `[0, 14]` calculated from the end timestamp. A clock earlier than the recorded maximum is treated as rollback. Rollback cannot extend the trial, and a malformed or conflicting state fails closed. Restarting the daemon and reissuing the request are idempotent.

**Gate optional value.** The five gates are `max_sync_peers`, `max_research_watches`, `max_workspaces`, `remote_acp` and `white_label_branding`. Free keeps the local core and reports limits of 2, 3, 1, false and false respectively. A gated request returns HTTP `402` with `error.code = "PRO_REQUIRED"` and `error.details.feature` set to the exact gate key. The entitlement mode is explicit through `WEFT_ENTITLEMENT_MODE=enforced|soft`. `enforced` blocks the optional operation. `soft` keeps the response and UI upgrade affordance consistent while allowing an operator to stage the policy for a deployment. Both modes preserve the same entitlement calculation and do not affect local core data access.

**Keep branding a project property.** Free showcase output includes a small `Built with Weft` attribution. Pro, Studio and Team can set `hide_branding` and `custom_footer` on a project. When `hide_branding` is true, the custom footer replaces the default attribution. Empty custom text falls back to the default footer. The storefront renderer escapes custom text and never treats it as HTML.

## API and storage contracts

Migration `010` creates `identity_claims` with a unique provider subject and an idempotency key, and adds nullable `hide_branding` and `custom_footer` columns to `creator_projects`. The migration has matching up and down scripts and preserves all existing project rows.

`POST /api/v1/auth/claim-local` accepts the authenticated external identity and an idempotency key. It runs the identity lookup, local-owner transition and claim insert in one transaction. A retry with the same key returns the original claim result. A request that still targets `usr_local_owner` without a claimable external identity returns `400 INVALID_ARGUMENT`.

`GET /api/v1/license/status` returns `tier`, `source`, `pro_active`, `trial_active`, `trial_days_left`, `trial_used`, `entitlement_mode`, `limits`, `usage` and an optional public `license` summary. `POST /api/v1/license/trial:start` returns the same shape. Activation accepts a license key and returns the normalized public summary. No endpoint returns private key material.

## Recovery and rotation

Back up the vault and the owner-only license file before migration. To rotate `WEFT_LICENSE_PUBKEY`, publish a new public key, keep the previous key available during the overlap window, issue new keys with a new `key_id`, then remove the old key after all active perpetual licenses are reissued or explicitly grandfathered. Rotation never requires reissuing a private key to a buyer. A rejected signature, expired key or tampered payload leaves the last valid license state unchanged.

## Acceptance

Verify Free limits and all five `PRO_REQUIRED` details, a 14-day trial unlock, a white-label showcase and a clean reset. Run the offline CLI keygen, issue, activate, status and tamper rejection flow in an isolated data directory. Verify `claim-local` validation, Migration `010` tables and columns, schema 10 diagnostics, shell syntax and host-path hygiene. [Operator guide](../../../docs/licensing-and-auth-modal.md) · [Commercial strategy](../../../docs/open-ecosystem-and-commercial-strategy.md)
