# M16 · AuthModal, Pro licensing and product-led growth

## Why

Weft's local-first workflow should remain useful before a creator creates an account. Commercial features need a verifiable offline license, a short trial and clear upgrade paths without turning the vault into a hosted-auth dependency. Storefront attribution should be respectful for Free users and removable by Pro creators.

## What Changes

- Keep the Free core usable with zero login and make the three-tab `AuthModal` available on demand for OAuth PKCE, a headless-server connection and an offline Ed25519 Pro license.
- Add a local 14-day trial with a persisted clock-rollback guard, five structured Pro entitlement gates and a stable `402 PRO_REQUIRED` response.
- Add atomic, idempotent local identity claiming at `POST /api/v1/auth/claim-local` and Migration `010` for identity claims and storefront branding fields.
- Add offline `weft license` key generation, issuance, activation, trial and status commands with owner-only license state.
- Give Free storefronts a restrained `Built with Weft` footer. Let Pro and higher tiers set `hide_branding` and `custom_footer`.
- Document the Obsidian × Raycast commercial model, `.weftpack` and MCP ecosystem, licensing operations and the product-led growth loop.

## Capabilities

### New Capabilities

- `licensing-and-auth-modal` — local identity, on-demand authentication, signed licenses, trial state, entitlement limits, claim-local and branding controls.
- `open-ecosystem-and-commercial-strategy` — open pack, MCP and Skill ecosystem with a closed high-craft desktop and Studio core, pricing, fulfillment and GTM operations.

### Modified Capabilities

- `identity-and-workspaces` — local ownership can be claimed atomically after an authenticated identity is available.
- `commercial-pack-and-showcase` — storefront attribution and Pro white-label fields are persisted and rendered.
- `vault-and-bitset-index` — Migration `010`, license diagnostics and entitlement-aware limits.
- `runtime-and-sync` — Free and Pro limits are reported consistently by embedded and headless runtimes.

## Impact

Migration `010` is additive for existing vaults. Existing local owners remain usable without a provider login. The license verifier is local and deterministic, so an offline activation does not create a cloud authorization dependency. Release verification adds the Free gate, trial unlock, white-label reset, CLI tamper rejection, claim validation and SQLite migration checks. [Design](design.md) · [Acceptance tasks](tasks.md)
