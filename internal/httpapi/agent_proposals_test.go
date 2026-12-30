package httpapi

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/acp"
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

func TestPrototypeEditProposalRejectsPartialRequestsBeforeWriting(t *testing.T) {
	ctx := t.Context()
	srv, _, _ := newTestV3Server(t, false)
	st, err := srv.metadataStore()
	if err != nil {
		t.Fatal(err)
	}
	p, err := st.CreatePrototype(ctx, domain.Prototype{Title: "Plates", Slug: "plates"})
	if err != nil {
		t.Fatal(err)
	}
	sha, err := srv.protoSvc.SaveHTMLBlob("<main>Original</main>")
	if err != nil {
		t.Fatal(err)
	}
	screen, err := st.CreatePrototypeScreen(ctx, domain.PrototypeScreen{
		PrototypeID: p.ID, Title: "Cover", Slug: "cover", HTMLBlobSHA256: sha,
	})
	if err != nil {
		t.Fatal(err)
	}
	apply := func(field string, value any) (string, bool, error) {
		args := map[string]any{"prototype_id": p.ID, "screen_id": screen.ID, "html": "<main>Proof</main>", field: value}
		_, msg, handled, err := srv.applyAgentProposal(ctx, domain.AgentProposal{Kind: "prototype_edit", PatchPayload: args})
		return msg, handled, err
	}
	for _, tc := range []struct {
		field string
		value any
	}{
		{"prompt", 12}, {"edits", "bad edit"}, {"apply_queued_pins", "yes"},
		{"edits", []any{map[string]any{"old_text": "Original", "new_text": "partial", "replace_all": 1}}},
		{"agent_id", make(chan int)}, {"screen_id", true}, {"prototype_id", " "},
	} {
		msg, handled, err := apply(tc.field, tc.value)
		if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInvalidArgument || !handled || msg != "" {
			t.Errorf("%s: expected rejected proposal, got %q %v %v", tc.field, msg, handled, err)
		}
	}
	got, err := st.GetPrototypeScreen(ctx, screen.ID)
	if err != nil || got.HTMLBlobSHA256 != sha || got.Revision != screen.Revision {
		t.Fatalf("rejected proposals changed the screen: revision %d -> %d, %v", screen.Revision, got.Revision, err)
	}
	if revisions, err := st.ListPrototypeRevisions(ctx, screen.ID, 10); err != nil || len(revisions) != 0 {
		t.Fatalf("rejected proposals created revisions: %d %v", len(revisions), err)
	}
	if msg, handled, err := apply("prompt", "Update cover"); err != nil || !handled || msg == "" {
		t.Fatalf("valid edit: %q %v %v", msg, handled, err)
	}
	got, err = st.GetPrototypeScreen(ctx, screen.ID)
	if err != nil || srv.protoSvc.ReadHTMLBlob(got.HTMLBlobSHA256) != "<main>Proof</main>" || got.Revision != screen.Revision+1 {
		t.Fatalf("valid proposal failed to write one revision: %d %v", got.Revision, err)
	}
}

func TestExternalCallProposalRequiresAnObjectBeforeReviewAndDispatch(t *testing.T) {
	srv, _, _ := newTestV3Server(t, false)
	ctx, proposals := acp.WithReviewApprovalCollector(t.Context())
	bridge := mcpToolBridge{srv: srv}
	const name = "ext__local__annotate"
	for _, raw := range []string{"null", "[]", `{"title":"draft",`, `{"count":1e999}`} {
		if out, failed := bridge.CallTool(ctx, name, json.RawMessage(raw)); !failed || len(proposals()) != 0 || !json.Valid([]byte(out)) {
			t.Errorf("invalid arguments queued for review: %q %v", out, failed)
		}
	}
	for _, raw := range []string{"", "{}", `{"title":"draft"}`} {
		if out, failed := bridge.CallTool(ctx, name, json.RawMessage(raw)); failed || !strings.Contains(out, "queued_for_approval") {
			t.Errorf("valid arguments not queued: %q %v", out, failed)
		}
	}
	if list := proposals(); len(list) != 3 || !reflect.DeepEqual(list[2].PatchPayload["arguments"], map[string]any{"title": "draft"}) {
		t.Errorf("review did not preserve the three valid payloads")
	}
	for _, value := range []any{make(chan string), "draft", []any{}, nil} {
		msg, err := srv.applyExternalCall(t.Context(), proposalFields{"tool": name, "arguments": value})
		if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInvalidArgument || msg != "" {
			t.Errorf("expected validation before dispatch, got %q %v", msg, err)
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

func TestLocalProposalReceiptRollback(t *testing.T) {
	for _, tc := range []struct{ kind, query string }{
		{"task_create", "SELECT count(*) FROM creator_tasks WHERE title='R3'"},
		{"collection_create", "SELECT count(*) FROM collections WHERE name='R3'"},
	} {
		t.Run(tc.kind, func(t *testing.T) {
			srv, _, _ := newTestV3Server(t, false)
			ctx := t.Context()
			st, err := srv.metadataStore()
			if err != nil {
				t.Fatal(err)
			}
			run := domain.AgentRun{ID: "r3", AgentID: "weft-byok", ContextKind: "session", Mode: "live", Status: "succeeded", Proposals: []domain.AgentProposal{{ID: "p", Kind: tc.kind, PatchPayload: map[string]any{"name": "R3", "title": "R3"}}}}
			if err := st.SaveRun(ctx, run); err != nil {
				t.Fatal(err)
			}
			if _, err := st.DB().ExecContext(ctx, `CREATE TRIGGER fault BEFORE UPDATE ON agent_runs WHEN NEW.applied_count>0 BEGIN SELECT RAISE(ABORT,'receipt'); END`); err != nil {
				t.Fatal(err)
			}
			if _, _, _, err := srv.skills.ApplyProposal(ctx, run.ID, "p"); err == nil || !strings.Contains(err.Error(), "receipt") {
				t.Fatal(err)
			}
			check := func(want int) {
				t.Helper()
				var n int
				if err := st.DB().QueryRowContext(ctx, tc.query).Scan(&n); err != nil || n != want {
					t.Fatal(n, err)
				}
			}
			check(0)
			if _, err := st.DB().ExecContext(ctx, "DROP TRIGGER fault"); err != nil {
				t.Fatal(err)
			}
			for range 2 {
				got, _, _, err := srv.skills.ApplyProposal(ctx, run.ID, "p")
				if err != nil || got.AppliedCount != 1 || got.Proposals[0].Applying {
					t.Fatal(got, err)
				}
			}
			check(1)
		})
	}
}
