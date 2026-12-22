package mcpserver

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestAssetCompareReadOnlyRPC(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "compare.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	for i, id := range []string{"photo", "doc", "restricted", "deleted", "three", "four", "five", "six"} {
		a := domain.Asset{ID: id, Title: "Title " + id, Note: "private-body", Excerpt: "private-excerpt", Summary: "private-summary", SourceURL: "https://private.example"}
		b := domain.BlobMeta{SHA256: strings.Repeat(string("12345678"[i]), 64), Size: 256, MIME: "application/pdf"}
		switch id {
		case "photo":
			a.Title = "参考图 /Users/alice/private-dir/foo sk-0123456789abcdef https://hidden.example"
			a.Stage = domain.StageCurated
			a.Rating = 4
			a.Tags = []domain.AssetTag{{NS: "style", Value: "极简"}}
			b.MIME = "image/png"
			b.Width, b.Height = 1920, 1080
			b.Palette = []string{"#ffaa33", "https://unsafe.example", "#456789"}
		case "restricted":
			a.Sensitivity = domain.SensitivityRestricted
		}
		if _, err := st.CreateAsset(ctx, a, b); err != nil {
			t.Fatal(err)
		}
	}
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteAsset(ctx, "deleted", 0); err != nil {
		t.Fatal(err)
	}
	audit := &MemoryAuditLogger{}
	srv, err := NewServer(Config{Store: st, Index: idx, Audit: audit, Toolset: "creator"})
	if err != nil {
		t.Fatal(err)
	}
	frame := []byte(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"weft_asset_compare","arguments":{"asset_ids":["doc","photo"]}}}`)
	if !ReadOnlyRPC(frame) {
		t.Fatal("comparison must be read-only")
	}
	raw, ok := srv.HandleJSONRPC(ctx, frame)
	var rpc struct {
		Result ToolResult `json:"result"`
	}
	if !ok || json.Unmarshal(raw, &rpc) != nil || rpc.Result.IsError || len(rpc.Result.Content) != 1 || rpc.Result.Content[0].Type != "text" {
		t.Fatalf("RPC: %s", raw)
	}
	body := rpc.Result.Content[0].Text
	var card struct {
		Kind, Title string
		Items       []compareItem
	}
	if err := json.Unmarshal([]byte(body), &card); err != nil || card.Kind != "asset-compare" || card.Title != "素材对照" || len(card.Items) != 2 {
		t.Fatal(body)
	}
	doc, photo := card.Items[0], card.Items[1]
	if doc.ID != "doc" || doc.Title != "Title doc" || doc.Media != "document" || doc.Tags == nil || doc.Rating != 0 || strings.Count(body, `"width"`) != 1 || strings.Count(body, `"colors"`) != 1 {
		t.Fatal(body)
	}
	if photo.ID != "photo" || !strings.HasPrefix(photo.Title, "参考图") ||
		photo.Stage != domain.StageCurated || photo.Rating != 4 || photo.Media != "image" ||
		photo.Width != 1920 || photo.Height != 1080 || photo.Size != 256 ||
		strings.Join(photo.Tags, ",") != "style:极简" || strings.Join(photo.Colors, ",") != "#ffaa33,#456789" {
		t.Fatal(body)
	}
	for _, private := range []string{"private", "example", "https:", "alice", "sk-", "blob_sha256", "source_url", "excerpt", "summary", "note"} {
		if strings.Contains(body, private) {
			t.Fatalf("leaked %s in %s", private, body)
		}
	}
	six := srv.CallTool(ctx, ToolAssetCompare, json.RawMessage(`{"asset_ids":["six","five","four","three","doc","photo"],"locale":"en"}`))
	if six.IsError || json.Unmarshal([]byte(six.Content[0].Text), &card) != nil || card.Title != "Asset comparison" || len(card.Items) != 6 {
		t.Fatal(six)
	}
	for _, tc := range []struct{ id, code string }{{"missing", "NOT_FOUND"}, {"deleted", "NOT_FOUND"}, {"restricted", "PATH_DENIED"}} {
		res := srv.CallTool(ctx, ToolAssetCompare, json.RawMessage(`{"asset_ids":["doc","`+tc.id+`"]}`))
		if !res.IsError || !strings.Contains(res.Content[0].Text, tc.code) || strings.Contains(res.Content[0].Text, "Title doc") {
			t.Fatal(res)
		}
	}
	entries := audit.Entries()
	if len(entries) != 5 || entries[0].Action != "allowed" || entries[0].Details["count"] != 2 || entries[4].Action != "denied" || entries[4].ErrorCode != "PATH_DENIED" {
		t.Fatal(entries)
	}
	log, _ := json.Marshal(entries)
	if strings.Contains(string(log), "photo") || strings.Contains(string(log), "restricted") {
		t.Fatal(string(log))
	}
}

func TestAssetCompareValidation(t *testing.T) {
	srv, err := NewServer(Config{})
	if err != nil {
		t.Fatal(err)
	}
	for _, args := range []string{
		`{}`,
		`{"asset_ids":["a"]}`,
		`{"asset_ids":["a","b","c","d","e","f","g"]}`,
		`{"asset_ids":["a","a"]}`,
		`{"asset_ids":["a"," "]}`,
		`{"asset_ids":["a"," b"]}`,
		`{"asset_ids":["a","../file"]}`,
		`{"asset_ids":["a",null]}`,
		`{"asset_ids":["a",1]}`,
		`{"asset_ids":["a","b"],"locale":null}`,
		`{"asset_ids":["a","b"],"locale":"xx"}`,
		`{"asset_ids":["a","b"],"include_image":true}`,
	} {
		res := srv.CallTool(context.Background(), ToolAssetCompare, json.RawMessage(args))
		if !res.IsError || !strings.Contains(res.Content[0].Text, "INVALID_ARGUMENT") {
			t.Fatalf("%s: %+v", args, res)
		}
	}
	if got := compareLabel(strings.Repeat("文", 121), 120); got != strings.Repeat("文", 120) {
		t.Fatal(got)
	}
	if got := compareLabel("标题 api_key=abc", 120); got != "标题" {
		t.Fatal(got)
	}
}
