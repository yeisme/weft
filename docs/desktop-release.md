# Build and verify a desktop release

Use the repository root for these commands. The CLI module declares Go 1.26 and the desktop module declares Go 1.27.1 (MyGo). For the full release, use Go 1.27.1 or newer, Bun, Node and the platform packaging tools. All Go builds and tests MUST run with `CGO_ENABLED=0` and without `-race`.

## Build the single binary

```sh
export CGO_ENABLED=0
bash scripts/stage-ui.sh
mkdir -p bin
go build -trimpath -o bin/weft ./cmd/weft
bin/weft --version
bin/weft up
```

The staging script installs locked Studio dependencies when needed, runs the Studio build, checks for `studio/dist/index.html` and copies the built assets into `internal/webui/dist` for Go embedding. It verifies compilation to a temporary path. The separate `go build` above produces the binary to keep. Open Studio, switch across themes (`light`, `dark`, `sage`, `sand`) and load the localized starter workspace to verify the actual embedded application. [Staging script](../scripts/stage-ui.sh) · [Embedded UI](../internal/webui/webui.go)

## Package a release (`v1.0.0` / `v1.1.0`)

Copy `go.work.example` to `go.work` to select the root and desktop modules together. Build the Studio distribution first so both the MyGo renderer and the CLI's embedded UI carry the exact same assets. Accepted targets are `darwin/arm64`, `darwin/amd64`, `linux/amd64`, `linux/arm64` and `windows/amd64`. These examples target Apple silicon for `1.1.0`:

```sh
node desktop/build.mjs --bundle --target darwin/arm64 --version 1.1.0
node desktop/build.mjs --bundle --dmg --target darwin/arm64 --version 1.1.0
node desktop/build.mjs --tarball --target darwin/arm64 --version 1.1.0
```

| Output under `desktop/dist/` | Contents |
| --- | --- |
| `weft-desktop-darwin-arm64/Weft.app` | `Contents/MacOS/weft-desktop`, `Contents/Resources/bin/weft` and versioned `Info.plist`. |
| `Weft-1.1.0-arm64.dmg` | macOS disk image built by `hdiutil` from the bundle. `--dmg` requires `--bundle` and a macOS target on macOS. |
| `weft-1.1.0-darwin-arm64.tar.gz` | Standalone `weft` binary and `SHA256SUMS`. |

`--prepare` stages the renderer separately. `--dry-run-sign` prints the inside-out signing plan and exits. [Build driver](../desktop/build.mjs)

## Sign from the inside out

On the release Mac, use a Developer ID Application identity and, for notarization, an existing notarytool keychain profile. Review the ordered plan before using signing credentials.

```sh
node desktop/build.mjs --dry-run-sign --target darwin/arm64
node desktop/build.mjs --bundle --dmg --target darwin/arm64 --version 1.1.0 \
  --sign "$WEFT_SIGN_IDENTITY" --notarize-profile "$WEFT_NOTARIZE_PROFILE"
```

1. Sign the bundled CLI, then `weft-desktop`, then the outer `Weft.app` with hardened runtime and timestamp. Supply `--entitlements <plist>` when the desktop executable and bundle require them. Recursive `--deep` signing is excluded.
2. With a notarization profile, the driver archives the signed app using `ditto`, submits it through `xcrun notarytool submit` and waits. `--notarize-keychain <path>` selects a specific keychain. It staples the accepted ticket to the app.
3. The driver verifies the bundle with `codesign --verify --strict --verbose=2` before creating the requested disk image. A signing-plan dry run is evidence of order only.

## Verify the artifacts and M10 gates

```sh
app=desktop/dist/weft-desktop-darwin-arm64/Weft.app
codesign --verify --strict --verbose=2 "$app"
xcrun stapler validate "$app"
hdiutil verify desktop/dist/Weft-1.1.0-arm64.dmg
archive=desktop/dist/weft-1.1.0-darwin-arm64.tar.gz
verify_dir="$(mktemp -d)"
tar -xzf "$archive" -C "$verify_dir"
(cd "$verify_dir" && shasum -a 256 -c SHA256SUMS && ./weft --version)
```

Launch the extracted binary with a fresh `WEFT_DATA`, open Studio, load the localized starter workspace and exercise a bilingual pack export/import. Build verification, signature verification, notarization and buyer import are separate release results.

### Automated release verification (`scripts/release-verify.sh`)

Run `bash scripts/release-verify.sh` from an integrated repository checkout. With `CGO_ENABLED=0` and zero `-race`, the script enforces:

1. **Structural and hygiene guards:**
   - zero retired packaging terms and zero absolute host home-path leaks in non-test source, scripts and documentation
   - `desktop/main.go <= 150` lines
   - every non-test `.tsx` file under `studio/src/` `<= 400` lines
   - `0` native `<select>` tags in non-test `.tsx`
   - `0` `allow-same-origin` directives in non-test source
2. **Go, desktop and MCP gates:** `go vet ./...`, `go test -count=1 ./...`, `go -C desktop vet|test|build`, `node desktop/build.mjs --dry-run-sign` and an exact catalog match against `internal/mcpserver/testdata/tools.golden`.
3. **Live isolated loopback daemon checks (portable temp `WEFT_DATA`):**
   - Localized Chinese starter seed (`POST /api/v1/vault/starter:seed?locale=zh-CN`) plus verified counterpart `en` records in `content_translations`
   - Lossless translation run (`POST /api/v1/translate:run`) preserving fenced code blocks and `weft://asset/<id>` URIs with zero residual `[[WEFT_KEEP_` placeholders
   - Pack privacy audit (`GET /api/v1/projects/{id}/pack-audit`), default `showcase.html` and bilingual `showcase.html?locale=bilingual` (verifying `中 / EN` toggle markup, `nosniff` and sandbox CSP without `allow-same-origin`)
   - ACP agent listing via both `GET /api/v1/acp/agents` and `weft agent list`
   - Dynamic automation rules listing (`GET /api/v1/engine/rules`) and non-mutating dry-run (`POST /api/v1/engine/rules/{id}:test`)
   - Tags visual preview payload (`GET /api/v1/tags` returning `preview_assets`) and localized insights co-occurrence (`GET /api/v1/insights?locale=zh-CN`)
   - Public `.weftpack` export and fresh buyer vault `weft pack import --json`, verifying rewritten `weft://asset/<id>` references and imported translations in SQLite

Pair the automated script with `cd studio && npm run typecheck && npm test && npm run build` and `1440×900` visual QA across all four themes (`light`, `dark`, `sage`, `sand`) in `zh-CN` and `en`. See the [M10 acceptance checklist](../openspec/changes/archive/2026-12-15-m10-flagship-craft-acp-bilingual/tasks.md) and the [M9 release record](../openspec/changes/archive/2026-12-15-m9-commercial-v1-release/tasks.md).
