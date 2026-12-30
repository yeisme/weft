package httpapi_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evalgate"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestStudioReviewTransactions(t *testing.T) {
	srv, svc := newTestServer(t)
	st := svc.Store()
	ctx := t.Context()
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Notes", MarkdownDoc: "A page"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(path string, body any) evalgate.ApprovalCard {
		return decodeOK[evalgate.ApprovalCard](t, doJSONReq(t, srv, "POST", "/api/v1/eval/"+path, builtinToken, body))
	}
	check := func(want string) {
		t.Helper()
		got, err := st.GetProject(ctx, p.ID)
		if err != nil || got.MarkdownDoc != want {
			t.Fatalf("doc %q want %q: %v", got.MarkdownDoc, want, err)
		}
	}
	edit := map[string]any{"action": "patch_doc", "target_id": p.ID, "after_text": "A page and a line"}
	setBuiltinSandbox(t, srv, "read_only")
	if v := doJSONReq(t, srv, "POST", "/api/v1/eval/runs", builtinToken, edit); v.Code != 403 {
		t.Fatalf("read only %d %s", v.Code, v.Body)
	}
	if c := call("runs", map[string]string{"action": "inspect", "target_id": p.ID}); c.Tier != "L0" || c.SnapshotID != "" {
		t.Fatal(c)
	}
	setBuiltinSandbox(t, srv, "confirm_all")
	c := call("runs", edit)
	if c.Tier != "L1" || !c.CanRollback || c.SnapshotID == "" {
		t.Fatal(c)
	}
	check("A page and a line")
	call("snapshots/"+c.SnapshotID+"/rollback", nil)
	check("A page")
	if v := doJSONReq(t, srv, "POST", "/api/v1/eval/snapshots/"+c.SnapshotID+"/rollback", builtinToken, nil); v.Code != 412 {
		t.Fatalf("duplicate rollback %d", v.Code)
	}
	edit["after_text"] = "Wholesale rewrite"
	pending := call("approvals", edit)
	if pending.Status != "pending" || pending.Tier != "L2" {
		t.Fatal(pending)
	}
	check("A page")
	call("approvals/"+pending.ID+"/decide", map[string]string{"action": "reject", "preference": "noisy-word"})
	v := doJSONReq(t, srv, "GET", "/api/v1/playbook/taste.md", builtinToken, nil)
	if !strings.Contains(v.Body.String(), "noisy-word") {
		t.Fatalf("missing preference %.160s", v.Body.String())
	}
	edit["after_text"] = "A page noisy-word"
	c = call("runs", edit)
	if c.Status != "pending" || c.Judge.FastPassed {
		t.Fatal(c)
	}
	c = call("approvals/"+c.ID+"/decide", map[string]string{"action": "approve"})
	check("A page noisy-word")
	manual := "A page revised"
	if _, err := st.UpdateProject(ctx, p.ID, store.ProjectPatch{MarkdownDoc: &manual}); err != nil {
		t.Fatal(err)
	}
	check("A page revised")
	if v := doJSONReq(t, srv, "POST", "/api/v1/eval/snapshots/"+c.SnapshotID+"/rollback", builtinToken, nil); v.Code != 412 {
		t.Fatalf("stale rollback %d", v.Code)
	}
	check("A page revised")
}

func TestStudioTemplatesAndWatch(t *testing.T) {
	srv, svc := newTestServer(t)
	st := svc.Store()
	ctx := t.Context()
	call := func(path string, body any) map[string]string {
		return decodeOK[map[string]string](t, doJSONReq(t, srv, "POST", "/api/v1/templates/"+path, builtinToken, body))
	}
	lib := decodeOK[struct{ Items []domain.WorkspaceTemplate }](t, doJSONReq(t, srv, "GET", "/api/v1/templates", builtinToken, nil))
	if len(lib.Items) < 8 {
		t.Fatal(len(lib.Items))
	}
	for _, name := range []string{"prd", "storyboard", "updates", "mood"} {
		result := call(name+"/instantiate", map[string]string{"title": "Example"})
		if id := result["board_id"]; id != "" {
			nodes, edges, err := st.GetCanvasBoard(ctx, id)
			if err != nil || len(nodes) != 3 || len(edges) != 2 {
				t.Fatal(nodes, edges, err)
			}
			tpl := decodeOK[domain.WorkspaceTemplate](t, doJSONReq(t, srv, "POST", "/api/v1/templates", builtinToken, map[string]string{"board_id": id}))
			if tpl.Source != "user" || len(tpl.Payload.Nodes) != 3 {
				t.Fatal(tpl)
			}
		}
		if id := result["watch_id"]; id != "" {
			w, err := st.GetResearchWatch(ctx, id)
			if err != nil || w.Enabled || w.Schedule != "weekly" {
				t.Fatal(w, err)
			}
		}
		if id := result["change_id"]; id != "" {
			decodeOK[map[string]bool](t, doJSONReq(t, srv, "POST", "/api/v1/templates/"+id+"/undo", builtinToken, nil))
		}
	}
	b := decodeOK[domain.WatchSkillBinding](t, doJSONReq(t, srv, "POST", "/api/v1/watch-skills", builtinToken, map[string]any{"trigger_kind": "schedule_curation", "trigger_ref": "weekly", "enabled": true}))
	before, _ := st.ListDistillInbox(ctx, "pending", "")
	decodeOK[evalgate.ApprovalCard](t, doJSONReq(t, srv, "POST", "/api/v1/watch-skills/"+b.ID+"/dry-run", builtinToken, nil))
	dry, _ := st.ListDistillInbox(ctx, "pending", "")
	if len(dry) != len(before) {
		t.Fatal("dry run wrote item")
	}
	for range 2 {
		if err := st.TriggerSkills(ctx, "schedule_curation", "", nil); err != nil {
			t.Fatal(err)
		}
	}
	after, err := st.ListDistillInbox(ctx, "pending", "")
	if err != nil || len(after) != len(before)+1 {
		t.Fatal(len(after), err)
	}
}

func TestStudioNativeAgentDraft(t *testing.T) {
	srv, svc := newTestServer(t)
	st := svc.Store()
	ctx := t.Context()
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Draft", MarkdownDoc: "First"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	setBuiltinSandbox(t, srv, "confirm_all")
	promptBuiltin(t, srv, "append to doc: ship on Friday", map[string]any{"project_id": p.ID})
	runs, err := st.EvalRuns(ctx, "", "applied", false)
	if err != nil || len(runs) != 1 || runs[0].Tier != "L1" || !strings.Contains(runs[0].Preview.AfterText, "ship on Friday") {
		t.Fatalf("native draft: %+v %v", runs, err)
	}
}

func TestStudioFinalDraftAndNote(t *testing.T) {
	srv, svc := newTestServer(t)
	ctx := t.Context()
	st := svc.Store()
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Published", Stage: domain.ProjectRealized, MarkdownDoc: "Fixed"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	c, err := st.StartEval(ctx, store.EvalInput{Action: "patch_doc", Target: p.ID, After: "Fixed + local"})
	if err != nil || c.Tier != "L2" || c.CanRollback {
		t.Fatal(c, err)
	}
	for _, path := range []string{"summary", "runs", "approvals", "taste", "snapshots", "runs/" + c.ID + "/showcase", "runs/" + c.ID + "/events"} {
		v := doJSONReq(t, srv, "GET", "/api/v1/eval/"+path, builtinToken, nil)
		if v.Code != 200 {
			t.Fatalf("%s: %d", path, v.Code)
		}
	}
	setBuiltinSandbox(t, srv, "read_only")
	if _, err = st.DecideEval(ctx, c.ID, "approve", "", "", ""); err == nil {
		t.Fatal("approval ignored sandbox downgrade")
	}
	setBuiltinSandbox(t, srv, "confirm_all")
	n, err := st.CreateCanvasNode(ctx, domain.CanvasNode{Title: "Note", BodyMD: "hello"})
	if err != nil {
		t.Fatal(err)
	}
	c, err = st.StartEval(ctx, store.EvalInput{Action: "canvas_note", Target: n.ID, After: "hello world"})
	if err != nil || c.Tier != "L1" {
		t.Fatal(c, err)
	}
	if _, err = st.DecideEval(ctx, c.SnapshotID, "rollback", "", "", ""); err != nil {
		t.Fatal(err)
	}
	restored, err := st.GetCanvasNode(ctx, n.ID)
	if err != nil || restored.BodyMD != "hello" {
		t.Fatal(restored, err)
	}
}

func TestStudioJudgeProviderAndBrokenLinks(t *testing.T) {
	ctx := t.Context()
	called := make(chan string, 1)
	srv, svc := newTestServerWithClient(t, &http.Client{Transport: routeTransport(func(r *http.Request) (*http.Response, error) {
		body, _ := io.ReadAll(r.Body)
		called <- string(body)
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"{\"score\":92,\"notes\":[\"clear\",\"aligned\",\"dense\"]}"}}]}`))}, nil
	})})
	st := svc.Store()
	setBuiltinSandbox(t, srv, "confirm_all")
	if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "judge", Name: "Judge", BaseURL: "http://127.0.0.1:11434/v1", Kind: "openai_compatible", DefaultModel: "reviewer", IsDefault: true}}); err != nil {
		t.Fatal(err)
	}
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Review", MarkdownDoc: "Original"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	submit := func(text string) evalgate.ApprovalCard {
		return decodeOK[evalgate.ApprovalCard](t, doJSONReq(t, srv, "POST", "/api/v1/eval/runs", builtinToken, map[string]string{"action": "patch_doc", "target_id": p.ID, "after_text": text}))
	}
	for _, text := range []string{"Original [lost](weft://asset/ast_gone)", "Original\n# Page\n### Jump"} {
		c := submit(text)
		if c.Status != "pending" || c.Judge.FastPassed || c.Judge.SlowStatus == "running" {
			t.Fatal(c, c.Judge)
		}
	}
	c := submit("Rewrite completely")
	if c.Judge.SlowStatus != "running" {
		t.Fatal(c.Judge)
	}
	select {
	case body := <-called:
		if !strings.Contains(body, "Rewrite completely") || !strings.Contains(body, "reviewer") {
			t.Fatal(body)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("provider was not called")
	}
	for deadline := time.Now().Add(2 * time.Second); time.Now().Before(deadline); {
		rows, err := st.EvalRuns(ctx, c.ID, "", false)
		if err != nil || len(rows) != 1 {
			t.Fatal(err)
		}
		j := rows[0].Judge
		if j.SlowStatus != "running" {
			if j.SlowScore != 92 || len(j.Notes) != 3 || rows[0].Status != "pending" {
				t.Fatal(j)
			}
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("no judge result")
}

func TestStudioStaleDocumentAndLateJudge(t *testing.T) {
	srv, svc := newTestServer(t)
	st, ctx := svc.Store(), t.Context()
	setBuiltinSandbox(t, srv, "confirm_all")
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Draft", MarkdownDoc: "Original"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("PATCH", "http://127.0.0.1/api/v1/projects/"+p.ID, strings.NewReader(`{"markdown_doc":"stale"}`))
	req.Header.Set(httpapi.TokenHeaderName, builtinToken)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("If-Match", "99999")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != 412 {
		t.Fatal(rec.Code, rec.Body)
	}
	for _, op := range []string{"undo", "redo"} {
		req := httptest.NewRequest("POST", "http://127.0.0.1/api/v1/changes:"+op, strings.NewReader("{"))
		req.Header.Set(httpapi.TokenHeaderName, builtinToken)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != 400 {
			t.Fatal(op, rec.Code, rec.Body)
		}
	}
	card, err := st.StartEval(ctx, store.EvalInput{Target: p.ID, Action: "rewrite_chapter", After: "Replacement"})
	if err != nil || card.Preview.BeforeText != "Original" {
		t.Fatal(card, err)
	}
	j := *card.Judge
	j.SlowStatus = "running"
	if err := st.SaveJudge(ctx, card.ID, j); err != nil {
		t.Fatal(err)
	}
	decided, err := st.DecideEval(ctx, card.ID, "reject", "", "", "")
	if err != nil || decided.Judge.SlowStatus != "cancelled" {
		t.Fatal(decided, err)
	}
	j.SlowStatus = "completed"
	if err := st.SaveJudge(ctx, card.ID, j); err == nil {
		t.Fatal("late result accepted")
	}
	rows, err := st.EvalRuns(ctx, card.ID, "", false)
	if err != nil || len(rows) != 1 || rows[0].Status != "rejected" || rows[0].Judge.SlowStatus != "cancelled" {
		t.Fatal(rows, err)
	}
}
