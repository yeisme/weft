package engine

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
)

// ParseSkillMD parses an AAIF-standard SKILL.md document (YAML frontmatter delimited by `---`
// followed by Markdown procedural instructions) into a declarative Weft AgentProfile.
func ParseSkillMD(slugHint string, raw []byte) (domain.AgentProfile, error) {
	text := strings.ReplaceAll(string(raw), "\r\n", "\n")
	trimmed := strings.TrimSpace(text)
	if !strings.HasPrefix(trimmed, "---\n") && trimmed != "---" {
		return domain.AgentProfile{}, fmt.Errorf("SKILL.md must begin with YAML frontmatter delimited by ---")
	}
	rest := strings.TrimPrefix(trimmed, "---\n")
	fmRaw, body, ok := strings.Cut(rest, "\n---")
	if !ok {
		return domain.AgentProfile{}, fmt.Errorf("SKILL.md frontmatter closing --- delimiter not found")
	}
	body = strings.TrimSpace(strings.TrimPrefix(body, "\n"))
	if body == "" {
		return domain.AgentProfile{}, fmt.Errorf("SKILL.md markdown instruction body cannot be empty")
	}

	fm := parseSimpleYAML(fmRaw)
	name := strField(fm, "name")
	desc := strField(fm, "description")
	if name == "" {
		return domain.AgentProfile{}, fmt.Errorf("SKILL.md frontmatter requires non-empty name")
	}
	if desc == "" {
		return domain.AgentProfile{}, fmt.Errorf("SKILL.md frontmatter requires non-empty description")
	}

	slug := strField(fm, "slug")
	if slug == "" {
		slug = slugifySkillName(firstStr(slugHint, name))
	}
	if !domain.ValidSlug(slug) {
		return domain.AgentProfile{}, fmt.Errorf("invalid skill slug %q", slug)
	}

	tools := []string{mcpserver.ToolFind, mcpserver.ToolAssetGet, mcpserver.ToolWorkspaceSnapshot}
	var rawTools []string
	if topTools := strSliceField(fm, "allowed_tools"); len(topTools) > 0 {
		rawTools = topTools
	} else if weftMeta, ok := fm["weft"].(map[string]any); ok {
		rawTools = strSliceField(weftMeta, "allowed_tools")
	}
	if len(rawTools) > 0 {
		var valid []string
		for _, t := range rawTools {
			if mcpserver.IsWhitelistedTool(t) {
				valid = append(valid, t)
			}
		}
		if len(valid) > 0 {
			tools = valid
		}
	}

	icon := strField(fm, "icon")
	if icon == "" {
		if weftMeta, ok := fm["weft"].(map[string]any); ok {
			icon = strField(weftMeta, "icon")
		}
	}
	enabled := true
	if v, ok := fm["enabled"].(bool); ok {
		enabled = v
	}

	now := time.Now().UTC()
	return domain.AgentProfile{
		ID:           "skl_" + slug,
		Slug:         slug,
		Name:         name,
		Description:  desc,
		Icon:         firstStr(icon, "sparkles"),
		AccentColor:  "neutral",
		SystemPrompt: body,
		AllowedTools: tools,
		Builtin:      false,
		Enabled:      enabled,
		CreatedAt:    now,
		UpdatedAt:    now,
	}, nil
}

// ValidateSkillMD validates a SKILL.md byte payload against Weft's AAIF-compatible schema.
func ValidateSkillMD(slugHint string, raw []byte) error {
	_, err := ParseSkillMD(slugHint, raw)
	return err
}

func listSkillMDDirs(rootDir string) []string {
	entries, err := os.ReadDir(rootDir)
	if err != nil {
		return nil
	}
	var slugs []string
	for _, ent := range entries {
		if !ent.IsDir() || strings.HasPrefix(ent.Name(), ".") {
			continue
		}
		skillFile := filepath.Join(rootDir, ent.Name(), "SKILL.md")
		if info, err := os.Stat(skillFile); err == nil && !info.IsDir() {
			slugs = append(slugs, ent.Name())
		}
	}
	sort.Strings(slugs)
	return slugs
}

func slugifySkillName(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	return strings.Trim(b.String(), "-")
}
