package jobs

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
)

func TestRunnerPerRepoSerializationAndEvents(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	hub := events.NewHub(128)
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	runner := NewRunner(hub)
	defer runner.Close()

	var orderMu sync.Mutex
	var order []string
	started1 := make(chan struct{})
	release1 := make(chan struct{})

	j1, err := runner.Submit(ctx, "official", domain.JobBuild, func(ctx context.Context, report ProgressFunc) (map[string]any, error) {
		orderMu.Lock()
		order = append(order, "start-1")
		orderMu.Unlock()
		close(started1)
		report(0.5, "building")
		<-release1
		orderMu.Lock()
		order = append(order, "end-1")
		orderMu.Unlock()
		return map[string]any{"ok": true}, nil
	})
	if err != nil {
		t.Fatalf("Submit j1: %v", err)
	}

	<-started1

	j2, err := runner.Submit(ctx, "official", domain.JobValidate, func(ctx context.Context, report ProgressFunc) (map[string]any, error) {
		orderMu.Lock()
		order = append(order, "start-2")
		orderMu.Unlock()
		report(1.0, "validated")
		orderMu.Lock()
		order = append(order, "end-2")
		orderMu.Unlock()
		return map[string]any{"valid": true}, nil
	})
	if err != nil {
		t.Fatalf("Submit j2: %v", err)
	}

	// Give j2 a moment; it must NOT start until j1 completes because both target "official".
	time.Sleep(40 * time.Millisecond)
	orderMu.Lock()
	if len(order) != 1 || order[0] != "start-1" {
		t.Fatalf("j2 ran concurrently with j1! order=%v", order)
	}
	orderMu.Unlock()

	close(release1)

	done1, err := runner.Wait(ctx, j1.ID)
	if err != nil || done1.State != domain.JobSucceeded {
		t.Fatalf("j1 wait: job=%+v err=%v", done1, err)
	}
	done2, err := runner.Wait(ctx, j2.ID)
	if err != nil || done2.State != domain.JobSucceeded {
		t.Fatalf("j2 wait: job=%+v err=%v", done2, err)
	}

	orderMu.Lock()
	wantOrder := []string{"start-1", "end-1", "start-2", "end-2"}
	if len(order) != len(wantOrder) {
		t.Fatalf("order=%v, want %v", order, wantOrder)
	}
	for i := range wantOrder {
		if order[i] != wantOrder[i] {
			t.Fatalf("order=%v, want %v", order, wantOrder)
		}
	}
	orderMu.Unlock()

	// Verify job.progress and job.done events arrived for both jobs.
	seenDone := map[string]bool{}
	seenProgress := map[string]bool{}
	deadline := time.After(2 * time.Second)
	for len(seenDone) < 2 {
		select {
		case ev := <-sub.Events:
			switch ev.Type {
			case domain.EventJobProgress:
				var p domain.JobProgressPayload
				if err := json.Unmarshal(ev.Data, &p); err == nil {
					seenProgress[p.JobID] = true
				}
			case domain.EventJobDone:
				var p domain.JobDonePayload
				if err := json.Unmarshal(ev.Data, &p); err == nil && p.OK {
					seenDone[p.JobID] = true
				}
			}
		case <-deadline:
			t.Fatalf("timed out waiting for job events: progress=%v done=%v", seenProgress, seenDone)
		}
	}
	if !seenProgress[j1.ID] || !seenProgress[j2.ID] {
		t.Fatalf("missing job.progress events: %v", seenProgress)
	}
}

func TestRunnerCancelRunningAndQueuedJobs(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	hub := events.NewHub(64)
	runner := NewRunner(hub)
	defer runner.Close()

	started := make(chan struct{})
	j1, err := runner.Submit(ctx, "r1", domain.JobValidate, func(jobCtx context.Context, _ ProgressFunc) (map[string]any, error) {
		close(started)
		<-jobCtx.Done()
		return nil, jobCtx.Err()
	})
	if err != nil {
		t.Fatal(err)
	}
	<-started

	// Queue a second job and cancel it before it ever starts.
	j2Ran := false
	j2, err := runner.Submit(ctx, "r1", domain.JobBuild, func(context.Context, ProgressFunc) (map[string]any, error) {
		j2Ran = true
		return nil, nil
	})
	if err != nil {
		t.Fatal(err)
	}

	if err := runner.Cancel(j2.ID); err != nil {
		t.Fatalf("Cancel queued j2: %v", err)
	}
	if err := runner.Cancel(j1.ID); err != nil {
		t.Fatalf("Cancel running j1: %v", err)
	}

	done1, err := runner.Wait(ctx, j1.ID)
	if err != nil || done1.State != domain.JobCancelled {
		t.Fatalf("j1 state = %s (err=%v), want cancelled", done1.State, err)
	}
	done2, err := runner.Wait(ctx, j2.ID)
	if err != nil || done2.State != domain.JobCancelled {
		t.Fatalf("j2 state = %s (err=%v), want cancelled", done2.State, err)
	}
	if j2Ran {
		t.Fatal("cancelled queued job should not have executed")
	}
}
