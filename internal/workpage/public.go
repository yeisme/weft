package workpage

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// A link, an image and a readable mention all name the same object. Never leave
// the old label, a fragment identifying a region, or a link back into Studio.
var (
	entityRef       = regexp.MustCompile(`(?i)[!@]?\[([^\]\n]*)\]\(\s*weft://([\w-]+)/([\w.-]+)(?:[?#][^\s)]*)?(?:\s+[^)]*)?\)|weft://([\w-]+)/([\w-]+(?:\.[\w-]+)*)(?:[?#][^\s)]*)?`)
	propertyKey     = regexp.MustCompile("^[\\pL\\pN_.-]+[ \\t]*:")
	displayProperty = regexp.MustCompile("^(?:cover_y:[ \\t]*[0-9]{1,3}(?:\\.[0-9]+)?|icon:[ \\t]*[^#\\r\\n]{1,64})$")
)

// splitProperties follows Studio's YAML boundaries. A horizontal rule on either
// side of ordinary prose is not a property block. Keep just the two presentation
// fields used by the public reader, never the author's other properties.
func splitProperties(doc string) (body, display string) {
	doc = strings.ReplaceAll(doc, "\r\n", "\n")
	first, rest, ok := strings.Cut(strings.TrimLeft(doc, "\ufeff\r\n "), "\n")
	if !ok || strings.TrimSpace(first) != "---" {
		return doc, ""
	}
	hasKey := false
	var kept []string
	for rest != "" {
		var line string
		line, rest, _ = strings.Cut(rest, "\n")
		trim := strings.TrimSpace(line)
		switch {
		case trim == "---":
			if !hasKey {
				return doc, ""
			}
			if len(kept) > 0 {
				display = "---\n" + strings.Join(kept, "\n") + "\n---\n"
			}
			return rest, display
		case trim == "" || strings.HasPrefix(trim, "#"):
		case propertyKey.MatchString(trim):
			hasKey = true
			if line == trim && displayProperty.MatchString(trim) && !strings.Contains(trim, "://") {
				kept = append(kept, trim)
			}
		case hasKey && (strings.HasPrefix(line, " ") || strings.HasPrefix(line, "\t") || strings.HasPrefix(line, "- ")):
		default:
			return doc, ""
		}
	}
	return doc, ""
}

func withoutProperties(doc string) string {
	body, _ := splitProperties(doc)
	return body
}

func missingAsset(zh bool) string {
	if zh {
		return "（没有放进来的素材）"
	}
	return "(an asset that is not included)"
}

// rewriteRefs replaces the whole Markdown token in one pass. Replacement text
// is not interpreted as a second reference.
func rewriteRefs(doc string, replace func(id string) string) string {
	if !strings.Contains(doc, "://") {
		return doc
	}
	return entityRef.ReplaceAllStringFunc(doc, func(raw string) string {
		m := entityRef.FindStringSubmatch(raw)
		kind, id := m[2]+m[4], m[3]+m[5]
		if strings.EqualFold(kind, "asset") {
			return replace(id)
		}
		if m[1] == id {
			return ""
		}
		return m[1]
	})
}

// PublicText is for titles and summaries. A reference in a heading must pass
// the same visibility checks as a reference in the body.
func PublicText(s string) string {
	return rewriteRefs(domain.RedactSensitiveText(controlRe.ReplaceAllString(s, "")), func(string) string { return "" })
}

// PublicMarkdown keeps the links the reader needs to resolve allowed pictures.
// A downloaded Markdown document has no such resolver and gets names instead.
func PublicMarkdown(raw string, assets map[string]string, zh, download bool) string {
	body, display := splitProperties(raw)
	body = publicFigures(commentRe.ReplaceAllString(body, ""), func(id string) bool {
		_, ok := assets[id]
		return ok
	})
	if !download {
		body = display + body
	}
	return rewriteRefs(domain.RedactSensitiveText(controlRe.ReplaceAllString(body, "")), func(id string) string {
		name, ok := assets[id]
		if !ok {
			return missingAsset(zh)
		}
		if download {
			return name
		}
		return domain.FormatAssetRef(name, id)
	})
}

// Saved comparisons contain copies of metadata, even after an asset becomes
// private. Check both items against current permissions and omit alternatives.
func publicFigure(v any, allowed func(string) bool) bool {
	f := fieldsOf(v, "")
	if !strings.EqualFold(f.text("type", "kind", "component"), "asset-compare") {
		return true
	}
	items := f.list("items")
	if len(items) < 2 {
		return false
	}
	valid := true
	for _, entry := range items[:2] {
		a := fieldsOf(entry, "")
		id, ok := a["id"].(string)
		if !ok || id == "" || !allowed(id) {
			valid = false
		}
		if a.text("title") == id || a.text("title") == "" {
			valid = false
		}
		for key := range a {
			switch key {
			case "id", "title", "media", "stage", "rating", "tags", "size", "width", "height", "colors":
			default:
				delete(a, key)
			}
		}
	}
	for key := range f {
		switch key {
		case "type", "kind", "component", "title", "items", "differencesOnly":
		default:
			delete(f, key)
		}
	}
	f["items"] = items[:2]
	return valid
}

// Rewrite only UI fences. Ordinary code examples retain their formatting.
func publicFigures(doc string, allowed func(string) bool) string {
	lines := strings.Split(doc, "\n")
	for i := 0; i < len(lines); i++ {
		m := fenceRe.FindStringSubmatch(strings.TrimSpace(lines[i]))
		if m == nil {
			continue
		}
		start := i
		for i++; i < len(lines) && !endsFence(lines[i], m[1]); i++ {
		}
		switch strings.ToLower(m[2]) {
		case "weft-ui", "generative-ui", "intelligent-ui", "weft-card", "mdx-ui", "mdx":
		default:
			continue
		}
		raw := strings.Join(lines[start+1:i], "\n")
		if !strings.Contains(strings.ToLower(raw), "asset-compare") && !strings.Contains(raw, "\\u") {
			continue
		}
		var spec any
		if json.Unmarshal([]byte(raw), &spec) != nil {
			if strings.Contains(strings.ToLower(raw), "asset-compare") {
				clear(lines[start:min(i+1, len(lines))])
			}
			continue
		}
		if wrapper, ok := spec.(map[string]any); ok {
			if nested, ok := fields(wrapper).first("blocks", "components").([]any); ok && wrapper["type"] == nil {
				spec = nested
			}
		}
		if many, ok := spec.([]any); ok {
			out := many[:0]
			for _, part := range many {
				if publicFigure(part, allowed) {
					out = append(out, part)
				}
			}
			spec = out
			if len(out) == 0 {
				spec = nil
			}
		} else if !publicFigure(spec, allowed) {
			spec = nil
		}
		encoded, err := json.Marshal(spec)
		if spec == nil || err != nil {
			clear(lines[start:min(i+1, len(lines))])
			continue
		}
		clear(lines[start+1 : i])
		lines[start+1] = string(encoded)
	}
	return strings.Join(lines, "\n")
}
