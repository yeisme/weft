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
    cmd internal pkg desktop scripts studio docs openspec deploy/docker README.md CHANGELOG.md '*.go' go.work.example go.mod go.sum \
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

if git grep --untracked -nIE '"net/[h]ttp"' -- internal/mcpserver ':!*_test.go'; then
  echo "FAIL net/http import found in non-test internal/mcpserver" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 net/http in internal/mcpserver"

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

# #50 M18 visual craft structural guards
if git grep --untracked -nIE '#(2563eb|2d6ae6)\b' -- 'studio/src/**/*.ts' 'studio/src/**/*.tsx' \
    ':!studio/**/*.test.ts' ':!studio/**/*.test.tsx' ':!studio/**/*.spec.ts' ':!studio/**/*.spec.tsx'; then
  echo "FAIL hardcoded #2563eb/#2d6ae6 literal found in non-test studio/src" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 hardcoded #2563eb/#2d6ae6 literals in non-test studio/src"

if git grep --untracked -nIE '(var\(|\s|^)--(surface|bg-card|bg-panel|border-hairline|border-strong|text-primary|text-secondary|text-muted|emerald|emerald-bg|emerald-border|amber|amber-bg|amber-border|info|info-bg|info-border)([:),;\s]|$)' -- \
    studio/src/index.css 'studio/src/**/*.ts' 'studio/src/**/*.tsx' \
    ':!studio/**/*.test.ts' ':!studio/**/*.test.tsx' ':!studio/**/*.spec.ts' ':!studio/**/*.spec.tsx'; then
  echo "FAIL dead compatibility alias token found in studio/src" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 dead compatibility alias tokens in studio/src"

if git grep --untracked -nIE '\bborder-dashed\b' -- 'studio/src/**/*.tsx' \
    ':!studio/**/*.test.tsx' ':!studio/**/*.spec.tsx' \
    ':!studio/src/features/vault/LibraryDropOverlay.tsx' \
    ':!studio/src/features/vault/CaptureTabFields.tsx' \
    ':!studio/src/app/VaultOverviewPanel.tsx' \
    ':!studio/src/features/tags/TagGalleryCard.tsx' \
    ':!studio/src/features/tasks/CanvasNodeCard.tsx' \
    ':!studio/src/components/markdown/LiveMarkdownEditor.tsx'; then
  echo "FAIL non-dropzone border-dashed found in non-test studio/src .tsx" >&2
  exit 1
else
  rc=$?
  [[ $rc == 1 ]] || exit "$rc"
fi
echo "PASS 0 non-dropzone border-dashed in non-test studio/src .tsx"

# 2. Pure-Go (CGO_ENABLED=0) root, desktop and packaging gates.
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
export WEFT_DATA="$tmp/source" WEFT_WATCH_DIRS= WEFT_ENTITLEMENT_MODE=enforced
"$tmp/weft" mcp --list-tools --json >"$tmp/tools.json"
python3 -I - "$tmp/tools.json" <<'PY'
import json, sys
from pathlib import Path
names = sorted(tool["name"] for tool in json.loads(Path(sys.argv[1]).read_text()))
expected = Path("internal/mcpserver/testdata/tools.golden").read_text().splitlines()
assert len(names) == 10 and names == expected, names
print("PASS exact 10 MCP tools")
PY

# 4. Isolated loopback daemon end-to-end M9 + M10 + M12 + M13 + M14 + M15 + M16 + M17 verification.
"$tmp/weft" serve --addr 127.0.0.1:0 >"$tmp/daemon.log" 2>&1 &
pid=$!
for ((i=0; i<200; i++)); do
  [[ -s "$WEFT_DATA/run/weftd.json" ]] && break
  if ! kill -0 "$pid" 2>/dev/null; then cat "$tmp/daemon.log" >&2; exit 1; fi
  sleep 0.05
done
[[ -s "$WEFT_DATA/run/weftd.json" ]] || { echo "FAIL daemon readiness timeout" >&2; exit 1; }

python3 -I - "$tmp" <<'PY'
import io, json, os, re, secrets, sqlite3, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler

tmp = Path(sys.argv[1])
run = tmp / "source/run"
base = json.loads((run / "weftd.json").read_text())["endpoint"]
assert re.fullmatch(r"http://127\.0\.0\.1:\d+", base), "expected ephemeral loopback endpoint"
headers = {"X-Weft-Token": (run / "token").read_text().strip(), "Content-Type": "application/json"}
client = build_opener(ProxyHandler({}))
cjk_re = re.compile(r"[\u4e00-\u9fff]")

def request(path, data=None, method=None, timeout=30):
    return client.open(Request(base + "/api/v1/" + path, headers=headers, data=data, method=method), timeout=timeout)

def request_json(path, data=None, method=None, timeout=30):
    with request(path, data=data, method=method, timeout=timeout) as response:
        raw = response.read().decode("utf-8", errors="replace")
        return response.status, json.loads(raw), raw

def request_json_allow_error(path, data=None, method=None, timeout=30):
    try:
        return request_json(path, data=data, method=method, timeout=timeout)
    except HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        return exc.code, json.loads(raw), raw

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

# 4b. Token-preserving translation run preserving code, readable @[Title](weft://...) and bare weft://asset/<id>.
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
readable_asset_ref = f"@[瑞士暖纸十二栏版面网格]({asset_ref})"
readable_task_ref = "@[发布前检查清单](weft://task/tsk_verify_keep)"
readable_topic_ref = "@[瑞士平面体系](weft://topic/top_verify_keep)"
readable_module_ref = "@[版式设计模块](weft://module/mod_verify_keep)"
probe_doc = (
    "---\nlang: zh-CN\n---\n# 双语无损测试\n\n"
    "请保留代码块、可读引用与传统资产引用：\n\n"
    f"```ts\n{fence_line}\n```\n\n"
    f"行内代码 {inline_code}、可读素材引用 {readable_asset_ref}、任务引用 {readable_task_ref}、"
    f"话题引用 {readable_topic_ref}、模块引用 {readable_module_ref} 与传统链接 {asset_ref} 必须保持原样。\n"
)
probe_proj = get_json("projects", json.dumps({
    "title": "无损翻译验证项目",
    "summary": "验证代码块、可读实体引用与内部链接不被翻译损坏。",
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
    assert asset_ref in tr_doc, f"bare weft://asset ref corrupted: {tr_doc!r}"
    assert re.search(r"@\[[^\]]+\]\(" + re.escape(asset_ref) + r"\)", tr_doc), (
        f"readable @[Title](weft://asset/<id>) ref corrupted: {tr_doc!r}"
    )
    for entity_uri in ("weft://task/tsk_verify_keep", "weft://topic/top_verify_keep", "weft://module/mod_verify_keep"):
        assert re.search(r"@\[[^\]]+\]\(" + re.escape(entity_uri) + r"\)", tr_doc), (
            f"readable entity ref {entity_uri} corrupted: {tr_doc!r}"
        )
    if tr_res.get("provider_mode") == "offline_glossary":
        assert readable_asset_ref in tr_doc, f"expected exact readable mention in offline_glossary mode: {tr_doc!r}"
    assert "[[WEFT_KEEP_" not in tr_doc, f"sentinel token leaked into translated output: {tr_doc!r}"
    print("PASS token-preserving POST /api/v1/translate:run (code, @[Title](weft://...) & bare weft://asset/<id> intact)")
finally:
    with request(f"projects/{probe_proj['id']}", method="DELETE"):
        pass

# 4c. Pack privacy audit + default & bilingual standalone showcase.html.
audit = get_json(proj_path + "/pack-audit")
# The starter library grows over time (M17 adds musical WAV tracks), so only the 6-item floor is pinned.
assert audit["ready_to_ship"] and audit["eligible_count"] >= 6 and audit["has_cover"], audit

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

# 4g. M12 seeded topics & modules.
topics = extract_list(get_json("topics"), "items", "topics")
assert len(topics) >= 2, f"expected >= 2 seeded topics, got {len(topics)}"
seeded_modules = [m for t in topics for m in (t.get("modules") or [])]
assert len(seeded_modules) >= 6, f"expected >= 6 seeded topic modules, got {len(seeded_modules)}"
for topic in topics:
    assert topic.get("id") and topic.get("name"), topic
    assert isinstance(topic.get("open_task_count", 0), int) and isinstance(topic.get("total_task_count", 0), int), topic
print(f"PASS GET /api/v1/topics ({len(topics)} topics, {len(seeded_modules)} modules)")

# 4h. M12 seeded tasks, CRUD lifecycle and idempotent project checklist :sync-tasks.
tasks = extract_list(get_json("tasks"), "items", "tasks")
assert len(tasks) >= 6, f"expected >= 6 seeded tasks, got {len(tasks)}"

created_resp = get_json("tasks", json.dumps({
    "title": "M12 发布核验任务",
    "description_md": f"核验可读引用 {readable_asset_ref}",
    "status": "todo",
    "priority": "p1",
    "assignee_kind": "user",
    "tags": ["m12-verify"],
}).encode("utf-8"))
created_task = created_resp.get("task") if isinstance(created_resp.get("task"), dict) else created_resp
created_task_id = created_task.get("id")
assert created_task_id, f"expected task id on POST /api/v1/tasks, got {created_resp}"
try:
    patched_resp = get_json(
        f"tasks/{created_task_id}",
        json.dumps({"status": "in_progress", "priority": "p0"}).encode("utf-8"),
        method="PATCH",
    )
    patched_task = patched_resp.get("task") if isinstance(patched_resp.get("task"), dict) else patched_resp
    assert patched_task.get("status") == "in_progress" and patched_task.get("priority") == "p0", patched_resp
finally:
    with request(f"tasks/{created_task_id}", method="DELETE"):
        pass
remaining_tasks = extract_list(get_json("tasks"), "items", "tasks")
assert all(t.get("id") != created_task_id for t in remaining_tasks), f"deleted task {created_task_id} still listed"

sync_proj = get_json("projects", json.dumps({
    "title": "M12 清单同步核验项目",
    "summary": "验证 Build 清单与任务中心双向同步。",
    "stage": "building",
    "markdown_doc": "# 清单同步\n\n- [ ] 检查打包产物\n- [x] 核对封面版权\n",
}).encode("utf-8"))
synced_ids = []
try:
    sync_res = get_json(f"projects/{sync_proj['id']}:sync-tasks", b"{}")
    synced_items = extract_list(sync_res, "items", "tasks")
    synced_ids = [t["id"] for t in synced_items if t.get("id")]
    assert len(synced_items) >= 2, f"expected >= 2 synced checklist tasks, got {sync_res}"
    synced_statuses = {t.get("status") for t in synced_items}
    assert "todo" in synced_statuses and "done" in synced_statuses, (
        f"expected both todo and done statuses after :sync-tasks, got {synced_items}"
    )
    sync_res_again = get_json(f"projects/{sync_proj['id']}:sync-tasks", b"{}")
    assert sync_res_again.get("created", 0) == 0, f"expected idempotent :sync-tasks created=0, got {sync_res_again}"
finally:
    for tid in synced_ids:
        with request(f"tasks/{tid}", method="DELETE"):
            pass
    with request(f"projects/{sync_proj['id']}", method="DELETE"):
        pass
print(f"PASS GET/POST/PATCH/DELETE /api/v1/tasks ({len(tasks)} seeded) + idempotent :sync-tasks")

# 4i. M12 cross-entity tags endpoint GET /api/v1/tags/{key}/entities.
asset_tag_keys = {t.get("key") for t in tags if t.get("key")}
planning_tag_keys = set()
for item in topics + seeded_modules + tasks:
    for tk in (item.get("tags") or []):
        if tk:
            planning_tag_keys.add(tk)
shared_tags = sorted(asset_tag_keys & planning_tag_keys)
if shared_tags:
    probe_tag = shared_tags[0]
    ent = get_json(f"tags/{quote(probe_tag, safe='')}/entities")
    for field in ("assets", "tasks", "topics", "modules"):
        assert isinstance(ent.get(field), list), f"expected list field {field} in tag entities: {ent}"
    assert len(ent["assets"]) >= 1, f"expected assets for shared tag {probe_tag!r}, got {ent}"
    assert (len(ent["tasks"]) + len(ent["topics"]) + len(ent["modules"])) >= 1, (
        f"expected tasks/topics/modules for shared tag {probe_tag!r}, got {ent}"
    )
    print(
        f"PASS GET /api/v1/tags/{probe_tag}/entities "
        f"(assets={len(ent['assets'])}, tasks={len(ent['tasks'])}, topics={len(ent['topics'])}, modules={len(ent['modules'])})"
    )
else:
    asset_probe_tag = sorted(asset_tag_keys)[0]
    ent_a = get_json(f"tags/{quote(asset_probe_tag, safe='')}/entities")
    for field in ("assets", "tasks", "topics", "modules"):
        assert isinstance(ent_a.get(field), list), f"expected list field {field} in tag entities: {ent_a}"
    assert len(ent_a["assets"]) >= 1, f"expected assets for tag {asset_probe_tag!r}, got {ent_a}"
    assert planning_tag_keys, "expected seeded tags on topics, modules or tasks"
    plan_probe_tag = sorted(planning_tag_keys)[0]
    ent_p = get_json(f"tags/{quote(plan_probe_tag, safe='')}/entities")
    for field in ("assets", "tasks", "topics", "modules"):
        assert isinstance(ent_p.get(field), list), f"expected list field {field} in tag entities: {ent_p}"
    assert (len(ent_p["tasks"]) + len(ent_p["topics"]) + len(ent_p["modules"])) >= 1, (
        f"expected planning entities for tag {plan_probe_tag!r}, got {ent_p}"
    )
    print(f"PASS GET /api/v1/tags/{{key}}/entities ({asset_probe_tag} assets={len(ent_a['assets'])}, {plan_probe_tag} planning linked)")

# 4j. M12 Vercel & Cloudflare deploy providers (zero plaintext tokens), offline bundle.zip & bundle deploy history.
providers_payload = get_json("deploy/providers")
providers = extract_list(providers_payload, "items", "providers")
by_provider = {p.get("provider"): p for p in providers if isinstance(p, dict)}
assert "vercel" in by_provider and "cloudflare" in by_provider, f"expected vercel & cloudflare in {providers_payload}"

secret_field_names = {"token", "api_key", "api_token", "access_token", "secret", "password", "client_secret", "refresh_token", "code_verifier"}
def assert_no_secret_fields(node, path="root"):
    if isinstance(node, dict):
        for k, v in node.items():
            assert k.lower() not in secret_field_names, f"plaintext secret field exposed at {path}.{k}"
            assert_no_secret_fields(v, f"{path}.{k}")
    elif isinstance(node, list):
        for idx, elem in enumerate(node):
            assert_no_secret_fields(elem, f"{path}[{idx}]")

assert_no_secret_fields(providers_payload)
serialized_providers = json.dumps(providers_payload)
for env_key in ("VERCEL_TOKEN", "CLOUDFLARE_API_TOKEN"):
    env_val = os.environ.get(env_key, "").strip()
    if len(env_val) >= 8:
        assert env_val not in serialized_providers, f"plaintext {env_key} leaked in /deploy/providers response"

for pname in ("vercel", "cloudflare"):
    p = by_provider[pname]
    assert isinstance(p.get("connected"), bool), p
    assert p.get("auth_source") in ("token", "cli", "env", "none"), p
    assert str(p.get("token_create_url", "")).startswith("https://"), p

with request("deploy/bundle.zip?target=hub&locale=bilingual") as response:
    bundle_bytes = response.read()
with zipfile.ZipFile(io.BytesIO(bundle_bytes), "r") as zf:
    assert zf.testzip() is None, "corrupted deploy/bundle.zip archive"
    zip_names = set(zf.namelist())
    for required_file in ("index.html", "vercel.json", "wrangler.toml"):
        assert required_file in zip_names, f"missing {required_file} in deploy/bundle.zip: {sorted(zip_names)}"
    hub_html = zf.read("index.html").decode("utf-8", errors="replace")
    assert "<html" in hub_html.lower(), "expected valid HTML in deploy/bundle.zip index.html"
    assert "allow-same-origin" not in hub_html.lower(), "forbidden allow-same-origin found in deploy/bundle.zip index.html"
    assert cjk_re.search(hub_html) and ("EN" in hub_html or "English" in hub_html), (
        "expected bilingual hub content in deploy/bundle.zip index.html"
    )
    vercel_cfg = json.loads(zf.read("vercel.json").decode("utf-8"))
    assert isinstance(vercel_cfg, dict), f"expected JSON object in vercel.json, got {vercel_cfg!r}"
    wrangler_cfg = zf.read("wrangler.toml").decode("utf-8")
    assert wrangler_cfg.strip(), "expected non-empty wrangler.toml in deploy/bundle.zip"

run_resp = get_json("deploy/run", json.dumps({
    "provider": "bundle",
    "target_kind": "hub",
    "site_name": "weft-verify-hub",
    "locale": "bilingual",
}).encode("utf-8"))
dep = run_resp.get("deployment") if isinstance(run_resp.get("deployment"), dict) else run_resp
dep_id = dep.get("id")
assert dep_id and dep.get("provider") == "bundle" and dep.get("status") == "ready", run_resp

history = extract_list(get_json("deploy/history?limit=30"), "items", "deployments")
recorded = next((h for h in history if h.get("id") == dep_id), None)
assert recorded is not None and recorded.get("provider") == "bundle" and recorded.get("status") == "ready", (
    f"bundle deployment {dep_id} missing from GET /api/v1/deploy/history: {history}"
)
print(f"PASS GET /api/v1/deploy/providers (redacted) + bundle.zip ({len(zip_names)} files, 0 allow-same-origin) + deploy/history")

# 4k. Public .weftpack export & fresh buyer CLI import (readable @[Title](weft://asset/<id>) rewrite + translations).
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
readable_refs = re.findall(r"@\[[^\]]+\]\(weft://asset/([\w-]+(?:\.[\w-]+)*)\)", doc)
trans_refs = [r for d in trans_docs for r in re.findall(r"weft://asset/([\w-]+(?:\.[\w-]+)*)", d)]
readable_trans_refs = [
    r for d in trans_docs for r in re.findall(r"@\[[^\]]+\]\(weft://asset/([\w-]+(?:\.[\w-]+)*)\)", d)
]
assert len(refs) > 0 and len(readable_refs) > 0, (
    f"expected readable @[Title](weft://asset/<id>) refs after buyer import (refs={refs}, readable={readable_refs})"
)
assert set(refs) <= ids and set(readable_refs) <= ids and set(trans_refs) <= ids and set(readable_trans_refs) <= ids, (
    f"dead weft://asset ref detected after buyer import (primary={refs}, readable={readable_refs}, translated={trans_refs})"
)
assert result["rewritten_refs"] in (len(refs), len(refs) + len(trans_refs)), (
    f"unexpected rewritten_refs={result['rewritten_refs']} (primary={len(refs)}, translated={len(trans_refs)})"
)
assert buyer_trans >= 1, "expected imported translations in buyer content_translations"
print(
    f"PASS public .weftpack export & fresh buyer CLI import "
    f"({len(readable_refs)}/{len(refs)} readable primary refs, {len(readable_trans_refs)}/{len(trans_refs)} translated refs, {buyer_trans} imported translations)"
)

# 4l. M13 unified cross-entity search endpoint GET /api/v1/search?q=瑞士.
search_status, search_res, _ = request_json(f"search?q={quote('瑞士', safe='')}")
assert search_status == 200, f"expected 200 on GET /api/v1/search, got {search_status}"
assert isinstance(search_res.get("hits"), list) and len(search_res["hits"]) >= 1, (
    f"expected non-empty 'hits' from GET /api/v1/search?q=瑞士, got {search_res}"
)
assert isinstance(search_res.get("counts"), dict), f"expected counts object in /search response: {search_res}"
print(f"PASS GET /api/v1/search?q=瑞士 ({len(search_res['hits'])} hits)")

# 4m. M13 Spatial Canvas seeded default board GET /api/v1/canvas/boards/default.
canvas_status, canvas_board, _ = request_json("canvas/boards/default")
assert canvas_status == 200, f"expected 200 on GET /api/v1/canvas/boards/default, got {canvas_status}"
assert isinstance(canvas_board.get("nodes"), list) and len(canvas_board["nodes"]) >= 1, (
    f"expected seeded 'nodes' in canvas/boards/default, got {canvas_board}"
)
assert isinstance(canvas_board.get("edges"), list) and len(canvas_board["edges"]) >= 1, (
    f"expected seeded 'edges' in canvas/boards/default, got {canvas_board}"
)
print(f"PASS GET /api/v1/canvas/boards/default ({len(canvas_board['nodes'])} nodes, {len(canvas_board['edges'])} edges)")

# 4n. M13 autonomous Research Watches & Digests (list + forced :run + digests check).
watch_status, watches_payload, _ = request_json("research/watches")
assert watch_status == 200 and isinstance(watches_payload.get("watches"), list), (
    f"expected 200 and 'watches' list from GET /api/v1/research/watches, got status={watch_status} payload={watches_payload}"
)
watches = watches_payload["watches"]
created_watch_id = None
if watches and watches[0].get("id"):
    run_watch_id = watches[0]["id"]
else:
    w_status, created_w, _ = request_json(
        "research/watches",
        json.dumps({
            "target_kind": "topic",
            "target_id": topics[0]["id"],
            "name": "M13 发布核验调研",
            "urls": [],
            "keywords": ["瑞士", "版式"],
            "prompt": "汇总离线核验摘要",
            "schedule": "manual",
            "enabled": True,
        }).encode("utf-8"),
    )
    assert w_status in (200, 201), f"expected 200/201 creating fallback research watch, got {w_status}: {created_w}"
    w_obj = created_w.get("watch") if isinstance(created_w.get("watch"), dict) else created_w
    run_watch_id = w_obj["id"]
    created_watch_id = run_watch_id
try:
    run_status, run_res, _ = request_json(
        f"research/watches/{run_watch_id}:run",
        b'{"force":true}',
        timeout=45,
    )
    assert run_status == 200, f"expected 200 on POST /api/v1/research/watches/{run_watch_id}:run, got {run_status}: {run_res}"
    assert isinstance(run_res.get("digest"), dict) and run_res["digest"].get("id"), (
        f"expected digest object from research watch :run, got {run_res}"
    )
    dig_status, digests_payload, _ = request_json("research/digests")
    assert dig_status == 200, f"expected 200 on GET /api/v1/research/digests, got {dig_status}"
    digests = extract_list(digests_payload, "digests", "items")
    assert len(digests) >= 1, f"expected >= 1 research digest, got {digests_payload}"
finally:
    if created_watch_id:
        with request(f"research/watches/{created_watch_id}", method="DELETE"):
            pass
print(f"PASS GET /api/v1/research/watches ({len(watches)} seeded) + :run + GET /api/v1/research/digests ({len(digests)} digests)")

# 4o. M13 Remote ACP (acp.remote.v1): 6-engine registry, AGY R4 hard-block & one-time enr_ enrollment.
eng_status, eng_payload, eng_raw = request_json("acp/remote/engines")
assert eng_status == 200, f"expected 200 on GET /api/v1/acp/remote/engines, got {eng_status}"
assert "acp.remote.v1" in eng_raw, f"expected 'acp.remote.v1' in /acp/remote/engines: {eng_payload}"
assert "/" + "Users/" not in eng_raw, f"host home path leaked in /acp/remote/engines: {eng_raw}"
engines_list = extract_list(eng_payload, "engines", "items")
agy_eng = next((e for e in engines_list if (e.get("engine_id") or e.get("id")) == "agy-acp"), None)
assert agy_eng is not None, f"expected 'agy-acp' in /acp/remote/engines: {eng_payload}"
assert agy_eng.get("local_only_non_route") is True or agy_eng.get("local_only_non_routable") is True, (
    f"expected agy-acp local_only_non_route=true, got {agy_eng}"
)

risk_status, risk_payload, risk_raw = request_json(
    "acp/remote:classify-risk",
    json.dumps({"engine_id": "agy-acp", "remote": True, "tool_name": "shell"}).encode("utf-8"),
)
assert risk_status == 200, f"expected 200 on POST /api/v1/acp/remote:classify-risk, got {risk_status}"
assert "agy_reverse_proxy_prohibited" in risk_raw and '"R4"' in risk_raw, (
    f"expected R4 + agy_reverse_proxy_prohibited for remote agy-acp, got {risk_payload}"
)

# 4w. M16 Free entitlement gates, 14-day trial unlock and storefront white-label.
license_status, license_payload, license_raw = request_json("license/status")
assert license_status == 200, f"expected 200 on GET /api/v1/license/status, got {license_status}: {license_payload}"
assert license_payload.get("tier") == "free" and license_payload.get("pro_active") is False, license_payload
free_limits = license_payload.get("limits") or {}
assert free_limits.get("max_sync_peers") == 2, free_limits
assert free_limits.get("max_research_watches") == 3, free_limits
assert free_limits.get("max_workspaces") == 1, free_limits
assert free_limits.get("remote_acp") is False, free_limits
assert free_limits.get("white_label_branding") is False, free_limits

def assert_pro_required(status, payload, feature, label):
    assert status == 402, f"expected 402 for {label}, got {status}: {payload}"
    error = payload.get("error") or {}
    assert error.get("code") == "PRO_REQUIRED", f"expected PRO_REQUIRED for {label}, got {payload}"
    assert (error.get("details") or {}).get("feature") == feature, (
        f"expected feature={feature} for {label}, got {payload}"
    )

enroll_status, enroll_payload, enroll_raw = request_json_allow_error(
    "acp/remote/nodes:enroll",
    json.dumps({"name": "m13-verify-node", "transport": "https_sse", "allowed_risk_tier": "R1"}).encode("utf-8"),
)
assert_pro_required(enroll_status, enroll_payload, "remote_acp", "Free Remote ACP enrollment")

workspace_status, workspace_payload, _ = request_json_allow_error(
    "auth/workspaces", json.dumps({"name": "M16 Free second workspace"}).encode("utf-8")
)
assert_pro_required(workspace_status, workspace_payload, "max_workspaces", "Free second workspace")

assert projects and projects[0].get("id"), f"expected at least one project for M16 branding checks, got {projects}"
project_id = projects[0]["id"]
branding_status, branding_payload, _ = request_json_allow_error(
    f"projects/{quote(project_id, safe='')}", b'{"hide_branding":true}', method="PATCH"
)
assert_pro_required(branding_status, branding_payload, "white_label_branding", "Free white-label branding")
with request(f"projects/{quote(project_id, safe='')}/showcase.html") as showcase_response:
    free_showcase = showcase_response.read().decode("utf-8", errors="replace")
assert "Built with Weft" in free_showcase or "由 Weft" in free_showcase, (
    "expected Built with Weft or 由 Weft attribution in Free showcase footer"
)

trial_status, trial_payload, _ = request_json("license/trial:start", b"{}", method="POST")
assert trial_status == 200, f"expected 200 on POST /api/v1/license/trial:start, got {trial_status}: {trial_payload}"
assert trial_payload.get("tier") == "trial", trial_payload
assert trial_payload.get("pro_active") is True, trial_payload
assert trial_payload.get("trial_active") is True, trial_payload
assert trial_payload.get("trial_used") is True, trial_payload
assert trial_payload.get("trial_days_left") == 14, trial_payload
trial_limits = trial_payload.get("limits") or {}
assert trial_limits.get("remote_acp") is True, trial_limits
assert trial_limits.get("white_label_branding") is True, trial_limits

enroll_status, enroll_payload, enroll_raw = request_json(
    "acp/remote/nodes:enroll",
    json.dumps({"name": "m13-verify-node", "transport": "https_sse", "allowed_risk_tier": "R1"}).encode("utf-8"),
)
assert enroll_status == 201, f"expected 201 on POST /api/v1/acp/remote/nodes:enroll, got {enroll_status}: {enroll_payload}"
assert "enr_" in enroll_raw and "lares-node connect" in enroll_raw, (
    f"expected enr_ token + 'lares-node connect' in :enroll response, got {enroll_payload}"
)
token_match = re.search(r"enr_[A-Za-z0-9._-]+", enroll_raw)
assert token_match, f"expected parseable enr_ token in :enroll response: {enroll_payload}"
enrolled_token = token_match.group(0)
enrolled_node = enroll_payload.get("node") if isinstance(enroll_payload.get("node"), dict) else enroll_payload
enrolled_node_id = enrolled_node.get("id") or enroll_payload.get("id")
try:
    nodes_status, nodes_payload, nodes_raw = request_json("acp/remote/nodes")
    assert nodes_status == 200, f"expected 200 on GET /api/v1/acp/remote/nodes, got {nodes_status}"
    assert_no_secret_fields(nodes_payload)
    assert enrolled_token not in nodes_raw, "one-time enr_ token leaked in GET /api/v1/acp/remote/nodes"
finally:
    if enrolled_node_id:
        with request(f"acp/remote/nodes/{enrolled_node_id}", method="DELETE"):
            pass
white_label_status, white_label_payload, _ = request_json(
    f"projects/{quote(project_id, safe='')}",
    json.dumps({"hide_branding": True, "custom_footer": "Studio Custom Brand 2026"}).encode("utf-8"),
    method="PATCH",
)
assert white_label_status == 200, f"expected 200 for trial white-label update, got {white_label_status}: {white_label_payload}"
with request(f"projects/{quote(project_id, safe='')}/showcase.html") as showcase_response:
    white_label_showcase = showcase_response.read().decode("utf-8", errors="replace")
assert "Studio Custom Brand 2026" in white_label_showcase, "custom footer missing from trial showcase"
assert "Built with Weft" not in white_label_showcase and "由 Weft" not in white_label_showcase, (
    "default Weft attribution remained after white-label update"
)
reset_status, reset_payload, _ = request_json(
    f"projects/{quote(project_id, safe='')}",
    b'{"hide_branding":false,"custom_footer":""}',
    method="PATCH",
)
assert reset_status == 200, f"expected 200 resetting storefront branding, got {reset_status}: {reset_payload}"
print("PASS M16 Free entitlement limits and PRO_REQUIRED gates, 14-day trial unlock, Remote ACP unlock and white-label storefront")
print(f"PASS Remote ACP acp.remote.v1 ({len(engines_list)} engines, agy-acp R4 blocked, enr_ enrollment 201 & non-echo)")

# 4p. M14 Spatial Canvas power endpoints: :auto-layout, :export-markdown, :export-project & :hydrate-topic.
auto_status, auto_res, _ = request_json("canvas/boards/default:auto-layout", b"{}")
assert auto_status == 200, f"expected 200 on POST /api/v1/canvas/boards/default:auto-layout, got {auto_status}: {auto_res}"
assert isinstance(auto_res.get("updated"), int) and auto_res["updated"] >= 1, (
    f"expected integer 'updated' >= 1 from :auto-layout, got {auto_res}"
)
assert isinstance(auto_res.get("nodes"), list) and len(auto_res["nodes"]) >= 1, (
    f"expected non-empty 'nodes' from :auto-layout, got {auto_res}"
)

md_status, md_res, _ = request_json("canvas/boards/default:export-markdown", b"{}")
assert md_status == 200, f"expected 200 on POST /api/v1/canvas/boards/default:export-markdown, got {md_status}: {md_res}"
assert isinstance(md_res.get("markdown"), str) and md_res["markdown"].strip(), (
    f"expected non-empty 'markdown' from :export-markdown, got {md_res}"
)

exp_status, exp_res, _ = request_json(
    "canvas/boards/default:export-project",
    json.dumps({"title": "M14 Canvas Export Verify"}).encode("utf-8"),
)
assert exp_status == 201, f"expected 201 on POST /api/v1/canvas/boards/default:export-project, got {exp_status}: {exp_res}"
exp_proj = exp_res.get("project")
assert isinstance(exp_proj, dict) and exp_proj.get("id"), f"expected 'project' with id from :export-project, got {exp_res}"
try:
    assert isinstance(exp_res.get("linked_asset_count"), int), (
        f"expected integer 'linked_asset_count' from :export-project, got {exp_res}"
    )
finally:
    with request(f"projects/{exp_proj['id']}", method="DELETE"):
        pass

first_topic_id = topics[0]["id"]
hyd_board_id = f"topic:{first_topic_id}"
hyd_body = json.dumps({"topic_id": first_topic_id, "locale": "zh-CN"}).encode("utf-8")
hyd_status, hyd_res, _ = request_json(f"canvas/boards/{hyd_board_id}:hydrate-topic", hyd_body)
assert hyd_status == 200, f"expected 200 on POST /api/v1/canvas/boards/{hyd_board_id}:hydrate-topic, got {hyd_status}: {hyd_res}"
assert isinstance(hyd_res.get("nodes"), list) and len(hyd_res["nodes"]) >= 1, (
    f"expected populated 'nodes' from :hydrate-topic, got {hyd_res}"
)
hyd_again_status, hyd_again_res, _ = request_json(f"canvas/boards/{hyd_board_id}:hydrate-topic", hyd_body)
assert hyd_again_status == 200 and hyd_again_res.get("created_count", 0) == 0, (
    f"expected idempotent :hydrate-topic created_count=0, got status={hyd_again_status} payload={hyd_again_res}"
)
print(
    f"PASS M14 Spatial Canvas endpoints (:auto-layout updated={auto_res['updated']}, "
    f":export-markdown {len(md_res['markdown'])} chars, :export-project 201 linked={exp_res['linked_asset_count']}, "
    f":hydrate-topic {len(hyd_res['nodes'])} nodes)"
)

# 4q. M14 Similar Assets & Insights studio_pulse telemetry.
sim_status, sim_res, _ = request_json(f"vault/assets/{quote(sample_asset_id, safe='')}/similar?limit=5")
assert sim_status == 200, f"expected 200 on GET /api/v1/vault/assets/{sample_asset_id}/similar, got {sim_status}: {sim_res}"
assert isinstance(sim_res.get("items"), list), f"expected 'items' list from /similar, got {sim_res}"
if sim_res["items"]:
    top_sim = sim_res["items"][0]
    assert isinstance(top_sim.get("asset"), dict) and top_sim["asset"].get("id") != sample_asset_id, top_sim
    assert isinstance(top_sim.get("similarity_score"), (int, float)), top_sim

ins_m14_status, ins_m14, _ = request_json("insights")
assert ins_m14_status == 200, f"expected 200 on GET /api/v1/insights, got {ins_m14_status}"
pulse = ins_m14.get("studio_pulse")
assert isinstance(pulse, dict), f"expected 'studio_pulse' in GET /api/v1/insights, got keys={list(ins_m14)}"
assert isinstance(pulse.get("canvas_nodes"), int) and pulse["canvas_nodes"] >= 1, (
    f"expected studio_pulse.canvas_nodes >= 1, got {pulse}"
)
assert isinstance(pulse.get("research_watches_active"), int) and pulse["research_watches_active"] >= 1, (
    f"expected studio_pulse.research_watches_active >= 1, got {pulse}"
)
print(
    f"PASS M14 GET /api/v1/vault/assets/{sample_asset_id}/similar ({len(sim_res['items'])} items) & "
    f"GET /api/v1/insights studio_pulse (canvas_nodes={pulse['canvas_nodes']}, research_watches_active={pulse['research_watches_active']})"
)

# 4r. M14 CLI parity (--no-daemon --json) & upgraded `weft doctor --json`.
def run_cli_json(*cli_args):
    raw_out = subprocess.check_output(
        [str(tmp / "weft"), *cli_args],
        env={**os.environ, "WEFT_DATA": str(tmp / "source")},
        timeout=30,
    ).decode("utf-8", errors="replace")
    assert "/" + "Users/" not in raw_out, f"host home path leaked in `weft {' '.join(cli_args)}`: {raw_out}"
    return json.loads(raw_out), raw_out

def find_json_key(node, key):
    if isinstance(node, dict):
        if key in node:
            return True, node[key]
        for v in node.values():
            ok, val = find_json_key(v, key)
            if ok:
                return True, val
    elif isinstance(node, list):
        for elem in node:
            ok, val = find_json_key(elem, key)
            if ok:
                return True, val
    return False, None

cli_search, _ = run_cli_json("search", "瑞士", "--no-daemon", "--json")
cli_search_hits = extract_list(cli_search, "hits", "items")
assert len(cli_search_hits) >= 1, f"expected hits from `weft search`, got {cli_search}"

cli_research, _ = run_cli_json("research", "list", "--no-daemon", "--json")
cli_watches = extract_list(cli_research, "watches", "items")
assert len(cli_watches) >= 1, f"expected watches from `weft research list`, got {cli_research}"

cli_canvas, _ = run_cli_json("canvas", "boards", "--no-daemon", "--json")
cli_boards = extract_list(cli_canvas, "boards", "items")
assert any((b.get("board_id") or b.get("id")) == "default" for b in cli_boards), (
    f"expected default board from `weft canvas boards`, got {cli_canvas}"
)

cli_remote_eng, _ = run_cli_json("remote", "engines", "--no-daemon", "--json")
cli_eng_list = extract_list(cli_remote_eng, "engines", "items")
cli_agy = next((e for e in cli_eng_list if (e.get("engine_id") or e.get("id")) == "agy-acp"), None)
assert cli_agy is not None and (
    cli_agy.get("local_only_non_route") is True or cli_agy.get("local_only_non_routable") is True
), f"expected agy-acp local_only_non_route=true from `weft remote engines`, got {cli_remote_eng}"

cli_doctor, _ = run_cli_json("doctor", "--json")
found_agy_lock, agy_lock_val = find_json_key(cli_doctor, "agy_local_only_locked")
assert found_agy_lock and agy_lock_val is True, (
    f"expected agy_local_only_locked=true in `weft doctor --json`, got {cli_doctor}"
)
print(
    f"PASS M14 CLI parity (search={len(cli_search_hits)} hits, research={len(cli_watches)} watches, "
    f"canvas={len(cli_boards)} boards, remote agy-acp locked, doctor agy_local_only_locked=true)"
)

# 4s. Local owner and workspace, four redacted providers and a real S256 start.
me = get_json("auth/me")
assert me["user"]["id"] == "usr_local_owner" and me["workspace"]["id"] == "ws_default"
assert any(ws["id"] == "ws_default" for ws in me["workspaces"])

oauth_path = "auth/oauth/providers"
probe_secret = secrets.token_hex(32)
client_id = "weft-release-client"
redirect_uri = base + "/api/v1/auth/oauth/github/callback"

def oauth_providers():
    payload = get_json(oauth_path)
    assert_no_secret_fields(payload)
    assert probe_secret not in json.dumps(payload), "OAuth secret leaked in provider list"
    rows = payload["providers"]
    assert len(rows) == 4 and {p["provider"] for p in rows} == {"github", "google", "feishu", "oidc"}
    return {p["provider"]: p for p in rows}

assert oauth_providers()["github"]["has_secret"] is False
saved = get_json(oauth_path + "/github", json.dumps({
    "client_id": client_id, "client_secret": probe_secret, "redirect_uri": redirect_uri, "enabled": True,
}).encode(), method="PUT")
assert_no_secret_fields(saved)
assert probe_secret not in json.dumps(saved), "OAuth secret leaked in provider update"
assert saved["provider"]["has_secret"] is True and oauth_providers()["github"]["has_secret"] is True
credential_file = tmp / "source/provider_credentials.json"
assert credential_file.stat().st_mode & 0o777 == 0o600, "expected owner-only credential store"

started = get_json("auth/oauth/github:start", b"{}")
assert_no_secret_fields(started)
assert probe_secret not in json.dumps(started), "OAuth secret leaked at start"
assert started["code_challenge_method"] == "S256" and started["state"]
authorize = urlsplit(started["authorize_url"])
assert authorize.scheme == "https" and authorize.hostname == "github.com"
params = parse_qs(authorize.query)
assert params["state"] == [started["state"]] and params["code_challenge_method"] == ["S256"]
assert params["client_id"] == [client_id] and params["redirect_uri"] == [redirect_uri]
assert re.fullmatch(r"[A-Za-z0-9_-]{43}", params["code_challenge"][0])
print("PASS M15 local owner/workspace, four OAuth providers, secret redaction and S256 authorization URL")

# 4t. Fork one logged task revision on two devices. Both change only its title.
info = get_json("runtime/info")
assert info["mode"] == "embedded" and info["device_id"]
pair = get_json("sync/pairing:create", b"{}")
assert re.fullmatch(r"[0-9]{6}", pair["pair_code"]), "expected six-digit pairing code"
assert pair["device_id"] == info["device_id"] and pair["expires_at"]

sync_task_id = tasks[-1]["id"]
task_path = "tasks/" + quote(sync_task_id, safe="")
get_json(task_path, b'{"title":"M15 common title"}', method="PATCH")
db_uri = (tmp / "source/vault/weft.db").as_uri() + "?mode=ro"
with sqlite3.connect(db_uri, uri=True) as db:
    base_op = db.execute(
        "SELECT seq, hlc, fields_json FROM sync_oplog WHERE entity_kind = 'task' AND entity_id = ? "
        "ORDER BY seq DESC LIMIT 1", (sync_task_id,),
    ).fetchone()
assert base_op, "expected the local task update in the OpLog"
base_seq, base_hlc, base_fields_json = base_op
base_fields = json.loads(base_fields_json)
assert base_fields["title"] == "M15 common title"
get_json(task_path, b'{"title":"M15 local title"}', method="PATCH")
peer = "m15-release-peer"
remote_ms = max(int(time.time() * 1000), int(base_hlc.split("-")[0], 16) + 1)
remote_op = {
    "op_id": "op_m15_release_conflict", "op_type": "upsert", "entity_kind": "task",
    "entity_id": sync_task_id, "device_id": peer, "user_id": "usr_local_owner",
    "hlc": f"{remote_ms:016x}-0000-{peer}", "base_hlc": base_hlc,
    "fields": {**base_fields, "title": "M15 remote title"}, "base_fields": base_fields,
    "blob_hashes": [],
}
exchange = get_json("sync/exchange", json.dumps({
    "device_id": peer, "since_seq": base_seq, "ops": [remote_op],
}).encode())
assert exchange["conflicts_created"] == 1 and exchange["server_hlc"]
conflicts = get_json("sync/conflicts?status=open")
matches = [c for c in conflicts["conflicts"] if c["entity_id"] == sync_task_id and c["status"] == "open"]
assert len(matches) == 1, "expected exactly one open conflict for the seeded task"
conflict = matches[0]
assert "title" in conflict["field_names"] and conflict["remote_device_id"] == peer
assert conflict["local_snapshot"]["title"] == "M15 local title"
assert conflict["remote_snapshot"]["title"] == "M15 remote title"
assert get_json(task_path)["title"] == "M15 local title", "unresolved exchange overwrote the local edit"
resolved = get_json("sync/conflicts/" + quote(conflict["id"], safe="") + ":resolve", b'{"strategy":"keep_remote"}')
assert resolved["conflict"]["status"] == "resolved_remote"
assert get_json(task_path)["title"] == "M15 remote title", "chosen remote value was not applied"
remaining = get_json("sync/conflicts?status=open")
assert all(c["id"] != conflict["id"] for c in (remaining["conflicts"] or []))
assert remaining["open_count"] == conflicts["open_count"] - 1
sync_status, _ = run_cli_json("sync", "status", "--no-daemon", "--json")
assert isinstance(sync_status, dict) and sync_status, "expected local sync diagnostics"
assert cli_doctor["schema_version"] == 11, "expected schema 11 from weft doctor --json"
assert cli_doctor.get("license_tier") in ("free", "trial", "pro", "studio", "team"), (
    f"expected a valid license tier from weft doctor --json, got {cli_doctor}"
)
assert isinstance(cli_doctor.get("trial_days_left"), int), (
    f"expected integer trial_days_left from weft doctor --json, got {cli_doctor}"
)
assert isinstance(cli_doctor.get("audio_tracks"), int), (
    f"expected integer audio_tracks from weft doctor --json, got {cli_doctor}"
)
assert isinstance(cli_doctor.get("trash_count"), int), (
    f"expected integer trash_count from weft doctor --json, got {cli_doctor}"
)
print("PASS M16/M17 embedded runtime, six-digit pairing, HLC title conflict and resolution, sync CLI and schema 11 license, audio and trash diagnostics")

# 4u. Link an actual HTML specimen, dispatch asynchronously and inspect the durable reply.
first_task = tasks[0]
first_task_path = "tasks/" + quote(first_task["id"], safe="")
html_assets = get_json("vault/assets?tag=html&limit=20")["items"]
html_id = next(a["id"] for a in html_assets if a["language"] == "html")
asset_ids = first_task.get("asset_ids") or []
if html_id not in asset_ids:
    get_json(first_task_path, json.dumps({"asset_ids": [html_id, *asset_ids]}).encode(), method="PATCH")
status, dispatch, _ = request_json(first_task_path + ":run-agent", json.dumps({
    "prompt_override": "检查版面规范", "async": True,
}).encode())
assert status in (200, 202), f"unexpected async dispatch HTTP {status}"
session_id = (dispatch.get("session") or {}).get("id") or dispatch.get("session_id")
assert session_id, "async task dispatch did not identify a session"
deadline = time.monotonic() + 15
while time.monotonic() < deadline:
    _, session, _ = request_json("agent/sessions/" + quote(session_id, safe=""), timeout=3)
    assert session["id"] == session_id
    assert session["status"] not in {"failed", "error", "cancelled"}, f"task Agent ended as {session['status']}"
    if session["status"] == "completed":
        replies = [m for m in session["messages"] if m["role"] == "assistant" and m["status"] == "done"]
        assert replies and all(m["content_markdown"].strip() for m in replies), "missing completed assistant reply"
        assert all(not re.search(r"<!doctype\s+html\b", m["content_markdown"], re.I) for m in replies), (
            "raw HTML document leaked in assistant content_markdown"
        )
        break
    time.sleep(0.1)
else:
    raise AssertionError("timed out waiting for async task Agent to complete")
print("PASS M15 async task dispatch, completed session and sanitized assistant Markdown")

# 4v. M16 offline Ed25519 license CLI keygen, issue, activate, status and tamper rejection.
lic_dir = tmp / "m16-license-cli"
lic_dir.mkdir(parents=True, exist_ok=True)
license_env = {**os.environ, "WEFT_DATA": str(lic_dir)}
license_env.pop("WEFT_LICENSE_PUBKEY", None)
keygen_raw = subprocess.check_output(
    [str(tmp / "weft"), "license", "keygen", "--json"], env=license_env, timeout=30
).decode("utf-8", errors="replace")
keygen = json.loads(keygen_raw)
public_key = keygen.get("public_key")
private_key = keygen.get("private_key")
assert isinstance(public_key, str) and public_key, f"license keygen did not return public_key: {keygen}"
assert isinstance(private_key, str) and private_key, "license keygen did not return private_key"
issuer_key = lic_dir / "issuer.key"
issuer_key.write_text(private_key + "\n")
issuer_key.chmod(0o600)
issue_raw = subprocess.check_output(
    [
        str(tmp / "weft"), "license", "issue", "--privkey-file", str(issuer_key),
        "--plan", "pro", "--edition", "perpetual", "--product", "weft",
        "--holder", "Verify Creator", "--json",
    ],
    env=license_env,
    timeout=30,
).decode("utf-8", errors="replace")
issued = json.loads(issue_raw)
license_key = issued.get("license_key")
assert isinstance(license_key, str) and license_key.startswith("WEFT-PRO."), (
    f"license issue did not return a WEFT-PRO key: {issued}"
)
activated_env = {**license_env, "WEFT_LICENSE_PUBKEY": public_key}
activate_raw = subprocess.check_output(
    [str(tmp / "weft"), "license", "activate", license_key, "--no-daemon", "--json"],
    env=activated_env,
    timeout=30,
).decode("utf-8", errors="replace")
activated = json.loads(activate_raw)
assert activated.get("tier") == "pro" and activated.get("pro_active") is True, activated
assert (activated.get("license") or {}).get("holder") == "Verify Creator", activated
license_file = lic_dir / "license.json"
assert license_file.stat().st_mode & 0o777 == 0o600, "expected license.json mode 0600"
tampered_key = license_key[:-4] + "AAAA"
tampered = subprocess.run(
    [str(tmp / "weft"), "license", "activate", tampered_key, "--no-daemon", "--json"],
    env=activated_env,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    timeout=30,
)
assert tampered.returncode != 0, "tampered license key unexpectedly activated"
status_raw = subprocess.check_output(
    [str(tmp / "weft"), "license", "status", "--no-daemon", "--json"],
    env=activated_env,
    timeout=30,
).decode("utf-8", errors="replace")
status_payload = json.loads(status_raw)
assert status_payload.get("tier") == "pro", status_payload
print("PASS M16 weft license keygen -> issue -> activate -> status, 0600 license state and tamper rejection")

# 4x. M16 local claim validation and Migration 010 SQLite shape.
claim_status, claim_payload, _ = request_json_allow_error("auth/claim-local", b"{}", method="POST")
assert claim_status == 400, f"expected 400 for local-owner claim validation, got {claim_status}: {claim_payload}"
assert (claim_payload.get("error") or {}).get("code") == "INVALID_ARGUMENT", claim_payload
with sqlite3.connect(db_uri, uri=True) as db:
    identity_claims_exists, = db.execute(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'identity_claims'"
    ).fetchone()
    project_columns = {row[1] for row in db.execute("PRAGMA table_info(creator_projects)")}
assert identity_claims_exists == 1, "Migration 010 identity_claims table is missing"
assert {"hide_branding", "custom_footer"}.issubset(project_columns), (
    f"Migration 010 branding columns are missing: {project_columns}"
)
print("PASS M16 claim-local INVALID_ARGUMENT validation and Migration 010 identity_claims/branding columns")

# 4y. M17 audio library: HI-RES metadata, 48-point waveform, synced LRC, byte ranges, playlists, backlinks and `weft music`.
m17_lib_status, m17_lib, m17_lib_raw = request_json("audio/library")
assert m17_lib_status == 200, f"expected 200 on GET /api/v1/audio/library, got {m17_lib_status}: {m17_lib_raw[:300]}"
assert "/" + "Users/" not in m17_lib_raw, "host home path leaked in GET /api/v1/audio/library"
assert_no_secret_fields(m17_lib)
m17_tracks, m17_albums = m17_lib.get("tracks"), m17_lib.get("albums")
m17_artists, m17_playlists = m17_lib.get("artists"), m17_lib.get("playlists")
assert all(isinstance(rows, list) for rows in (m17_tracks, m17_albums, m17_artists, m17_playlists)), (
    f"expected tracks, albums, artists and playlists lists from /audio/library, got keys={list(m17_lib)}"
)
assert len(m17_tracks) >= 3, f"expected >= 3 starter audio tracks, got {len(m17_tracks)}"
assert isinstance(m17_lib.get("hires_count"), int) and m17_lib["hires_count"] >= 3, (
    f"expected hires_count >= 3, got {m17_lib.get('hires_count')!r}"
)
assert m17_lib["hires_count"] == sum(1 for t in m17_tracks if t.get("is_hires") is True), (
    f"hires_count {m17_lib['hires_count']} disagrees with the is_hires flags of {len(m17_tracks)} tracks"
)
assert len(m17_albums) >= 1 and len(m17_artists) >= 1 and len(m17_playlists) >= 1, (
    f"expected >= 1 album, artist and playlist, got albums={len(m17_albums)} "
    f"artists={len(m17_artists)} playlists={len(m17_playlists)}"
)
for m17_track in m17_tracks:
    m17_peaks = m17_track.get("waveform_peaks")
    assert isinstance(m17_peaks, list) and len(m17_peaks) == 48 and all(
        isinstance(p, (int, float)) and 0 <= p <= 1 for p in m17_peaks
    ), f"expected 48 normalized waveform_peaks on track {m17_track.get('asset_id')}, got {m17_peaks!r}"
m17_first = m17_tracks[0]
assert m17_first.get("asset_id") and m17_first.get("is_hires") is True, f"expected a HI-RES first track, got {m17_first.get('asset_id')!r}"
assert "[00:" in (m17_first.get("lyrics_lrc") or ""), "expected synced [00:xx.xx] LRC lyrics on the first audio track"

m17_audio_url = m17_first.get("audio_url")
assert isinstance(m17_audio_url, str) and m17_audio_url, f"expected audio_url on the first track, got {m17_audio_url!r}"
if m17_audio_url.startswith(("http://", "https://")):
    m17_range_url = m17_audio_url
else:
    m17_range_url = base + (m17_audio_url if m17_audio_url.startswith("/") else "/" + m17_audio_url)
assert m17_range_url.startswith(base + "/"), f"audio_url must stay on the daemon origin, got {m17_audio_url!r}"
with client.open(Request(m17_range_url, headers={**headers, "Range": "bytes=0-63"}), timeout=30) as m17_range:
    m17_range_status = m17_range.status
    m17_content_range = m17_range.headers.get("Content-Range", "")
    m17_range_body = m17_range.read()
assert m17_range_status == 206, f"expected 206 Partial Content for Range: bytes=0-63, got {m17_range_status}"
assert m17_content_range.startswith("bytes 0-63/") and len(m17_range_body) == 64, (
    f"unexpected byte-range response: Content-Range={m17_content_range!r} body={len(m17_range_body)} bytes"
)

m17_original_lrc = m17_first.get("lyrics_lrc") or ""
m17_patched_lrc = "[00:00.00] M17 release verify intro\n[00:02.50] M17 release verify chorus"
m17_track_path = "audio/tracks/" + quote(m17_first["asset_id"], safe="")
m17_patch_status, m17_patched, m17_patch_raw = request_json(
    m17_track_path, json.dumps({"lyrics_lrc": m17_patched_lrc}).encode("utf-8"), method="PATCH"
)
assert m17_patch_status == 200, f"expected 200 on PATCH /api/v1/{m17_track_path}, got {m17_patch_status}: {m17_patch_raw[:300]}"
assert m17_patched.get("lyrics_lrc") == m17_patched_lrc, f"PATCH did not return the new lyrics_lrc: {m17_patch_raw[:300]}"
_, m17_lib_after, _ = request_json("audio/library")
m17_persisted = next((t for t in m17_lib_after["tracks"] if t.get("asset_id") == m17_first["asset_id"]), None)
assert m17_persisted is not None and m17_persisted.get("lyrics_lrc") == m17_patched_lrc, (
    "patched lyrics_lrc was not persisted in the audio library"
)
m17_restore_status, _, _ = request_json(
    m17_track_path, json.dumps({"lyrics_lrc": m17_original_lrc}).encode("utf-8"), method="PATCH"
)
assert m17_restore_status == 200, f"expected 200 restoring the original lyrics_lrc, got {m17_restore_status}"

m17_playlist_track_ids = [t["asset_id"] for t in m17_tracks[:3]]
m17_create_status, m17_playlist, m17_create_raw = request_json(
    "audio/playlists",
    json.dumps({
        "name": "M17 release verify playlist",
        "description": "Temporary playlist created by scripts/release-verify.sh.",
        "track_ids": m17_playlist_track_ids,
    }).encode("utf-8"),
    method="POST",
)
assert m17_create_status == 201 and m17_playlist.get("id"), (
    f"expected 201 and a playlist id from POST /api/v1/audio/playlists, got {m17_create_status}: {m17_create_raw[:300]}"
)
m17_playlist_path = "audio/playlists/" + quote(m17_playlist["id"], safe="")
m17_reversed_ids = list(reversed(m17_playlist_track_ids))
try:
    m17_put_status, m17_put_playlist, m17_put_raw = request_json(
        m17_playlist_path + "/items", json.dumps({"track_ids": m17_reversed_ids}).encode("utf-8"), method="PUT"
    )
    assert m17_put_status == 200, f"expected 200 on PUT /api/v1/{m17_playlist_path}/items, got {m17_put_status}: {m17_put_raw[:300]}"
    assert m17_put_playlist.get("track_ids") == m17_reversed_ids, (
        f"expected reversed track order {m17_reversed_ids}, got {m17_put_playlist.get('track_ids')}"
    )
    _, m17_lib_playlist, _ = request_json("audio/library")
    m17_listed = next((p for p in (m17_lib_playlist.get("playlists") or []) if p.get("id") == m17_playlist["id"]), None)
    assert m17_listed is not None and m17_listed.get("track_ids") == m17_reversed_ids, (
        "reordered playlist was not persisted in the audio library"
    )
finally:
    m17_delete_status, m17_delete_payload, _ = request_json_allow_error(m17_playlist_path, method="DELETE")
assert m17_delete_status == 200, f"expected 200 on DELETE /api/v1/{m17_playlist_path}, got {m17_delete_status}: {m17_delete_payload}"
_, m17_lib_final, _ = request_json("audio/library")
assert all(p.get("id") != m17_playlist["id"] for p in (m17_lib_final.get("playlists") or [])), "deleted playlist is still listed"

# Backlinks: a source project cites a target by [[Title]] and weft://project/<id>; the starter pack must answer too.
m17_suffix = secrets.token_hex(4)
m17_target = get_json("projects", json.dumps({
    "title": f"m17 backlink target {m17_suffix}",
    "summary": "Backlink target for release verification.",
    "stage": "building",
    "markdown_doc": "# Backlink target\n",
}).encode("utf-8"))
m17_source = None
try:
    m17_source = get_json("projects", json.dumps({
        "title": f"m17 backlink source {m17_suffix}",
        "summary": "Backlink source for release verification.",
        "stage": "building",
        "markdown_doc": f"# Backlink source\n\nSee [[{m17_target['title']}]] and weft://project/{m17_target['id']}.\n",
    }).encode("utf-8"))
    m17_bl_status, m17_backlinks, m17_bl_raw = request_json(f"projects/{quote(m17_target['id'], safe='')}/backlinks")
    assert m17_bl_status == 200, f"expected 200 on GET /api/v1/projects/{{id}}/backlinks, got {m17_bl_status}: {m17_bl_raw[:300]}"
    assert m17_backlinks.get("project_id") == m17_target["id"], f"unexpected backlinks project_id: {m17_bl_raw[:300]}"
    assert isinstance(m17_backlinks.get("items"), list) and isinstance(m17_backlinks.get("total"), int), (
        f"expected items list and integer total from backlinks, got {m17_bl_raw[:300]}"
    )
    assert m17_backlinks["total"] >= 1, f"expected backlinks total >= 1, got {m17_bl_raw[:300]}"
    assert any(item.get("source_id") == m17_source["id"] for item in m17_backlinks["items"]), (
        f"expected backlink from source project {m17_source['id']}, got {m17_bl_raw[:300]}"
    )
    m17_seed_bl_status, m17_seed_backlinks, m17_seed_bl_raw = request_json(f"projects/{quote(project_id, safe='')}/backlinks")
    assert m17_seed_bl_status == 200 and isinstance(m17_seed_backlinks.get("total"), int), (
        f"expected backlinks shape for the starter project, got {m17_seed_bl_raw[:300]}"
    )
finally:
    for m17_temp_project in (m17_source, m17_target):
        if m17_temp_project:
            with request(f"projects/{m17_temp_project['id']}", method="DELETE"):
                pass

m17_cli_music, _ = run_cli_json("music", "ls", "--no-daemon", "--json")
m17_cli_tracks = extract_list(m17_cli_music, "tracks", "items")
assert len(m17_cli_tracks) >= 1, f"expected tracks from `weft music ls --no-daemon --json`, got {m17_cli_music}"
print(
    f"PASS M17 audio library ({len(m17_tracks)} tracks, {m17_lib['hires_count']} HI-RES, {len(m17_albums)} albums, "
    f"{len(m17_artists)} artists, {len(m17_playlists)} playlists), 48-point waveform, synced LRC, 206 byte range, "
    f"lyrics PATCH, playlist create/reorder/delete, project backlinks (total={m17_backlinks['total']}) "
    f"and `weft music ls` ({len(m17_cli_tracks)} tracks)"
)

# 4z. M17 bidirectional ChangeLog Undo/Redo, Trash Restore, Project Markdown Revisions and Migration 011.
m17_tag = "m17-verify"

def m17_asset_has_tag(asset_id, tag):
    asset_status, asset_payload, _ = request_json("vault/assets/" + quote(asset_id, safe=""))
    assert asset_status == 200, f"expected 200 reading asset {asset_id}, got {asset_status}"
    return any(t.get("value") == tag for t in (asset_payload.get("tags") or []))

def m17_change_entry(change_id):
    _, listing, _ = request_json("changes?limit=50")
    entry = next((c for c in extract_list(listing, "items") if c.get("id") == change_id), None)
    assert entry is not None, f"change {change_id} is missing from GET /api/v1/changes"
    return entry

# Explicit change IDs keep this deterministic even if an automation rule logs its own change in between.
assert not m17_asset_has_tag(sample_asset_id, m17_tag), f"asset {sample_asset_id} unexpectedly carries {m17_tag}"
m17_apply_status, m17_applied, m17_apply_raw = request_json(
    "changes:apply", json.dumps({"asset_ids": [sample_asset_id], "add_tags": [m17_tag]}).encode("utf-8"), method="POST"
)
assert m17_apply_status == 200 and m17_applied.get("change_id") and m17_applied.get("affected_count") == 1, (
    f"expected one asset changed by POST /api/v1/changes:apply, got {m17_apply_status}: {m17_apply_raw[:300]}"
)
m17_change_id = m17_applied["change_id"]
assert m17_asset_has_tag(sample_asset_id, m17_tag), "applied tag is missing from the asset"
assert m17_change_entry(m17_change_id).get("undone") is False, "freshly applied change must not be undone"

m17_undo_status, m17_undone, m17_undo_raw = request_json(
    "changes:undo", json.dumps({"change_id": m17_change_id}).encode("utf-8"), method="POST"
)
assert m17_undo_status == 200 and m17_undone.get("undone_change_id") == m17_change_id, (
    f"expected changes:undo to undo {m17_change_id}, got {m17_undo_status}: {m17_undo_raw[:300]}"
)
assert isinstance(m17_undone.get("restored_count"), int) and m17_undone["restored_count"] >= 1, m17_undo_raw[:300]
assert not m17_asset_has_tag(sample_asset_id, m17_tag), "undo did not remove the applied tag"
assert m17_change_entry(m17_change_id).get("undone") is True, "undone change must be marked undone"

m17_redo_status, m17_redone, m17_redo_raw = request_json(
    "changes:redo", json.dumps({"change_id": m17_change_id}).encode("utf-8"), method="POST"
)
assert m17_redo_status == 200 and m17_redone.get("change_id") == m17_change_id, (
    f"expected changes:redo to redo {m17_change_id}, got {m17_redo_status}: {m17_redo_raw[:300]}"
)
assert isinstance(m17_redone.get("restored_count"), int) and m17_redone["restored_count"] >= 1, m17_redo_raw[:300]
assert m17_asset_has_tag(sample_asset_id, m17_tag), "redo did not restore the tag"
assert m17_change_entry(m17_change_id).get("undone") is False, "redone change must clear the undone marker"

m17_final_status, m17_final_undo, m17_final_raw = request_json(
    "changes:undo", json.dumps({"change_id": m17_change_id}).encode("utf-8"), method="POST"
)
assert m17_final_status == 200 and m17_final_undo.get("undone_change_id") == m17_change_id, (
    f"expected the cleanup undo to succeed, got {m17_final_status}: {m17_final_raw[:300]}"
)
assert not m17_asset_has_tag(sample_asset_id, m17_tag), "cleanup undo did not leave the asset as it was found"

# Trash: soft delete, list, restore, delete again and purge permanently.
m17_thought_token = secrets.token_hex(6)
m17_cap_status, m17_cap, m17_cap_raw = request_json(
    "capture/thought",
    json.dumps({
        "title": f"M17 trash verify {m17_thought_token}",
        "content": f"Temporary thought for M17 Trash Restore verification {m17_thought_token}.",
        "kind": "thought",
        "source_type": "cli",
    }).encode("utf-8"),
    method="POST",
)
assert m17_cap_status == 201, f"expected 201 on POST /api/v1/capture/thought, got {m17_cap_status}: {m17_cap_raw[:300]}"
m17_thought_id = (m17_cap.get("asset") or {}).get("id")
assert m17_thought_id, f"expected a thought asset id, got {m17_cap_raw[:300]}"
m17_thought_path = "vault/assets/" + quote(m17_thought_id, safe="")

def m17_trash_items():
    trash_status, trash_payload, trash_raw = request_json("vault/trash")
    assert trash_status == 200, f"expected 200 on GET /api/v1/vault/trash, got {trash_status}: {trash_raw[:300]}"
    return trash_payload, (trash_payload.get("items") or [])

m17_del_status, m17_del_payload, _ = request_json(m17_thought_path, method="DELETE")
assert m17_del_status == 200 and m17_del_payload.get("deleted") == m17_thought_id, m17_del_payload
assert request_json_allow_error(m17_thought_path)[0] == 404, "soft-deleted asset must not be readable"
m17_trash, m17_trash_rows = m17_trash_items()
m17_trashed = next((row for row in m17_trash_rows if row.get("id") == m17_thought_id), None)
assert m17_trashed is not None, f"expected {m17_thought_id} in GET /api/v1/vault/trash, got {m17_trash_rows}"
assert isinstance(m17_trash.get("total"), int) and m17_trash["total"] >= 1, m17_trash
assert isinstance(m17_trashed.get("retention_days_left"), (int, float)) and 0 < m17_trashed["retention_days_left"] <= 30, (
    f"expected a 30-day retention window, got {m17_trashed}"
)
m17_cli_trash, m17_cli_trash_raw = run_cli_json("trash", "ls", "--no-daemon", "--json")
assert isinstance(m17_cli_trash, (dict, list)), f"expected JSON from `weft trash ls --no-daemon --json`, got {m17_cli_trash!r}"
assert m17_thought_id in m17_cli_trash_raw, f"expected trashed asset {m17_thought_id} in `weft trash ls`: {m17_cli_trash_raw[:300]}"

m17_restore_status, m17_restored, m17_restore_raw = request_json(
    "vault/trash:restore", json.dumps({"asset_ids": [m17_thought_id]}).encode("utf-8"), method="POST"
)
assert m17_restore_status == 200 and m17_thought_id in (m17_restored.get("restored_ids") or []), (
    f"expected trash:restore to restore {m17_thought_id}, got {m17_restore_status}: {m17_restore_raw[:300]}"
)
assert isinstance(m17_restored.get("restored_count"), int) and m17_restored["restored_count"] >= 1, m17_restore_raw[:300]
m17_back_status, m17_back, _ = request_json(m17_thought_path)
assert m17_back_status == 200 and m17_back.get("id") == m17_thought_id, "restored asset must be readable again"
assert all(row.get("id") != m17_thought_id for row in m17_trash_items()[1]), "restored asset is still listed in the trash"

request_json(m17_thought_path, method="DELETE")
assert any(row.get("id") == m17_thought_id for row in m17_trash_items()[1]), "second soft delete did not reach the trash"
m17_purge_status, m17_purge, _ = request_json("vault/trash/" + quote(m17_thought_id, safe=""), method="DELETE")
assert m17_purge_status == 200 and m17_purge.get("deleted") == m17_thought_id, m17_purge
assert all(row.get("id") != m17_thought_id for row in m17_trash_items()[1]), "purged asset is still listed in the trash"
assert request_json_allow_error(m17_thought_path)[0] == 404, "purged asset must stay unreadable"

# Project Markdown Revisions: two patches, list, restore a previous document and confirm the restore is reversible.
m17_rev_suffix = secrets.token_hex(4)
m17_doc_a = f"# M17 revision A {m17_rev_suffix}\n\nFirst draft.\n"
m17_doc_b = f"# M17 revision B {m17_rev_suffix}\n\nSecond draft.\n"
m17_doc_c = f"# M17 revision C {m17_rev_suffix}\n\nThird draft.\n"
m17_rev_project = get_json("projects", json.dumps({
    "title": f"M17 revision verify {m17_rev_suffix}",
    "summary": "Temporary project for Project Markdown Revisions verification.",
    "stage": "building",
    "markdown_doc": m17_doc_a,
}).encode("utf-8"))
m17_rev_path = "projects/" + quote(m17_rev_project["id"], safe="")
try:
    for m17_doc in (m17_doc_b, m17_doc_c):
        m17_rev_patch_status, m17_rev_patched, m17_rev_patch_raw = request_json(
            m17_rev_path, json.dumps({"markdown_doc": m17_doc}).encode("utf-8"), method="PATCH"
        )
        assert m17_rev_patch_status == 200 and m17_rev_patched.get("markdown_doc") == m17_doc, (
            f"expected PATCH /api/v1/{m17_rev_path} to store the new markdown_doc, got {m17_rev_patch_status}: {m17_rev_patch_raw[:300]}"
        )
    m17_revs_status, m17_revs, m17_revs_raw = request_json(m17_rev_path + "/revisions")
    assert m17_revs_status == 200, f"expected 200 on GET /api/v1/{m17_rev_path}/revisions, got {m17_revs_status}: {m17_revs_raw[:300]}"
    m17_rev_items = m17_revs.get("items")
    assert isinstance(m17_rev_items, list) and len(m17_rev_items) >= 1, f"expected >= 1 project revision, got {m17_revs_raw[:300]}"
    for m17_rev in m17_rev_items:
        assert m17_rev.get("id") and m17_rev.get("project_id") == m17_rev_project["id"], m17_rev
        assert isinstance(m17_rev.get("markdown_doc"), str), f"revision rows must carry the complete document: {m17_rev}"
    m17_rev_target = next((r for r in m17_rev_items if r["markdown_doc"] in (m17_doc_a, m17_doc_b)), None)
    assert m17_rev_target is not None, f"expected a revision holding a previous markdown_doc, got {m17_revs_raw[:300]}"
    m17_rev_restore_status, m17_rev_restore, m17_rev_restore_raw = request_json(
        m17_rev_path + "/revisions/" + quote(m17_rev_target["id"], safe="") + ":restore", b"{}", method="POST"
    )
    assert m17_rev_restore_status == 200 and m17_rev_restore.get("restored") is True, (
        f"expected 200 and restored=true from revisions:restore, got {m17_rev_restore_status}: {m17_rev_restore_raw[:300]}"
    )
    assert m17_rev_restore.get("revision_id") == m17_rev_target["id"], m17_rev_restore_raw[:300]
    m17_rev_current = get_json(m17_rev_path)
    assert m17_rev_current.get("markdown_doc") == m17_rev_target["markdown_doc"], "revision restore did not bring back the previous markdown"
    assert m17_rev_current["markdown_doc"] != m17_doc_c, "revision restore left the latest draft in place"
    m17_revs_after = request_json(m17_rev_path + "/revisions")[1].get("items") or []
    assert any(r.get("markdown_doc") == m17_doc_c for r in m17_revs_after), (
        "revision restore must snapshot the replaced draft so the restore itself is reversible"
    )
finally:
    with request(m17_rev_path, method="DELETE"):
        pass

# Migration 011 SQLite shape.
m17_expected_tables = {"audio_tracks", "audio_playlists", "audio_playlist_items", "project_revisions"}
with sqlite3.connect(db_uri, uri=True) as db:
    m17_tables = {
        row[0] for row in db.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?, ?, ?)", tuple(sorted(m17_expected_tables))
        )
    }
assert m17_tables == m17_expected_tables, f"Migration 011 tables are missing: {sorted(m17_expected_tables - m17_tables)}"
print(
    "PASS M17 changes:apply -> undo -> redo -> undo with explicit change IDs, Trash restore and permanent purge, "
    "`weft trash ls`, project revision restore and Migration 011 audio_tracks/audio_playlists/audio_playlist_items/project_revisions tables"
)
PY
exit "$failed"
