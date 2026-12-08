# v1.0 release tasks

Check an item after its owning lane supplies the stated evidence. Source comparison for this documentation branch uses `4ec6e6b` plus the frozen M9 contract and the commercial implementation worktrees.

## 1. Backend and packaging

- [x] 1.1 Compare Go and Studio audit/import DTOs. Exercise empty and mixed-privacy projects, invalid schemes, empty checkout and all supported currencies.
- [x] 1.2 Export a project with a private item, then import in a fresh vault and a vault with a duplicate. Verify object hashes, rewritten references, exact role/position, cover and derived media.
- [x] 1.3 Verify standalone HTML with eligible cover, bounded thumbnails, palette, escaped notes, license tiers and HTTPS CTA. Assert preview and download headers.
- [x] 1.4 Build v1.0.0 embedded CLI, app bundle, tarball and macOS DMG. Verify version, checksum, inside-out signing plan and optional notarization path.

## 2. Spec and documentation

- [x] 2.1 Replace obsolete change material with five living capability specs and a spec-driven commercial release delta.
- [x] 2.2 Publish README, release history and guides for architecture, query syntax, CLI/MCP, monetization and desktop packaging.
- [x] 2.3 Check commands, flags, routes, fields and tool schemas against source. Attribute benchmarks to the measured builds and identify M9-only behavior.
- [x] 2.4 Validate the OpenSpec package, all relative documentation links, the retired-term scan and documentation-only path scope.

## 3. Frontend UX

- [x] 3.1 Exercise live palette results for assets, tags, projects and Smart Folders. Verify arrow/Enter navigation and query saving.
- [x] 3.2 Drag an asset to a manual folder, select a Build cover, promote to Monetize and rate/navigate assets in Quick Look.
- [x] 3.3 Inspect audit and excluded items, edit checkout/currency, record one sale and download the storefront in both locales.

## 4. Release verification

- [x] 4.1 On the integrated tree, run `CGO_ENABLED=0` Go checks, Studio lint/typecheck/test/build and `bash scripts/release-verify.sh`. Record real results for starter → audit → HTML → export → fresh CLI import.
- [x] 4.2 Compare Go/TypeScript wire fields, CLI flags and the ten MCP tools with the shipping binaries. Check clean-machine packaging and the source path scan.
- [x] 4.3 Verify core LOC ≤45,500, desktop entry ≤150 lines, non-test TSX ≤400 lines, no native select controls, sandbox isolation, HTTPS-only checkout and en/zh-CN key parity.
- [x] 4.4 Inspect real Chromium at 1440×900 in light and dark modes. Check final buyer journey, signature/ticket where applicable and release artifacts before marking v1.0.0 released.
