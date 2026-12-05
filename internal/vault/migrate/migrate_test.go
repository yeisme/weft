package migrate_test

import (
	"context"
	"database/sql"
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

	// Up must apply version 1 cleanly and be idempotent.
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up (1): %v", err)
	}
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up (idempotent): %v", err)
	}

	ver, err := migrate.Version(ctx, db)
	if err != nil || ver != 1 {
		t.Fatalf("Version = (%d, %v), want (1, nil)", ver, err)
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
