package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"log/slog"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestTaskAgentPromptExplicitEmptyReferencesAndOverride(t *testing.T) {
	ctx := context.Background()
	task := domain.CreatorTask{Title: "校样", AssetIDs: []string{"x", "x", "", "y"}, ProjectID: "project"}
	refs := taskBriefReferences(ctx, nil, task)
	if !slices.Equal(refs.assetIDs, []string{"x", "y"}) {
		t.Fatalf("deduplicated references: %v", refs.assetIDs)
	}
	req := apitypes.RunTaskAgentRequest{AssetIDs: []string{}, Prompt: "  next  ", Async: true}
	for locale, label := range map[string]string{"zh-CN": "补充要求", "en": "Additional Instructions"} {
		prompt, err := taskAgentPrompt(ctx, nil, task, req, locale)
		if err != nil || !prompt.Async || prompt.ProjectID != "project" || prompt.Locale != locale || prompt.AssetIDs == nil || len(prompt.AssetIDs) != 0 || !strings.Contains(prompt.Prompt, label) || !strings.HasSuffix(prompt.Prompt, "next\n") {
			t.Errorf("prompt for %s: %+v %v", locale, prompt, err)
		}
	}
	req.PromptOverride = "  explicit\n"
	override, err := taskAgentPrompt(ctx, nil, task, req, "en")
	if err != nil || override.Prompt != req.PromptOverride {
		t.Errorf("override changed: %q %v", override.Prompt, err)
	}
}

// Use real session admission and independent SQLite failures. Neither a broken
// reread nor a failed cleanup should change the original turn's receipt.
func TestTaskDispatchFailureBoundaries(t *testing.T) {
	const failFinish = `CREATE TRIGGER stop_finish BEFORE UPDATE ON creator_task_sessions
		BEGIN SELECT RAISE(ABORT, 'sensitive-db-detail'); END;`
	for _, tc := range []struct {
		phase, triggers, wantRun string
		rejected                 bool
	}{
		{"refresh", `CREATE TRIGGER bad_sort AFTER UPDATE OF status ON creator_tasks
			BEGIN UPDATE creator_tasks SET sort_order='sensitive-db-detail' WHERE id=NEW.id; END;`, "completed", false},
		{"finish", failFinish, "running", false},
		{"rollback", failFinish + `CREATE TRIGGER refuse_start BEFORE INSERT ON agent_messages
			BEGIN SELECT RAISE(ABORT, 'failed-to-start'); END;`, "running", true},
		{"discard", `CREATE TRIGGER refuse_discard BEFORE DELETE ON agent_sessions
			BEGIN SELECT RAISE(ABORT, 'sensitive-db-detail'); END;`, "", true},
	} {
		t.Run(tc.phase, func(t *testing.T) {
			ctx := t.Context()
			srv, _, _ := newTestV3Server(t, false)
			t.Cleanup(srv.Close)
			st := srv.vaultSvc.Store()
			task, err := st.CreateTask(ctx, domain.CreatorTask{Title: "sensitive-title"})
			if err != nil {
				t.Fatal(err)
			}
			session, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "weft-byok"})
			if err != nil {
				t.Fatal(err)
			}
			if _, err = st.DB().ExecContext(ctx, tc.triggers); err != nil {
				t.Fatal(err)
			}
			cache := srv.hotCache()
			for _, d := range projectMutationDomains {
				cache.put(cacheDomainKey(d, "proof"), []byte("old"))
			}
			buf := dispatchLog(t)
			prompt := apitypes.AgentPromptRequest{Prompt: "sensitive-prompt", Locale: "en"}
			if tc.phase == "discard" {
				prompt.Prompt = ""
			}
			turn, runErr := srv.submitTaskTurn(ctx, st, task.ID, task, session.ID, prompt)
			if (runErr != nil) != tc.rejected || (turn.Message == nil) != tc.rejected {
				t.Fatalf("admission outcome changed: %v", runErr)
			}
			if tc.phase == "rollback" && !strings.Contains(runErr.Error(), "failed-to-start") {
				t.Fatalf("lost primary error: %v", runErr)
			}
			runs, err := st.TaskAgentRuns(ctx, task.ID)
			if err != nil {
				t.Fatal(err)
			}
			if tc.wantRun == "" && len(runs) != 0 || tc.wantRun != "" && (len(runs) != 1 || runs[0].Status != tc.wantRun) {
				t.Fatalf("stored runs: %+v", runs)
			}
			if tc.phase == "refresh" {
				if _, err = st.GetTask(ctx, task.ID); err == nil {
					t.Fatal("expected failed reread")
				}
			}
			for _, d := range projectMutationDomains {
				if _, ok := cache.get(cacheDomainKey(d, "proof")); ok {
					t.Errorf("stale cached %s", d)
				}
			}
			var notice map[string]any
			if err := json.Unmarshal(buf.Bytes(), &notice); err != nil || notice["phase"] != tc.phase || notice["code"] == nil || notice["task_ref"] == nil || notice["session_ref"] == nil {
				t.Fatalf("missing dispatch diagnostic for %s: %v", tc.phase, err)
			}
			for _, private := range []string{"sensitive-", task.ID, session.ID, "failed-to-start"} {
				if strings.Contains(buf.String(), private) {
					t.Fatal("private context in dispatch diagnostic")
				}
			}
		})
	}
}

func dispatchLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	previous, writer, flags := slog.Default(), log.Writer(), log.Flags()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, nil)))
	t.Cleanup(func() {
		slog.SetDefault(previous)
		log.SetOutput(writer)
		log.SetFlags(flags)
	})
	return &buf
}
