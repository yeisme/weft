package translate

import "testing"

func TestParseTaggedFieldMapPreservesRichMarkdown(t *testing.T) {
	raw := `<weft-field name="title">双语标题</weft-field>
<weft-field name="summary">含有 [[WEFT_KEEP_0]] 的摘要</weft-field>
<weft-field name="markdown_doc"># 图表

` + "```weft-svg\n<svg viewBox=\"0 0 20 20\"><path d=\"M0 0\"/></svg>\n```" + `

` + "```weft-ui\n{\"kind\":\"metrics\",\"value\":\"x\"}\n```" + `

公式 $\\text{保持原样}$
</weft-field>`
	got, ok := parseTaggedFieldMap(raw, "title", "summary", "markdown_doc")
	if !ok {
		t.Fatal("expected tagged fields to parse")
	}
	if got["title"] != "双语标题" || got["summary"] != "含有 [[WEFT_KEEP_0]] 的摘要" {
		t.Fatalf("unexpected scalar fields: %#v", got)
	}
	for _, want := range []string{"viewBox=\"0 0 20 20\"", `{"kind":"metrics","value":"x"}`, `\\text{保持原样}`} {
		if !contains(got["markdown_doc"], want) {
			t.Fatalf("markdown lost %q: %s", want, got["markdown_doc"])
		}
	}
}

func TestParseTaggedFieldMapRequiresExpectedKeys(t *testing.T) {
	if _, ok := parseTaggedFieldMap(`<weft-field name="title">x</weft-field>`, "title", "summary"); ok {
		t.Fatal("expected missing field to fail")
	}
	if _, ok := parseTaggedFieldMap(`<weft-field name="other">x</weft-field>`, "title"); ok {
		t.Fatal("expected unexpected field to fail")
	}
}

func contains(s, want string) bool {
	for i := 0; i+len(want) <= len(s); i++ {
		if s[i:i+len(want)] == want {
			return true
		}
	}
	return false
}
