package httpapi_test

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPlaybookDesk(t *testing.T) {
	s, vault := newTestServer(t)
	call := func(method, path string, body any, code int, parts ...string) string {
		t.Helper()
		res := doJSONReq(t, s, method, "/api/v1/playbook/"+path, "test-token", body)
		if res.Code != code {
			t.Fatalf("%s: %d %s", path, res.Code, res.Body)
		}
		for _, part := range parts {
			if !strings.Contains(res.Body.String(), part) {
				t.Fatalf("missing %s in %s", part, res.Body)
			}
		}
		var obj struct{ ID string }
		_ = json.Unmarshal(res.Body.Bytes(), &obj)
		return obj.ID
	}
	id := call("POST", "prompts", map[string]any{
		"title": "Review", "category": "synthesis",
		"template_body": "{{size}} {{old}}",
		"variables": []any{
			map[string]any{"name": "size", "default": "big", "options": []string{"big", "small"}, "label": "Size choice"},
			map[string]any{"name": "old", "label": "Removed field"},
		},
		"tags": []string{"test"}, "rating": 4,
	}, 201, `"category":"synthesis"`)
	path := "prompts/" + id
	call("GET", "prompts?category=synthesis", nil, 200, id)
	call("PATCH", path, map[string]string{"template_body": "{{size}} {{new:now}}"}, 200, "Size choice", "small", `"default":"now"`)
	call("GET", "prompts?q=Removed+field", nil, 200, `"total":0`)
	call("POST", path+":render", nil, 200, "big now")
	call("DELETE", path, nil, 200)
	call("GET", path, nil, 404)
	call("POST", path+":restore", nil, 200, `"use_count":1`, `"rating":4`, "test", "{{size}}")
	call("POST", path+":reset", nil, 409)
	custom := call("POST", "patterns", map[string]any{"title": "Custom", "source_asset_ids": []string{"x"}}, 201)
	call("POST", "patterns/"+custom+":reset", nil, 409)
	call("PATCH", "patterns/"+custom, map[string]any{"source_asset_ids": []string{}}, 200, `"source_asset_ids":[]`)
	p := "patterns/pricing-cadence-matrix"
	call("PATCH", p, map[string]any{"title": "Other", "rating": 3, "source_asset_ids": []string{"abc"}}, 200, "abc")
	patternID := call("GET", p, nil, 200)
	if err := vault.Store().IncrementPatternCardUse(t.Context(), patternID); err != nil {
		t.Fatal(err)
	}
	call("DELETE", p, nil, 200)
	call("POST", p+":restore", nil, 200, "Other", "abc", `"use_count":1`, `"rating":3`, "feature:pricing")
	call("POST", p+":reset", nil, 200, "Pricing Cadence", `"use_count":1`, `"rating":3`, `"source_asset_ids":[]`)

	prompt := "prompts/editorial-pitch-deck"
	call("GET", "prompts?locale=zh-CN&q=杂志&tag=演示文稿", nil, 200, "杂志式", `"builtin":true`, `"total":1`)
	call("GET", prompt+"?locale=zh-CN", nil, 200, "杂志式", `"modified":false`)
	call("POST", prompt+":render?locale=zh-CN", nil, 200, "第三季度")
	call("PATCH", prompt, map[string]any{"title": "Custom", "rating": 2}, 200, `"modified":true`)
	call("GET", "prompts?locale=zh-CN&q=杂志", nil, 200, `"total":0`)
	call("POST", prompt+":reset?locale=zh", nil, 200, "杂志式", `"rating":2`, `"use_count":1`)
	call("GET", "patterns?locale=zh&q=计费", nil, 200, "月付")
	call("GET", "patterns?locale=en&q=计费", nil, 200, `"total":0`)
	call("GET", "taste?locale=zh", nil, 200, "数字等宽")
	call("GET", "taste.md?locale=zh", nil, 200, "数字等宽")
	call("PATCH", prompt, map[string]any{"template_body": "{{主题}}", "variables": []any{map[string]string{"name": "主题", "default": "小屋"}}}, 200, "小屋")
	call("POST", prompt+":render?locale=en", nil, 200, "小屋")
	call("PATCH", prompt, map[string]any{"template_body": " ", "variables": []any{}}, 400)
}

func TestAppendToDocument(t *testing.T) {
	s, _ := newTestServer(t)
	send := func(method, path string, body any, code int) map[string]any {
		t.Helper()
		res := doJSONReq(t, s, method, "/api/v1/projects"+path, "test-token", body)
		if res.Code != code {
			t.Fatalf("%s %s: %d %s", method, path, res.Code, res.Body)
		}
		var out map[string]any
		_ = json.Unmarshal(res.Body.Bytes(), &out)
		return out
	}
	id := "/" + send("POST", "", map[string]string{"title": "Notes", "markdown_doc": "# Notes\n"}, 201)["id"].(string)
	send("PATCH", id, map[string]string{"append_markdown": " first\n"}, 200)
	doc := send("PATCH", id, map[string]string{"append_markdown": "second"}, 200)["markdown_doc"]
	if doc != "# Notes\n\nfirst\n\nsecond\n" {
		t.Fatalf("%q", doc)
	}
	// The version before each addition can be brought back.
	if items := send("GET", id+"/revisions", nil, 200)["items"].([]any); len(items) != 2 {
		t.Fatalf("%d revisions", len(items))
	}
	send("PATCH", id, map[string]string{"append_markdown": "a", "markdown_doc": "b"}, 400)
	empty := "/" + send("POST", "", map[string]string{"title": "Empty"}, 201)["id"].(string)
	if doc := send("PATCH", empty, map[string]string{"append_markdown": "only"}, 200)["markdown_doc"]; doc != "only\n" {
		t.Fatalf("%q", doc)
	}
}
