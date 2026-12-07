# Deliver a project to a buyer

The buyer receives a `.weftpack` to import. The public sees a standalone product page. The checkout provider handles payment and fulfillment. Build and export work at the M8 base. The audit, enhanced HTML download and import fidelity below describe the M9 release contract. [Commercial capability](../openspec/specs/commercial-pack-and-showcase/spec.md)

## 1. Build the kit

In Build, create a project with a title, a short buyer-facing summary and a Markdown blueprint. Link assets as `inspiration`, `prototype`, `deliverable` or `pack_item`. Link order uses a numeric `position`. Refer to a linked asset in the document with `weft://asset/<id>`. Make the cover an image you have the right to distribute.

The project stages are `idea`, `building`, `realized` and `monetized`. Promote a finished blueprint to Realize, then prepare its offer in Monetize. The API action is `POST /api/v1/projects/{id}:promote` with `stage` and optional `cascade_assets`. Asset stage changes are explicit. Link an individual item via `POST /api/v1/projects/{id}/assets` with `asset_id`, `role` and `position`.

Choose a `license_tier` (`private`, `free`, `paid` or `commercial`). Store monetary values in minor units, e.g. `price_cents: 4900` for USD 49.00. Use `PATCH /api/v1/projects/{id}` for the summary, `cover_asset_id`, price, currency and checkout link (`showcase_url`). M9 accepts a trimmed HTTPS URL with a host or an empty string to clear it. Invalid nonempty URLs yield 400 `INVALID_ARGUMENT`. Supported normalized currencies are USD, CNY and EUR, with USD the default. `sales_count` and `revenue_cents` are recorded figures. After a completed order, use the M9 record-sale control to add one sale and its unit price to revenue, then reconcile the totals with the payment provider.

## 2. Read the privacy audit

On M9, inspect `GET /api/v1/projects/{id}/pack-audit` before exporting. The response describes a **public** pack. A linked asset is excluded if its rights are `user-private` or its sensitivity is anything other than `normal`. Check every excluded item, including the selected cover. An excluded reference can leave a gap in the narrative.

| Response fields | How to use them |
| --- | --- |
| `project_id`, `eligible_count`, `skipped_private_count` | Confirm the project, exportable items and excluded count. |
| `total_bytes` | Sum of eligible asset sizes. Archive headers and manifest add overhead. |
| `has_cover`, `has_summary`, `has_checkout_url` | Check cover eligibility, buyer-facing copy and an HTTPS checkout separately. |
| `ready_to_ship` | True when `eligible_count > 0 && has_summary`. A missing checkout or cover can still leave this true. |
| `warnings`, `items` | Always arrays, including when empty. Each item has `asset_id`, `title`, `role`, `media_kind`, `size_bytes`, `excluded` and optional `reason`. |

Read the blueprint as the buyer will read it. Filtering assets cannot decide whether an original paragraph, a license description or the content of an eligible file is suitable for publication.

## 3. Export and verify the archive

Set `PROJECT_ID` to the actual project ID (available from `weft mcp call weft_project_get --args '{}'`), then run:

```sh
weft pack export --project "$PROJECT_ID" -o editorial-kit.weftpack --json
unzip -l editorial-kit.weftpack
unzip -p editorial-kit.weftpack manifest.json
weft pack import editorial-kit.weftpack --dry-run --json
```

Keep `--include-private` off for a public product. Omitting both `--project` and `--collection` selects the entire vault. Studio's project export calls `POST /api/v1/projects/{id}:export-pack` and returns an `application/zip` attachment.

A `weft.pack.v2` file is a ZIP using the **Store** method for both manifest and objects. It contains:

```text
manifest.json
objects/sha256/<first-two-hex>/<next-two-hex>/<full-64-hex-sha256>
```

The manifest requires `schema`, `exported_at` and `assets`. Optional `projects`, `collections` and `blobs` describe the relationships and media. An asset's `blob_sha256` addresses its original bytes. Repeated references share an object. Project links carry the source asset ID, role and position. The importer also accepts `weft.pack.v1`.

Dry-run reads the ZIP, rejects unsafe paths, bounds the manifest at 32 MiB, validates its metadata and recalculates SHA-256 for object entries. Check `schema`, `dry_run`, `blobs_verified`, `imported`, `deduplicated`, `projects_imported` and any `issues`. A checksum mismatch fails verification. Checksums establish byte integrity. Publisher identity and license rights require separate evidence.

## 4. Test the buyer's import

Test with a separate vault so an original asset cannot accidentally satisfy a broken blueprint link. Real import can initialize a new vault.

```sh
buyer_data="$(mktemp -d)"
WEFT_DATA="$buyer_data" weft pack import editorial-kit.weftpack --json
WEFT_DATA="$buyer_data" weft up
```

Open the imported project. Follow an asset link, inspect the cover, verify link order and roles, and open an image preview. The M9 importer maps each source ID to an existing same-content asset or a newly allocated ID, remaps the cover, and rewrites `weft://asset/<oldID>` in `markdown_doc`. Duplicate occurrences each count when changed. `asset_id_map` records source-to-destination IDs. The additive `rewritten_refs` count may be omitted when zero. New supported image blobs receive derived media. In the M8 base the importer loses role/order and leaves document IDs unchanged. Use an M9 importer for this fidelity check.

For an already-running Studio use `POST /api/v1/packs:import` with a multipart `file` field. The preview parameter is `dry_run=true`. The server rehydrates its index after a real import. [Pack format and import](../internal/vault/pack/pack.go) · [Project API](../internal/httpapi/projects_changes.go)

## 5. Publish the storefront

1. Create the product and upload the buyer-tested archive at Gumroad, Lemon Squeezy or Polar. Copy the provider's HTTPS checkout link into the project's `showcase_url`. Check currency, price, license and fulfillment at that destination.
2. Preview `GET /api/v1/projects/{id}/showcase.html`. M9 renders escaped headings, lists and paragraphs, resolves eligible asset references to titles, and shows license/pricing details. Eligible JPEG, PNG or SVG media can appear as a cover and up to eight data-URI thumbnails. The per-image cap is 160 KiB and the total embed budget is 768 KiB. A swatch bar uses available image palettes. An HTTPS link enables the checkout CTA.
3. Download via `GET /api/v1/projects/{id}/showcase.html?download=1` (`true` also works). Save the returned `<slug>-storefront.html` as `index.html` in a clean publish directory. Open it without Studio to check the page and thumbnails. Keep the paid pack with the fulfillment provider.
4. On **Cloudflare Pages**, upload that directory as a static deployment. On **Netlify**, deploy the directory as the publish folder. On **Vercel**, deploy a static project with that directory as the output. Each host serves the exported HTML without a running Weft backend. No provider credentials belong in these files.
5. Test the public URL in a fresh browser and follow the CTA to the expected product. The local preview response sets `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:`, `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`. HTTP headers do not travel with a downloaded file. Configure headers at the host. A strict sandbox blocks new-window checkout navigation; if retaining it for the hosted preview, place a checkout link in the surrounding host page outside the sandbox.

The M8 preview is text-only and can list private linked items. Generate the public page with the M9 exporter. [Storefront and privacy scenarios](../openspec/changes/m9-commercial-v1-release/specs/commercial-pack-and-showcase/spec.md)
