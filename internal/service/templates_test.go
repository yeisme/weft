package service

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/template-manager/internal/model"
)

func TestCompilePrompt(t *testing.T) {
	svc := NewTemplateService()
	res := svc.CompilePrompt(model.CompileRequest{
		PromptContent: "Subject: {{subject}}\nLighting: ${lighting}\nStyle: {{style}}",
		Variables: map[string]string{
			"subject":  "Portrait",
			"lighting": "Soft 5500K",
		},
	})
	if len(res.Placeholders) != 3 {
		t.Fatalf("expected 3 placeholders, got %v", res.Placeholders)
	}
	if len(res.Missing) != 1 || res.Missing[0] != "style" {
		t.Fatalf("expected missing [style], got %v", res.Missing)
	}
	want := "Subject: Portrait\nLighting: Soft 5500K\nStyle: {{style}}"
	if res.Rendered != want {
		t.Fatalf("rendered mismatch:\ngot:  %q\nwant: %q", res.Rendered, want)
	}
}

func TestSaveAndGetSolution(t *testing.T) {
	tmp := t.TempDir()
	svc := NewTemplateService()

	solJSON := `{
  "schema_version": "promptrepo.solution.v0.1",
  "package_id": "image",
  "id": "demo-card",
  "version": "1.0.0",
  "category": "image",
  "tags": ["modality:image"],
  "capabilities": ["image"],
  "rights": "internal",
  "maturity": "exploratory",
  "locales": {
    "zh-CN": {"title": "测试模板", "summary": "用于单测"}
  },
  "templates": [
    {"role": "main", "locale": "zh-CN", "path": "solutions/image/demo-card/prompts/main.zh-CN.md"}
  ]
}`
	detail, _, err := svc.SaveSolution(tmp, model.SaveSolutionRequest{
		Category: "image",
		ID:       "demo-card",
		RawJSON:  solJSON,
		Contracts: []model.SaveFilePayload{
			{Name: "main.zh-CN.json", Content: `{"inputs":[{"name":"subject","required":true}]}`},
		},
		Prompts: []model.SaveFilePayload{
			{Name: "main.zh-CN.md", Content: "# {{subject}}"},
		},
		RebuildAfter: false,
	})
	if err != nil {
		t.Fatalf("SaveSolution failed: %v", err)
	}
	if detail.Summary.ID != "demo-card" {
		t.Fatalf("unexpected id: %s", detail.Summary.ID)
	}
	if len(detail.Contracts) != 1 || len(detail.Prompts) != 1 {
		t.Fatalf("expected 1 contract and 1 prompt, got %d / %d", len(detail.Contracts), len(detail.Prompts))
	}
	if _, err := os.Stat(filepath.Join(tmp, "solutions", "image", "demo-card", "solution.json")); err != nil {
		t.Fatalf("solution.json missing: %v", err)
	}
}
