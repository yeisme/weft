# M16 acceptance

## 1. Auth, licensing and storage

- [ ] 1.1 Keep a fresh vault fully usable as `usr_local_owner` without login and expose the on-demand three-tab `AuthModal`.
- [ ] 1.2 Implement OAuth PKCE, Headless Server pairing and Offline Pro License paths with owner-only credential handling.
- [ ] 1.3 Add Ed25519 payload verification, public-key rotation, durable `0600` license state and explicit `WEFT_ENTITLEMENT_MODE` handling.
- [ ] 1.4 Implement the 14-day trial, one-use marker, integer days-left response and clock-rollback guard across restart and retry.
- [ ] 1.5 Implement all five entitlement gates with stable limits and `402 PRO_REQUIRED` details.
- [ ] 1.6 Add atomic idempotent `POST /api/v1/auth/claim-local` and Migration `010` up/down coverage.

## 2. Studio and storefront

- [ ] 2.1 Open AuthModal from account, gated actions and explicit sign-in without losing local work. Preserve the selected tab and gated feature.
- [ ] 2.2 Show Free limits, trial status and Pro activation state with human-readable copy in both supported locales.
- [ ] 2.3 Render Free `Built with Weft` attribution and Pro `hide_branding` plus escaped `custom_footer` behavior in standalone showcase output.

## 3. CLI and operations

- [ ] 3.1 Ship `weft license keygen`, `issue`, `activate`, `trial` and `status` with `--json`, offline operation and non-zero tamper rejection.
- [ ] 3.2 Document `WEFT_LICENSE_PUBKEY`, key rotation, `WEFT_ENTITLEMENT_MODE`, `${WEFT_DATA}/license.json`, API contracts and recovery.
- [ ] 3.3 Publish the commercial/GTM playbook, update the `.weftpack` monetization guide, README and v1.6.0 changelog.

## 4. Release verification

- [ ] 4.1 Update doctor assertions to schema 10, valid license tiers and integer `trial_days_left`.
- [ ] 4.2 Add 4w Free entitlement, trial unlock, Remote ACP unlock and storefront white-label checks before the existing enrollment gate.
- [ ] 4.3 Add 4v offline license CLI activation, file-mode and tamper checks.
- [ ] 4.4 Add 4x claim-local validation and read-only Migration `010` table/column checks.
- [ ] 4.5 Run `bash -n scripts/release-verify.sh`, compile every embedded Python block and grep the leased files for zero machine-specific host paths and private secrets.
