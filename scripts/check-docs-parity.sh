#!/usr/bin/env bash
# Verifies that core docs (README.md, docs/cli-and-mcp.md) stay aligned with
# the compiled MCP tool catalog count and latest SQLite migration version.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

TOOL_COUNT="$(grep -E '^[[:space:]]*Tool[A-Za-z0-9]+[[:space:]]*=[[:space:]]*"weft_' "${ROOT}/internal/mcpserver/tools.go" | wc -l | tr -d ' ')"
LATEST_MIG="$(ls -1 "${ROOT}/internal/vault/migrate/migrations/"*.up.sql | sed -E 's|.*/([0-9]+)_.*|\1|' | sort | tail -n 1)"

echo "[parity] MCP whitelisted tools: ${TOOL_COUNT}"
echo "[parity] Latest SQLite migration: ${LATEST_MIG}"

if ! grep -q "${TOOL_COUNT}-tool MCP" "${ROOT}/README.md"; then
  echo "ERROR: README.md does not reference '${TOOL_COUNT}-tool MCP'" >&2
  exit 1
fi

if ! grep -q "Migrations 001–${LATEST_MIG}" "${ROOT}/README.md"; then
  echo "ERROR: README.md does not reference 'Migrations 001–${LATEST_MIG}'" >&2
  exit 1
fi

if ! grep -q "${TOOL_COUNT}-tool whitelisted catalog" "${ROOT}/docs/cli-and-mcp.md"; then
  echo "ERROR: docs/cli-and-mcp.md does not reference '${TOOL_COUNT}-tool whitelisted catalog'" >&2
  exit 1
fi

if ! grep -q "schema_version.*${LATEST_MIG}" "${ROOT}/docs/cli-and-mcp.md"; then
  echo "ERROR: docs/cli-and-mcp.md does not reference schema_version ${LATEST_MIG}" >&2
  exit 1
fi

echo "PASS: docs/code parity verified (${TOOL_COUNT} MCP tools, migration ${LATEST_MIG})"
