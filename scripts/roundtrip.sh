#!/usr/bin/env bash
# roundtrip.sh verifies the lossless prompt editing invariant across every
# tracked prompts/*.md file in a template repository:
#   GET /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel} (exact bytes + ETag)
#   -> unmodified PUT with If-Match
#   -> git -C "$TARGET_REPO" diff --exit-code
#
# Usage:
#   scripts/roundtrip.sh [repo_dir]
#
# Environment overrides:
#   WEFT_BIN            Path to compiled weft binary (defaults to building ./cmd/weft)
#   WEFT_OFFICIAL_REPO  Default source repo when no argument is provided

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEFT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DEFAULT_OFFICIAL_REPO="${WEFT_OFFICIAL_REPO:-/Users/yeisme/workspace/yeisme-agent-templates/data/yeisme-prompt-templates}"

TMP_WORK="$(mktemp -d "${TMPDIR:-/tmp}/weft-roundtrip.XXXXXX")"
SERVER_PID=""

cleanup() {
  local exit_code=$?
  if [[ -n "${SERVER_PID}" ]] && kill -0 "${SERVER_PID}" 2>/dev/null; then
    kill "${SERVER_PID}" 2>/dev/null || true
    wait "${SERVER_PID}" 2>/dev/null || true
  fi
  rm -rf "${TMP_WORK}"
  exit "${exit_code}"
}
trap cleanup EXIT INT TERM

canon_dir() {
  (cd "$1" && pwd -P)
}

SRC_ARG="${1:-}"
TARGET_REPO=""

if [[ -z "${SRC_ARG}" ]]; then
  if [[ ! -d "${DEFAULT_OFFICIAL_REPO}/.git" ]]; then
    echo "ERROR: default official repo not found at ${DEFAULT_OFFICIAL_REPO}" >&2
    exit 1
  fi
  TARGET_REPO="${TMP_WORK}/repo"
  cp -R "${DEFAULT_OFFICIAL_REPO}" "${TARGET_REPO}"
  git -C "${TARGET_REPO}" clean -fdq
else
  if [[ ! -d "${SRC_ARG}/.git" ]]; then
    echo "ERROR: provided repo_dir is not a git repository: ${SRC_ARG}" >&2
    exit 1
  fi
  ABS_SRC="$(canon_dir "${SRC_ARG}")"
  ABS_DEFAULT=""
  if [[ -d "${DEFAULT_OFFICIAL_REPO}" ]]; then
    ABS_DEFAULT="$(canon_dir "${DEFAULT_OFFICIAL_REPO}")"
  fi
  if [[ -n "${ABS_DEFAULT}" && "${ABS_SRC}" == "${ABS_DEFAULT}" ]]; then
    # Never mutate the user's primary official checkout directly.
    TARGET_REPO="${TMP_WORK}/repo"
    cp -R "${ABS_SRC}" "${TARGET_REPO}"
    git -C "${TARGET_REPO}" clean -fdq
  else
    TARGET_REPO="${ABS_SRC}"
  fi
fi

# Ensure starting git working tree has no tracked modifications before roundtrip assertions.
if ! git -C "${TARGET_REPO}" diff --quiet; then
  echo "ERROR: target repo has unstaged modifications before roundtrip: ${TARGET_REPO}" >&2
  exit 1
fi
BEFORE_STATUS="$(git -C "${TARGET_REPO}" status --porcelain)"

export WEFT_DATA="${TMP_WORK}/weft-data"
mkdir -p "${WEFT_DATA}"

ALLOW_ROOT="$(dirname "${TARGET_REPO}")"
REL_SUBDIR="$(basename "${TARGET_REPO}")"
export WEFT_ALLOWED_ROOTS="roundtrip=${ALLOW_ROOT}"

WEFT_BIN_PATH="${WEFT_BIN:-${TMP_WORK}/weft}"
if [[ -z "${WEFT_BIN:-}" ]]; then
  echo "[roundtrip] building weft binary (CGO_ENABLED=0)..."
  (cd "${WEFT_ROOT}" && CGO_ENABLED=0 go build -o "${WEFT_BIN_PATH}" ./cmd/weft)
fi

SERVER_LOG="${TMP_WORK}/weft-serve.log"
echo "[roundtrip] starting weft serve on ephemeral loopback port..."
"${WEFT_BIN_PATH}" serve --addr 127.0.0.1:0 --allow-root "roundtrip=${ALLOW_ROOT}" >"${SERVER_LOG}" 2>&1 &
SERVER_PID=$!

DISCOVERY_FILE="${WEFT_DATA}/run/weftd.json"
ENDPOINT=""
TOKEN=""

json_field() {
  local file="$1"
  local key="$2"
  if command -v jq >/dev/null 2>&1; then
    jq -r --arg k "${key}" '.[$k] // empty' "${file}"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get(sys.argv[2], "") or "")' "${file}" "${key}"
  else
    sed -nE "s/.*\"${key}\"[[:space:]]*:[[:space:]]*\"([^\"]*)\".*/\1/p" "${file}" | head -n 1
  fi
}

for _ in $(seq 1 100); do
  if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
    echo "ERROR: weft serve exited prematurely:" >&2
    cat "${SERVER_LOG}" >&2
    exit 1
  fi
  if [[ -s "${DISCOVERY_FILE}" ]]; then
    ENDPOINT="$(json_field "${DISCOVERY_FILE}" "endpoint")"
    TOKEN_PATH="$(json_field "${DISCOVERY_FILE}" "token_path")"
    if [[ -n "${TOKEN_PATH}" && -r "${TOKEN_PATH}" ]]; then
      TOKEN="$(tr -d '\r\n' < "${TOKEN_PATH}")"
    fi
    if [[ -n "${ENDPOINT}" ]]; then
      break
    fi
  fi
  sleep 0.1
done

if [[ -z "${ENDPOINT}" ]]; then
  echo "ERROR: timed out waiting for ${DISCOVERY_FILE}" >&2
  cat "${SERVER_LOG}" >&2
  exit 1
fi

# Wait for /api/v1/health readiness.
HEALTH_OK=0
for _ in $(seq 1 50); do
  if [[ "$(curl -sS -o /dev/null -w '%{http_code}' "${ENDPOINT}/api/v1/health" || true)" == "200" ]]; then
    HEALTH_OK=1
    break
  fi
  sleep 0.1
done
if [[ "${HEALTH_OK}" -ne 1 ]]; then
  echo "ERROR: weft health endpoint did not become ready at ${ENDPOINT}/api/v1/health" >&2
  cat "${SERVER_LOG}" >&2
  exit 1
fi

AUTH_ARGS=()
if [[ -n "${TOKEN}" ]]; then
  AUTH_ARGS=(-H "X-Weft-Token: ${TOKEN}")
fi

REPO_ID="roundtrip"
REG_BODY="$(printf '{"id":"%s","display_label":"Roundtrip Repo","root_alias":"roundtrip","rel_subdir":"%s"}' "${REPO_ID}" "${REL_SUBDIR}")"
REG_RESP="${TMP_WORK}/register.json"
REG_STATUS="$(curl -sS -o "${REG_RESP}" -w '%{http_code}' \
  -X POST \
  -H "Content-Type: application/json" \
  ${AUTH_ARGS[@]+"${AUTH_ARGS[@]}"} \
  -d "${REG_BODY}" \
  "${ENDPOINT}/api/v1/repos")"

if [[ "${REG_STATUS}" != "201" && "${REG_STATUS}" != "200" ]]; then
  echo "ERROR: failed to register temp repo (HTTP ${REG_STATUS}):" >&2
  cat "${REG_RESP}" >&2
  exit 1
fi

PROMPT_LIST="${TMP_WORK}/prompts.list"
git -C "${TARGET_REPO}" ls-files 'solutions/*/*/prompts/*.md' \
  | awk -F/ 'NF == 5 && $1 == "solutions" && $4 == "prompts"' > "${PROMPT_LIST}"
TOTAL="$(wc -l < "${PROMPT_LIST}" | tr -d '[:space:]')"
if [[ "${TOTAL}" -eq 0 ]]; then
  echo "ERROR: no tracked solutions/*/*/prompts/*.md files found in ${TARGET_REPO}" >&2
  exit 1
fi

echo "[roundtrip] verifying ${TOTAL} prompt files against ${ENDPOINT}..."

HDR_FILE="${TMP_WORK}/resp.headers"
BODY_FILE="${TMP_WORK}/resp.body"
PUT_RESP="${TMP_WORK}/put.resp"
COUNT=0

while IFS= read -r file_rel; do
  [[ -z "${file_rel}" ]] && continue

  rest="${file_rel#solutions/}"
  pkg="${rest%%/*}"
  rest="${rest#*/}"
  sol_id="${rest%%/*}"
  rel="${rest#*/}"

  url="${ENDPOINT}/api/v1/repos/${REPO_ID}/solutions/${pkg}/${sol_id}/files/${rel}"

  get_status="$(curl -sS -D "${HDR_FILE}" -o "${BODY_FILE}" -w '%{http_code}' \
    -H "Accept: text/plain" \
    ${AUTH_ARGS[@]+"${AUTH_ARGS[@]}"} \
    "${url}")"
  if [[ "${get_status}" != "200" ]]; then
    echo "ERROR: GET ${file_rel} returned HTTP ${get_status}" >&2
    cat "${BODY_FILE}" >&2
    exit 1
  fi

  etag="$(tr -d '\r' < "${HDR_FILE}" | grep -i '^etag:' | head -n 1 | sed -E 's/^[Ee][Tt][Aa][Gg]:[[:space:]]*//')"
  if [[ -z "${etag}" ]]; then
    echo "ERROR: GET ${file_rel} missing ETag header" >&2
    cat "${HDR_FILE}" >&2
    exit 1
  fi

  put_status="$(curl -sS -o "${PUT_RESP}" -w '%{http_code}' \
    -X PUT \
    -H "Content-Type: text/plain; charset=utf-8" \
    -H "If-Match: ${etag}" \
    ${AUTH_ARGS[@]+"${AUTH_ARGS[@]}"} \
    --data-binary "@${BODY_FILE}" \
    "${url}")"
  if [[ "${put_status}" != "200" ]]; then
    echo "ERROR: PUT ${file_rel} returned HTTP ${put_status}" >&2
    cat "${PUT_RESP}" >&2
    exit 1
  fi

  COUNT=$((COUNT + 1))
done < "${PROMPT_LIST}"

# Assert byte-for-byte zero diff across the entire repository.
git -C "${TARGET_REPO}" diff --exit-code
git -C "${TARGET_REPO}" diff --cached --exit-code
AFTER_STATUS="$(git -C "${TARGET_REPO}" status --porcelain)"
if [[ "${AFTER_STATUS}" != "${BEFORE_STATUS}" ]]; then
  echo "ERROR: repository working tree changed after roundtrip:" >&2
  echo "${AFTER_STATUS}" >&2
  exit 1
fi

echo "PASS: roundtripped ${COUNT}/${TOTAL} prompt files with zero git diff"
