#!/usr/bin/env bash
# Exercise a real local daemon, static share export, and browser rendering.
# The script intentionally fails when a required runtime tool is unavailable.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEFT_BIN="${WEFT_BIN:-${ROOT_DIR}/.tmp-weft-share-e2e}"
VAULT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/weft-share-e2e.XXXXXX")"
STATIC_DIR="$(mktemp -d "${TMPDIR:-/tmp}/weft-share-static.XXXXXX")"
SEALED_DIR="$(mktemp -d "${TMPDIR:-/tmp}/weft-share-sealed.XXXXXX")"
IMPORT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/weft-share-import.XXXXXX")"
DAEMON_PID=""
STATIC_PID=""
SEALED_PID=""
# The reader of an export speaks the language of the browser; the checks below read English.
READER_ARGS=$'--lang=en-US\n--accept-lang=en-US'

cleanup() {
  if [[ -n "${STATIC_PID}" ]]; then kill "${STATIC_PID}" 2>/dev/null || true; fi
  if [[ -n "${SEALED_PID}" ]]; then kill "${SEALED_PID}" 2>/dev/null || true; fi
  if [[ -n "${DAEMON_PID}" ]]; then kill "${DAEMON_PID}" 2>/dev/null || true; fi
  rm -rf "${VAULT_DIR}" "${STATIC_DIR}" "${SEALED_DIR}" "${IMPORT_DIR}"
  if [[ "${WEFT_BIN}" == "${ROOT_DIR}/.tmp-weft-share-e2e" ]]; then rm -f "${WEFT_BIN}"; fi
}
trap cleanup EXIT

command -v curl >/dev/null || { echo "ERROR: curl is required" >&2; exit 2; }
command -v python3 >/dev/null || { echo "ERROR: python3 is required" >&2; exit 2; }
command -v agent-browser >/dev/null || { echo "ERROR: agent-browser is required" >&2; exit 2; }

if [[ ! -x "${WEFT_BIN}" ]]; then
  echo "[share-e2e] building CLI"
  (cd "${ROOT_DIR}" && CGO_ENABLED=0 go build -o "${WEFT_BIN}" ./cmd/weft)
fi

PORT="$(python3 - <<'PY'
import socket
s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1]); s.close()
PY
)"
export WEFT_DATA="${VAULT_DIR}"
"${WEFT_BIN}" serve --headless --bind "127.0.0.1:${PORT}" --no-browser >"${VAULT_DIR}/daemon.log" 2>&1 &
DAEMON_PID=$!

for _ in $(seq 1 60); do
  [[ -s "${VAULT_DIR}/run/token" ]] && break
  sleep 0.25
done
[[ -s "${VAULT_DIR}/run/token" ]] || { cat "${VAULT_DIR}/daemon.log" >&2; echo "ERROR: daemon token was not created" >&2; exit 1; }
TOKEN="$(cat "${VAULT_DIR}/run/token")"
API="http://127.0.0.1:${PORT}"
AUTH=(-H "X-Weft-Token: ${TOKEN}")

curl --fail --silent "${AUTH[@]}" -X POST "${API}/api/v1/vault/starter:seed?locale=en" >/dev/null
PROJECT_JSON="$(curl --fail --silent "${AUTH[@]}" "${API}/api/v1/projects")"
read -r PROJECT_ID PROJECT_TITLE < <(python3 -c 'import json,sys; x=json.load(sys.stdin)["items"][0]; print(x["id"], x["title"])' <<<"${PROJECT_JSON}")

curl --fail --silent "${AUTH[@]}" -H 'Accept: application/zip' -H 'Content-Type: application/json' \
  -X POST "${API}/api/v1/shares:export" \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"source_kind":"project","source_id":sys.argv[1],"visibility":"public","locale":"en"}))' "${PROJECT_ID}")" \
  -o "${VAULT_DIR}/share.zip"

python3 - "${VAULT_DIR}/share.zip" "${STATIC_DIR}" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as source:
    source.extractall(sys.argv[2])
PY

STATIC_PORT="$(python3 - <<'PY'
import socket
s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1]); s.close()
PY
)"
python3 -m http.server "${STATIC_PORT}" --bind 127.0.0.1 --directory "${STATIC_DIR}" >"${VAULT_DIR}/static.log" 2>&1 &
STATIC_PID=$!
SESSION="$(agent-browser session id --scope worktree --prefix weft-share-e2e)"
agent-browser --session "${SESSION}" --args "${READER_ARGS}" open "http://127.0.0.1:${STATIC_PORT}/"
agent-browser --session "${SESSION}" wait --text "${PROJECT_TITLE}" --timeout 15000
SNAPSHOT="$(agent-browser --session "${SESSION}" snapshot -i)"
grep -F "${PROJECT_TITLE}" <<<"${SNAPSHOT}" >/dev/null
# Opened from the folder nothing of it is read, and the page says what to do instead of staying empty.
agent-browser --session "${SESSION}" open "file://${STATIC_DIR}/index.html"
agent-browser --session "${SESSION}" wait --text "This share opens from an address" --timeout 15000
agent-browser --session "${SESSION}" close >/dev/null

printf 'PASS: daemon export and Chromium static-share rendering (%s)\n' "${PROJECT_TITLE}"

SERIES_JSON="$(curl --fail --silent "${AUTH[@]}" -H 'Content-Type: application/json' \
  -X POST "${API}/api/v1/shares" \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"source_kind":"project","source_id":sys.argv[1],"visibility":"sealed","title":sys.argv[2],"locale":"en"}))' "${PROJECT_ID}" "${PROJECT_TITLE}")")"
SERIES_ID="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])' <<<"${SERIES_JSON}")"
CODE_A_JSON="$(curl --fail --silent "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "${API}/api/v1/shares/${SERIES_ID}/codes" -d '{"label":"A"}')"
CODE_B_JSON="$(curl --fail --silent "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "${API}/api/v1/shares/${SERIES_ID}/codes" -d '{"label":"B"}')"
CODE_A="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["code"])' <<<"${CODE_A_JSON}")"
CODE_A_ID="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])' <<<"${CODE_A_JSON}")"
CODE_B="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["code"])' <<<"${CODE_B_JSON}")"
CSV_CODES="$("${WEFT_BIN}" share codes "${SERIES_ID}" --csv)"
grep -F "id,label,created_at,revoked_at,link" <<<"${CSV_CODES}" >/dev/null
grep -F ",A," <<<"${CSV_CODES}" >/dev/null

curl --fail --silent "${AUTH[@]}" -H 'Accept: application/zip' -H 'Content-Type: application/json' \
  -X POST "${API}/api/v1/shares:export" \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"source_kind":"project","source_id":sys.argv[1],"series_id":sys.argv[2],"visibility":"sealed","locale":"en"}))' "${PROJECT_ID}" "${SERIES_ID}")" \
  -o "${VAULT_DIR}/sealed-v1.zip"
curl --fail --silent "${AUTH[@]}" -X POST "${API}/api/v1/shares/${SERIES_ID}/codes/${CODE_A_ID}/revoke" >/dev/null
curl --fail --silent "${AUTH[@]}" -H 'Accept: application/zip' -H 'Content-Type: application/json' \
  -X POST "${API}/api/v1/shares:export" \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"source_kind":"project","source_id":sys.argv[1],"series_id":sys.argv[2],"visibility":"sealed","locale":"en"}))' "${PROJECT_ID}" "${SERIES_ID}")" \
  -o "${VAULT_DIR}/sealed-v2.zip"

if "${WEFT_BIN}" share open "${VAULT_DIR}/sealed-v2.zip" --code "${CODE_A}" --dry-run >/dev/null 2>&1; then
  echo "ERROR: revoked recipient A was accepted" >&2
  exit 1
fi
"${WEFT_BIN}" share open "${VAULT_DIR}/sealed-v2.zip" --code "${CODE_B}" --dry-run >/dev/null
WEFT_DATA="${IMPORT_DIR}" "${WEFT_BIN}" share open "${VAULT_DIR}/sealed-v2.zip" --code "${CODE_B}" --dry-run >/dev/null

python3 - "${VAULT_DIR}/sealed-v2.zip" "${VAULT_DIR}/sealed-tampered.zip" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as source, zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as target:
    for item in source.infolist():
        data = source.read(item.filename)
        if item.filename == 'weft/sealed/content.enc':
            data = data[:-1] + bytes([data[-1] ^ 1])
        target.writestr(item, data)
PY
if "${WEFT_BIN}" share open "${VAULT_DIR}/sealed-tampered.zip" --code "${CODE_B}" --dry-run >/dev/null 2>&1; then
  echo "ERROR: tampered sealed content was accepted" >&2
  exit 1
fi

python3 - "${VAULT_DIR}/sealed-v2.zip" "${SEALED_DIR}" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as source:
    source.extractall(sys.argv[2])
PY
SEALED_PORT="$(python3 - <<'PY'
import socket
s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1]); s.close()
PY
)"
python3 -m http.server "${SEALED_PORT}" --bind 127.0.0.1 --directory "${SEALED_DIR}" >"${VAULT_DIR}/sealed.log" 2>&1 &
SEALED_PID=$!
for _ in $(seq 1 20); do
  if curl --silent --fail "http://127.0.0.1:${SEALED_PORT}/weft/site.json" >/dev/null; then break; fi
  sleep 0.25
done
curl --silent --fail "http://127.0.0.1:${SEALED_PORT}/weft/site.json" >/dev/null || { cat "${VAULT_DIR}/sealed.log" >&2; exit 1; }
SEALED_SESSION="$(agent-browser session id --scope worktree --prefix weft-share-sealed)"
agent-browser --session "${SEALED_SESSION}" --args "${READER_ARGS}" open "http://127.0.0.1:${SEALED_PORT}/"
agent-browser --session "${SEALED_SESSION}" wait --text "A sealed share" --timeout 15000
SEALED_SNAPSHOT="$(agent-browser --session "${SEALED_SESSION}" snapshot -i)"
grep -F "Access code" <<<"${SEALED_SNAPSHOT}" >/dev/null
# The recipient link: the share opens by itself and the code leaves the address.
agent-browser --session "${SEALED_SESSION}" open "http://127.0.0.1:${SEALED_PORT}/#c=${CODE_B}"
agent-browser --session "${SEALED_SESSION}" wait --text "Editorial Design Kit Pack" --timeout 15000
SEALED_URL="$(agent-browser --session "${SEALED_SESSION}" get url)"
if [[ "${SEALED_URL}" == *"#c="* ]]; then
  echo "ERROR: the recipient code stayed in the address" >&2
  exit 1
fi
UNLOCKED_SNAPSHOT="$(agent-browser --session "${SEALED_SESSION}" snapshot -i)"
grep -F "What is in it" <<<"${UNLOCKED_SNAPSHOT}" >/dev/null
agent-browser --session "${SEALED_SESSION}" close >/dev/null

printf 'PASS: sealed recipient revocation and alternate-code import\n'
