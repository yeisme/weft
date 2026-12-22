#!/usr/bin/env bash
# Weft Companion — macOS Shortcuts Recipe: "Save Clipboard to Weft"
# Uses `weft clip --clipboard` when available, with automatic fallback to
# `weft capture` (PNG clipboard / URL / text spark) or `weft://capture` deep link.
#
# Optional environment overrides:
#   WEFT_BIN     Path to weft CLI binary
#   WEFT_TAGS    Comma-separated tags (default: "shortcuts,clipboard")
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

url_encode() {
  /usr/bin/python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"
}

TAGS="${WEFT_TAGS:-shortcuts,clipboard}"
FOLDER="${WEFT_FOLDER:-}"
WEFT_CMD="$(resolve_weft_bin || true)"

# 1. Preferred Wave 3 CLI path: `weft clip --clipboard`
if [[ -n "$WEFT_CMD" ]] && "$WEFT_CMD" clip --help >/dev/null 2>&1; then
  clip_args=(clip --clipboard --tags "$TAGS")
  if [[ -n "$FOLDER" ]]; then
    clip_args+=(--folder "$FOLDER")
  fi
  if "$WEFT_CMD" "${clip_args[@]}" >/dev/null; then
    notify "Saved Clipboard to Weft" "Captured via weft clip"
    exit 0
  fi
fi

# 2. Fallback: check raw PNG image on macOS pasteboard
tmp_png="$(mktemp "${TMPDIR:-/tmp}/weft-clip-XXXXXX.png")"
cleanup() { rm -f "$tmp_png"; }
trap cleanup EXIT

has_png="$(/usr/bin/osascript - "$tmp_png" <<'APPLESCRIPT' 2>/dev/null || true
on run argv
  try
    set outPath to POSIX file (item 1 of argv)
    set imgData to the clipboard as «class PNGf»
    set fRef to open for access outPath with write permission
    set eof of fRef to 0
    write imgData to fRef
    close access fRef
    return "png"
  on error
    return "none"
  end try
end run
APPLESCRIPT
)"

if [[ "$has_png" == "png" && -s "$tmp_png" && -n "$WEFT_CMD" ]]; then
  cap_args=(capture file "$tmp_png" --tags "$TAGS,image" --title "Clipboard Image $(date +%H:%M:%S)")
  if [[ -n "$FOLDER" ]]; then
    cap_args+=(--collection "$FOLDER")
  fi
  "$WEFT_CMD" "${cap_args[@]}" >/dev/null
  notify "Saved Clipboard Image" "Ingested PNG into Weft Vault"
  exit 0
fi

# 3. Fallback: read text clipboard via pbpaste
clip_text="$(/usr/bin/pbpaste 2>/dev/null || true)"
trimmed="$(printf '%s' "$clip_text" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
if [[ -z "$trimmed" ]]; then
  notify "Weft" "Clipboard is empty"
  exit 0
fi

if [[ -n "$WEFT_CMD" ]]; then
  if [[ "$trimmed" =~ ^https?://[^[:space:]]+$ ]]; then
    cap_args=(capture url "$trimmed" --tags "$TAGS")
    [[ -n "$FOLDER" ]] && cap_args+=(--collection "$FOLDER")
    "$WEFT_CMD" "${cap_args[@]}" >/dev/null
    notify "Saved URL to Weft" "$trimmed"
  else
    cap_args=(capture thought - --tags "$TAGS")
    [[ -n "$FOLDER" ]] && cap_args+=(--collection "$FOLDER")
    printf '%s' "$clip_text" | "$WEFT_CMD" "${cap_args[@]}" >/dev/null
    notify "Saved Spark to Weft" "${trimmed:0:64}"
  fi
  exit 0
fi

# 4. Pure Weft.app deep link fallback (when CLI is not installed)
enc_tags="$(url_encode "$TAGS")"
if [[ "$trimmed" =~ ^https?://[^[:space:]]+$ ]]; then
  enc_url="$(url_encode "$trimmed")"
  /usr/bin/open "weft://capture?kind=url&url=${enc_url}&tags=${enc_tags}"
else
  enc_text="$(url_encode "${clip_text:0:2000}")"
  /usr/bin/open "weft://capture?kind=thought&text=${enc_text}&tags=${enc_tags}"
fi
notify "Sent to Weft.app" "Opened weft://capture deep link"
