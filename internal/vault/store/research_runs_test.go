package store_test

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func openStore(t *testing.T) *store.Store {
	t.Helper()
	st, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func sampleRun(session string) domain.ResearchRun {
	return domain.ResearchRun{
		SessionID: session, Origin: domain.ResearchFromComposer, Locale: "en", Question: "what is new",
		Status: domain.ResearchRunQueued, Phase: domain.ResearchPhaseQueued,
		Limits: domain.ResearchLimits{MaxPages: 12, MaxSearches: 6, MaxMinutes: 10},
		Links: []domain.ResearchLink{
			{URL: "https://b.example/2", Host: "b.example", Status: "waiting"},
			{URL: "https://a.example/1", Host: "a.example", Status: "waiting"},
		},
	}
}

func TestResearchRunIsStoredWithoutTimesItDoesNotHave(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	made, err := st.CreateResearchRun(ctx, sampleRun("ses_1"))
	if err != nil {
		t.Fatal(err)
	}
	got, err := st.GetResearchRun(ctx, made.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.ReadAt.IsZero() || !got.StartedAt.IsZero() || !got.FinishedAt.IsZero() {
		t.Fatalf("a new run is unread, not started and not finished: read=%v started=%v finished=%v", got.ReadAt, got.StartedAt, got.FinishedAt)
	}
	if got.CreatedAt.IsZero() || got.UpdatedAt.IsZero() {
		t.Fatal("created and updated times are missing")
	}
	if len(got.Links) != 2 || got.Links[0].URL != "https://b.example/2" || got.Links[1].URL != "https://a.example/1" {
		t.Fatalf("links must keep the order given: %+v", got.Links)
	}
}

func TestResearchRunRoundTripsEverything(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	run, err := st.CreateResearchRun(ctx, sampleRun("ses_1"))
	if err != nil {
		t.Fatal(err)
	}
	run.Title, run.Status, run.Phase, run.Note = "Skills", domain.ResearchRunDone, domain.ResearchPhaseFinished, "done"
	run.AgentID, run.ProviderID, run.Model = "agt_x", "prv_x", "m1"
	run.Steps = []domain.ResearchStep{{ID: "s1", Kind: "read", Label: "Reading a", Status: "ok"}}
	run.Sources = []domain.ResearchRunSource{{N: 1, URL: "https://b.example/2", Title: "B", From: "given", Status: "ok"}}
	run.Report = domain.ResearchReport{Headline: "One thing", Points: []domain.ResearchPoint{{Text: "p", Sources: []int{1}}}, Gaps: []string{"g"}, Next: []string{"n"}, By: "agent", Markdown: "md", Related: []domain.ResearchMatch{{AssetID: "a1", Title: "T", Why: "w"}}}
	run.Suggestions = []domain.ResearchSuggestion{{ID: "sug_1", Kind: "tags", Title: "Add", AssetIDs: []string{"a1"}, Payload: map[string]any{"tags": []any{"x"}}, State: "open"}}
	run.Usage = domain.AgentUsage{InputTokens: 10, OutputTokens: 4, Reported: true}
	run.Links[0].Status, run.Links[0].AssetID = "ready", "asset_1"
	run.StartedAt = time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	run.FinishedAt = run.StartedAt.Add(time.Minute)
	if err := st.SaveResearchRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetResearchRun(ctx, run.ID)
	if err != nil {
		t.Fatal(err)
	}
	got.UpdatedAt, run.UpdatedAt, got.CreatedAt, run.CreatedAt = time.Time{}, time.Time{}, time.Time{}, time.Time{}
	if !reflect.DeepEqual(got, run) {
		t.Fatalf("stored run differs:\n got %+v\nwant %+v", got, run)
	}
}

func TestSavingARunKeepsWhatOthersChanged(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	run, err := st.CreateResearchRun(ctx, sampleRun("ses_1"))
	if err != nil {
		t.Fatal(err)
	}
	// The person opened the run while it was working, and the conversation was deleted.
	if err := st.MarkResearchRunRead(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if err := st.SetResearchRunSession(ctx, run.ID, ""); err != nil {
		t.Fatal(err)
	}
	run.Note = "still working"
	if err := st.SaveResearchRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	got, _ := st.GetResearchRun(ctx, run.ID)
	if got.ReadAt.IsZero() || got.SessionID != "" || got.Note != "still working" {
		t.Fatalf("a save must not undo mark-read or bring back a deleted conversation: %+v", got)
	}
	if err := st.SetResearchRunUnread(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if got, _ = st.GetResearchRun(ctx, run.ID); !got.ReadAt.IsZero() {
		t.Fatal("the run must be unread again")
	}
}

func TestListResearchRunsFiltersAndCounts(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	// The store has one connection: a list that reads links while its rows are open would wait for ever.
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	var ids []string
	for i, status := range []domain.ResearchRunState{domain.ResearchRunDone, domain.ResearchRunRunning, domain.ResearchRunFailed} {
		r := sampleRun("ses_" + string(rune('a'+i)))
		r.Status = status
		r.Links[0].AssetID = "asset_" + string(rune('a'+i))
		made, err := st.CreateResearchRun(ctx, r)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, made.ID)
		time.Sleep(2 * time.Millisecond) // created_at orders the list
	}
	if err := st.MarkResearchRunRead(ctx, ids[2]); err != nil {
		t.Fatal(err)
	}

	all, err := st.ListResearchRuns(ctx, store.ResearchRunFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 3 || all[0].ID != ids[2] || all[2].ID != ids[0] || len(all[0].Links) != 2 {
		t.Fatalf("newest first with their links: %+v", all)
	}
	for name, tc := range map[string]struct {
		f    store.ResearchRunFilter
		want []string
	}{
		"status":  {store.ResearchRunFilter{Status: "running"}, []string{ids[1]}},
		"session": {store.ResearchRunFilter{SessionID: "ses_a"}, []string{ids[0]}},
		"asset":   {store.ResearchRunFilter{AssetID: "asset_b"}, []string{ids[1]}},
		"unread":  {store.ResearchRunFilter{Unread: true}, []string{ids[0]}},
		"limit":   {store.ResearchRunFilter{Limit: 1}, []string{ids[2]}},
	} {
		got, err := st.ListResearchRuns(ctx, tc.f)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		var gotIDs []string
		for _, r := range got {
			gotIDs = append(gotIDs, r.ID)
		}
		if !reflect.DeepEqual(gotIDs, tc.want) {
			t.Fatalf("%s: got %v want %v", name, gotIDs, tc.want)
		}
	}
	// "unread" is about finished runs: a running one has nothing to read yet.
	unread, open, err := st.CountResearchRuns(ctx)
	if err != nil || unread != 1 || open != 1 {
		t.Fatalf("counts: unread=%d open=%d err=%v", unread, open, err)
	}
	openRuns, err := st.OpenResearchRuns(ctx)
	if err != nil || len(openRuns) != 1 || openRuns[0].ID != ids[1] {
		t.Fatalf("open runs: %+v %v", openRuns, err)
	}
}

func TestDeletedRunsAreGoneAndReportedAsSuch(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	run, err := st.CreateResearchRun(ctx, sampleRun("ses_1"))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteResearchRun(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	var links int
	if err := st.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM research_run_links WHERE run_id=?`, run.ID).Scan(&links); err != nil || links != 0 {
		t.Fatalf("links must go with the run: %d %v", links, err)
	}
	for name, err := range map[string]error{
		"get":    func() error { _, err := st.GetResearchRun(ctx, run.ID); return err }(),
		"save":   st.SaveResearchRun(ctx, run),
		"delete": st.DeleteResearchRun(ctx, run.ID),
		"read":   st.MarkResearchRunRead(ctx, run.ID),
	} {
		var api *domain.APIError
		if !errors.As(err, &api) || api.Code != domain.ErrNotFound {
			t.Fatalf("%s of a deleted run: %v", name, err)
		}
	}
}

func TestSuggestionsAreSavedOnTheirOwn(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	run, err := st.CreateResearchRun(ctx, sampleRun("ses_1"))
	if err != nil {
		t.Fatal(err)
	}
	run.Note = "written by the run"
	if err := st.SaveResearchRun(ctx, run); err != nil {
		t.Fatal(err)
	}
	sug := []domain.ResearchSuggestion{{ID: "sug_1", Kind: "note", Title: "Save", AssetIDs: []string{}, Payload: map[string]any{}, State: "applied", ChangeIDs: []string{"chg_1"}}}
	if err := st.SaveResearchSuggestions(ctx, run.ID, sug); err != nil {
		t.Fatal(err)
	}
	got, _ := st.GetResearchRun(ctx, run.ID)
	if got.Note != "written by the run" || len(got.Suggestions) != 1 || got.Suggestions[0].State != "applied" || got.Suggestions[0].ChangeIDs[0] != "chg_1" {
		t.Fatalf("%+v", got)
	}
}

func TestResearchSettingsHaveDefaultsAndLimits(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	got, err := st.GetResearchSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Auto || got.Limits.MaxPages != 12 || got.Limits.MaxSearches != 6 || got.Limits.MaxMinutes != 10 {
		t.Fatalf("defaults: %+v", got)
	}
	saved, err := st.SaveResearchSettings(ctx, domain.ResearchSettings{AgentID: " agt ", Limits: domain.ResearchLimits{MaxPages: 999, MaxSearches: 0, MaxMinutes: -1}})
	if err != nil {
		t.Fatal(err)
	}
	if saved.Auto || saved.AgentID != "agt" || saved.Limits.MaxPages != 40 || saved.Limits.MaxSearches != 0 || saved.Limits.MaxMinutes != 10 {
		t.Fatalf("saved: %+v", saved)
	}
	again, _ := st.GetResearchSettings(ctx)
	if again.Limits != saved.Limits || again.AgentID != "agt" || again.Auto {
		t.Fatalf("read back: %+v", again)
	}
}

func TestUndoRemovesWhatWasCreatedAndRedoBringsItBack(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	asset, err := st.CreateAsset(ctx, domain.Asset{Title: "A report", Stage: domain.StageSpark, SourceType: domain.SourceWeb, Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal, Tags: []domain.AssetTag{{NS: "tag", Value: "kept"}}}, sampleBlob("7"))
	if err != nil {
		t.Fatal(err)
	}
	changeID, err := st.RecordCreatedAssets(ctx, "user", "Saved a report as a note", []string{asset.ID, "asset_missing"})
	if err != nil || changeID == "" {
		t.Fatalf("%q %v", changeID, err)
	}
	if _, ids, err := st.UndoChange(ctx, changeID); err != nil || len(ids) != 1 {
		t.Fatalf("undo: %v %v", ids, err)
	}
	if _, err := st.GetAsset(ctx, asset.ID); err == nil {
		t.Fatal("undo must remove the created asset")
	}
	if _, _, err := st.RedoChange(ctx, changeID); err != nil {
		t.Fatal(err)
	}
	back, err := st.GetAsset(ctx, asset.ID)
	if err != nil || len(back.Tags) != 1 {
		t.Fatalf("redo must bring it back with its tags: %+v %v", back, err)
	}
	if id, err := st.RecordCreatedAssets(ctx, "user", "nothing", []string{"asset_missing"}); err != nil || id != "" {
		t.Fatalf("nothing to record: %q %v", id, err)
	}
}

func TestWatchesRunSoonAfterCreationAndStaleRunsAreClosed(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	w, err := st.CreateResearchWatch(ctx, domain.ResearchWatch{TargetKind: domain.ResearchTargetTopic, TargetID: "top_1", Name: "n", URLs: []string{"https://a.example"}, Schedule: domain.ResearchScheduleWeekly, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	due, err := st.ListDueResearchWatches(ctx, time.Now().UTC().Add(time.Second))
	if err != nil || len(due) != 1 || due[0].ID != w.ID {
		t.Fatalf("a new watch runs at the next tick: %+v %v", due, err)
	}
	if err := st.MarkResearchWatchStatus(ctx, w.ID, domain.ResearchStatusRunning, "", "", "", 0); err != nil {
		t.Fatal(err)
	}
	if due, _ = st.ListDueResearchWatches(ctx, time.Now().UTC().Add(time.Second)); len(due) != 0 {
		t.Fatal("a running watch is not due")
	}
	if err := st.FailRunningResearchWatches(ctx, "interrupted"); err != nil {
		t.Fatal(err)
	}
	got, _ := st.GetResearchWatch(ctx, w.ID)
	due, _ = st.ListDueResearchWatches(ctx, time.Now().UTC().Add(time.Second))
	if got.LastStatus != domain.ResearchStatusFailed || got.LastError != "interrupted" || len(due) != 1 {
		t.Fatalf("a cut off watch is failed and due again: %+v due=%d", got, len(due))
	}
}

func TestManualWatchesAreNotScheduledByCreation(t *testing.T) {
	ctx, st := context.Background(), openStore(t)
	for _, w := range []domain.ResearchWatch{
		{Name: "manual", Schedule: domain.ResearchScheduleManual, Enabled: true},
		{Name: "off", Schedule: domain.ResearchScheduleDaily, Enabled: false},
	} {
		w.TargetKind, w.TargetID = domain.ResearchTargetTopic, "top_1"
		made, err := st.CreateResearchWatch(ctx, w)
		if err != nil {
			t.Fatal(err)
		}
		if made.NextRunAt != "" {
			t.Fatalf("%s: next_run_at=%q", w.Name, made.NextRunAt)
		}
	}
}

func TestAListReachesAsFarBackAsAskedUpToTwoHundred(t *testing.T) {
	st := openStore(t)
	ctx := context.Background()
	for range 205 {
		if _, err := st.CreateResearchRun(ctx, domain.ResearchRun{ID: store.NewResearchRunID(), Origin: domain.ResearchFromComposer,
			Status: domain.ResearchRunQueued, Phase: domain.ResearchPhaseQueued}); err != nil {
			t.Fatal(err)
		}
	}
	for limit, want := range map[int]int{0: 50, 120: 120, 200: 200, 1000: 200} {
		got, err := st.ListResearchRuns(ctx, store.ResearchRunFilter{Limit: limit})
		if err != nil || len(got) != want {
			t.Fatalf("limit %d: %d, %v", limit, len(got), err)
		}
	}
}
