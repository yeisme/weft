package ingest_test

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
)

type fakeTrashClock struct {
	mu     sync.Mutex
	now    time.Time
	tickCh chan time.Time
	logs   []string
}

func (c *fakeTrashClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeTrashClock) Ticks(ctx context.Context, first, every time.Duration) <-chan time.Time {
	return c.tickCh
}

func (c *fakeTrashClock) Logf(format string, args ...any) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.logs = append(c.logs, strings.TrimSpace(fmt.Sprintf(format, args...)))
}

// newTrashService opens a library with one asset in the trash since "when".
func newTrashService(t *testing.T, trashedSince time.Time) (*ingest.Service, string, *fakeTrashClock) {
	t.Helper()
	ctx := context.Background()
	vault, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(t.TempDir(), "vault"), EventHub: events.NewHub(16), Workers: 0})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vault.Close() })
	a, err := vault.Store().CreateAsset(ctx, domain.Asset{Title: "old", SourceType: domain.SourceLocal, CreatedAt: trashedSince}, sampleTrashBlob("e"))
	if err != nil {
		t.Fatalf("CreateAsset: %v", err)
	}
	if _, err := vault.Store().DB().Exec(`UPDATE assets SET deleted_at=? WHERE id=?`, trashedSince.Format(time.RFC3339Nano), a.ID); err != nil {
		t.Fatal(err)
	}
	clock := &fakeTrashClock{now: trashedSince.Add(100 * 24 * time.Hour), tickCh: make(chan time.Time, 4)}
	return vault, a.ID, clock
}

// The daily look: nothing goes while clearing is off; what is old enough goes once it is on; it never works in
// read-only mode; and it writes one line when something went.
func TestAutoClearLooksOnceADayWithAFakeClock(t *testing.T) {
	since := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	vault, id, clock := newTrashService(t, since)
	st := vault.Store()
	auto := ingest.NewAutoClear(vault, ingest.AutoClearOptions{First: time.Minute, Every: 24 * time.Hour}, clock.Now, clock.Ticks, clock.Logf)
	ctx, cancel := context.WithCancel(context.Background())
	auto.Start(ctx)
	t.Cleanup(auto.Stop)
	t.Cleanup(cancel)

	// Clearing is off: a look changes nothing and says nothing.
	lookOnce(t, auto, clock, clock.Now())
	if n := countRows(t, st, `SELECT COUNT(*) FROM assets WHERE deleted_at IS NOT NULL`); n != 1 {
		t.Fatalf("the asset went although clearing is off")
	}
	if len(clock.logs) != 0 {
		t.Fatalf("the look spoke although nothing went: %v", clock.logs)
	}

	// Clearing after 30 days, and the asset is 100 days old: the next look takes it, and says so in one line.
	if _, err := st.SetTrashSettings(ctx, 30); err != nil {
		t.Fatal(err)
	}
	lookOnce(t, auto, clock, clock.Now())
	if n := countRows(t, st, `SELECT COUNT(*) FROM assets WHERE id=?`, id); n != 0 {
		t.Fatal("the old asset is still there with clearing on")
	}
	if len(clock.logs) != 1 || !strings.Contains(clock.logs[0], "cleared 1 assets and 0 folders") {
		t.Fatalf("logs = %v, want one line about what went", clock.logs)
	}
	// A young asset stays: it has not been there long enough.
	young, err := st.CreateAsset(ctx, domain.Asset{Title: "young", SourceType: domain.SourceLocal}, sampleTrashBlob("f"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.DB().Exec(`UPDATE assets SET deleted_at=? WHERE id=?`, clock.Now().Add(-3*24*time.Hour).Format(time.RFC3339Nano), young.ID); err != nil {
		t.Fatal(err)
	}
	clock.tickCh <- clock.Now().Add(24 * time.Hour)
	waitFor(t, func() bool { return auto.Idle() })
	if n := countRows(t, st, `SELECT COUNT(*) FROM assets WHERE id=?`, young.ID); n != 1 {
		t.Fatal("a three-day-old asset went with 30 days chosen")
	}
	if len(clock.logs) != 1 {
		t.Fatalf("the look spoke although nothing went: %v", clock.logs)
	}
}

// No work in read-only mode: the look runs, finds something due, and leaves it.
func TestAutoClearDoesNoWorkReadOnly(t *testing.T) {
	since := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	vault, id, clock := newTrashService(t, since)
	if _, err := vault.Store().SetTrashSettings(context.Background(), 7); err != nil {
		t.Fatal(err)
	}
	ro, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: vault.CAS().Root(), ReadOnly: true, Workers: 0})
	if err != nil {
		t.Fatalf("read-only service: %v", err)
	}
	t.Cleanup(func() { _ = ro.Close() })
	auto := ingest.NewAutoClear(ro, ingest.AutoClearOptions{First: time.Minute, Every: 24 * time.Hour}, clock.Now, clock.Ticks, clock.Logf)
	ctx, cancel := context.WithCancel(context.Background())
	auto.Start(ctx)
	t.Cleanup(auto.Stop)
	t.Cleanup(cancel)

	lookOnce(t, auto, clock, clock.Now())
	if n := countRows(t, vault.Store(), `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NOT NULL`, id); n != 1 {
		t.Fatal("the read-only look deleted something")
	}
	if len(clock.logs) != 0 {
		t.Fatalf("the read-only look spoke: %v", clock.logs)
	}
}

// PurgeTrash stops when the request is cancelled and answers with what has really gone.
func TestPurgeTrashStopsWhenCancelled(t *testing.T) {
	since := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	vault, first, _ := newTrashService(t, since)
	st := vault.Store()
	var ids []string
	for i := 0; i < 3; i++ {
		a, err := st.CreateAsset(context.Background(), domain.Asset{Title: "more", SourceType: domain.SourceLocal}, sampleTrashBlob(string(rune('a'+i+1))))
		if err != nil {
			t.Fatal(err)
		}
		// At the hour, one after, and three after: the one at three is later than the time the person saw.
		if _, err := st.DB().Exec(`UPDATE assets SET deleted_at=? WHERE id=?`, since.Add(time.Duration([]int{0, 1, 3}[i])*time.Hour).Format(time.RFC3339Nano), a.ID); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, a.ID)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	out, err := vault.PurgeTrash(ctx, store.PurgeSpec{All: true, Before: since.Add(10 * time.Hour).Format(time.RFC3339Nano)})
	if err != nil {
		t.Fatalf("PurgeTrash with a cancelled request: %v", err)
	}
	if out.Response.AssetCount != 0 {
		t.Fatalf("a cancelled request deleted %d", out.Response.AssetCount)
	}
	for _, id := range append([]string{first}, ids...) {
		if n := countRows(t, st, `SELECT COUNT(*) FROM assets WHERE id=?`, id); n != 1 {
			t.Fatalf("asset %s went although the request was cancelled", id)
		}
	}
	// Without the cancellation everything before the time goes, and the files with them.
	out, err = vault.PurgeTrash(context.Background(), store.PurgeSpec{All: true, Before: since.Add(2 * time.Hour).Format(time.RFC3339Nano)})
	if err != nil || out.Response.AssetCount != 3 {
		t.Fatalf("PurgeTrash = (%+v, %v), want three gone", out.Response, err)
	}
	if n := countRows(t, st, `SELECT COUNT(*) FROM assets WHERE deleted_at IS NOT NULL`); n != 1 {
		t.Fatalf("%d left in the trash, want the one that came in later", n)
	}
}

func countRows(t *testing.T, st *store.Store, q string, args ...any) int {
	t.Helper()
	var n int
	if err := st.DB().QueryRow(q, args...).Scan(&n); err != nil && err != sql.ErrNoRows {
		t.Fatalf("%s: %v", q, err)
	}
	return n
}

// waitFor polls a few times; the look runs in its own goroutine.
func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	for i := 0; i < 200; i++ {
		if cond() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("the look did not finish")
}

// sampleTrashBlob is a blob row for the store: the tests here do not need a file.
func sampleTrashBlob(hexChar string) domain.BlobMeta {
	return domain.BlobMeta{SHA256: strings.Repeat(hexChar, 64), Size: 4096, MIME: "image/png", Width: 8, Height: 8, AnalysisVersion: 1, CreatedAt: time.Now().UTC()}
}

// lookOnce ticks and waits until that look has finished: one more look than before, and none running.
func lookOnce(t *testing.T, a *ingest.AutoClear, clock *fakeTrashClock, ts time.Time) {
	t.Helper()
	before := a.Looks()
	clock.tickCh <- ts
	waitFor(t, func() bool { return a.Looks() > before && a.Idle() })
}
