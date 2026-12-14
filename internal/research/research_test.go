package research_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestFetcherSSRFGuards(t *testing.T) {
	f := research.NewFetcher()
	blocked := []string{
		"http://127.0.0.1:8080/secret",
		"http://localhost/admin",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.1/internal",
		"http://192.168.1.5/",
		"http://[::1]/",
		"file:///etc/passwd",
		"ftp://example.com/file",
		"http://metadata.google.internal/computeMetadata/v1/",
	}
	for _, u := range blocked {
		if _, err := f.FetchURL(context.Background(), u); err == nil {
			t.Fatalf("expected SSRF block for %q, got nil", u)
		}
	}
}

func TestRunnerFetchDiffAttachAndScheduler(t *testing.T) {
	ctx := context.Background()
	var version atomic.Int32
	version.Store(1)

	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if version.Load() == 1 {
			_, _ = w.Write([]byte(`<!doctype html><html><head><title>Swiss Grid Notes v1</title><meta name="description" content="Modular 8px typography rhythm."></head><body><h1>Swiss Grid</h1><p>First edition study on hairline borders.</p><a href="/principles">Principles</a></body></html>`))
			return
		}
		_, _ = w.Write([]byte(`<!doctype html><html><head><title>Swiss Grid Notes v2</title><meta name="description" content="Updated variable font proportions."></head><body><h1>Swiss Grid v2</h1><p>Added optical sizing and terracotta accent ratio.</p><a href="/v2">V2 Guide</a></body></html>`))
	}))
	defer ts.Close()

	dir := t.TempDir()
	evHub := events.NewHub(32)
	sub, err := evHub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: evHub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer vaultSvc.Close()

	st := vaultSvc.Store()
	idx := index.New()
	_ = idx.Hydrate(ctx, st)

	topic, err := st.CreateTopic(ctx, domain.Topic{
		Slug: "swiss-research", Name: "Swiss Research", Status: domain.TopicActive,
	})
	if err != nil {
		t.Fatal(err)
	}

	watch, err := st.CreateResearchWatch(ctx, domain.ResearchWatch{
		TargetKind: domain.ResearchTargetTopic,
		TargetID:   topic.ID,
		Name:       "Swiss Editorial Watch",
		URLs:       []string{ts.URL + "/article"},
		Keywords:   []string{"swiss", "terracotta"},
		Prompt:     "Track grid and color updates.",
		Schedule:   domain.ResearchSchedule6H,
		Enabled:    true,
		NextRunAt:  time.Now().UTC().Add(-time.Minute).Format(time.RFC3339Nano),
	})
	if err != nil {
		t.Fatal(err)
	}

	runner := research.NewRunner(research.RunnerConfig{
		Store:   st,
		Vault:   vaultSvc,
		Index:   idx,
		Hub:     evHub,
		Fetcher: research.NewFetcherWithTransportForTest(ts.Client().Transport),
	})

	// Run #1 via Scheduler Tick
	sched := research.NewScheduler(st, runner, 25*time.Millisecond)
	ran := sched.Tick(ctx)
	if ran != 1 {
		t.Fatalf("expected scheduler Tick to run 1 due watch, ran %d", ran)
	}

	digests, unread, err := st.ListResearchDigests(ctx, store.ResearchDigestFilter{WatchID: watch.ID})
	if err != nil || len(digests) != 1 || unread != 1 {
		t.Fatalf("expected 1 unread digest, got len=%d unread=%d err=%v", len(digests), unread, err)
	}
	if len(digests[0].AttachedAssetIDs) != 1 || digests[0].ProviderMode != "offline_digest" {
		t.Fatalf("unexpected digest #1: %+v", digests[0])
	}

	// Verify asset linked onto Topic's research module
	updatedTopic, err := st.GetTopic(ctx, topic.ID)
	if err != nil || len(updatedTopic.Modules) == 0 || len(updatedTopic.Modules[0].AssetIDs) == 0 {
		t.Fatalf("expected attached research asset linked to topic module, got %+v err=%v", updatedTopic, err)
	}

	// Run #2 with updated page -> computes real diff highlights
	version.Store(2)
	res2, err := runner.RunWatch(ctx, watch.ID, true)
	if err != nil {
		t.Fatalf("RunWatch #2 failed: %v", err)
	}
	if res2.Watch.UnreadCount != 2 {
		t.Fatalf("expected unread_count=2, got %d", res2.Watch.UnreadCount)
	}
	diffJoined := strings.Join(res2.Digest.DiffHighlights, " | ")
	if !strings.Contains(diffJoined, "Title changed") && !strings.Contains(diffJoined, "Content updated") {
		t.Fatalf("expected real diff highlights on run #2, got: %v", res2.Digest.DiffHighlights)
	}

	// Verify SSE research.digest event was emitted
	foundSSE := false
	timeout := time.After(500 * time.Millisecond)
	for !foundSSE {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventResearchDigest {
				foundSSE = true
			}
		case <-timeout:
			t.Fatal("timed out waiting for research.digest SSE event")
		}
	}

	// Verify Chinese watch / zh-CN locale produces pure zh-CN offline digest copy (no English fallback strings)
	zhWatch, err := st.CreateResearchWatch(ctx, domain.ResearchWatch{
		TargetKind: domain.ResearchTargetTopic,
		TargetID:   topic.ID,
		Name:       "瑞士排版趋势监测",
		Prompt:     "追踪国际主义网格与暖纸对比度规范。",
		Keywords:   []string{"瑞士", "排版"},
		Schedule:   domain.ResearchScheduleManual,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("CreateResearchWatch zh failed: %v", err)
	}
	zhRes1, err := runner.RunWatchWithLocale(ctx, zhWatch.ID, true, "zh-CN")
	if err != nil {
		t.Fatalf("RunWatchWithLocale #1 failed: %v", err)
	}
	zhRes2, err := runner.RunWatchWithLocale(ctx, zhWatch.ID, true, "zh-CN")
	if err != nil {
		t.Fatalf("RunWatchWithLocale #2 failed: %v", err)
	}
	if !strings.Contains(zhRes1.Digest.SummaryMD, "关注方向") || strings.Contains(zhRes1.Digest.SummaryMD, "Focus:") || strings.Contains(zhRes2.Digest.SummaryMD, "No significant content changes") {
		t.Fatalf("expected localized zh-CN offline digest copy, got #1=%q #2=%q", zhRes1.Digest.SummaryMD, zhRes2.Digest.SummaryMD)
	}

	// Verify Scheduler Start/Stop shuts down cleanly on cancel
	schedCtx, cancel := context.WithCancel(ctx)
	sched.Start(schedCtx)
	time.Sleep(40 * time.Millisecond)
	cancel()
	sched.Stop()
}

func TestFetcherFollowsMetaRefresh(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if r.URL.Path == "/start" {
			_, _ = w.Write([]byte(`<html><head><meta http-equiv="refresh" content="0; url=/essay/target"></head></html>`))
			return
		}
		_, _ = w.Write([]byte(`<!doctype html><html><head><title>Real Essay Title</title></head><body><h1>Local-First</h1><p>Full body after meta refresh.</p></body></html>`))
	}))
	defer ts.Close()

	f := research.NewFetcherWithTransportForTest(ts.Client().Transport)
	page, err := f.FetchURL(context.Background(), ts.URL+"/start")
	if err != nil {
		t.Fatalf("FetchURL meta-refresh failed: %v", err)
	}
	if page.Title != "Real Essay Title" || !strings.HasSuffix(page.URL, "/essay/target") {
		t.Fatalf("unexpected resolved page: %+v", page)
	}
}
