// Package engine implements Weft's event-driven automation rule engine with
// RAM-index matching, 30s deduplication, recursion guard (depth <= 2), dry-run
// testing, and `${WEFT_DATA}/engine/{rules,skills}` hot-reload.
package engine

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Reload scans ${WEFT_DATA}/engine/rules/*.{json,yaml,yml} and
// ${WEFT_DATA}/engine/skills/*.{json,yaml,yml}, upserting valid definitions
// into SQLite with clean relative source_file labels (zero host paths).
func (e *Engine) Reload(ctx context.Context) (apitypes.EngineReloadResponse, error) {
	resp := apitypes.EngineReloadResponse{Files: []string{}}
	if e.store == nil || e.store.ReadOnly() || strings.TrimSpace(e.dataDir) == "" {
		return resp, nil
	}
	baseDir := filepath.Join(e.dataDir, "engine")

	rulesDir := filepath.Join(baseDir, "rules")
	for _, entry := range listConfigFiles(rulesDir) {
		raw, err := os.ReadFile(filepath.Join(rulesDir, entry))
		if err != nil {
			continue
		}
		rule, ok := parseRuleFile(entry, raw)
		if !ok {
			continue
		}
		rule.SourceFile = "rules/" + entry
		if _, err := e.RegisterRule(ctx, rule); err == nil {
			resp.LoadedRules++
			resp.Files = append(resp.Files, rule.SourceFile)
		}
	}

	skillsDir := filepath.Join(baseDir, "skills")
	for _, entry := range listConfigFiles(skillsDir) {
		raw, err := os.ReadFile(filepath.Join(skillsDir, entry))
		if err != nil {
			continue
		}
		skill, ok := parseSkillFile(entry, raw)
		if !ok {
			continue
		}
		if err := e.store.SaveProfile(ctx, skill); err == nil {
			resp.LoadedSkills++
			resp.Files = append(resp.Files, "skills/"+entry)
		}
	}

	// AAIF SKILL.md standard directories: ${WEFT_DATA}/skills/<slug>/SKILL.md
	// and ${WEFT_DATA}/engine/skills/<slug>/SKILL.md
	for _, mdRoot := range []struct {
		dir    string
		prefix string
	}{
		{filepath.Join(e.dataDir, "skills"), "skills/"},
		{skillsDir, "engine/skills/"},
	} {
		for _, slug := range listSkillMDDirs(mdRoot.dir) {
			raw, err := os.ReadFile(filepath.Join(mdRoot.dir, slug, "SKILL.md"))
			if err != nil {
				continue
			}
			skill, err := ParseSkillMD(slug, raw)
			if err != nil {
				continue
			}
			if err := e.store.SaveProfile(ctx, skill); err == nil {
				resp.LoadedSkills++
				resp.Files = append(resp.Files, mdRoot.prefix+slug+"/SKILL.md")
			}
		}
	}

	sort.Strings(resp.Files)
	resp.Reloaded = true
	resp.RulesLoaded = resp.LoadedRules
	resp.SkillsLoaded = resp.LoadedSkills
	return resp, nil
}

func listConfigFiles(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, ent := range entries {
		if ent.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(ent.Name()))
		if ext == ".json" || ext == ".yaml" || ext == ".yml" {
			out = append(out, ent.Name())
		}
	}
	sort.Strings(out)
	return out
}

func parseRuleFile(filename string, raw []byte) (domain.AutomationRule, bool) {
	var data map[string]any
	if strings.HasSuffix(strings.ToLower(filename), ".json") {
		if err := json.Unmarshal(raw, &data); err != nil {
			return domain.AutomationRule{}, false
		}
	} else {
		data = parseSimpleYAML(string(raw))
	}
	if len(data) == 0 {
		return domain.AutomationRule{}, false
	}
	slug := strField(data, "slug")
	if slug == "" {
		slug = strings.TrimSuffix(filename, filepath.Ext(filename))
	}
	name := strField(data, "name")
	if name == "" {
		name = slug
	}
	trigger := strField(data, "trigger_event")
	if trigger == "" {
		trigger = string(domain.EventVaultAsset)
	}
	actionKind := domain.AutomationRuleActionKind(strField(data, "action_kind"))
	if !domain.ValidAutomationActionKind(actionKind) {
		return domain.AutomationRule{}, false
	}
	cfg, _ := data["action_config"].(map[string]any)
	if cfg == nil {
		cfg = map[string]any{}
	}
	enabled := true
	if v, ok := data["enabled"].(bool); ok {
		enabled = v
	}
	return domain.AutomationRule{
		ID:           store.NewRuleID(),
		Slug:         slug,
		Name:         name,
		Description:  strField(data, "description"),
		TriggerEvent: trigger,
		FilterQuery:  strField(data, "filter_query"),
		ActionKind:   actionKind,
		ActionConfig: cfg,
		Enabled:      enabled,
	}, true
}

func parseSkillFile(filename string, raw []byte) (domain.AgentProfile, bool) {
	var data map[string]any
	if strings.HasSuffix(strings.ToLower(filename), ".json") {
		if err := json.Unmarshal(raw, &data); err != nil {
			return domain.AgentProfile{}, false
		}
	} else {
		data = parseSimpleYAML(string(raw))
	}
	if len(data) == 0 {
		return domain.AgentProfile{}, false
	}
	slug := strField(data, "slug")
	if slug == "" {
		slug = strings.TrimSuffix(filename, filepath.Ext(filename))
	}
	name := strField(data, "name")
	if name == "" {
		name = slug
	}
	if !domain.ValidSlug(slug) {
		return domain.AgentProfile{}, false
	}
	tools := []string{mcpserver.ToolFind, mcpserver.ToolAssetGet}
	if rawTools := strSliceField(data, "allowed_tools"); len(rawTools) > 0 {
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
	enabled := true
	if v, ok := data["enabled"].(bool); ok {
		enabled = v
	}
	now := time.Now().UTC()
	return domain.AgentProfile{
		ID:           "skl_" + slug,
		Slug:         slug,
		Name:         name,
		Description:  strField(data, "description"),
		Icon:         firstStr(strField(data, "icon"), "sparkles"),
		AccentColor:  "neutral",
		SystemPrompt: strField(data, "system_prompt"),
		AllowedTools: tools,
		Builtin:      false,
		Enabled:      enabled,
		CreatedAt:    now,
		UpdatedAt:    now,
	}, true
}

// parseSimpleYAML parses flat and single-level nested YAML mappings, inline lists,
// booleans, numbers, and strings without external dependencies.
func parseSimpleYAML(src string) map[string]any {
	root := map[string]any{}
	var currentMap map[string]any
	var currentListKey string

	for _, rawLine := range strings.Split(src, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		if indent == 0 {
			currentMap = nil
			currentListKey = ""
		}

		// List item under a key: "  - value"
		if strings.HasPrefix(trimmed, "- ") && indent > 0 && currentListKey != "" {
			val := parseYAMLScalar(strings.TrimSpace(trimmed[2:]))
			target := root
			if currentMap != nil {
				target = currentMap
			}
			existing, _ := target[currentListKey].([]any)
			target[currentListKey] = append(existing, val)
			continue
		}

		key, rest, ok := strings.Cut(trimmed, ":")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		valRaw := strings.TrimSpace(rest)

		if indent > 0 && currentMap != nil {
			if valRaw == "" {
				currentListKey = key
				continue
			}
			currentMap[key] = parseYAMLValue(valRaw)
			continue
		}

		if valRaw == "" {
			sub := map[string]any{}
			root[key] = sub
			currentMap = sub
			currentListKey = key
			continue
		}
		root[key] = parseYAMLValue(valRaw)
	}
	return root
}

func parseYAMLValue(raw string) any {
	// Strip inline comment outside quotes
	if !strings.HasPrefix(raw, `"`) && !strings.HasPrefix(raw, `'`) {
		if idx := strings.Index(raw, " #"); idx >= 0 {
			raw = strings.TrimSpace(raw[:idx])
		}
	}
	if strings.HasPrefix(raw, "[") && strings.HasSuffix(raw, "]") {
		inner := strings.TrimSpace(raw[1 : len(raw)-1])
		if inner == "" {
			return []any{}
		}
		parts := strings.Split(inner, ",")
		out := make([]any, 0, len(parts))
		for _, p := range parts {
			out = append(out, parseYAMLScalar(strings.TrimSpace(p)))
		}
		return out
	}
	if strings.HasPrefix(raw, "{") && strings.HasSuffix(raw, "}") {
		var m map[string]any
		if json.Unmarshal([]byte(raw), &m) == nil {
			return m
		}
	}
	return parseYAMLScalar(raw)
}

func parseYAMLScalar(raw string) any {
	if len(raw) >= 2 && ((raw[0] == '"' && raw[len(raw)-1] == '"') || (raw[0] == '\'' && raw[len(raw)-1] == '\'')) {
		return raw[1 : len(raw)-1]
	}
	switch strings.ToLower(raw) {
	case "true":
		return true
	case "false":
		return false
	}
	if n, err := strconv.ParseInt(raw, 10, 64); err == nil {
		return n
	}
	return raw
}

func strField(m map[string]any, key string) string {
	if v, ok := m[key].(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

func strSliceField(m map[string]any, key string) []string {
	switch x := m[key].(type) {
	case []string:
		return x
	case []any:
		out := make([]string, 0, len(x))
		for _, item := range x {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	default:
		return nil
	}
}

func firstStr(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
