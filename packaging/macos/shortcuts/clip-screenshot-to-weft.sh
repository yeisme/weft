#!/usr/bin/env bash
# Weft Companion — macOS Shortcuts Recipe: "Screenshot Region to Weft"
# Triggers interactive macOS region screenshot and ingests directly into Weft Vault.
# Pressing Esc during selection exits cleanly with status 0 (no error notification).
#
# Optional environment overrides:
#   WEFT_BIN     Path to weft CLI binary
#   WEFT_TAGS    Comma-separated tags (default: "shortcuts,screenshot")
#   WEFT_FOLDER  Target folder name or collection ID (optional)
#   WEFT_NOTIFY  Set to "0" to silence notifications (default: "1")

set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

notify() {
  local title="$1"
  local message="$2"
  if [[ "${WEFT_NOTIFY:-1}" == "0" ]]; then
    return 0
  fi
  if command -v osascript >/dev/null 2>&1; then
    /usr/bin/osascript - "$title" "$message" <<'APPLESCRIPT' >/dev/null 2>&1 || true
on run argv
  display notification (item 2 of argv) with title (item 1 of argv)
end run
APPLESCRIPT
  fi
}

resolve_weft_bin() {
  if [[ -n "${WEFT_BIN:-}" && -x "${WEFT_BIN}" ]]; then
    printf '%s\n' "$WEFT_BIN"
    return 0
  fi
  command -v weft 2>/dev/null || return 1
}

TAGS="${WEFT_TAGS:-shortcuts,screenshot}"
FOLDER="${WEFT_FOLDER:-}"
WEFT_CMD="$(resolve_weft_bin || true)"

if [[ -z "$WEFT_CMD" ]]; then
  notify "Weft" "weft CLI not found. Install via Homebrew or add weft to PATH."
  echo "error: weft CLI not found in PATH" >&2
  exit 127
fi

# 1. Preferred Wave 3 CLI path: `weft clip --screenshot`
if "$WEFT_CMD" clip --help >/dev/null 2>&1; then
  clip_args=(clip --screenshot --tags "$TAGS")
  if [[ -n "$FOLDER" ]]; then
    clip_args+=(--folder "$FOLDER")
  fi
  if "$WEFT_CMD" "${clip_args[@]}" >/dev/null; then
    notify "Screenshot Saved to Weft" "Captured region via weft clip"
    exit 0
  fi
fi

# 2. Native macOS screencapture + `weft capture file`
tmp_png="$(mktemp "${TMPDIR:-/tmp}/weft-shot-XXXXXX.png")"
cleanup() { rm -f "$tmp_png"; }
trap cleanup EXIT

# -i interactive, -s selection mode, -x silent shutter
if ! /usr/sbin/screencapture -i -s -x "$tmp_png"; then
  exit 0
fi

# User pressed Esc -> empty/missing file
if [[ ! -s "$tmp_png" ]]; then
  exit 0
fi

stamp="$(date '+%Y-%m-%d %H:%M:%S')"
cap_args=(capture file "$tmp_png" --tags "$TAGS" --stage spark --title "Screenshot $stamp")
if [[ -n "$FOLDER" ]]; then
  cap_args+=(--collection "$FOLDER")
fi

"$WEFT_CMD" "${cap_args[@]}" >/dev/null
notify "Screenshot Saved to Weft" "Screenshot $stamp"
