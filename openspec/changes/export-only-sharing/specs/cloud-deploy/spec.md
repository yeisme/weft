## REMOVED Requirements

### Requirement: Dual-channel Vercel and Cloudflare auth with zero plaintext leakage

**Reason**: Weft no longer integrates with hosting providers; sharing ends at exported files.
**Migration**: Export with `weft share export --out DIR` and upload the folder with the host's own tools. Tokens left in `provider_credentials.json` are ignored, and the owner may delete them.

### Requirement: Offline static deploy ZIP for single packs and bilingual Creator Hubs

**Reason**: The `weft.pack.v3` export is itself a static site, so a separate deploy bundle is redundant.
**Migration**: Use `weft share export --zip FILE` or `--out DIR`. Multi-project share pages are a follow-up change.

### Requirement: One-click cloud deployment, SSE progress, history and `showcase_url` writeback

**Reason**: Weft performs no uploads.
**Migration**: Record where a share was published with `weft share link SERIES --site-url URL`.

### Requirement: Monetize Cloud Deploy UI integration

**Reason**: The Monetize page becomes the Share page, with no provider integrations.
**Migration**: Use the share dialog and the `UPLOAD.md` generated with every export.
