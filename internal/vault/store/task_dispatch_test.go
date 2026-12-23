package store_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestTaskOwnershipAndReviewFence(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	a, err := st.CreateTopic(ctx, domain.Topic{Name: "A"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := st.CreateTopic(ctx, domain.Topic{Name: "B"})
	if err != nil {
		t.Fatal(err)
	}
	mod, err := st.CreateModule(ctx, domain.TopicModule{TopicID: a.ID, Name: "M"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateTask(ctx, domain.CreatorTask{Title: "wrong", TopicID: b.ID, ModuleID: mod.ID}); err == nil {
		t.Fatal("accepted wrong topic")
	}
	task, err := st.CreateTask(ctx, domain.CreatorTask{Title: "draft", ModuleID: mod.ID, AssigneeKind: domain.AssigneeAgent})
	if err != nil || task.TopicID != a.ID {
		t.Fatalf("inherit: %+v %v", task, err)
	}
	if _, err := st.UpdateTask(ctx, task.ID, store.TaskPatch{TopicID: &b.ID, ModuleID: &mod.ID}); err == nil {
		t.Fatal("patched wrong topic")
	}
	user := domain.AssigneeUser
	task, err = st.UpdateTask(ctx, task.ID, store.TaskPatch{TopicID: &b.ID, AssigneeKind: &user})
	if err != nil || task.ModuleID != "" || task.AssigneeAgentID != "" {
		t.Fatalf("stale links: %+v %v", task, err)
	}
	link := func(run string) string {
		t.Helper()
		s, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agent"})
		if err != nil {
			t.Fatal(err)
		}
		if err := st.LinkTaskSession(ctx, task, s.ID, run); err != nil {
			t.Fatal(err)
		}
		return s.ID
	}
	first, second := link("first"), link("second")
	if err := st.FinishDispatchedTask(ctx, task, first, "completed"); err != nil {
		t.Fatal(err)
	}
	current, err := st.GetTask(ctx, task.ID)
	if err != nil || current.Status != domain.TaskTodo {
		t.Fatalf("older run advanced task: %+v %v", current, err)
	}
	title := "edited"
	if _, err := st.UpdateTask(ctx, task.ID, store.TaskPatch{Title: &title}); err != nil {
		t.Fatal(err)
	}
	if err := st.FinishDispatchedTask(ctx, task, second, "completed"); err != nil {
		t.Fatal(err)
	}
	current, err = st.GetTask(ctx, task.ID)
	if err != nil || current.Status != domain.TaskTodo || current.Title != title {
		t.Fatalf("human edit lost: %+v %v", current, err)
	}
	runs, err := st.TaskAgentRuns(ctx, task.ID)
	if err != nil || len(runs) != 2 || runs[0].RunID != "second" {
		t.Fatalf("dispatch history: %+v %v", runs, err)
	}
}

// created_at drops trailing zeros, so as text "00.12Z" sorts after "00.123Z". The newest
// dispatch is the one written last, whatever its timestamp text says.
func TestTaskDispatchNewestIsLastWritten(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	task, err := st.CreateTask(ctx, domain.CreatorTask{Title: "draft", AssigneeKind: domain.AssigneeAgent})
	if err != nil {
		t.Fatal(err)
	}
	link := func(run, createdAt string) string {
		t.Helper()
		s, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agent"})
		if err != nil {
			t.Fatal(err)
		}
		if err := st.LinkTaskSession(ctx, task, s.ID, run); err != nil {
			t.Fatal(err)
		}
		if _, err := st.DB().Exec(`UPDATE creator_task_sessions SET created_at=? WHERE session_id=?`, createdAt, s.ID); err != nil {
			t.Fatal(err)
		}
		return s.ID
	}
	older := link("older", "2026-01-01T00:00:00.12Z")
	newer := link("newer", "2026-01-01T00:00:00.123Z")

	runs, err := st.TaskAgentRuns(ctx, task.ID)
	if err != nil || len(runs) != 2 || runs[0].RunID != "newer" {
		t.Fatalf("dispatch history: %+v %v", runs, err)
	}
	finish := func(sessionID string, want domain.TaskStatus) {
		t.Helper()
		if err := st.FinishDispatchedTask(ctx, task, sessionID, "completed"); err != nil {
			t.Fatal(err)
		}
		current, err := st.GetTask(ctx, task.ID)
		if err != nil || current.Status != want {
			t.Fatalf("status = %s (%v), want %s", current.Status, err, want)
		}
	}
	finish(older, domain.TaskTodo)
	finish(newer, domain.TaskReview)
}
