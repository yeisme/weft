package playbook

import (
	"slices"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestBuiltinTranslations(t *testing.T) {
	names := func(vars []domain.PromptVariable) []string {
		var out []string
		for _, v := range vars {
			out = append(out, v.Name)
		}
		slices.Sort(out)
		return out
	}
	for _, c := range BuiltinPromptRecipes() {
		z := chinesePrompts[c.Slug]
		want := names(ExtractTemplateVariables(c.TemplateBody))
		if z.Title == "" || z.Summary == "" || z.NegativeConstraints == "" || !slices.Equal(want, names(ExtractTemplateVariables(z.TemplateBody))) || !slices.Equal(want, names(z.Variables)) {
			t.Error(c.Slug)
		}
	}
	for _, c := range BuiltinPatternCards() {
		z := chinesePatterns[c.Slug]
		if z.Title == "" || z.Summary == "" || z.LayoutNotesMD == "" || len(c.UserFlow) != len(z.UserFlow) || len(c.Acceptance) != len(z.Acceptance) {
			t.Error(c.Slug)
		}
		for k := range c.StatesMatrix {
			if z.StatesMatrix[k] == "" {
				t.Error(c.Slug, k)
			}
		}
	}
	for _, c := range BuiltinTasteRules() {
		z := chineseTaste[c.Title]
		if z.Title == "" || z.RuleText == "" || z.Rationale == "" {
			t.Error(c.Title)
		}
	}
}
