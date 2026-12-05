package watch

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
)

func TestPollerDetectsWeftAndExternalOrigins(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	root := t.TempDir()
	solDir := filepath.Join(root, "solutions", "image", "demo-beta", "prompts")
	if err := os.MkdirAll(solDir, 0o755); err != nil {
		t.Fatal(err)
	}
	promptPath := filepath.Join(solDir, "main.en.md")
	if err := os.WriteFile(promptPath, []byte("v1\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	hub := events.NewHub(64)
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	poller := NewPoller(hub, DefaultInterval)
	if err := poller.WatchRepo(ctx, "official", root); err != nil {
		t.Fatalf("WatchRepo: %v", err)
	}

	// 1. Self-write marked by Weft -> emits origin:"weft".
	poller.MarkSelfWrite("official", "image", "demo-beta", []string{"prompts/main.en.md"})
	if err := os.WriteFile(promptPath, []byte("v2 from weft\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	poller.PollOnce(ctx)

	ev1 := expectSolutionChanged(t, sub.Events)
	if ev1.Origin != domain.OriginWeft {
		t.Fatalf("origin = %q, want weft", ev1.Origin)
	}
	if ev1.Key.Package != "image" || ev1.Key.ID != "demo-beta" || !strings.HasPrefix(ev1.Revision, "rev:") {
		t.Fatalf("unexpected payload: %+v", ev1)
	}
	// Ensure zero host paths in RelPaths.
	for _, rp := range ev1.RelPaths {
		if strings.Contains(rp, root) || strings.HasPrefix(rp, "/") {
			t.Fatalf("RelPath leaked host path: %q", rp)
		}
	}

	// 2. External modification without MarkSelfWrite -> emits origin:"external".
	if err := os.WriteFile(promptPath, []byte("v3 external edit with more bytes\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	poller.PollOnce(ctx)

	ev2 := expectSolutionChanged(t, sub.Events)
	if ev2.Origin != domain.OriginExternal {
		t.Fatalf("origin = %q, want external", ev2.Origin)
	}
	if ev2.Revision == ev1.Revision {
		t.Fatal("expected Merkle revision to change after prompt edit")
	}
}

func expectSolutionChanged(t *testing.T, ch <-chan domain.Event) domain.SolutionChangedPayload {
	t.Helper()
	deadline := time.After(2 * time.Second)
	for {
		select {
		case ev := <-ch:
			if ev.Type == domain.EventSolutionChanged {
				var p domain.SolutionChangedPayload
				if err := json.Unmarshal(ev.Data, &p); err != nil {
					t.Fatalf("unmarshal SolutionChangedPayload: %v", err)
				}
				return p
			}
		case <-deadline:
			t.Fatal("timed out waiting for solution.changed event")
		}
	}
}
