package migrate_test

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"

	_ "modernc.org/sqlite"

	"github.com/yeisme/weft/internal/vault/migrate"
)

func TestMigrationsUpDown(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "vault.db")
	db, err := sql.Open("sqlite", dbPath+"?_pragma=foreign_keys(ON)&_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer db.Close()

	// Up must apply all versions cleanly and be idempotent.
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up (1): %v", err)
	}
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up (idempotent): %v", err)
	}

	ver, err := migrate.Version(ctx, db)
	if err != nil || ver != 2 {
		t.Fatalf("Version = (%d, %v), want (2, nil)", ver, err)
	}

	expectedTables := []string{
		"blobs", "assets", "asset_tags", "collections", "collection_items",
		"template_asset_links", "render_evidence", "asset_fts", "jobs", "schema_migrations",
	}
	for _, tbl := range expectedTables {
		var cnt int
		if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, tbl).Scan(&cnt); err != nil || cnt != 1 {
			t.Fatalf("expected table %q after Up, got cnt=%d err=%v", tbl, cnt, err)
		}
	}

	// Verify render_evidence BEFORE UPDATE trigger aborts with EVIDENCE_IMMUTABLE.
	sha := strings.Repeat("a", 64)
	if _, err := db.ExecContext(ctx, `INSERT INTO blobs(sha256,size,mime,created_at) VALUES(?,10,'image/png','2026-01-01T00:00:00Z')`, sha); err != nil {
		t.Fatalf("insert blob: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO assets(id,blob_sha256,kind,created_at,updated_at) VALUES('ast_1',?,'render','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`, sha); err != nil {
		t.Fatalf("insert asset: %v", err)
	}
	if _, err := db.ExecContext(ctx, `
		INSERT INTO render_evidence(id,output_asset_id,solution_ref,role,locale,template_digest,variables_redacted_json,variables_digest,created_at)
		VALUES('ev_1','ast_1','promptrepo://official/image/x@1.0.0','main','en','sha256:111','{}','sha256:222','2026-01-01T00:00:00Z')
	`); err != nil {
		t.Fatalf("insert render_evidence: %v", err)
	}
	_, err = db.ExecContext(ctx, `UPDATE render_evidence SET template_digest='sha256:tampered' WHERE id='ev_1'`)
	if err == nil || !strings.Contains(err.Error(), "EVIDENCE_IMMUTABLE") {
		t.Fatalf("expected EVIDENCE_IMMUTABLE trigger abort, got: %v", err)
	}

	// Down must cleanly remove all schema tables and reset version to 0.
	if err := migrate.Down(ctx, db); err != nil {
		t.Fatalf("migrate.Down: %v", err)
	}
	ver, err = migrate.Version(ctx, db)
	if err != nil || ver != 0 {
		t.Fatalf("Version after Down = (%d, %v), want (0, nil)", ver, err)
	}
	for _, tbl := range expectedTables {
		if tbl == "schema_migrations" {
			continue
		}
		var cnt int
		if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, tbl).Scan(&cnt); err != nil || cnt != 0 {
			t.Fatalf("expected table %q dropped after Down, got cnt=%d err=%v", tbl, cnt, err)
		}
	}

	// Re-applying Up after Down must succeed cleanly.
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up after Down: %v", err)
	}
}

func TestEnvironmentRefUpgradePreservesVaultRows(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "upgrade.db")+"?_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	schema, err := os.ReadFile("migrations/001_init.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, string(schema)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `
 INSERT INTO schema_migrations VALUES(1,'2026-01-01');
 INSERT INTO blobs(sha256,size,mime,created_at) VALUES(printf('%064d',1),5,'image/png','2026-01-01');
 INSERT INTO assets(rowid,id,blob_sha256,kind,slot,title,created_at,updated_at)
 VALUES(23,'a',printf('%064d',1),'slot','environment_shell','Existing scene','2026-01-01','2026-01-01');
 INSERT INTO asset_fts(rowid,title,note,tags) VALUES(23,'Existing scene','','');
 INSERT INTO collections(id,kind,name,created_at,updated_at) VALUES('c','board','board','2026-01-01','2026-01-01');
 INSERT INTO collection_items(collection_id,asset_id,position) VALUES('c','a',1);
 INSERT INTO asset_tags VALUES('a','mood','quiet');`); err != nil {
		t.Fatal(err)
	}
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	var id string
	err = db.QueryRowContext(ctx, `SELECT a.id FROM assets a JOIN collection_items i ON i.asset_id=a.id JOIN asset_tags t ON t.asset_id=a.id JOIN asset_fts ON asset_fts.rowid=a.rowid WHERE a.slot='environment_shell' AND a.rowid=23 AND i.collection_id='c' AND t.value='quiet' AND asset_fts MATCH 'scene'`).Scan(&id)
	if err != nil || id != "a" {
		t.Fatalf("upgraded asset: %q %v", id, err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE assets SET slot='environment_ref' WHERE id='a'`); err != nil {
		t.Fatal(err)
	}
}
