#!/usr/bin/env bash
# stage-ui.sh builds the Weft Studio SPA (studio/dist) and stages it into
# internal/webui/dist/ (preserving .gitkeep) for single-binary //go:embed builds,
# then verifies `CGO_ENABLED=0 go build ./cmd/weft`.
#
# Usage:
#   scripts/stage-ui.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEFT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
STUDIO_DIR="${WEFT_ROOT}/studio"
DIST_SRC="${STUDIO_DIR}/dist"
DIST_DST="${WEFT_ROOT}/internal/webui/dist"

if ! command -v bun >/dev/null 2>&1; then
  echo "ERROR: bun is required to build studio/ assets" >&2
  exit 1
fi

if [[ ! -d "${STUDIO_DIR}/node_modules" ]]; then
  echo "[stage-ui] installing studio dependencies..."
  (cd "${STUDIO_DIR}" && bun install --frozen-lockfile)
fi

echo "[stage-ui] building studio/..."
(cd "${STUDIO_DIR}" && bun run build)

if [[ ! -f "${DIST_SRC}/index.html" ]]; then
  echo "ERROR: expected built ${DIST_SRC}/index.html not found" >&2
  exit 1
fi

echo "[stage-ui] staging studio/dist -> internal/webui/dist (preserving .gitkeep)..."
mkdir -p "${DIST_DST}"
touch "${DIST_DST}/.gitkeep"
find "${DIST_DST}" -mindepth 1 ! -name '.gitkeep' -exec rm -rf {} +
cp -R "${DIST_SRC}/." "${DIST_DST}/"

echo "[stage-ui] verifying CGO_ENABLED=0 go build ./cmd/weft..."
TMP_BIN="$(mktemp "${TMPDIR:-/tmp}/weft-stage-build.XXXXXX")"
trap 'rm -f "${TMP_BIN}"' EXIT
(cd "${WEFT_ROOT}" && CGO_ENABLED=0 go build -o "${TMP_BIN}" ./cmd/weft)

echo "PASS: staged studio/dist into internal/webui/dist and verified go build ./cmd/weft"
