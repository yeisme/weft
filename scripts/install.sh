#!/usr/bin/env bash
# One-line installer for Weft CLI & Studio single binary from GitHub Releases.
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/yeisme/weft/main/scripts/install.sh | sh
#   WEFT_VERSION=v1.8.0 WEFT_INSTALL_DIR=~/.local/bin bash scripts/install.sh

set -euo pipefail

REPO="${WEFT_REPO:-yeisme/weft}"
VERSION="${WEFT_VERSION:-latest}"
INSTALL_DIR="${WEFT_INSTALL_DIR:-/usr/local/bin}"

detect_os() {
  case "$(uname -s)" in
    Darwin) echo "darwin" ;;
    Linux) echo "linux" ;;
    *) echo "ERROR: unsupported OS $(uname -s)" >&2; exit 1 ;;
  esac
}

detect_arch() {
  case "$(uname -m)" in
    arm64|aarch64) echo "arm64" ;;
    x86_64|amd64) echo "amd64" ;;
    *) echo "ERROR: unsupported architecture $(uname -m)" >&2; exit 1 ;;
  esac
}

OS="$(detect_os)"
ARCH="$(detect_arch)"

if [[ "${VERSION}" == "latest" ]]; then
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
else
  BASE_URL="https://github.com/${REPO}/releases/download/${VERSION}"
fi

ARCHIVE="weft_${OS}_${ARCH}.tar.gz"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/weft-install.XXXXXX")"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "[weft] downloading ${ARCHIVE} from ${BASE_URL}..."
curl -fsSL "${BASE_URL}/${ARCHIVE}" -o "${TMP_DIR}/${ARCHIVE}"
curl -fsSL "${BASE_URL}/SHA256SUMS.txt" -o "${TMP_DIR}/SHA256SUMS.txt"

EXPECTED_SHA="$(awk -v f="${ARCHIVE}" '$2 == f || $2 == "*"f { print $1; exit }' "${TMP_DIR}/SHA256SUMS.txt")"
if [[ -z "${EXPECTED_SHA}" ]]; then
  echo "ERROR: checksum entry for ${ARCHIVE} not found in SHA256SUMS.txt" >&2
  exit 1
fi

if command -v shasum >/dev/null 2>&1; then
  ACTUAL_SHA="$(shasum -a 256 "${TMP_DIR}/${ARCHIVE}" | awk '{print $1}')"
elif command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA="$(sha256sum "${TMP_DIR}/${ARCHIVE}" | awk '{print $1}')"
else
  echo "ERROR: shasum or sha256sum is required to verify download integrity" >&2
  exit 1
fi

if [[ "${EXPECTED_SHA}" != "${ACTUAL_SHA}" ]]; then
  echo "ERROR: checksum mismatch for ${ARCHIVE} (expected ${EXPECTED_SHA}, got ${ACTUAL_SHA})" >&2
  exit 1
fi

tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "${TMP_DIR}"
if [[ ! -f "${TMP_DIR}/weft" ]]; then
  echo "ERROR: extracted archive does not contain weft binary" >&2
  exit 1
fi

if [[ ! -d "${INSTALL_DIR}" ]]; then
  mkdir -p "${INSTALL_DIR}" 2>/dev/null || sudo mkdir -p "${INSTALL_DIR}"
fi

if [[ -w "${INSTALL_DIR}" ]]; then
  install -m 0755 "${TMP_DIR}/weft" "${INSTALL_DIR}/weft"
else
  echo "[weft] elevated permissions required to install into ${INSTALL_DIR}"
  sudo install -m 0755 "${TMP_DIR}/weft" "${INSTALL_DIR}/weft"
fi

echo "[weft] installed $("${INSTALL_DIR}/weft" version) to ${INSTALL_DIR}/weft"
echo "[weft] run 'weft up' to launch Weft Studio locally."
