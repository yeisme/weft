package playbook

import (
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

var promptVarRe = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.-]+)(?::([^}]*))?\s*\}\}`)

// ExtractTemplateVariables parses {{name}} and {{name:default|opt2}} placeholders from a prompt body.
func ExtractTemplateVariables(body string) []domain.PromptVariable {
	matches := promptVarRe.FindAllStringSubmatch(body, -1)
	seen := map[string]bool{}
	out := make([]domain.PromptVariable, 0, len(matches))
	for _, m := range matches {
		name := strings.TrimSpace(m[1])
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		v := domain.PromptVariable{
			Name:  name,
			Label: humanizeVarName(name),
		}
		if len(m) >= 3 && strings.TrimSpace(m[2]) != "" {
			parts := strings.Split(strings.TrimSpace(m[2]), "|")
			v.Default = strings.TrimSpace(parts[0])
			if len(parts) > 1 {
				for _, p := range parts {
					if pt := strings.TrimSpace(p); pt != "" {
						v.Options = append(v.Options, pt)
					}
				}
			}
		}
		out = append(out, v)
	}
	return out
}

// RenderPromptTemplate substitutes {{slot}} variables using provided values or declared defaults.
func RenderPromptTemplate(recipe domain.PromptRecipe, values map[string]string) (string, map[string]string) {
	defaults := map[string]string{}
	for _, v := range recipe.Variables {
		defaults[v.Name] = v.Default
	}
	used := map[string]string{}
	rendered := promptVarRe.ReplaceAllStringFunc(recipe.TemplateBody, func(tok string) string {
		m := promptVarRe.FindStringSubmatch(tok)
		if len(m) < 2 {
			return tok
		}
		name := strings.TrimSpace(m[1])
		val := ""
		if values != nil {
			val = strings.TrimSpace(values[name])
		}
		if val == "" {
			val = strings.TrimSpace(defaults[name])
		}
		if val == "" && len(m) >= 3 && strings.TrimSpace(m[2]) != "" {
			val = strings.TrimSpace(strings.Split(m[2], "|")[0])
		}
		if val == "" {
			val = "{{" + name + "}}"
		}
		used[name] = val
		return val
	})
	if neg := strings.TrimSpace(recipe.NegativeConstraints); neg != "" {
		rendered = strings.TrimSpace(rendered) + "\n\nConstraints / Avoid:\n" + neg
	}
	return rendered, used
}

func humanizeVarName(raw string) string {
	parts := strings.FieldsFunc(raw, func(r rune) bool { return r == '_' || r == '-' || r == '.' })
	for i, p := range parts {
		if len(p) > 0 {
			parts[i] = strings.ToUpper(p[:1]) + p[1:]
		}
	}
	return strings.Join(parts, " ")
}
