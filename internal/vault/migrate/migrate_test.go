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

	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up (1): %v", err)
	}
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up (idempotent): %v", err)
	}

	ver, err := migrate.Version(ctx, db)
	if err != nil || ver != 7 {
		t.Fatalf("Version = (%d, %v), want (7, nil)", ver, err)
	}

	expectedTables := []string{
		"blobs", "assets", "asset_tags", "collections", "collection_items",
		"asset_fts", "agent_providers", "agent_profiles", "agent_runs", "telemetry_events",
		"tag_groups", "tag_meta", "creator_projects", "project_assets", "change_log",
		"acp_agents", "agent_sessions", "agent_messages", "automation_rules", "automation_runs",
		"content_translations", "glossary_terms",
		"topics", "topic_modules", "creator_tasks", "deployments",
		"schema_migrations",
	}
	for _, tbl := range expectedTables {
		var cnt int
		if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, tbl).Scan(&cnt); err != nil || cnt != 1 {
			t.Fatalf("expected table %q after Up, got cnt=%d err=%v", tbl, cnt, err)
		}
	}

	var acpCnt int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM acp_agents WHERE slug='weft-byok' AND builtin=1`).Scan(&acpCnt); err != nil || acpCnt != 1 {
		t.Fatalf("expected builtin weft-byok agent, got %d err=%v", acpCnt, err)
	}
	var ruleCnt int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM automation_rules WHERE builtin=1 AND enabled=0`).Scan(&ruleCnt); err != nil || ruleCnt != 3 {
		t.Fatalf("expected 3 disabled builtin automation rules, got %d err=%v", ruleCnt, err)
	}

	var skillCnt int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM agent_profiles WHERE builtin=1`).Scan(&skillCnt); err != nil || skillCnt != 5 {
		t.Fatalf("expected 5 built-in creator skills, got %d err=%v", skillCnt, err)
	}
	var smartCnt int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE kind='smart'`).Scan(&smartCnt); err != nil || smartCnt != 4 {
		t.Fatalf("expected 4 starter smart folders, got %d err=%v", smartCnt, err)
	}

	// Verify asset lifecycle constraints and telemetry kinds.
	sha := strings.Repeat("a", 64)
	if _, err := db.ExecContext(ctx, `INSERT INTO blobs(sha256,size,mime,created_at) VALUES(?,10,'image/png','2026-01-01T00:00:00Z')`, sha); err != nil {
		t.Fatalf("insert blob: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO assets(id,blob_sha256,kind,stage,rating,source_type,created_at,updated_at) VALUES('ast_1',?,'reference','curated',5,'web','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`, sha); err != nil {
		t.Fatalf("insert asset: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE assets SET stage='invalid' WHERE id='ast_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid stage")
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO telemetry_events(id,kind,name,status,duration_ms,created_at) VALUES('tel_1','skill_run','auto-tagger','ok',12,'2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert skill_run telemetry: %v", err)
	}

	// Verify M12 tables & CHECK constraints.
	if _, err := db.ExecContext(ctx, `INSERT INTO topics(id,slug,name,status,created_at,updated_at) VALUES('top_1','brand-system','Brand System','active','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert topic: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO topic_modules(id,topic_id,name,kind,status,created_at,updated_at) VALUES('mod_1','top_1','Grid','design','active','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert topic_module: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO creator_tasks(id,title,status,priority,topic_id,module_id,assignee_kind,created_at,updated_at) VALUES('tsk_1','Check contrast','todo','p1','top_1','mod_1','agent','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert creator_task: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO deployments(id,provider,target_kind,site_name,status,created_at,updated_at) VALUES('dep_1','bundle','hub','weft-hub','ready','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert deployment: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE creator_tasks SET priority='p9' WHERE id='tsk_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid task priority")
	}
	if _, err := db.ExecContext(ctx, `UPDATE deployments SET provider='ftp' WHERE id='dep_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid deployment provider")
	}

	// Down must cleanly remove all schema tables and reset version to 0.
	if err := migrate.Down(ctx, db); err != nil {
		t.Fatalf("migrate.Down: %v", err)
	}
	ver, err = migrate.Version(ctx, db)
	if err != nil || ver != 0 {
		t.Fatalf("Version after Down = (%d, %v), want (0, nil)", ver, err)
	}
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up after Down: %v", err)
	}
}

func TestUpgradeFrom001PreservesVaultRows(t *testing.T) {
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
	var id, stage string
	err = db.QueryRowContext(ctx, `SELECT a.id, a.stage FROM assets a JOIN collection_items i ON i.asset_id=a.id JOIN asset_tags t ON t.asset_id=a.id WHERE a.rowid=23 AND i.collection_id='c' AND t.value='quiet'`).Scan(&id, &stage)
	if err != nil || id != "a" || stage != "spark" {
		t.Fatalf("upgraded asset: id=%q stage=%q err=%v", id, stage, err)
	}
}
