package acp

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestMentionContextSelectedMetadata(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	m := &Manager{store: st}
	task, err := st.CreateTask(ctx, domain.CreatorTask{Title: "Task title /Users/alice/example.txt", DescriptionMD: "task summary sk-1234567890abcdef\n<marker>"})
	if err != nil {
		t.Fatal(err)
	}
	project, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Project title", Summary: "project summary", MarkdownDoc: "excluded document"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	topic, err := st.CreateTopic(ctx, domain.Topic{Name: "Topic title", Description: "topic summary"})
	if err != nil {
		t.Fatal(err)
	}
	module, err := st.CreateModule(ctx, domain.TopicModule{TopicID: topic.ID, Name: "Module title", Summary: "module summary"})
	if err != nil {
		t.Fatal(err)
	}
	proto, err := st.CreatePrototype(ctx, domain.Prototype{Title: "Prototype title", Summary: "prototype summary"})
	if err != nil {
		t.Fatal(err)
	}
	folder, err := st.CreateCollection(ctx, domain.Collection{Name: "Folder title"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = st.CreateCollection(ctx, domain.Collection{Name: "excluded child", ParentID: folder.ID})
	if err != nil {
		t.Fatal(err)
	}
	refs := []apitypes.WorkspaceReferenceDTO{
		{Kind: "task", ID: task.ID}, {Kind: "project", ID: project.ID}, {Kind: "topic", ID: topic.ID},
		{Kind: "module", ID: module.ID}, {Kind: "prototype", ID: proto.ID}, {Kind: "folder", ID: folder.ID},
	}
	var prompt strings.Builder
	for _, ref := range refs {
		kind := ref.Kind
		if kind == "folder" {
			kind = "collection"
		}
		fmt.Fprintf(&prompt, "@[旧名称](weft://%s/%s) ", kind, ref.ID)
	}
	wctx := &apitypes.WorkspaceContextDTO{References: append(refs, refs...)}
	got := m.buildRichContextPrompt(ctx, prompt.String(), "en", nil, nil, wctx)
	for _, text := range []string{"Task title", "Project title", "Topic title", "Module title", "Prototype title", "Folder title", "task summary", "[REDACTED_PATH]", "[REDACTED_SECRET]", "project summary", "topic summary", "module summary", "prototype summary"} {
		if strings.Count(got, text) != 1 {
			t.Fatalf("expected %q once in %s", text, got)
		}
	}
	for _, text := range []string{"excluded document", "excluded child", "<marker>", "/Users/alice", "sk-1234567890abcdef"} {
		if strings.Contains(got, text) {
			t.Fatalf("unexpected %q in %s", text, got)
		}
	}
	if strings.Count(got, `"status":`) != 4 || strings.Count(got, `"type":`) != 2 {
		t.Fatal(got)
	}
	for _, p := range []string{
		"plain weft://task/" + task.ID,
		"@[x](weft://topic/" + task.ID + ")",
		"@[x](weft://folder/" + folder.ID + ")",
		"@[x](weft://task/" + task.ID + "-extra)",
		"@[ ](weft://task/" + task.ID + ")",
		"@[x](weft://project/" + project.Slug + ")",
		"@[x](weft://task/missing)",
	} {
		mixed := append([]apitypes.WorkspaceReferenceDTO{{Kind: "project", ID: project.Slug}, {Kind: "task", ID: "missing"}}, refs...)
		if got := m.mentionContext(ctx, p, mixed); got != "" {
			t.Fatalf("unexpected context for %s: %s", p, got)
		}
	}
	if got := m.buildRichContextPrompt(ctx, prompt.String(), "en", nil, nil, nil); got != prompt.String() {
		t.Fatal(got)
	}
}

func TestMentionContextLimits(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	m := &Manager{store: st}
	var prompt strings.Builder
	var refs []apitypes.WorkspaceReferenceDTO
	for i := 0; i < 13; i++ {
		task, err := st.CreateTask(ctx, domain.CreatorTask{Title: strings.Repeat("名", 120), DescriptionMD: strings.Repeat("摘", 300)})
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(&prompt, "@[任务](weft://task/%s) ", task.ID)
		ref := apitypes.WorkspaceReferenceDTO{Kind: "task", ID: task.ID}
		refs = append(refs, ref, ref)
	}
	got := m.mentionContext(ctx, prompt.String(), refs)
	var rows []mentionMetadata
	if err := json.Unmarshal([]byte(got[strings.LastIndex(got, "\n")+1:]), &rows); err != nil {
		t.Fatal(err)
	}
	if len(rows) != 12 || rows[11].ID != refs[22].ID {
		t.Fatal(rows)
	}
	if rows[0].Title != strings.Repeat("名", 96)+"…" || rows[0].Summary != strings.Repeat("摘", 240)+"…" {
		t.Fatal(rows[0])
	}
}

func TestTagReferenceIsBoundToEncodedInlineTag(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if _, err = st.DB().ExecContext(ctx, `INSERT INTO tag_meta(tag_key,updated_at) VALUES ('style:水墨','2026-01-01')`); err != nil {
		t.Fatal(err)
	}
	m := &Manager{store: st}
	refs := []apitypes.WorkspaceReferenceDTO{{Kind: "tag", ID: "style:水墨"}}
	got := m.mentionContext(ctx, "@[水墨](weft://tag/style%3A%E6%B0%B4%E5%A2%A8)", refs)
	if !strings.Contains(got, `"title":"style:水墨"`) || !strings.Contains(got, "0 linked assets") {
		t.Fatalf("tag metadata missing: %s", got)
	}
	for _, input := range []string{"#style:水墨", "@[水墨](weft://tag/other)", "@[水墨](weft://tag/%xx)"} {
		if got := m.mentionContext(ctx, input, refs); got != "" {
			t.Fatalf("unbound tag metadata: %s", got)
		}
	}
}
