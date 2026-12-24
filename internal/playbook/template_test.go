package playbook

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestTemplateCases(t *testing.T) {
	b, err := os.ReadFile("testdata/prompt_render_cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Case, Body, Negative, Result string
		Values                       map[string]string
		Variables                    []domain.PromptVariable
	}
	if err := json.Unmarshal(b, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if c.Variables == nil {
			c.Variables = ExtractTemplateVariables(c.Body)
		}
		got, _ := RenderPromptTemplate(domain.PromptRecipe{TemplateBody: c.Body, Variables: c.Variables, NegativeConstraints: c.Negative}, c.Values)
		if got != c.Result {
			t.Errorf("%s got %q, want %q", c.Case, got, c.Result)
		}
	}
}
