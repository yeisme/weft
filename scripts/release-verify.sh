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

# 1. Hygiene and structural guards across the working tree (including untracked files).
forbidden='prompt[r]epo|template-[r]egistry|yeisme-agent-[t]emplates|/[U]sers/'
if git grep --untracked -nIE "$forbidden" -- \
    cmd internal pkg desktop scripts studio docs openspec README.md CHANGELOG.md '*.go' go.work.example go.mod go.sum \
    ':!*_test.go' ':!import_boundaries_test.go' \
    ':!studio/**/*.test.ts' ':!studio/**/*.test.tsx' ':!studio/**/*.spec.ts' ':!studio/**/*.spec.tsx' \
    ':!internal/vault/migrate/migrations/**'; then
  echo "FAIL forbidden legacy reference or host path leak" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 legacy references and 0 host path leaks"

desktop_lines=$(wc -l <desktop/main.go | tr -d ' ')
[[ "$desktop_lines" -le 150 ]] || { echo "FAIL desktop/main.go has $desktop_lines lines (> 150)" >&2; exit 1; }
echo "PASS desktop/main.go <= 150 lines ($desktop_lines)"

if git grep --untracked -nIE '<[s]elect(\s|>|$)' -- 'studio/src/**/*.tsx' \
    ':!studio/**/*.test.tsx' ':!studio/**/*.spec.tsx'; then
  echo "FAIL native <select> found in non-test studio/src .tsx" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 native <select> in non-test .tsx"

if git grep --untracked -nIE 'allow-same-[o]rigin' -- cmd internal pkg desktop studio/src \
    ':!*_test.go' ':!studio/**/*.test.ts' ':!studio/**/*.test.tsx' ':!studio/**/*.spec.ts' ':!studio/**/*.spec.tsx'; then
  echo "FAIL allow-same-origin found in non-test source" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 allow-same-origin in non-test source"

python3 -I - <<'PY'
from pathlib import Path
import sys

bad = []
max_lines = 0
max_file = ""
for path in sorted(Path("studio/src").rglob("*.tsx")):
    if path.name.endswith(".test.tsx") or path.name.endswith(".spec.tsx"):
        continue
    lines = sum(1 for _ in path.open("rb"))
    if lines > max_lines:
        max_lines, max_file = lines, str(path)
    if lines > 400:
        bad.append((str(path), lines))
if bad:
    for f, n in bad:
        print(f"FAIL {f}: {n} lines (> 400)", file=sys.stderr)
    sys.exit(1)
print(f"PASS every non-test studio/src .tsx <= 400 lines (max {max_lines}: {max_file})")
PY

# 2. Pure-Go (CGO_ENABLED=0, zero -race) root, desktop and packaging gates.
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

# 3. Exact 10-tool MCP catalog check.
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

# 4. Isolated loopback daemon end-to-end M9 + M10 verification.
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
cjk_re = re.compile(r"[\u4e00-\u9fff]")

def request(path, data=None, method=None):
    return client.open(Request(base + "/api/v1/" + path, headers=headers, data=data, method=method), timeout=30)

def get_json(path, data=None, method=None):
    with request(path, data=data, method=method) as response:
        return json.load(response)

def extract_list(payload, *keys):
    if isinstance(payload, list):
        return payload
    for key in keys:
        val = payload.get(key)
        if isinstance(val, list):
            return val
    return []

# 4a. Localized Chinese starter seed + counterpart EN content_translations.
seed = get_json("vault/starter:seed?locale=zh-CN", b'{"locale":"zh-CN"}')
assert seed.get("seeded"), f"expected starter seed=true, got {seed}"

projects = extract_list(get_json("projects?stage=monetized"), "items")
project = next((p for p in projects if p.get("slug") == "editorial-design-kit-pack"), None)
assert project is not None, f"starter monetized project not found in {projects}"
assert cjk_re.search(project.get("title", "") + project.get("summary", "")), (
    f"expected localized zh-CN starter project copy, got {project.get('title')!r}"
)
proj_path = "projects/" + project["id"]

proj_trans = extract_list(get_json(f"translations/project/{project['id']}"), "items", "translations")
en_trans = next((t for t in proj_trans if t.get("locale") == "en"), None)
assert en_trans and (en_trans.get("title") or en_trans.get("markdown_doc")), (
    f"expected automatic counterpart EN content_translations for starter project, got {proj_trans}"
)
with sqlite3.connect((tmp / "source/vault/weft.db").as_uri() + "?mode=ro", uri=True) as src_db:
    en_rows, = src_db.execute("SELECT COUNT(*) FROM content_translations WHERE locale = 'en'").fetchone()
assert en_rows >= 1, "expected counterpart EN rows in source content_translations"
print(f"PASS localized zh-CN starter seed + automatic EN content_translations ({en_rows} EN rows)")

# 4b. Token-preserving translation run preserving fenced code, inline code and weft://asset/<id>.
sample_asset_id = None
if project.get("assets"):
    sample_asset_id = project["assets"][0].get("asset_id")
if not sample_asset_id:
    assets_resp = extract_list(get_json("vault/assets?limit=1"), "items")
    assert assets_resp, "expected at least one seeded asset"
    sample_asset_id = assets_resp[0]["id"]

fence_line = "export const weftKeepCheck = (n: number) => n * 2;"
inline_code = "`const keepInline = true;`"
asset_ref = f"weft://asset/{sample_asset_id}"
probe_doc = (
    "---\nlang: zh-CN\n---\n# 双语无损测试\n\n"
    "请保留代码块与资产引用：\n\n"
    f"```ts\n{fence_line}\n```\n\n"
    f"行内代码 {inline_code} 与内部链接 {asset_ref} 必须保持原样。\n"
)
probe_proj = get_json("projects", json.dumps({
    "title": "无损翻译验证项目",
    "summary": "验证代码块与内部引用不被翻译损坏。",
    "stage": "building",
    "markdown_doc": probe_doc,
}).encode("utf-8"))
try:
    tr_res = get_json("translate:run", json.dumps({
        "entity_type": "project",
        "entity_id": probe_proj["id"],
        "target_locale": "en",
        "source_locale": "zh-CN",
        "persist": True,
    }).encode("utf-8"))
    tr_doc = (
        (tr_res.get("translation") or {}).get("markdown_doc")
        or tr_res.get("markdown_doc")
        or tr_res.get("translated_markdown")
        or ""
    )
    if not tr_doc:
        saved = extract_list(get_json(f"translations/project/{probe_proj['id']}"), "items", "translations")
        en_saved = next((t for t in saved if t.get("locale") == "en"), {})
        tr_doc = en_saved.get("markdown_doc", "")
    assert "```ts" in tr_doc and fence_line in tr_doc, f"fenced code block corrupted: {tr_doc!r}"
    assert inline_code in tr_doc, f"inline code corrupted: {tr_doc!r}"
    assert asset_ref in tr_doc, f"weft://asset ref corrupted: {tr_doc!r}"
    assert "[[WEFT_KEEP_" not in tr_doc, f"sentinel token leaked into translated output: {tr_doc!r}"
    print("PASS token-preserving POST /api/v1/translate:run (fenced code, inline code & weft://asset/<id> intact)")
finally:
    with request(f"projects/{probe_proj['id']}", method="DELETE"):
        pass

# 4c. Pack privacy audit + default & bilingual standalone showcase.html.
audit = get_json(proj_path + "/pack-audit")
assert audit["ready_to_ship"] and audit["eligible_count"] == 6 and audit["has_cover"], audit

with request(proj_path + "/showcase.html") as response:
    csp = response.headers.get("Content-Security-Policy", "")
    assert csp.startswith("sandbox") and "allow-same-origin" not in csp.lower(), csp
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    assert b'src="data:image/' in response.read()

with request(proj_path + "/showcase.html?locale=bilingual") as response:
    csp_bi = response.headers.get("Content-Security-Policy", "")
    assert csp_bi.startswith("sandbox") and "allow-same-origin" not in csp_bi.lower(), csp_bi
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    bi_html = response.read().decode("utf-8", errors="replace")
    assert 'src="data:image/' in bi_html, "expected embedded data-URI media in bilingual showcase"
    assert cjk_re.search(bi_html), "expected Chinese content in bilingual showcase.html"
    assert "EN" in bi_html and ("中" in bi_html or "zh-CN" in bi_html), (
        "expected ZH/EN toggle markup in bilingual showcase.html"
    )
print("PASS pack-audit + default & bilingual showcase.html (zero allow-same-origin, ZH/EN toggle present)")

# 4d. ACP agents HTTP API & `weft agent list` CLI.
agents = extract_list(get_json("acp/agents"), "items", "agents")
assert any(a.get("slug") == "weft-byok" for a in agents), f"expected built-in weft-byok in {agents}"
cli_agents = subprocess.check_output(
    [str(tmp / "weft"), "agent", "list"],
    env={**os.environ, "WEFT_DATA": str(tmp / "source")},
    timeout=20,
).decode("utf-8", errors="replace")
assert "weft-byok" in cli_agents, f"expected weft-byok in `weft agent list`, got: {cli_agents!r}"
print("PASS GET /api/v1/acp/agents & `weft agent list`")

# 4e. Dynamic automation rules listing & dry-run test.
rules = extract_list(get_json("engine/rules"), "items", "rules")
assert len(rules) >= 3, f"expected at least 3 seeded automation rules, got {len(rules)}"
first_rule = rules[0]
dry_run = get_json(f"engine/rules/{first_rule['id']}:test", b"{}")
assert dry_run.get("rule_id") == first_rule["id"], dry_run
assert isinstance(dry_run.get("matched_count"), int) and dry_run["matched_count"] >= 0, dry_run
assert dry_run.get("planned_action"), dry_run
print(f"PASS GET /api/v1/engine/rules ({len(rules)} rules) & dry-run :test (matched={dry_run['matched_count']})")

# 4f. Tags visual preview payload & localized Insights with tag_cooccurrence.
tags = extract_list(get_json("tags"), "items")
assert tags, "expected seeded tags"
with_previews = [t for t in tags if isinstance(t.get("preview_assets"), list) and len(t["preview_assets"]) > 0]
assert with_previews, f"expected preview_assets on GET /api/v1/tags items, got {tags[:3]}"
sample_prev = with_previews[0]["preview_assets"][0]
assert sample_prev.get("id") and sample_prev.get("title") and sample_prev.get("media_kind"), sample_prev

insights = get_json("insights?locale=zh-CN")
cooc = insights.get("tag_cooccurrence")
if cooc is None:
    cooc = (insights.get("distribution") or {}).get("tag_cooccurrence")
assert isinstance(cooc, list) and len(cooc) > 0, f"expected tag_cooccurrence in insights, got keys={list(insights)}"
assert cooc[0].get("tag_a") and cooc[0].get("tag_b") and cooc[0].get("count", 0) > 0, cooc[0]
next_actions = (insights.get("funnel") or {}).get("next_actions") or []
if next_actions:
    assert any(cjk_re.search(a.get("title", "")) for a in next_actions), (
        f"expected localized zh-CN next_actions, got {next_actions}"
    )
print(f"PASS GET /api/v1/tags preview_assets ({len(with_previews)} tags) & GET /api/v1/insights?locale=zh-CN ({len(cooc)} tag pairs)")

# 4g. Public .weftpack export & fresh buyer CLI import (rewritten refs + translations).
with request(proj_path + ":export-pack", b"{}") as response:
    archive = tmp / "starter.weftpack"
    archive.write_bytes(response.read())
destination = tmp / "buyer"
raw = subprocess.check_output(
    [str(tmp / "weft"), "pack", "import", "--json", str(archive)],
    env={**os.environ, "WEFT_DATA": str(destination)},
    timeout=60,
)
result = json.loads(raw)
assert result["projects_imported"] == 1 and result["rewritten_refs"] > 0 and not result.get("issues"), result
with sqlite3.connect((destination / "vault/weft.db").as_uri() + "?mode=ro", uri=True) as db:
    doc, = db.execute("SELECT markdown_doc FROM creator_projects").fetchone()
    ids = {row[0] for row in db.execute("SELECT id FROM assets WHERE deleted_at IS NULL")}
    trans_docs = [row[0] for row in db.execute("SELECT markdown_doc FROM content_translations WHERE markdown_doc != ''")]
    buyer_trans, = db.execute("SELECT COUNT(*) FROM content_translations").fetchone()
refs = re.findall(r"weft://asset/([\w-]+(?:\.[\w-]+)*)", doc)
trans_refs = [r for d in trans_docs for r in re.findall(r"weft://asset/([\w-]+(?:\.[\w-]+)*)", d)]
assert len(refs) > 0 and set(refs) <= ids and set(trans_refs) <= ids, (
    f"dead weft://asset ref detected after buyer import (primary={refs}, translated={trans_refs})"
)
assert result["rewritten_refs"] in (len(refs), len(refs) + len(trans_refs)), (
    f"unexpected rewritten_refs={result['rewritten_refs']} (primary={len(refs)}, translated={len(trans_refs)})"
)
assert buyer_trans >= 1, "expected imported translations in buyer content_translations"
print(f"PASS public .weftpack export & fresh buyer CLI import ({len(refs)} primary refs, {len(trans_refs)} translated refs, {buyer_trans} imported translations)")
PY
exit "$failed"
