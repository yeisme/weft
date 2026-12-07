package httpapi_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sort"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func seedHTTP10kVault(tb testing.TB) (*httpapi.Server, string) {
	tb.Helper()
	ctx := context.Background()
	dir := tb.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		tb.Fatal(err)
	}
	tb.Cleanup(func() { _ = vaultSvc.Close() })

	db := vaultSvc.Store().DB()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		tb.Fatal(err)
	}
	stmtBlob, _ := tx.PrepareContext(ctx, `INSERT INTO blobs(sha256,size,mime,media_kind,duration_ms,width,height,has_alpha,palette,analysis_version,created_at) VALUES(?,?,?,?,?,?,?,?,?,1,?)`)
	stmtAsset, _ := tx.PrepareContext(ctx, `INSERT INTO assets(id,blob_sha256,kind,title,note,stage,rating,source_type,rights,sensitivity,qa_status,revision,created_at,updated_at) VALUES(?,?,'reference',?,?,?,?,?,'public-eval','normal',?,1,?,?)`)
	stmtTag, _ := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)`)

	mimes := [][2]string{{"image/png", "image"}, {"image/webp", "image"}, {"video/mp4", "video"}, {"audio/wav", "audio"}, {"text/markdown", "document"}, {"text/html", "interactive"}}
	dims := [][2]int{{1920, 1080}, {1440, 1080}, {1024, 1024}, {1080, 1920}}
	palettes := []string{
		`["#FF6B35","#1A1A2E","#EAEAEA","#16213E","#0F3460"]`,
		`["#2EC4B6","#011627","#FDFFFC","#E71D36","#FF9F1C"]`,
		`["#8338EC","#3A86FF","#FF006E","#FB5607","#FFBE0B"]`,
		`["#264653","#2A9D8F","#E9C46A","#F4A261","#E76F51"]`,
		`["#111827","#374151","#6B7280","#D1D5DB","#F9FAFB"]`,
		`["#0D1B2A","#1B263B","#415A77","#778DA9","#E0E1DD"]`,
		`["#5F0F40","#9A031E","#FB8B24","#E36414","#0F4C5C"]`,
		`["#386641","#6A994E","#A7C957","#F2E8CF","#BC4749"]`,
	}
	topics := []string{"ai", "design", "motion", "shader", "typography", "audio", "product", "ui", "code", "branding"}
	styles := []string{"cinematic", "minimal", "editorial", "brutalist", "retro", "noir", "glass", "swiss", "vapor", "analog"}
	stages := []string{"spark", "curated", "building", "realized", "monetized"}
	sources := []string{"local", "web", "ai_chat", "cli", "mcp"}
	qas := []string{"approved", "pending", "rejected"}
	base := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	var sampleID string

	for i := 0; i < 10000; i++ {
		sum := sha256.Sum256([]byte(fmt.Sprintf("m8-bench-%06d", i)))
		sha := hex.EncodeToString(sum[:])
		id := fmt.Sprintf("ast_01BENCH%018d", i)
		if i == 5000 {
			sampleID = id
		}
		m := mimes[i%len(mimes)]
		d := dims[i%len(dims)]
		qa := qas[i%len(qas)]
		if i%2 == 0 {
			qa = "approved"
		}
		ts := base.Add(time.Duration(i) * time.Minute).Format(time.RFC3339Nano)
		_, _ = stmtBlob.ExecContext(ctx, sha, 102400+(i%50000), m[0], m[1], 0, d[0], d[1], i%3 == 0, palettes[i%len(palettes)], ts)
		_, _ = stmtAsset.ExecContext(ctx, id, sha, fmt.Sprintf("Creator Spark %05d %s %s 灵感设计素材", i, topics[i%len(topics)], styles[(i/3)%len(styles)]), fmt.Sprintf("AI workflow note #%d", i), stages[(i/7)%len(stages)], i%6, sources[i%len(sources)], qa, ts, ts)
		_, _ = stmtTag.ExecContext(ctx, id, "topic", topics[i%len(topics)])
		_, _ = stmtTag.ExecContext(ctx, id, "style", styles[(i/3)%len(styles)])
	}
	stmtBlob.Close()
	stmtAsset.Close()
	stmtTag.Close()

	nowStr := base.Add(20000 * time.Minute).Format(time.RFC3339Nano)
	_, _ = tx.ExecContext(ctx, `INSERT INTO collections(id,kind,name,revision,created_at,updated_at) VALUES('col_bench_001','folder','AI Creator Sparks',1,?,?)`, nowStr, nowStr)
	stmtCol, _ := tx.PrepareContext(ctx, `INSERT INTO collection_items(collection_id,asset_id,position) VALUES('col_bench_001',?,?)`)
	for i := 0; i < 400; i++ {
		_, _ = stmtCol.ExecContext(ctx, fmt.Sprintf("ast_01BENCH%018d", i*25), float64(i))
	}
	stmtCol.Close()
	if err := tx.Commit(); err != nil {
		tb.Fatal(err)
	}

	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: "bench-token", VaultService: vaultSvc})
	return srv, sampleID
}

func TestPostM8HTTP10kSpeedupReport(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping 10k HTTP benchmark in -short mode")
	}
	srv, sampleID := seedHTTP10kVault(t)
	doGET := func(path string) []byte {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1"+path, nil)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s -> %d: %s", path, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}

	probes := []struct {
		name     string
		path     string
		want     int
		baseMS   float64
		countKey string
	}{
		{"HTTP GET /api/v1/vault/facets", "/api/v1/vault/facets", 10000, 2685.41, "total"},
		{"HTTP GET /api/v1/insights", "/api/v1/insights", 10000, 2638.72, "insights"},
		{"HTTP visual multi-facet (aspect=wide&color=#FF6B35)", "/api/v1/vault/assets?aspect=wide&color=%23FF6B35&limit=50", 1250, 2571.24, "total"},
		{"HTTP collection+tag (col_bench_001 + topic:ai)", "/api/v1/vault/assets?collection_id=col_bench_001&tag=topic:ai&limit=50", 200, 92.55, "total"},
		{"HTTP multi-facet (tag+aspect+color+qa)", "/api/v1/vault/assets?tag=topic:ai&aspect=wide&color=%23FF6B35&qa=approved&limit=50", 250, 78.31, "total"},
		{"HTTP short query <3 runes (q=AI)", "/api/v1/vault/assets?q=AI&limit=50", 10000, 35.33, "total"},
		{"HTTP CJK query (q=灵感设计)", "/api/v1/vault/assets?q=%E7%81%B5%E6%84%9F%E8%AE%BE%E8%AE%A1&limit=50", 10000, 33.95, "total"},
		{"HTTP tag lookup (tag=topic:ai)", "/api/v1/vault/assets?tag=topic:ai&limit=50", 1000, 17.22, "total"},
		{"HTTP ASCII query (q=cinematic)", "/api/v1/vault/assets?q=cinematic&limit=50", 1002, 5.94, "total"},
		{"HTTP GET asset by ID", "/api/v1/vault/assets/" + sampleID, 1, 0.089, "one"},
	}

	for _, p := range probes {
		_ = doGET(p.path) // warmup
		durs := make([]time.Duration, 15)
		var lastBody []byte
		for i := range durs {
			t0 := time.Now()
			lastBody = doGET(p.path)
			durs[i] = time.Since(t0)
		}
		sort.Slice(durs, func(i, j int) bool { return durs[i] < durs[j] })
		medMS := float64(durs[len(durs)/2].Microseconds()) / 1000.0
		got := 1
		if p.countKey == "total" {
			var r struct {
				Total int `json:"total"`
			}
			_ = json.Unmarshal(lastBody, &r)
			got = r.Total
		} else if p.countKey == "insights" {
			var r apitypes.CreatorInsightsResponse
			_ = json.Unmarshal(lastBody, &r)
			got = r.Distribution.TotalAssets
		}
		speedup := p.baseMS / max(medMS, 0.001)
		t.Logf("%-52s | matches=%5d | med=%6.3fms | baseline=%7.2fms | speedup=%8.0fx", p.name, got, medMS, p.baseMS, speedup)
		if got != p.want {
			t.Errorf("%s: matches=%d want=%d", p.name, got, p.want)
		}
	}
}
