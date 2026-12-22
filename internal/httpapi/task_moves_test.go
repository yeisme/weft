package httpapi_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestTaskMoveAndAsyncHistory(t *testing.T) {
	srv, svc := newTestServer(t)
	call := func(method, path string, body any, code int, out any) {
		t.Helper()
		rec := doJSONReq(t, srv, method, "/api/v1/tasks"+path, "test-token", body)
		if rec.Code != code {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, rec.Code, code, rec.Body.String())
		}
		if out != nil {
			if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
	}
	var a, b, c apitypes.TaskDTO
	call("POST", "", apitypes.CreateTaskRequest{Title: "A", SortOrder: 1}, 201, &a)
	call("POST", "", apitypes.CreateTaskRequest{Title: "B", SortOrder: 2}, 201, &b)
	call("POST", "", apitypes.CreateTaskRequest{Title: "C", Status: "review"}, 201, &c)
	path := "/" + c.ID
	priority := "p0"
	move := apitypes.MoveTaskRequest{Status: "todo", Priority: &priority, BeforeID: b.ID, ExpectedUpdatedAt: c.UpdatedAt}
	var moved apitypes.TaskDTO
	call("POST", path+":move", move, 200, &moved)
	if moved.Priority != "p0" || moved.Status != "todo" || !moved.UpdatedAt.After(c.UpdatedAt) {
		t.Fatalf("moved = %+v", moved)
	}
	call("POST", path+":move", move, 412, nil)
	move.ExpectedUpdatedAt = moved.UpdatedAt
	move.Status = "done"
	call("POST", path+":move", move, 412, nil)
	var list apitypes.ListTasksResponse
	call("GET", "?status=todo", nil, 200, &list)
	if len(list.Items) != 3 || list.Items[0].ID != a.ID || list.Items[1].ID != c.ID || list.Items[2].ID != b.ID || !list.Items[2].UpdatedAt.Equal(b.UpdatedAt) {
		t.Fatalf("order or peer edit timestamp changed: %+v", list)
	}
	move.Status, move.BeforeID = "todo", ""
	call("POST", path+":move", move, 200, &moved)
	if moved.SortOrder != 3 {
		t.Fatalf("append: %+v", moved)
	}
	call("POST", path+":run-agent", apitypes.RunTaskAgentRequest{Async: true, ProviderID: "unknown-provider"}, 400, nil)
	call("POST", path+":run-agent", apitypes.RunTaskAgentRequest{Async: true, Model: "--invalid"}, 400, nil)
	if sessions, err := svc.Store().ListAgentSessions(context.Background(), 10); err != nil || len(sessions) != 0 {
		t.Fatalf("unexpected sessions on rejected target: %+v %v", sessions, err)
	}
	var run apitypes.RunTaskAgentResponse
	call("POST", path+":run-agent", apitypes.RunTaskAgentRequest{Async: true}, 202, &run)
	if run.RunID == "" || run.SessionID == "" {
		t.Fatalf("missing run receipt: %+v", run)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		var detail apitypes.TaskDTO
		call("GET", path, nil, 200, &detail)
		if len(detail.AgentRuns) != 1 || detail.AgentRuns[0].RunID != run.RunID || detail.AgentRuns[0].SessionID != run.SessionID {
			t.Fatalf("history: %+v", detail)
		}
		if detail.AgentRuns[0].Status == "completed" && detail.Status == "review" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("dispatch did not finish: %+v", detail)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestInterruptedTaskRunAndMissingAgent(t *testing.T) {
	srv, svc := newTestServer(t)
	st := svc.Store()
	ctx := context.Background()
	task, err := st.CreateTask(ctx, domain.CreatorTask{Title: "interrupted", AssigneeKind: domain.AssigneeAgent, AssigneeAgentID: "deleted-agent"})
	if err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/tasks/" + task.ID
	rec := doJSONReq(t, srv, "POST", path+":run-agent", "test-token", apitypes.RunTaskAgentRequest{Async: true})
	if rec.Code != 404 {
		t.Fatalf("stale assignee: %d %s", rec.Code, rec.Body.String())
	}
	session, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "weft-byok", Status: "running"})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.LinkTaskSession(ctx, task, session.ID, "interrupted-run"); err != nil {
		t.Fatal(err)
	}
	rec = doJSONReq(t, srv, "GET", path, "test-token", nil)
	var detail apitypes.TaskDTO
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &detail) != nil || len(detail.AgentRuns) != 1 || detail.AgentRuns[0].Status != "failed" || detail.Status != "todo" {
		t.Fatalf("interrupted: %d %s", rec.Code, rec.Body.String())
	}
}

func TestTaskHistoryKeepsOriginalAgentAndResolvedModel(t *testing.T) {
	srv, svc := newTestServer(t)
	ctx := context.Background()
	st := svc.Store()
	task, err := st.CreateTask(ctx, domain.CreatorTask{Title: "history"})
	if err != nil {
		t.Fatal(err)
	}
	agent, err := st.GetACPAgent(ctx, "weft-byok")
	if err != nil {
		t.Fatal(err)
	}
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "later-agent", ProviderID: "later-provider", Model: "later-model", Status: "completed"})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.LinkTaskSession(ctx, task, sess.ID, "original"); err != nil {
		t.Fatal(err)
	}
	for _, msg := range []domain.AgentMessage{
		{Role: "user", AgentID: agent.ID, ProviderID: "requested-provider", Model: "requested-model"},
		{Role: "assistant", RunID: "original", AgentID: agent.ID, ProviderID: "resolved-provider", Model: "resolved-model"},
		{Role: "user", AgentID: "later-agent", ProviderID: "later-provider", Model: "later-model"},
		{Role: "assistant", RunID: "later", AgentID: "later-agent", ProviderID: "later-provider", Model: "later-model"},
	} {
		msg.SessionID = sess.ID
		if _, err := st.AppendAgentMessage(ctx, msg); err != nil {
			t.Fatal(err)
		}
	}
	if err := st.FinishDispatchedTask(ctx, task, sess.ID, "completed"); err != nil {
		t.Fatal(err)
	}
	rec := doJSONReq(t, srv, "GET", "/api/v1/tasks/"+task.ID, "test-token", nil)
	var detail apitypes.TaskDTO
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &detail) != nil || len(detail.AgentRuns) != 1 {
		t.Fatalf("history: %d %s", rec.Code, rec.Body.String())
	}
	run := detail.AgentRuns[0]
	if run.AgentID != agent.ID || run.AgentName != agent.Name || run.Model != "resolved-model" || run.ProviderID != "resolved-provider" {
		t.Fatalf("incorrect dispatch target: %+v", run)
	}
}
