package httpapi

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/mcpserver"
)

func TestReviewProposalShapes(t *testing.T) {
	for _, tc := range []struct {
		tool         string
		args         map[string]any
		kind, target string
	}{
		{mcpserver.ToolTaskManage, map[string]any{"action": " CREATE ", "title": " Proof "}, "task_create", "tasks"},
		{mcpserver.ToolCollectionManage, map[string]any{"action": "create", "name": "Archive"}, "collection_create", "library"},
		{mcpserver.ToolCanvasManage, map[string]any{"action": "auto_layout"}, "canvas_auto_layout", "canvas:default"},
		{mcpserver.ToolCanvasManage, map[string]any{"action": "export_project", "board_id": " x "}, "canvas_export_project", "canvas:x"},
		{mcpserver.ToolPrototypeManage, map[string]any{"action": "autofix", "prototype_id": "p"}, "prototype_autofix", "p"},
		{mcpserver.ToolProjectManage, map[string]any{"action": "sync_checklist", "project_id": "p"}, "project_sync_checklist", "p"},
		{mcpserver.ToolProjectManage, map[string]any{"action": "patch_doc", "project_id": "p", "append_md": "  a line\n"}, "project_doc_patch", "p"},
		{mcpserver.ToolTagMutate, map[string]any{"asset_ids": []any{"a", "b"}}, "tag_batch", "vault"},
		{mcpserver.ToolTagMutate, map[string]any{"asset_ids": []any{}}, "", ""},
		{mcpserver.ToolProjectManage, map[string]any{"action": "patch_doc", "project_id": "p", "markdown_doc": "  "}, "", ""},
		{mcpserver.ToolTaskManage, map[string]any{"action": "create", "title": true}, "", ""},
		{mcpserver.ToolCanvasManage, map[string]any{"action": "other"}, "", ""},
	} {
		data, err := json.Marshal(tc.args)
		if err != nil {
			t.Fatal(err)
		}
		p, ok := buildInterceptedWriteProposal(tc.tool, data)
		if ok != (tc.kind != "") || p.Kind != tc.kind || p.TargetRef != tc.target {
			t.Fatalf("%s / %s: %s %s %v", tc.tool, data, p.Kind, p.TargetRef, ok)
		}
		if ok && (!strings.HasPrefix(p.ID, "prop_") || p.Title == "" || p.BeforeText == "" || p.AfterText == "" || !reflect.DeepEqual(tc.args, p.PatchPayload)) {
			t.Errorf("incomplete preview or changed arguments for %s", tc.kind)
		}
	}
}
