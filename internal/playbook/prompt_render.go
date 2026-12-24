package playbook

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
)

var promptVarRe = regexp.MustCompile(`\{\{\s*([\p{L}\p{N}_.-]+)(?::([^}]*))?\s*\}\}`)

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
		label := "Constraints / Avoid:"
		if strings.ContainsFunc(neg, func(r rune) bool { return unicode.Is(unicode.Han, r) }) {
			label = "避免："
		}
		rendered = strings.TrimSpace(rendered) + "\n\n" + label + "\n" + neg
	}
	return rendered, used
}

func humanizeVarName(raw string) string {
	parts := strings.FieldsFunc(raw, func(r rune) bool { return r == '_' || r == '-' || r == '.' })
	for i, p := range parts {
		if len(p) > 0 {
			r, n := utf8.DecodeRuneInString(p)
			parts[i] = string(unicode.ToUpper(r)) + p[n:]
		}
	}
	return strings.Join(parts, " ")
}

func RefreshVariables(body string, previous []domain.PromptVariable) []domain.PromptVariable {
	byName := map[string]domain.PromptVariable{}
	for _, v := range previous {
		byName[v.Name] = v
	}
	vars := ExtractTemplateVariables(body)
	for i, v := range vars {
		if old, ok := byName[v.Name]; ok {
			if old.Label != "" {
				v.Label = old.Label
			}
			if old.Default != "" {
				v.Default = old.Default
			}
			if len(old.Options) > 0 {
				v.Options = old.Options
			}
			v.Description = old.Description
			vars[i] = v
		}
	}
	return vars
}
