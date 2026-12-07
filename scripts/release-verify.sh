#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CGO_ENABLED=0
tmp=$(mktemp -d "${TMPDIR:-/tmp}/weft-release.XXXXXX")
pid=
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Scan the working tree, including new scripts before the first release commit.
forbidden='prompt[r]epo|template-[r]egistry|yeisme-agent-[t]emplates|/Users/yeis[m]e'
if git grep --untracked -nIE "$forbidden" -- cmd internal pkg desktop scripts studio '*.go' go.work.example go.mod go.sum \
    ':!import_boundaries_test.go' ':!studio/**/*.test.ts' ':!studio/**/*.test.tsx' ':!internal/vault/migrate/migrations/**'; then
  echo "FAIL legacy packaging references" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
[[ $(wc -l <desktop/main.go) -le 150 ]]

failed=0
gate() {
  if "$@"; then echo "PASS $*"; else echo "FAIL $*" >&2; failed=1; fi
}
gate go vet ./...
gate go test -count=1 ./...
gate go -C desktop vet ./...
gate go -C desktop test -count=1 ./...
gate go -C desktop build -o "$tmp/weft-desktop" .
gate node desktop/build.mjs --dry-run-sign
go build -o "$tmp/weft" ./cmd/weft

export WEFT_DATA="$tmp/source" WEFT_WATCH_DIRS=
"$tmp/weft" mcp --list-tools --json >"$tmp/tools.json"
python3 -I - "$tmp/tools.json" <<'PY'
import json, sys
from pathlib import Path
names = sorted(tool["name"] for tool in json.loads(Path(sys.argv[1]).read_text()))
expected = Path("internal/mcpserver/testdata/tools.golden").read_text().splitlines()
assert len(names) == 10 and names == expected, names
print("PASS exact 10 MCP tools")
PY

"$tmp/weft" serve --addr 127.0.0.1:0 >"$tmp/daemon.log" 2>&1 &
pid=$!
for ((i=0; i<200; i++)); do
  [[ -s "$WEFT_DATA/run/weftd.json" ]] && break
  if ! kill -0 "$pid" 2>/dev/null; then cat "$tmp/daemon.log" >&2; exit 1; fi
  sleep 0.05
done
[[ -s "$WEFT_DATA/run/weftd.json" ]] || { echo "FAIL daemon readiness timeout" >&2; exit 1; }

python3 -I - "$tmp" <<'PY'
import json, os, re, sqlite3, subprocess, sys
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler

tmp = Path(sys.argv[1])
run = tmp / "source/run"
base = json.loads((run / "weftd.json").read_text())["endpoint"]
assert re.fullmatch(r"http://127\.0\.0\.1:\d+", base), "expected ephemeral loopback endpoint"
headers = {"X-Weft-Token": (run / "token").read_text().strip(), "Content-Type": "application/json"}
client = build_opener(ProxyHandler({}))

def request(path, data=None):
    return client.open(Request(base + "/api/v1/" + path, headers=headers, data=data), timeout=20)

with request("vault/starter:seed", b"{}") as response:
    assert json.load(response)["seeded"]
with request("projects?stage=monetized") as response:
    project = next(p for p in json.load(response)["items"] if p["slug"] == "editorial-design-kit-pack")
path = "projects/" + project["id"]
with request(path + "/pack-audit") as response:
    audit = json.load(response)
    assert audit["ready_to_ship"] and audit["eligible_count"] == 6 and audit["has_cover"]
with request(path + "/showcase.html") as response:
    assert response.headers["Content-Security-Policy"] == "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert b'src="data:image/' in response.read()
with request(path + ":export-pack", b"{}") as response:
    archive = tmp / "starter.weftpack"
    archive.write_bytes(response.read())
destination = tmp / "buyer"
raw = subprocess.check_output([tmp / "weft", "pack", "import", "--json", archive],
                              env={**os.environ, "WEFT_DATA": str(destination)}, timeout=60)
result = json.loads(raw)
assert result["projects_imported"] == 1 and result["rewritten_refs"] > 0 and not result.get("issues")
with sqlite3.connect((destination / "vault/weft.db").as_uri() + "?mode=ro", uri=True) as db:
    doc, = db.execute("SELECT markdown_doc FROM creator_projects").fetchone()
    ids = {row[0] for row in db.execute("SELECT id FROM assets WHERE deleted_at IS NULL")}
refs = re.findall(r"weft://asset/([\w-]+(?:\.[\w-]+)*)", doc)
assert len(refs) == result["rewritten_refs"] and set(refs) <= ids
print(f"PASS starter seed, audit, storefront, and fresh CLI import ({len(refs)} rewritten, zero dead references)")
PY
exit "$failed"
