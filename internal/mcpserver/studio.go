package mcpserver

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

type StudioFunc func(context.Context, string, json.RawMessage) (any, error)
type TelemetryFunc func(context.Context, string, string, time.Duration)

var studioTools = []ToolDescriptor{
	{Name: "weft_drama_compile_export", Description: "Compile production deliverables from a drama project.", InputSchema: objectSchema("project_id! target! item_ids:array"), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_drama_get", Description: "Read a drama project and its stage cards.", InputSchema: objectSchema("project_id!"), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_drama_list", Description: "List drama projects and stage readiness.", InputSchema: objectSchema(""), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_remote_catalog", Description: "Browse the built-in marketplace or a subscribed source.", InputSchema: objectSchema("source_id"), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_template_demos", Description: "Find template demos and reusable variable snapshots.", InputSchema: objectSchema("repo_id package solution_id"), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_template_render", Description: "Render a template against its variable contract.", InputSchema: objectSchema("repo_id! package! solution_id! role locale variables:object"), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_template_search", Description: "Search registered templates by text, category and modality.", InputSchema: objectSchema("repo_id query category modality limit:integer"), Annotations: ToolAnnotations{ReadOnlyHint: true}},
	{Name: "weft_template_translate", Description: "Preview a fidelity-checked translation. Applying it requires write permission.", InputSchema: objectSchema("repo_id! package! solution_id! role source_locale target_locale! provider_id model glossary:object apply:boolean dry_run:boolean translated_body translated_title translated_summary expected_revision force:boolean"), Annotations: ToolAnnotations{ReadOnlyHint: false}},
}

func objectSchema(spec string) map[string]any {
	props := map[string]any{}
	required := []string{}
	for _, field := range strings.Fields(spec) {
		name, typ, _ := strings.Cut(field, ":")
		if strings.HasSuffix(name, "!") {
			name = strings.TrimSuffix(name, "!")
			required = append(required, name)
		}
		if typ == "" {
			typ = "string"
		}
		schema := map[string]any{"type": typ}
		if typ == "array" {
			schema["items"] = map[string]string{"type": "string"}
		}
		props[name] = schema
	}
	return map[string]any{"type": "object", "properties": props, "additionalProperties": false, "required": required}
}

func RequiresWrite(name string, args json.RawMessage) bool {
	switch name {
	case ToolAssetIngest, ToolEvidenceRecord:
		return true
	case "weft_template_translate":
		var flags struct {
			Apply  bool
			DryRun *bool `json:"dry_run"`
		}
		if len(args) > 0 && json.Unmarshal(args, &flags) != nil {
			return true
		}
		return flags.Apply || flags.DryRun != nil && !*flags.DryRun
	}
	return false
}

func ReadOnlyRPC(raw []byte) bool {
	var req jsonRPCRequest
	if json.Unmarshal(raw, &req) != nil || req.JSONRPC != "2.0" {
		return false
	}
	switch req.Method {
	case "initialize", "ping", "tools/list", "resources/list", "resources/read", "prompts/list", "prompts/get", "notifications/initialized":
		return true
	case "tools/call":
		var p struct {
			Name      string
			Arguments json.RawMessage
		}
		if json.Unmarshal(req.Params, &p) != nil {
			return false
		}
		return IsWhitelistedTool(p.Name) && !RequiresWrite(p.Name, p.Arguments)
	}
	return false
}

func (s *Server) studioResult(ctx context.Context, name string, args json.RawMessage) (any, error) {
	if s.studio == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "studio backend unavailable")
	}
	for _, tool := range studioTools {
		if tool.Name != name {
			continue
		}
		if len(args) == 0 {
			args = json.RawMessage("{}")
		}
		var fields map[string]json.RawMessage
		if json.Unmarshal(args, &fields) != nil || fields == nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "arguments must be an object")
		}
		properties := tool.InputSchema["properties"].(map[string]any)
		for key := range fields {
			if _, ok := properties[key]; !ok {
				return nil, domain.NewError(domain.ErrInvalidArgument, "unknown tool argument")
			}
		}
		for _, key := range tool.InputSchema["required"].([]string) {
			if len(fields[key]) == 0 || string(fields[key]) == "null" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "missing tool argument: "+key)
			}
		}
		break
	}
	result, e := s.studio(ctx, name, args)
	if e != nil {
		return nil, e
	}
	clean := SanitizeValue(result)
	if e = domain.ValidatePublicData(clean); e != nil {
		return nil, e
	}
	return clean, nil
}

// CallName returns only a whitelisted name; raw request data never enters telemetry.
func CallName(raw []byte) string {
	var req jsonRPCRequest
	if json.Unmarshal(raw, &req) != nil || req.Method != "tools/call" {
		return ""
	}
	var p struct{ Name string }
	if json.Unmarshal(req.Params, &p) == nil && IsWhitelistedTool(p.Name) {
		return p.Name
	}
	return ""
}
