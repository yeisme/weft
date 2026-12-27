#!/bin/bash
# Opens the pages of a running Studio in all five themes at desk and phone width, runs page-checks.js on each and keeps a picture.
#
#   scripts/studio-accept/accept.sh http://127.0.0.1:PORT TOKEN_FILE OUT_DIR [PATH...]
#
# Needs agent-browser (https://github.com/vercel-labs/agent-browser). Without paths it takes the pages below. Prints one line for
# everything that is wrong and ends with 1 when there was something. About a minute for the pages below.
set -u
base=$1 token=$(cat "$2") out=$3; shift 3
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
[ $# -gt 0 ] || set -- /library /trash /search /build /tasks /topics /playbook /prototypes /music /tags /share /insights /settings/appearance /settings/agents /settings/connections /settings/devices
checks="$(cat "$here/page-checks.js"); JSON.stringify({ page: weftCheck.page(), contrast: weftCheck.contrast(), layer: weftCheck.layer() })"

look() { # THEME WIDTH HEIGHT PATH...
  local theme=$1 w=$2 h=$3; shift 3
  local tab="accept-$theme-$w" found="$out/found.$theme.$w"
  : > "$found"
  b() { agent-browser --session "$tab" "$@" 2>/dev/null; }
  b set viewport "$w" "$h" >/dev/null
  b open "$base/auth/login?token=$token" >/dev/null
  b eval "localStorage.setItem('weft-studio-theme', '$theme')" >/dev/null
  for path in "$@"; do
    b open "$base$path" >/dev/null; b wait 1100 >/dev/null
    local name; name=$(printf '%s' "$path" | tr -c 'a-zA-Z0-9\n' '-' | sed 's/^-*//; s/-*$//')
    b eval "$checks" | python3 -I "$here/findings.py" "$theme" "$w" "$path" >> "$found"
    b screenshot "$out/$name-$theme-$w.png" >/dev/null
  done
  b close >/dev/null
}

for theme in light dark sage sand midnight; do
  look "$theme" 1440 900 "$@" & look "$theme" 390 844 "$@" &
  # Two themes at a time are enough for one computer.
  [ "$theme" = dark ] || [ "$theme" = sand ] && wait
done
wait
cat "$out"/found.* | sort -u
[ -z "$(cat "$out"/found.*)" ]
