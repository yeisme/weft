package store_test

import (
	"context"
	"database/sql"
	"github.com/yeisme/weft/internal/vault/migrate"
	"github.com/yeisme/weft/internal/vault/store"
	"path/filepath"
	"testing"
)

func TestM15SyncTriggerMigrationAndRestart(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "vault.db")
	s, err := store.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.DB().Exec("INSERT INTO topics(id,slug,name,created_at,updated_at) VALUES ('one','one','First',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
	if err != nil {
		t.Fatal(err)
	}
	local, err := s.Peer(ctx, "local")
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = store.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	same, err := s.Peer(ctx, "local")
	if err != nil || same.DeviceID != local.DeviceID {
		t.Fatal(same, err)
	}
	if _, err = s.DB().Exec("UPDATE topics SET name='Second' WHERE id='one'"); err != nil {
		t.Fatal(err)
	}
	ops, err := s.SyncOps(ctx, 0, 10)
	if err != nil || len(ops) != 2 || ops[1].BaseHLC != ops[0].HLC || ops[1].HLC <= ops[0].HLC || ops[1].BaseFields["name"] != "First" {
		t.Fatal(ops, err)
	}
	if err = migrate.Down(ctx, s.DB()); err != nil {
		t.Fatal(err)
	}
	if err = migrate.Down(ctx, s.DB()); err != nil {
		t.Fatal(err)
	}
	if err = migrate.Up(ctx, s.DB()); err != nil {
		t.Fatal(err)
	}
}
func TestM15UpgradeBackfillsExistingEntities(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "weft.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if err = migrate.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("INSERT INTO creator_tasks(id,title,created_at,updated_at) VALUES('existing','Previous task',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := store.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ops, err := s.SyncOps(ctx, 0, 20)
	if err != nil || len(ops) != 1 || ops[0].Fields["title"] != "Previous task" {
		t.Fatal(ops, err)
	}
}
