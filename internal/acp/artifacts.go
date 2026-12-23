package acp

import (
	"encoding/json"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func toolStatusFromOutput(out string, isErr bool) string {
	if isErr {
		return "error"
	}
	var obj map[string]any
	if json.Unmarshal([]byte(out), &obj) == nil && obj != nil {
		switch st, _ := obj["status"].(string); st {
		case "queued_for_approval", "approval_required":
			return "approval_required"
		case StatusBlockedReadOnly:
			return toolStatusDenied
		}
	}
	return "ok"
}

func summarizeToolArgs(rawArgs json.RawMessage) string {
	trimmed := strings.TrimSpace(string(rawArgs))
	if trimmed == "" || trimmed == "{}" {
		return ""
	}
	var obj map[string]any
	if err := json.Unmarshal(rawArgs, &obj); err != nil || len(obj) == 0 {
		return truncateRunes(domain.RedactSensitiveText(trimmed), 180)
	}
	priorityKeys := []string{"action", "mode", "q", "query", "title", "name", "project_id", "prototype_id", "screen_id", "task_id", "collection_id", "board_id", "topic_id", "asset_id", "target"}
	seen := map[string]bool{}
	var parts []string
	appendKV := func(k string, v any) {
		if v == nil {
			return
		}
		var s string
		switch x := v.(type) {
		case string:
			x = strings.TrimSpace(x)
			if x == "" {
				return
			}
			s = truncateRunes(domain.RedactSensitiveText(x), 48)
		case float64:
			s = fmt.Sprintf("%g", x)
		case bool:
			s = fmt.Sprintf("%v", x)
		case []any:
			if len(x) == 0 {
				return
			}
			s = fmt.Sprintf("[%d items]", len(x))
		default:
			raw, _ := json.Marshal(x)
			s = truncateRunes(domain.RedactSensitiveText(string(raw)), 40)
		}
		parts = append(parts, k+"="+s)
	}
	for _, k := range priorityKeys {
		if v, ok := obj[k]; ok {
			seen[k] = true
			appendKV(k, v)
		}
	}
	var rest []string
	for k := range obj {
		if !seen[k] {
			rest = append(rest, k)
		}
	}
	sort.Strings(rest)
	for _, k := range rest {
		if len(parts) >= 4 {
			break
		}
		appendKV(k, obj[k])
	}
	if len(parts) == 0 {
		return truncateRunes(domain.RedactSensitiveText(trimmed), 180)
	}
	return truncateRunes(strings.Join(parts, ", "), 180)
}

func toolStepLabel(name string, args map[string]any) string {
	action, _ := args["action"].(string)
	action = strings.TrimSpace(action)
	if action != "" {
		return name + ":" + action
	}
	if mode, _ := args["mode"].(string); strings.TrimSpace(mode) != "" {
		return name + ":" + strings.TrimSpace(mode)
	}
	if target, _ := args["target"].(string); strings.TrimSpace(target) != "" {
		return name + ":" + strings.TrimSpace(target)
	}
	return name
}

func extractToolArtifacts(toolName string, args map[string]any, rawOut string, isErr bool) []apitypes.AgentRunArtifactDTO {
	if isErr || strings.TrimSpace(rawOut) == "" {
		return nil
	}
	var obj map[string]any
	if err := json.Unmarshal([]byte(rawOut), &obj); err != nil || obj == nil {
		return nil
	}
	if st, _ := obj["status"].(string); st == "queued_for_approval" || st == "approval_required" || st == StatusBlockedReadOnly {
		return nil
	}

	action := strings.ToLower(strings.TrimSpace(strFromMap(args, "action")))
	var out []apitypes.AgentRunArtifactDTO
	add := func(id, kind, title, op, href string) {
		id = strings.TrimSpace(id)
		if id == "" {
			return
		}
		title = strings.TrimSpace(title)
		if title == "" {
			title = id
		}
		title = truncateRunes(domain.RedactSensitiveText(title), 80)
		for _, existing := range out {
			if existing.Kind == kind && existing.ID == id {
				return
			}
		}
		out = append(out, apitypes.AgentRunArtifactDTO{
			ID:     id,
			Kind:   kind,
			Title:  title,
			Action: op,
			Href:   href,
		})
	}

	switch toolName {
	case "weft_capture":
		if asset, ok := obj["asset"].(map[string]any); ok {
			id := strFromMap(asset, "id")
			title := strFromMap(asset, "title")
			add(id, "asset", title, "created", "/library?asset="+url.QueryEscape(id))
		}

	case "weft_project_manage":
		switch action {
		case "create":
			id := strFromMap(obj, "id")
			add(id, "project", strFromMap(obj, "title"), "created", "/build/"+url.PathEscape(id))
		case "update", "patch_doc", "promote":
			if proj, ok := obj["project"].(map[string]any); ok {
				id := strFromMap(proj, "id")
				add(id, "project", strFromMap(proj, "title"), "updated", "/build/"+url.PathEscape(id))
			} else if id := firstNonEmpty(strFromMap(obj, "id"), strFromMap(args, "project_id")); id != "" {
				add(id, "project", strFromMap(obj, "title"), "updated", "/build/"+url.PathEscape(id))
			}
		case "restore_revision", "link_asset":
			id := firstNonEmpty(strFromMap(obj, "id"), strFromMap(args, "project_id"))
			add(id, "project", strFromMap(obj, "title"), "updated", "/build/"+url.PathEscape(id))
		case "sync_checklist":
			if items, ok := obj["items"].([]any); ok {
				for _, raw := range items {
					it, ok := raw.(map[string]any)
					if !ok {
						continue
					}
					tid := firstNonEmpty(strFromMap(it, "task_id"), strFromMap(it, "id"))
					title := firstNonEmpty(strFromMap(it, "title"), strFromMap(it, "text"))
					if tid != "" {
						add(tid, "task", title, "created", "/tasks?task="+url.QueryEscape(tid))
					}
				}
			}
		}

	case "weft_task_manage":
		switch action {
		case "create":
			id := strFromMap(obj, "id")
			add(id, "task", strFromMap(obj, "title"), "created", "/tasks?task="+url.QueryEscape(id))
		case "update":
			id := firstNonEmpty(strFromMap(obj, "id"), strFromMap(args, "task_id"))
			add(id, "task", strFromMap(obj, "title"), "updated", "/tasks?task="+url.QueryEscape(id))
		case "delete":
			id := firstNonEmpty(strFromMap(obj, "deleted"), strFromMap(args, "task_id"))
			add(id, "task", id, "deleted", "/tasks")
		}

	case "weft_collection_manage":
		switch action {
		case "create":
			id := strFromMap(obj, "id")
			add(id, "folder", firstNonEmpty(strFromMap(obj, "name"), strFromMap(args, "name")), "created", "/library?collection="+url.QueryEscape(id))
		case "update", "add_item":
			id := firstNonEmpty(strFromMap(obj, "id"), strFromMap(args, "collection_id"))
			add(id, "folder", firstNonEmpty(strFromMap(obj, "name"), strFromMap(args, "name")), "updated", "/library?collection="+url.QueryEscape(id))
		}

	case "weft_prototype_manage":
		switch action {
		case "create", "from_project":
			id := strFromMap(obj, "id")
			add(id, "prototype", firstNonEmpty(strFromMap(obj, "title"), strFromMap(args, "title")), "created", "/prototypes/"+url.PathEscape(id))
		case "generate":
			if proto, ok := obj["prototype"].(map[string]any); ok {
				id := strFromMap(proto, "id")
				add(id, "prototype", strFromMap(proto, "title"), "updated", "/prototypes/"+url.PathEscape(id))
			}
		case "add_screen", "edit", "autofix", "restore_revision", "update_tweaks":
			pid := firstNonEmpty(strFromMap(args, "prototype_id"), strFromMap(obj, "prototype_id"), strFromMap(obj, "id"))
			title := firstNonEmpty(strFromMap(obj, "title"), strFromMap(obj, "screen_title"))
			if title == "" {
				if sc, ok := obj["screen"].(map[string]any); ok {
					title = strFromMap(sc, "title")
				}
			}
			add(pid, "prototype", title, "updated", "/prototypes/"+url.PathEscape(pid))
		}

	case "weft_topic_manage":
		switch action {
		case "create":
			id := strFromMap(obj, "id")
			add(id, "topic", firstNonEmpty(strFromMap(obj, "name"), strFromMap(obj, "title")), "created", "/topics?topic="+url.QueryEscape(id))
		case "update":
			id := firstNonEmpty(strFromMap(obj, "id"), strFromMap(args, "topic_id"))
			add(id, "topic", firstNonEmpty(strFromMap(obj, "name"), strFromMap(obj, "title")), "updated", "/topics?topic="+url.QueryEscape(id))
		case "add_module":
			tid := firstNonEmpty(strFromMap(obj, "topic_id"), strFromMap(args, "topic_id"))
			add(tid, "topic", firstNonEmpty(strFromMap(obj, "name"), strFromMap(args, "title")), "updated", "/topics?topic="+url.QueryEscape(tid))
		}

	case "weft_canvas_manage":
		if action == "export_project" {
			if proj, ok := obj["project"].(map[string]any); ok {
				id := strFromMap(proj, "id")
				add(id, "project", strFromMap(proj, "title"), "created", "/build/"+url.PathEscape(id))
			}
		}
	}

	return out
}

func strFromMap(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	v, _ := m[key].(string)
	return strings.TrimSpace(v)
}
