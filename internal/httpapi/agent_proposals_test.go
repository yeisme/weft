package httpapi

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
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

func TestProposalHandoffAndInvalidArguments(t *testing.T) {
	srv, _, _ := newTestV3Server(t, false)
	for _, kind := range []string{"tag_batch", "project_doc_patch", "unrecognized"} {
		cid, msg, handled, err := srv.applyAgentProposal(t.Context(), domain.AgentProposal{Kind: kind})
		if cid != "" || msg != "" || handled || err != nil {
			t.Errorf("unexpected handling of %s", kind)
		}
	}
	for _, body := range []string{"null", "[1]", "{", "{}"} {
		if _, ok := buildInterceptedWriteProposal(mcpserver.ToolProjectManage, []byte(body)); ok {
			t.Error("incomplete proposal accepted")
		}
	}
}

func TestProviderStoreCancellationKeepsOriginalEntry(t *testing.T) {
	srv, _, _ := newTestV3Server(t, false)
	st, err := srv.metadataStore()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	srv.creds = agent.NewCredentials(dir)
	p := store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "local-fixture", Name: "Local", Kind: "openai"}, CredentialRef: "first"}
	if err := srv.creds.SetToken(p.CredentialRef, "first-fixture"); err != nil {
		t.Fatal(err)
	}
	if err := st.SaveProvider(t.Context(), p); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := srv.saveAgentProvider(ctx, st, p, "second-fixture", true); err == nil {
		t.Fatal("cancelled write reported success")
	}
	// This file belongs to this test's private temporary directory only.
	raw, err := os.ReadFile(filepath.Join(dir, "provider_credentials.json"))
	if err != nil {
		t.Fatal(err)
	}
	var entries map[string]string
	if json.Unmarshal(raw, &entries) != nil || len(entries) != 1 || entries["first"] != "first-fixture" {
		t.Error("rotation left an orphan or removed the previous entry")
	}
	saved, err := st.Providers(t.Context())
	if err != nil || len(saved) != 1 || saved[0].CredentialRef != "first" {
		t.Error("database no longer points at the previous entry")
	}
}
