package mcpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestGolden14CreatorToolsWhitelist(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "tools.golden"))
	if err != nil {
		t.Fatalf("read tools.golden: %v", err)
	}
	var want []string
	for _, ln := range strings.Split(strings.TrimSpace(string(raw)), "\n") {
		if s := strings.TrimSpace(ln); s != "" {
			want = append(want, s)
		}
	}
	got := WhitelistedToolNames()
	if len(got) != 14 || strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("whitelist mismatch:\ngot:  %v\nwant: %v", got, want)
	}
	schemas := ListToolSchemas(false)
	if len(schemas) != 14 {
		t.Fatalf("ListToolSchemas len = %d, want 14", len(schemas))
	}
}

func TestReadOnlyVsWriteClassificationAndUndoableMutate(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	a1, err := st.CreateAsset(ctx, domain.Asset{
		Title: "SOOTY Layout Reference /Users/alice/secret.png", Stage: domain.StageSpark,
		Rights: domain.RightsInternal, Sensitivity: domain.SensitivityNormal,
		Tags: []domain.AssetTag{{NS: "tag", Value: "ui"}},
	}, domain.BlobMeta{SHA256: strings.Repeat("a", 64), Size: 512, MIME: "image/png", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}

	roSrv, err := NewServer(Config{Store: st, Index: idx, AllowWrite: false})
	if err != nil {
		t.Fatal(err)
	}

	// Read-only RPC checks
	readFrames := []string{
		`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"weft_find","arguments":{"query":"tag:ui"}}}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"weft_tag_mutate","arguments":{"query":"tag:ui","add_tags":["featured"]}}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"weft_skill_run","arguments":{"slug":"auto-tagger"}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"resources/list"}`,
		`{"jsonrpc":"2.0","id":6,"method":"prompts/list"}`,
		`{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"weft_design_system","arguments":{"action":"list"}}}`,
		`{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"weft_prototype_manage","arguments":{"action":"handoff","prototype_id":"prt_1"}}}`,
		`{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"weft_playbook_query","arguments":{"target":"patterns"}}}`,
	}
	for _, f := range readFrames {
		if !ReadOnlyRPC([]byte(f)) {
			t.Fatalf("expected ReadOnlyRPC=true for %s", f)
		}
	}

	// Mutating RPCs MUST be blocked when AllowWrite=false
	writeFrames := []string{
		`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"weft_capture","arguments":{"mode":"thought","content":"hi"}}}`,
		`{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"weft_tag_mutate","arguments":{"query":"tag:ui","add_tags":["featured"],"dry_run":false}}}`,
		`{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"weft_skill_run","arguments":{"slug":"auto-tagger","apply":true}}}`,
		`{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"weft_design_system","arguments":{"action":"extract","name":"Mood"}}}`,
		`{"jsonrpc":"2.0","id":14,"method":"tools/call","params":{"name":"weft_prototype_manage","arguments":{"action":"create","title":"Demo"}}}`,
		`{"jsonrpc":"2.0","id":15,"method":"tools/call","params":{"name":"weft_playbook_distill","arguments":{"action":"distill"}}}`,
	}
	for _, f := range writeFrames {
		if ReadOnlyRPC([]byte(f)) {
			t.Fatalf("expected ReadOnlyRPC=false for %s", f)
		}
		reply, ok := roSrv.HandleJSONRPC(ctx, []byte(f))
		if !ok || !bytes.Contains(reply, []byte(ErrCodeWriteDisabled)) {
			t.Fatalf("expected MCP_WRITE_DISABLED for %s, got %s", f, string(reply))
		}
	}

	// Path sanitization check on weft_find & weft_asset_get
	findRes := roSrv.CallTool(ctx, ToolFind, json.RawMessage(`{"query":"tag:ui"}`))
	if findRes.IsError || ContainsHostAbsolutePath(findRes.Content[0].Text) {
		t.Fatalf("weft_find leaked host path or erred: %+v", findRes)
	}

	// Write-enabled server executes dry_run=false and records undoable change_log
	audit := &MemoryAuditLogger{}
	rwSrv, _ := NewServer(Config{
		Store: st, Index: idx, AllowWrite: true, Audit: audit,
		SkillRun: func(_ context.Context, slug string, _ apitypes.RunSkillRequest, apply bool) (any, error) {
			return map[string]any{"slug": slug, "applied": apply}, nil
		},
	})
	mutRes := rwSrv.CallTool(ctx, ToolTagMutate, json.RawMessage(`{"asset_ids":["`+a1.ID+`"],"add_tags":["starred"],"dry_run":false}`))
	if mutRes.IsError || !strings.Contains(mutRes.Content[0].Text, `"change_id"`) {
		t.Fatalf("weft_tag_mutate apply failed: %+v", mutRes)
	}
	if len(audit.Entries()) != 1 {
		t.Fatalf("expected 1 audit entry, got %d", len(audit.Entries()))
	}
}
