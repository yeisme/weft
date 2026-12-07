# Build and verify a desktop release

Use the repository root for these commands. The CLI module declares Go 1.26. The desktop module declares Go 1.27.1 and uses MyGo. For the full release, use Go 1.27.1 or newer, Bun, Node and the platform packaging tools. The M9 packaging commands below target a checkout containing the commercial backend changes. The M8 base contains the single-binary staging script and signing-plan generator.

## Build the single binary

```sh
export CGO_ENABLED=0
bash scripts/stage-ui.sh
mkdir -p bin
go build -trimpath -o bin/weft ./cmd/weft
bin/weft --version
bin/weft up
```

The staging script installs locked Studio dependencies when needed, runs the Studio build, checks for `studio/dist/index.html` and copies the built assets into `internal/webui/dist` for Go embedding. It verifies compilation to a temporary path. The separate `go build` above produces the binary to keep. Open Studio and load the starter workspace to check the actual embedded application. [Staging script](../scripts/stage-ui.sh) · [Embedded UI](../internal/webui/webui.go)

## Package v1.0.0

In a clean M9 checkout, copy `go.work.example` to `go.work` to select the root and desktop modules together. Build the Studio distribution first. The M9 packager uses it for the MyGo renderer and the CLI's embedded UI. The target argument is an OS/architecture pair. The accepted targets are `darwin/arm64`, `darwin/amd64`, `linux/amd64`, `linux/arm64` and `windows/amd64`. These examples use Apple silicon.

```sh
node desktop/build.mjs --bundle --target darwin/arm64 --version 1.0.0
node desktop/build.mjs --bundle --dmg --target darwin/arm64 --version 1.0.0
node desktop/build.mjs --tarball --target darwin/arm64 --version 1.0.0
```

| Output under `desktop/dist/` | Contents |
| --- | --- |
| `weft-desktop-darwin-arm64/Weft.app` | `Contents/MacOS/weft-desktop`, `Contents/Resources/bin/weft` and versioned `Info.plist`. |
| `Weft-1.0.0-arm64.dmg` | macOS disk image built by `hdiutil` from the bundle. `--dmg` requires `--bundle` and a macOS target on macOS. |
| `weft-1.0.0-darwin-arm64.tar.gz` | Standalone `weft` binary and `SHA256SUMS`. |

`--prepare` stages the renderer separately. `--dry-run-sign` prints the signing plan and exits. The M8 parser accepts `--bundle` and `--dry-run-sign`. Its bundle pipeline predates the clean M9 layout. [Build driver](../desktop/build.mjs)

## Sign from the inside out

On the release Mac, use a Developer ID Application identity and, for notarization, an existing notarytool keychain profile. Review the ordered plan before using signing credentials.

```sh
node desktop/build.mjs --dry-run-sign --target darwin/arm64
node desktop/build.mjs --bundle --dmg --target darwin/arm64 --version 1.0.0 \
  --sign "$WEFT_SIGN_IDENTITY" --notarize-profile "$WEFT_NOTARIZE_PROFILE"
```

1. Sign the bundled CLI, then `weft-desktop`, then the outer `Weft.app` with hardened runtime and timestamp. Supply `--entitlements <plist>` when the desktop executable and bundle require them. Recursive `--deep` signing is excluded.
2. With a notarization profile, the driver archives the signed app using `ditto`, submits it through `xcrun notarytool submit` and waits. `--notarize-keychain <path>` selects a specific keychain. It staples the accepted ticket to the app.
3. The driver verifies the bundle with `codesign --verify --strict --verbose=2` before creating the requested disk image. A signing-plan dry run is evidence of order only.

## Verify the artifacts

```sh
app=desktop/dist/weft-desktop-darwin-arm64/Weft.app
codesign --verify --strict --verbose=2 "$app"
xcrun stapler validate "$app"
hdiutil verify desktop/dist/Weft-1.0.0-arm64.dmg
archive=desktop/dist/weft-1.0.0-darwin-arm64.tar.gz
verify_dir="$(mktemp -d)"
tar -xzf "$archive" -C "$verify_dir"
(cd "$verify_dir" && shasum -a 256 -c SHA256SUMS && ./weft --version)
```

Use ticket validation on the notarized app. Launch the extracted binary with a fresh `WEFT_DATA`, open Studio, load the starter and exercise a pack export/import. Build verification, signature verification, notarization and a successful buyer import are separate release results.

The M9 release gate is `bash scripts/release-verify.sh` from the integrated checkout. It runs root and desktop Go checks with `CGO_ENABLED=0`, builds the binaries, prints the signing plan and checks the ten-tool catalog. It starts an isolated loopback daemon, seeds the starter kit, probes audit and showcase, exports the public pack and verifies rewritten links after a fresh CLI import. Wire parity, archive inspection and Studio light/dark at 1440×900 are additional integration checks. The active [release checklist](../openspec/changes/m9-commercial-v1-release/tasks.md) records which steps still need evidence.
