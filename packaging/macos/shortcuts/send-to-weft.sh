#!/usr/bin/env bash
# Weft Companion — Finder Quick Action: "Send to Weft"
# Receives one or more file paths as arguments (Automator / Shortcuts "Pass input: as arguments")
# and ingests each file into your local Weft Vault.
#
# Optional environment overrides:
#   WEFT_BIN        Path to the weft CLI binary (auto-detected if omitted)
#   WEFT_TAGS       Comma-separated tags (default: "finder")
#   WEFT_STAGE      Creator stage: spark|curated|building|realized (default: "spark")
#   WEFT_COLLECTION Target folder/collection ID (optional)
#   WEFT_NOTIFY     Set to "0" to silence macOS notifications (default: "1")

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
  if command -v weft >/dev/null 2>&1; then
    command -v weft
    return 0
  fi
  for candidate in \
    "/Applications/Weft.app/Contents/MacOS/weft" \
    "$HOME/Applications/Weft.app/Contents/MacOS/weft" \
    "/opt/homebrew/bin/weft" \
    "/usr/local/bin/weft"; do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

if [[ "$#" -eq 0 ]]; then
  echo "Usage: send-to-weft.sh <file1> [file2 ...]" >&2
  exit 2
fi

WEFT_CMD="$(resolve_weft_bin || true)"
if [[ -z "$WEFT_CMD" ]]; then
  notify "Weft" "weft CLI not found. Install via Homebrew or add weft to PATH."
  echo "error: weft CLI not found in PATH or standard locations" >&2
  exit 127
fi

TAGS="${WEFT_TAGS:-finder}"
STAGE="${WEFT_STAGE:-spark}"
COLLECTION="${WEFT_COLLECTION:-}"

saved=0
failed=0
last_name=""

ingest_one() {
  local target="$1"
  local args=(capture file "$target" --tags "$TAGS" --stage "$STAGE")
  if [[ -n "$COLLECTION" ]]; then
    args+=(--collection "$COLLECTION")
  fi
  if "$WEFT_CMD" "${args[@]}" >/dev/null; then
    saved=$((saved + 1))
    last_name="$(basename "$target")"
  else
    failed=$((failed + 1))
  fi
}

for item in "$@"; do
  if [[ -f "$item" ]]; then
    ingest_one "$item"
  elif [[ -d "$item" && "${WEFT_RECURSIVE:-0}" == "1" ]]; then
    while IFS= read -r -d '' nested; do
      ingest_one "$nested"
    done < <(find "$item" -maxdepth 3 -type f ! -name '.*' -print0)
  else
    failed=$((failed + 1))
  fi
done

if [[ "$saved" -gt 0 && "$failed" -eq 0 ]]; then
  if [[ "$saved" -eq 1 ]]; then
    notify "Saved to Weft" "$last_name"
  else
    notify "Saved to Weft" "Captured $saved files to Vault"
  fi
elif [[ "$saved" -gt 0 ]]; then
  notify "Weft Partial Capture" "Saved $saved files ($failed skipped or failed)"
else
  notify "Weft Capture Failed" "Could not ingest selected item(s)"
  exit 1
fi
