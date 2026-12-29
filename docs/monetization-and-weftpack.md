# Deliver a project to a buyer

> **Historical guide.** This document describes the earlier storefront and cloud-deploy workflow. The current delivery path is export-only sharing through [`sharing-and-export.md`](sharing-and-export.md), with public, unlisted, and sealed static archives.

The buyer receives a `.weftpack` archive to import. The public sees a standalone single-language or bilingual product page. Your checkout provider handles payment and fulfillment. [Commercial capability](../openspec/specs/commercial-pack-and-showcase/spec.md)

## Storefront attribution and branding

Free projects keep one quiet line, “Made with Weft”, at the foot of `showcase.html`. It is text, with no tracking script and no upload of project content. Local Free and Signed-in Free use the same attribution policy.

Any project can set `hide_branding: true` and a text `custom_footer` with `PATCH /api/v1/projects/{id}`. The renderer escapes the custom text and replaces the default footer when both fields are active. Reset with `hide_branding: false` and `custom_footer: ""` to restore the default attribution.

The public pack and storefront remain portable. Attribution is rendered at view time, while the `.weftpack` manifest preserves the project's license and branding fields for an eligible importer. Branding metadata is available to every local project and does not require an account or paid entitlement.

## 1. Build the kit

In Build, create a project with a title, a short buyer-facing summary and a Markdown blueprint. Link assets as `inspiration`, `prototype`, `deliverable` or `pack_item`. Link order uses a numeric `position`. Insert linked assets via `@` mention autocomplete (or the Linked Assets popover) to write readable **`@[Title](weft://asset/<id>)`** links—standalone lines render as visual preview cards in Studio, inline mentions render as thumbnail chips with hover Quick Look, and legacy bare `weft://asset/<id>` links remain 100% supported. Make the cover an image you have the right to distribute.

If you publish for both Chinese and English buyers, use `BilingualBar` (`Bilingual Split`) in `ProjectEditor` to maintain or translate the counterpart version in `content_translations`. `POST /api/v1/translate:run` preserves fenced code blocks, inline code, readable `@[Title](weft://asset|task|topic|module/<id>)` links, bare `weft://...` URIs, URLs, frontmatter keys and locked glossary terms using `[[WEFT_KEEP_N]]` placeholders. See [Bilingual content versioning and translation](bilingual-and-translation.md).

The project stages are `idea`, `building`, `realized` and `monetized`. Mark a finished document as ready in Build. It then stands under **Deliver → Works** (`/share`). The API action is `POST /api/v1/projects/{id}:promote` with `stage` and optional `cascade_assets`. Asset stage changes are explicit. Link an individual item via `POST /api/v1/projects/{id}/assets` with `asset_id`, `role` and `position`.

Choose a `license_tier` (`private`, `free`, `paid` or `commercial`). Store monetary values in minor units, e.g. `price_cents: 4900` for USD 49.00. Use `PATCH /api/v1/projects/{id}` for the summary, `cover_asset_id`, price, currency and checkout link (`showcase_url`). Checkout URLs accept a trimmed HTTPS URL with a host or an empty string to clear; invalid nonempty URLs return 400 `INVALID_ARGUMENT`. Supported normalized currencies are `USD`, `CNY` and `EUR` (`USD` default). `sales_count` and `revenue_cents` are locally recorded figures; reconcile them with your payment provider after recording completed orders.

## 2. Read the privacy audit

Inspect `GET /api/v1/projects/{id}/pack-audit` before exporting. The response describes a **public** pack. A linked asset is excluded if its rights are `user-private` or its sensitivity is anything other than `normal`. Check every excluded item, including the selected cover. An excluded reference can leave a gap in the narrative.

| Response fields | How to use them |
| --- | --- |
| `project_id`, `eligible_count`, `skipped_private_count` | Confirm the project, exportable items and excluded count. |
| `total_bytes` | Sum of eligible asset sizes. Archive headers and manifest add overhead. |
| `has_cover`, `has_summary`, `has_checkout_url` | Check cover eligibility, buyer-facing copy and an HTTPS checkout separately. |
| `ready_to_ship` | True when `eligible_count > 0 && has_summary`. A missing checkout or cover can still leave this true. |
| `warnings`, `items` | Always arrays, including when empty. Each item has `asset_id`, `title`, `role`, `media_kind`, `size_bytes`, `excluded` and optional `reason`. |

Read both primary and translated blueprints as the buyer will read them. Filtering assets cannot decide whether an original paragraph, a license description or the content of an eligible file is suitable for publication.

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

The manifest requires `schema`, `exported_at` and `assets`. Optional `projects`, `collections`, `blobs` and `translations` describe relationships, media and per-locale `content_translations` records for eligible items. An asset's `blob_sha256` addresses its original bytes; repeated references share one object. Project links carry the source asset ID, role and position. The importer also accepts `weft.pack.v1`.

Dry-run reads the ZIP, rejects unsafe paths, bounds the manifest at 32 MiB, validates its metadata and recalculates SHA-256 for object entries. Check `schema`, `dry_run`, `blobs_verified`, `imported`, `deduplicated`, `projects_imported` and any `issues`. A checksum mismatch fails verification. Checksums establish byte integrity; publisher identity and license rights require separate evidence.

## 4. Test the buyer's import

Test with a separate vault so an original asset cannot accidentally satisfy a broken blueprint link. Real import can initialize a new vault.

```sh
buyer_data="$(mktemp -d)"
WEFT_DATA="$buyer_data" weft pack import editorial-kit.weftpack --json
WEFT_DATA="$buyer_data" weft up
```

Open the imported project. Follow an asset link, inspect the cover, switch locales via `BilingualBar`, verify link order and roles, and open an image preview. The importer maps each source ID to an existing same-content asset or a newly allocated ID, remaps the cover, rewrites `weft://asset/<oldID>` inside both readable `@[Title](weft://asset/<oldID>)` links and legacy bare `weft://asset/<oldID>` references across primary and translated `markdown_doc` fields, and persists imported `translations` under the remapped entity IDs. Duplicate occurrences each count when changed. `asset_id_map` records source-to-destination IDs; `rewritten_refs` counts changed references. New supported image blobs receive derived media.

For an already-running Studio use `POST /api/v1/packs:import` with a multipart `file` field. The preview parameter is `dry_run=true`. The server rehydrates its index after a real import. [Pack format and import](../internal/vault/pack/pack.go) · [Project API](../internal/httpapi/projects_changes.go)

## 5. Publish the storefront (Chinese, English or Bilingual)

1. Create the product and upload the buyer-tested archive at Gumroad, Lemon Squeezy or Polar. Copy the provider's HTTPS checkout link into the project's `showcase_url`. Check currency, price, license and fulfillment at that destination.
2. Preview `GET /api/v1/projects/{id}/showcase.html?locale=zh-CN|en|bilingual` (directly or inside Studio's `StorefrontPreviewModal` with Desktop / 390px Mobile toggles):
   - `locale=zh-CN` renders localized Chinese product labels and copy.
   - `locale=en` renders English product labels and copy.
   - `locale=bilingual` embeds both Chinese and English content in one self-contained page with a header **`中 / EN` toggle** that switches title, summary, notes and UI labels without network requests.
   - The page is one column of large things and a few lines ([`internal/workpage`](../internal/workpage/workpage.go)): the cover (a tall one stands beside the words and is never cropped), the title and summary, the prices as a list with one button where there is an HTTPS address, the other pictures in rows of one height, the colours with their codes, the document, what files are inside, and how to open the pack. It follows the light or dark setting of the reader's computer.
   - The document is set as text: headings, lists, things to tick, tables, quotes, notes, code, links, footnotes, drawings and simple formulas. Blocks an Agent has drawn (figures, bars, comparisons, steps) become lists, tables and bars. Fields at the head of a document, components and comments are left out. Nothing in it runs: every piece of text is escaped first.
   - Pictures travel in the page: JPEG, PNG or SVG, at most 160 KiB each, a cover and eight more, 768 KiB together. While there is room the large previews are taken, small ones after that.
3. Publish under **Deliver → Publish** (`/share?tab=publish`), or from the `⋯` menu of a work, to push either a single bilingual pack storefront or a unified multi-pack **Creator Portfolio Hub** to **Vercel** or **Cloudflare Pages**—with automatic `showcase_url` writeback when a project deploy completes. With zero cloud accounts connected, export an offline deployment ZIP (`GET /api/v1/deploy/bundle.zip?target=hub|project&locale=bilingual` or `weft deploy bundle`) containing `index.html`, `vercel.json`, `wrangler.toml` and `README.deploy.md`. See [Deploy storefronts and Creator Hubs to Vercel and Cloudflare Pages](deploy-vercel-cloudflare.md).
4. Alternatively, download a single standalone file via `GET /api/v1/projects/{id}/showcase.html?locale=bilingual&download=1` (`true` also works). Save the returned `<slug>-storefront.html` as `index.html` in a clean publish directory and verify the language toggle, cover and thumbnails offline. Keep the paid `.weftpack` with your fulfillment provider.
5. Test the public URL in a fresh browser and follow the CTA to your checkout page. Local preview responses enforce `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` and a strict `sandbox` Content Security Policy with **zero `allow-same-origin`**. Configure security headers at your static host; note that a strict sandbox blocks new-window checkout navigation unless placed outside the sandbox on the hosting page.

See also: [Vercel and Cloudflare cloud deploy](deploy-vercel-cloudflare.md) · [Bilingual and translation](bilingual-and-translation.md) · [Commercial pack and showcase spec](../openspec/specs/commercial-pack-and-showcase/spec.md)
