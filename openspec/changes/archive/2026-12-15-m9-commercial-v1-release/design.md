# M9 commercial release design

## Context

A project links originals in a creator's CAS by vault-local IDs. A buyer can already own an identical blob under another asset ID. A storefront may be deployed publicly while the source project contains private working material. Both boundaries require deliberate conversion.

## Goals

Preserve the blueprint after import, show what will ship, deliver a page independent of the daemon and reproduce the release artifacts. The archive schema and existing client operations remain compatible. Payment, order fulfillment and licensing agreements stay with the seller and their checkout provider.

## Decisions

1. **One public selection rule.** Exclude `rights == "user-private"` or `sensitivity != "normal"`. The archive exporter, read-only audit and storefront use the same decision, including for a separate cover. Audit details belong in the local UI. Public output must omit excluded content and identifying references.
2. **Map IDs before reconstructing the project.** Verify objects by SHA-256. Record source-to-destination IDs for both deduplicated and new assets. Rewrite complete blueprint reference tokens using that map, map the cover, then link assets with the manifest role and position. Generate derived media from verified bytes. Counting changed occurrences makes import fidelity observable.
3. **Render a file a static host can serve.** Bound embedded cover and thumbnail bytes, use a small palette and escape parsed text blocks. Resolve references to eligible titles. Revalidate checkout at render time so older stored records also pass the URL boundary. The page needs neither script nor calls back to the vault.
4. **Use the existing desktop and CLI entry points.** Build with `CGO_ENABLED=0`. Stage real Studio assets, bundle the CLI with MyGo, sign inner executables before the app and verify after optional notarization. A tarball carries the standalone binary. The release script exercises a fresh buyer vault.
5. **Keep one runtime query language.** Live navigation and saved folders use the same predicates as CLI/MCP search. Studio offers keyboard navigation, folder drops and direct Build-to-Monetize actions without translating expressions into a second dialect.

## Wire contract

| Operation | Contract |
| --- | --- |
| `GET /api/v1/projects/{id}/pack-audit` | Read-only JSON. `project_id`, `eligible_count`, `skipped_private_count`, `total_bytes`, `has_cover`, `has_summary`, `has_checkout_url`, `ready_to_ship`, `warnings`, `items`. `ready_to_ship = eligible_count > 0 && has_summary`. Both arrays serialize as `[]` when empty. Items carry `asset_id`, `title`, `role`, `media_kind`, `size_bytes`, `excluded` and optional `reason`. |
| `PATCH /api/v1/projects/{id}` | Accept `title`, `summary`, `stage`, `markdown_doc`, `cover_asset_id`, `license_tier`, `price_cents`, `currency`, `sales_count`, `revenue_cents`, `showcase_url` and `tags`. Trim checkout input, permit empty or HTTPS with a host, return 400 `INVALID_ARGUMENT` on invalid input. Normalize currency to USD, CNY or EUR with USD default. |
| `GET /api/v1/projects/{id}/showcase.html` | HTML response with `nosniff`, `no-store` and `sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:` CSP. `download=1` or `download=true` adds an attachment disposition using `<slug>-storefront.html`. |
| `POST /api/v1/packs:import` / `weft pack import` | Accept existing archives. Add optional integer `rewritten_refs` to the import response alongside `asset_id_map`. Zero may be omitted. Keep roles and numeric positions on mapped links. |

The new audit fields have matching names and optionality in Go and Studio. Both sides also make `rewritten_refs` optional. Studio already permits missing baseline import counts, while the Go response emits those integer fields even at zero. Consumers can use the count when supplied by the server.

## Risks and verification

- Deduplication may map two different vault IDs to identical bytes. Test an existing destination asset, a new asset, repeated reference tokens, a fractional position and a separate cover.
- Public output can expose private titles in project links or notes. Exercise excluded cover/media and corresponding blueprint references. Verify escaped user text, bounded embeds, HTTPS-only CTAs and the exact response headers.
- Studio and Go DTOs can drift independently. Compare field names, optionality, array shapes and responses against the [commercial scenarios](specs/commercial-pack-and-showcase/spec.md).
- Package builds can pass with placeholder renderer assets. Launch the actual staged binary, load Studio and verify the imported kit on a clean vault. Keep local smoke, signing, notarization and public release acceptance independently observable.
