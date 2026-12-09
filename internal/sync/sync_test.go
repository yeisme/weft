package sync

import (
	"context"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/vault/store"
	api "github.com/yeisme/weft/pkg/apitypes"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestM15ClockRollbackReceiveOverflow(t *testing.T) {
	c := NewClock("my-device")
	ms := int64(10000)
	c.now = func() time.Time { return time.UnixMilli(ms) }
	a := c.Tick()
	ms--
	b := c.Tick()
	remote := "0000000000003000-ffff-other"
	d, err := c.Receive(remote)
	if err != nil || a != "0000000000002710-0000-my-device" || b <= a || d != "0000000000003001-0000-my-device" || c.Tick() <= d {
		t.Fatalf("clock %s %s %s %v", a, b, d, err)
	}
	for _, s := range []string{"", "xyz", "0000000000000001-0-test", "ffffffffffffffff-ffff-x"} {
		if _, err := c.Receive(s); err == nil {
			t.Fatal("invalid clock accepted", s)
		}
	}
}
func TestM15ResolveStrategiesAndAtomicReplay(t *testing.T) {
	for _, strategy := range []string{"keep_local", "keep_remote", "keep_both", "manual_merge"} {
		t.Run(strategy, func(t *testing.T) {
			ctx := t.Context()
			dir := t.TempDir()
			s, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			e := New(s, nil, agent.NewCredentials(dir), nil, nil)
			if _, err = s.DB().Exec("INSERT INTO canvas_nodes(id,kind,title,created_at,updated_at) VALUES ('one','note','base',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"); err != nil {
				t.Fatal(err)
			}
			ops, err := s.SyncOps(ctx, 0, 10)
			if err != nil || len(ops) != 1 {
				t.Fatal(ops, err)
			}
			original := ops[0]
			if _, err = s.DB().Exec("UPDATE canvas_nodes SET title='local' WHERE id='one'"); err != nil {
				t.Fatal(err)
			}
			op := original
			op.OpID = "remote-1"
			op.DeviceID = "other"
			op.HLC = NewClock("other").Tick()
			op.BaseHLC = original.HLC
			op.Fields["title"] = "remote"
			broken := op
			broken.OpID = "invalid-2"
			broken.EntityKind = "unknown"
			if _, err = e.Exchange(ctx, api.SyncExchangeRequest{Ops: []api.SyncOpDTO{op, broken}}); err == nil {
				t.Fatal("invalid batch accepted")
			}
			cs, err := s.Conflicts(ctx, "all")
			if err != nil || len(cs) != 0 {
				t.Fatal("partial batch committed")
			}
			res, err := e.Exchange(ctx, api.SyncExchangeRequest{Ops: []api.SyncOpDTO{op}})
			if err != nil || res.ConflictsCreated != 1 {
				t.Fatal(res, err)
			}
			cs, err = s.Conflicts(ctx, "open")
			if err != nil || len(cs) != 1 {
				t.Fatal(cs, err)
			}
			resolved, copyID, err := e.ResolveConflict(ctx, cs[0].ID, strategy, map[string]any{"title": "custom"})
			if err != nil || resolved.ResolvedAt == "" {
				t.Fatal(resolved, err)
			}
			want := map[string]string{"keep_local": "local", "keep_remote": "remote", "keep_both": "local", "manual_merge": "custom"}[strategy]
			node, err := s.GetCanvasNode(ctx, "one")
			if err != nil || node.Title != want {
				t.Fatal(node, err)
			}
			if strategy == "keep_both" {
				n, err := s.GetCanvasNode(ctx, copyID)
				if err != nil || !strings.Contains(n.Title, "conflict copy") {
					t.Fatal(n, err)
				}
			}
			again, err := e.Exchange(ctx, api.SyncExchangeRequest{Ops: []api.SyncOpDTO{op}})
			if err != nil || again.Applied != 0 {
				t.Fatal(again, err)
			}
			if _, _, err = e.ResolveConflict(ctx, cs[0].ID, "keep_local", nil); err == nil {
				t.Fatal("duplicate resolution accepted")
			}
		})
	}
}
func TestM15DeleteVersusEdit(t *testing.T) {
	base := map[string]any{"title": "base"}
	local := map[string]any{"title": "edit"}
	result, fields := Merge(base, local, nil)
	if result["title"] != "edit" || len(fields) != 1 {
		t.Fatal(result, fields)
	}
	result, fields = Merge(base, base, nil)
	if result != nil || len(fields) != 0 {
		t.Fatal(result, fields)
	}
}
func TestM15ExpiredPairingOffer(t *testing.T) {
	dir := t.TempDir()
	s, err := store.Open(t.Context(), filepath.Join(dir, "db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	c := agent.NewCredentials(dir)
	e := New(s, nil, c, nil, nil)
	if _, err = e.CreatePairing(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err = c.SetToken("sync-pairing-offer", `{"Expires":"2000-01-01T00:00:00Z","Code":"123456"}`); err != nil {
		t.Fatal(err)
	}
	if _, err = e.Hello(context.Background()); err == nil {
		t.Fatal("expired offer accepted")
	}
}
