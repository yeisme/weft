package migrate_test

import (
	"context"
	"database/sql"
	"fmt"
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
	if err != nil || ver != 24 {
		t.Fatalf("Version = (%d, %v), want (24, nil)", ver, err)
	}

	expectedTables := []string{
		"blobs", "assets", "asset_tags", "collections", "collection_items",
		"asset_fts", "agent_providers", "agent_profiles", "agent_runs", "telemetry_events",
		"tag_groups", "tag_meta", "creator_projects", "project_assets", "change_log",
		"acp_agents", "agent_sessions", "agent_messages", "automation_rules", "automation_runs",
		"content_translations", "glossary_terms",
		"topics", "topic_modules", "creator_tasks", "creator_task_sessions", "deployments",
		"canvas_nodes", "canvas_edges", "research_watches", "research_digests", "remote_acp_nodes",
		"users", "oauth_providers", "workspaces", "sync_devices", "sync_oplog", "sync_conflicts",
		"identity_claims", "eval_runs", "eval_snapshots", "workspace_templates", "watch_skills",
		"audio_tracks", "audio_playlists", "audio_playlist_items", "project_revisions", "project_shares",
		"design_systems", "prototypes", "prototype_screens", "prototype_revisions", "prototype_annotations",
		"pattern_cards", "prompt_recipes", "taste_rules", "distill_inbox", "tag_aliases",
		"asset_regions", "companion_clients",
		"blob_facts", "blob_text",
		"agent_queue", "research_runs", "research_run_links", "research_settings",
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
	var sandbox string
	if err := db.QueryRowContext(ctx, `SELECT sandbox_mode FROM acp_agents WHERE id='agt_weft_byok'`).Scan(&sandbox); err != nil || sandbox != "workspace_write" {
		t.Fatalf("fresh builtin sandbox_mode = (%q, %v), want workspace_write (migration 018)", sandbox, err)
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

	// Verify M13 tables, CHECK constraints, FK cascades, and rebuilt acp_agents remote columns.
	if _, err := db.ExecContext(ctx, `INSERT INTO canvas_nodes(id,board_id,kind,title,created_at,updated_at) VALUES('cnd_1','default','frame','Topic Frame','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert canvas_node 1: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO canvas_nodes(id,board_id,kind,title,created_at,updated_at) VALUES('cnd_2','default','task','Task Card','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert canvas_node 2: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO canvas_edges(id,board_id,source_node_id,target_node_id,style,created_at) VALUES('ced_1','default','cnd_1','cnd_2','dashed','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert canvas_edge: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE canvas_nodes SET kind='unknown' WHERE id='cnd_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid canvas_nodes.kind")
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO research_watches(id,target_kind,target_id,name,schedule,created_at,updated_at) VALUES('rwt_1','topic','top_1','Trends','daily','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert research_watch: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO research_digests(id,watch_id,target_kind,target_id,title,summary_md,created_at) VALUES('rdg_1','rwt_1','topic','top_1','Digest 1','# Summary','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert research_digest: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE research_watches SET schedule='hourly' WHERE id='rwt_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid research_watches.schedule")
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO remote_acp_nodes(id,node_id,name,transport,state,sandbox_tier,allowed_risk_tier,created_at,updated_at) VALUES('rnp_1','node_alpha','Alpha','wss','online','tier1_os_sandbox','R2','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert remote_acp_node: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE remote_acp_nodes SET allowed_risk_tier='R4' WHERE id='rnp_1'`); err == nil {
		t.Fatal("expected CHECK violation on R4 allowed_risk_tier")
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO acp_agents(id,slug,name,kind,remote_node_id,engine_id,created_at,updated_at) VALUES('agt_rem_1','remote-codex','Remote Codex','acp_remote','rnp_1','codex-acp','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert acp_remote agent: %v", err)
	}

	// Verify 013 Prototype Studio, Designer Playbook, and expanded canvas_nodes/edges constraints.
	if _, err := db.ExecContext(ctx, `INSERT INTO canvas_nodes(id,board_id,kind,title,created_at,updated_at) VALUES('cnd_proto','default','prototype','Login Screen','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert prototype canvas_node: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO canvas_edges(id,board_id,source_node_id,target_node_id,label,style,created_at) VALUES('ced_flow','default','cnd_proto','cnd_2','Submit','flow','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert flow canvas_edge: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO design_systems(id,slug,name,source_kind,created_at,updated_at) VALUES('ds_1','swiss','Swiss Paper','builtin','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert design_system: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO prototypes(id,slug,title,artifact_kind,device_type,design_system_id,created_at,updated_at) VALUES('prt_1','checkout','Checkout Flow','prototype','desktop','ds_1','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert prototype: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE prototypes SET artifact_kind='invalid' WHERE id='prt_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid prototypes.artifact_kind")
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO pattern_cards(id,slug,title,rating,visibility,created_at,updated_at) VALUES('pat_1','pricing-matrix','Pricing Matrix',5,'shareable','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert pattern_card: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO prompt_recipes(id,slug,title,category,template_body,created_at,updated_at) VALUES('prm_1','saas-hero','SaaS Hero','prototype','Build {{product}}','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert prompt_recipe: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO taste_rules(id,kind,scope,title,rule_text,created_at,updated_at) VALUES('tst_1','avoid','global','No purple glow','Avoid neon purple gradients','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert taste_rule: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO distill_inbox(id,proposal_kind,title,payload_json,created_at,updated_at) VALUES('dst_1','pattern_card','Pricing','{}','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert distill_inbox: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO tag_aliases(alias_key,canonical_key,locale,created_at) VALUES('定价页','feature:pricing','zh-CN','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert tag_alias: %v", err)
	}

	// Verify 015 collection hierarchy (parent_id).
	if _, err := db.ExecContext(ctx, `INSERT INTO collections(id,kind,name,parent_id,created_at,updated_at) VALUES('col_root','folder','Root','','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert root collection: %v", err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO collections(id,kind,name,parent_id,created_at,updated_at) VALUES('col_child','folder','Child','col_root','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert child collection: %v", err)
	}
	var gotParent string
	if err := db.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id='col_child'`).Scan(&gotParent); err != nil || gotParent != "col_root" {
		t.Fatalf("child parent_id = (%q, %v), want ('col_root', nil)", gotParent, err)
	}

	// Verify 017 asset_regions and companion_clients constraints.
	if _, err := db.ExecContext(ctx, `INSERT INTO asset_regions(id,asset_id,kind,x,y,w,h,label,created_at,updated_at) VALUES('rgn_1','ast_1','rect',0.1,0.2,0.3,0.4,'Hero CTA','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert asset_region: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE asset_regions SET kind='circle' WHERE id='rgn_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid asset_regions.kind")
	}
	if _, err := db.ExecContext(ctx, `UPDATE asset_regions SET x=1.5 WHERE id='rgn_1'`); err == nil {
		t.Fatal("expected CHECK violation on out-of-range asset_regions.x")
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO companion_clients(id,name,kind,allowed_origin,scopes_json,token_hash,created_at) VALUES('cmp_1','Clipper','clipper','chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','["capture","read"]','`+strings.Repeat("b", 64)+`','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatalf("insert companion_client: %v", err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE companion_clients SET kind='unknown' WHERE id='cmp_1'`); err == nil {
		t.Fatal("expected CHECK violation on invalid companion_clients.kind")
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

func TestUpgrade007To008PreservesACPAgents(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "upgrade008.db")+"?_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	if _, err := db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	upFiles := []struct {
		ver  int
		file string
	}{
		{1, "migrations/001_init.up.sql"},
		{2, "migrations/002_environment_ref.up.sql"},
		{3, "migrations/003_drama_and_remotes.up.sql"},
		{4, "migrations/004_demos_agents_telemetry.up.sql"},
		{5, "migrations/005_creator_workbench.up.sql"},
		{6, "migrations/006_m10_acp_engine_i18n.up.sql"},
		{7, "migrations/007_m12_tasks_topics_deploy.up.sql"},
	}
	for _, m := range upFiles {
		raw, err := os.ReadFile(m.file)
		if err != nil {
			t.Fatalf("read %s: %v", m.file, err)
		}
		if _, err := db.ExecContext(ctx, string(raw)); err != nil {
			t.Fatalf("exec %s: %v", m.file, err)
		}
		if _, err := db.ExecContext(ctx, `INSERT INTO schema_migrations(version, applied_at) VALUES (?, '2026-01-01T00:00:00Z')`, m.ver); err != nil {
			t.Fatal(err)
		}
	}

	// Insert custom pre-008 acp_stdio and headless_cli agents.
	if _, err := db.ExecContext(ctx, `
		INSERT INTO acp_agents(id,slug,name,kind,command,created_at,updated_at) VALUES
		  ('agt_stdio_1','custom-stdio','Custom Stdio','acp_stdio','codex-acp','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z'),
		  ('agt_cli_1','custom-cli','Custom CLI','headless_cli','claude','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z');
	`); err != nil {
		t.Fatalf("seed pre-008 agents: %v", err)
	}

	// Upgrade to 008 -> MUST preserve all 3 rows (weft-byok + custom-stdio + custom-cli).
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatalf("migrate.Up to 008: %v", err)
	}
	var cnt int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM acp_agents WHERE slug IN ('weft-byok','custom-stdio','custom-cli')`).Scan(&cnt); err != nil || cnt != 3 {
		t.Fatalf("expected all 3 pre-008 acp_agents preserved, got cnt=%d err=%v", cnt, err)
	}
	var remNode, engID string
	if err := db.QueryRowContext(ctx, `SELECT remote_node_id, engine_id FROM acp_agents WHERE id='agt_stdio_1'`).Scan(&remNode, &engID); err != nil || remNode != "" || engID != "" {
		t.Fatalf("unexpected default remote columns: (%q, %q) err=%v", remNode, engID, err)
	}
}

// 018 moves only the built-in agent off its seeded read_only, now that the mode is enforced.
func TestMigration018BuiltinAgentPermission(t *testing.T) {
	for seeded, want := range map[string]string{
		"read_only":       "workspace_write",
		"confirm_all":     "confirm_all",
		"workspace_write": "workspace_write",
	} {
		t.Run(seeded, func(t *testing.T) {
			ctx := context.Background()
			db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "upgrade018.db")+"?_pragma=foreign_keys(ON)")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			upgradeTo(t, db, 17)
			if _, err := db.ExecContext(ctx, `UPDATE acp_agents SET sandbox_mode=? WHERE id='agt_weft_byok'`, seeded); err != nil {
				t.Fatal(err)
			}
			if _, err := db.ExecContext(ctx, `INSERT INTO acp_agents(id,slug,name,kind,sandbox_mode,created_at,updated_at) VALUES
				('agt_mine','mine','Mine','byok','read_only','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`); err != nil {
				t.Fatal(err)
			}
			if err := migrate.Up(ctx, db); err != nil {
				t.Fatal(err)
			}
			for id, expected := range map[string]string{"agt_weft_byok": want, "agt_mine": "read_only"} {
				var got string
				if err := db.QueryRowContext(ctx, `SELECT sandbox_mode FROM acp_agents WHERE id=?`, id).Scan(&got); err != nil || got != expected {
					t.Fatalf("%s sandbox_mode = (%q, %v), want %q", id, got, err, expected)
				}
			}
		})
	}
}

// upgradeTo leaves db as an install at the given schema version would.
func upgradeTo(t *testing.T, db *sql.DB, version int) {
	t.Helper()
	if _, err := db.Exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	for v := 1; v <= version; v++ {
		files, err := filepath.Glob(fmt.Sprintf("migrations/%03d_*.up.sql", v))
		if err != nil || len(files) != 1 {
			t.Fatalf("migration %d: %v %v", v, files, err)
		}
		raw, err := os.ReadFile(files[0])
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(string(raw)); err != nil {
			t.Fatalf("exec %s: %v", files[0], err)
		}
		if _, err := db.Exec(`INSERT INTO schema_migrations(version, applied_at) VALUES (?, '2026-01-01T00:00:00Z')`, v); err != nil {
			t.Fatal(err)
		}
	}
}

// 019 adds tables beside the old ones: an existing library keeps every row, and its files simply have no facts yet.
// 020 rebuilds prompt_recipes and must carry every prompt across, deleted ones included.
func TestMigrations019And020KeepExistingRows(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "upgrade020.db")+"?_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) error { _, err := db.ExecContext(ctx, q, args...); return err }
	must := func(q string, args ...any) {
		t.Helper()
		if err := exec(q, args...); err != nil {
			t.Fatalf("%v\n%s", err, q)
		}
	}
	apply := func(name string) {
		t.Helper()
		raw, err := os.ReadFile(filepath.Join("migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		must(string(raw))
	}
	apply("020_prompt_synthesis_category.down.sql")
	apply("019_any_format.down.sql")

	sha := strings.Repeat("a", 64)
	now := "2026-12-23T00:00:00Z"
	must(`INSERT INTO blobs(sha256,size,mime,created_at) VALUES(?,1,'image/png',?)`, sha, now)
	must(`INSERT INTO assets(id,blob_sha256,kind,title,created_at,updated_at) VALUES('a1',?,'reference','Old picture',?,?)`, sha, now, now)
	add := `INSERT INTO prompt_recipes(id,slug,title,category,template_body,use_count,created_at,updated_at,deleted_at) VALUES(?,?,?,?,'Draw {{thing}}',7,?,?,?)`
	must(add, "p1", "kept", "Kept", "visual", now, now, nil)
	must(add, "p2", "trashed", "Trashed", "general", now, now, now)
	if exec(add, "p3", "refused", "Refused", "synthesis", now, now, nil) == nil {
		t.Fatal("the older table accepted synthesis, so this test proves nothing")
	}

	apply("019_any_format.up.sql")
	apply("020_prompt_synthesis_category.up.sql")

	var title, name string
	if err := db.QueryRowContext(ctx, `SELECT title, original_name FROM assets WHERE id='a1'`).Scan(&title, &name); err != nil || title != "Old picture" || name != "" {
		t.Fatalf("asset after 019 = (%q, %q, %v)", title, name, err)
	}
	var rows, deleted, uses int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*), COUNT(deleted_at), SUM(use_count) FROM prompt_recipes`).Scan(&rows, &deleted, &uses); err != nil || rows != 2 || deleted != 1 || uses != 14 {
		t.Fatalf("prompts after 020 = (%d rows, %d deleted, %d uses, %v)", rows, deleted, uses, err)
	}
	must(add, "p3", "accepted", "Accepted", "synthesis", now, now, nil)

	// Facts go with their file, and text pairs are searchable.
	must(`INSERT INTO blob_text(rowid, body) VALUES(5, '暖色 色海 海报')`)
	must(`INSERT INTO blob_facts(blob_sha256,format,family,text_rowid,updated_at) VALUES(?,'pdf','book',5,?)`, sha, now)
	var hit int
	if err := db.QueryRowContext(ctx, `SELECT rowid FROM blob_text WHERE blob_text MATCH '"海报"'`).Scan(&hit); err != nil || hit != 5 {
		t.Fatalf("two-character search = (%d, %v)", hit, err)
	}
	must(`DELETE FROM assets WHERE id='a1'`)
	must(`DELETE FROM blobs WHERE sha256=?`, sha)
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM blob_facts`).Scan(&rows); err != nil || rows != 0 {
		t.Fatalf("facts left behind = (%d, %v)", rows, err)
	}

	apply("020_prompt_synthesis_category.down.sql")
	var category string
	if err := db.QueryRowContext(ctx, `SELECT category FROM prompt_recipes WHERE id='p3'`).Scan(&category); err != nil || category != "prototype" {
		t.Fatalf("synthesis prompt after going back = (%q, %v)", category, err)
	}
}

// 022 widens agent_runs in place: old runs keep everything, count as read, and know their conversation. A watch that was cut
// off is no longer stuck.
func TestMigration022KeepsRunsAndFreesStuckWatches(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "upgrade022.db")+"?_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) error { _, err := db.ExecContext(ctx, q, args...); return err }
	must := func(q string, args ...any) {
		t.Helper()
		if err := exec(q, args...); err != nil {
			t.Fatalf("%v\n%s", err, q)
		}
	}
	apply := func(name string) {
		t.Helper()
		raw, err := os.ReadFile(filepath.Join("migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		must(string(raw))
	}
	apply("022_runs_and_research.down.sql")

	now := "2026-12-24T00:00:00Z"
	run := `INSERT INTO agent_runs(id,agent_id,context_kind,context_ref,prompt,mode,status,response_markdown,tool_calls_json,proposals_json,duration_ms,created_at,completed_at) VALUES(?,'weft-byok',?,?,'Hello','live_llm','ok','Hi','[]','[]',5,?,?)`
	must(run, "r1", "agent_session", "s1", now, now)
	must(run, "r2", "assets", "a1", now, now)
	watch := `INSERT INTO research_watches(id,target_kind,target_id,name,last_status,created_at,updated_at) VALUES(?,'topic','t1','W',?,?,?)`
	must(watch, "w1", "running", now, now)
	must(watch, "w2", "succeeded", now, now)
	// The sample watch of the older versions, in both languages, and one of the person's own.
	sample := `INSERT INTO research_watches(id,target_kind,target_id,name,urls_json,created_at,updated_at) VALUES(?,'topic','t1',?,?,?,?)`
	must(sample, "s-zh", "瑞士排版趋势监测", `["https://swissgrid.design/principles"]`, now, now)
	must(sample, "s-en", "Swiss Editorial Trends Watch", `["https://swissgrid.design/principles"]`, now, now)
	must(sample, "own", "瑞士排版趋势监测", `["https://a.example/one","https://swissgrid.design/principles"]`, now, now)

	apply("022_runs_and_research.up.sql")

	for id, want := range map[string]string{
		"s-zh": `["https://zh.wikipedia.org/zh-cn/栅格设计"]`,
		"s-en": `["https://en.wikipedia.org/wiki/International_Typographic_Style"]`,
		"own":  `["https://a.example/one","https://swissgrid.design/principles"]`,
	} {
		var urls string
		if err := db.QueryRowContext(ctx, `SELECT urls_json FROM research_watches WHERE id=?`, id).Scan(&urls); err != nil || urls != want {
			t.Fatalf("pages of the watch %s = (%q, %v), want %q", id, urls, err, want)
		}
	}

	var sess, read, reply string
	if err := db.QueryRowContext(ctx, `SELECT session_id, read_at, response_markdown FROM agent_runs WHERE id='r1'`).Scan(&sess, &read, &reply); err != nil || sess != "s1" || read != now || reply != "Hi" {
		t.Fatalf("run of a conversation = (%q, %q, %q, %v)", sess, read, reply, err)
	}
	if err := db.QueryRowContext(ctx, `SELECT session_id FROM agent_runs WHERE id='r2'`).Scan(&sess); err != nil || sess != "" {
		t.Fatalf("run without a conversation = (%q, %v)", sess, err)
	}
	var stuck, others int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FILTER (WHERE last_status='running'), COUNT(*) FILTER (WHERE last_status='succeeded') FROM research_watches`).Scan(&stuck, &others); err != nil || stuck != 0 || others != 1 {
		t.Fatalf("watches after 022 = (%d running, %d succeeded, %v)", stuck, others, err)
	}
	var auto, pages int
	if err := db.QueryRowContext(ctx, `SELECT auto, max_pages FROM research_settings WHERE id=1`).Scan(&auto, &pages); err != nil || auto != 1 || pages != 12 {
		t.Fatalf("research settings = (%d, %d, %v)", auto, pages, err)
	}

	// The links of a run go with it.
	must(`INSERT INTO research_runs(id,origin,status,created_at,updated_at) VALUES('rr1','library','queued',?,?)`, now, now)
	must(`INSERT INTO research_run_links(run_id,position,url) VALUES('rr1',0,'https://example.com/')`)
	if exec(`INSERT INTO research_runs(id,origin,status,created_at,updated_at) VALUES('rr2','elsewhere','queued',?,?)`, now, now) == nil {
		t.Fatal("an unknown origin was accepted")
	}
	must(`DELETE FROM research_runs WHERE id='rr1'`)
	var left int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM research_run_links`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("links left behind = (%d, %v)", left, err)
	}

	apply("022_runs_and_research.down.sql")
	if err := db.QueryRowContext(ctx, `SELECT response_markdown FROM agent_runs WHERE id='r1'`).Scan(&reply); err != nil || reply != "Hi" {
		t.Fatalf("run after going back = (%q, %v)", reply, err)
	}
}

// 023 gives folders an order, a pin and a note, and lets them lie in the trash as they are. Coming up from 22, the
// order people saw is kept: smart folders first, then folders, each by the time they were made. Going down, the
// folders in the trash come back into use rather than being lost.
func TestMigration023KeepsOrderAndBringsTrashedFoldersBack(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "upgrade023.db")+"?_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := migrate.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) error { _, err := db.ExecContext(ctx, q, args...); return err }
	must := func(q string, args ...any) {
		t.Helper()
		if err := exec(q, args...); err != nil {
			t.Fatalf("%v\n%s", err, q)
		}
	}
	apply := func(name string) {
		t.Helper()
		raw, err := os.ReadFile(filepath.Join("migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		must(string(raw))
	}
	apply("023_trash_and_folders.down.sql")

	col := func(id, kind, createdAt string) {
		must(`INSERT INTO collections(id,kind,name,parent_id,query_expr,icon,color,revision,created_at,updated_at) VALUES(?,?,?,'','','','',1,?,?)`, id, kind, id, createdAt, createdAt)
	}
	col("c_late", "folder", "2026-03-01T00:00:00.000Z")
	col("c_early", "folder", "2026-01-01T00:00:00.000Z")
	col("c_smart_late", "smart", "2026-03-01T00:00:00.000Z")
	col("c_smart_early", "smart", "2026-01-01T00:00:00.000Z")

	apply("023_trash_and_folders.up.sql")
	var n int

	rows, err := db.QueryContext(ctx, `SELECT id,position FROM collections ORDER BY CASE WHEN kind='smart' THEN 0 ELSE 1 END,position,created_at,id`)
	if err != nil {
		t.Fatal(err)
	}
	var order []string
	for rows.Next() {
		var id string
		var pos float64
		if err := rows.Scan(&id, &pos); err != nil {
			t.Fatal(err)
		}
		if pos <= 0 {
			t.Fatalf("folder %s has no place: %v", id, pos)
		}
		if strings.HasPrefix(id, "c_") {
			order = append(order, id)
		}
	}
	rows.Close()
	// Among the four of this test, the order people saw: smart folders first, each by the time it was made.
	if want := []string{"c_smart_early", "c_smart_late", "c_early", "c_late"}; strings.Join(order, ",") != strings.Join(want, ",") {
		t.Fatalf("order after 023 = %v, want the order people saw %v", order, want)
	}
	var settings int
	if err := db.QueryRowContext(ctx, `SELECT auto_clear_days FROM trash_settings WHERE id=1`).Scan(&settings); err != nil || settings != 0 {
		t.Fatalf("clearing on its own = (%d, %v), want off", settings, err)
	}

	// A folder in the trash survives going down: it comes back into use.
	must(`UPDATE collections SET deleted_at='2026-06-01T00:00:00.000Z', trash_root=id, note='keep me', pin_position=2048 WHERE id='c_late'`)
	apply("023_trash_and_folders.down.sql")
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id='c_late'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("the folder that was in the trash after down = (%d, %v), want it kept", n, err)
	}
	// The old columns know nothing of the trash, so every folder is in use again after the round trip.
	apply("023_trash_and_folders.up.sql")
	var deleted string
	if err := db.QueryRowContext(ctx, `SELECT deleted_at FROM collections WHERE id='c_late'`).Scan(&deleted); err != nil || deleted != "" {
		t.Fatalf("c_late after down and up = (deleted_at %q, %v), want in use", deleted, err)
	}
}
