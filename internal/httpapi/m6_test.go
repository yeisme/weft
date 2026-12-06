package httpapi_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/drama"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/internal/remotes"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/pkg/apitypes"
)

type studioClient struct {
	t      *testing.T
	server http.Handler
}

func (c studioClient) call(method, path, body, etag string, auth bool, status int, dst any) *httptest.ResponseRecorder {
	c.t.Helper()
	r := httptest.NewRequest(method, "http://localhost/api/v1/"+path, strings.NewReader(body))
	r.Header.Set("If-Match", etag)
	if auth {
		r.Header.Set("X-Weft-Token", "owner")
	}
	rec := httptest.NewRecorder()
	c.server.ServeHTTP(rec, r)
	if rec.Code != status {
		c.t.Fatalf("%s %s: got %d want %d: %.500s", method, path, rec.Code, status, rec.Body.String())
	}
	if rec.Header().Get("Content-Type") != "application/zip" {
		assertNoHostPathLeak(c.t, path, rec.Body.String())
	}
	if dst != nil {
		if e := json.Unmarshal(rec.Body.Bytes(), dst); e != nil {
			c.t.Fatal(e)
		}
	}
	return rec
}

func (c studioClient) upload(data []byte, dry bool) (out apitypes.ImportPackResponse) {
	c.t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	file, e := form.CreateFormFile("file", "rain.weftpack")
	if e != nil {
		c.t.Fatal(e)
	}
	if _, e = file.Write(data); e != nil {
		c.t.Fatal(e)
	}
	if dry {
		if e = form.WriteField("dry_run", "true"); e != nil {
			c.t.Fatal(e)
		}
	}
	if e = form.Close(); e != nil {
		c.t.Fatal(e)
	}
	r := httptest.NewRequest("POST", "http://localhost/api/v1/packs:import", &body)
	r.Header.Set("Content-Type", form.FormDataContentType())
	r.Header.Set("X-Weft-Token", "owner")
	rec := httptest.NewRecorder()
	c.server.ServeHTTP(rec, r)
	if rec.Code != 200 {
		c.t.Fatal(rec.Code, rec.Body.String())
	}
	if e := json.Unmarshal(rec.Body.Bytes(), &out); e != nil {
		c.t.Fatal(e)
	}
	return
}

func TestM6DramaCRUD(t *testing.T) {
	v := m5Vault(t)
	srv := httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})
	c := studioClient{t, srv}
	const base = "drama/projects"
	var p apitypes.DramaProjectDTO
	c.call("POST", base, `{"title":"night"}`, "", false, 403, nil)
	rec := c.call("POST", base, `{"title":"night","genre":"manga_drama","bootstrap_from_blueprint":true}`, "", true, 201, &p)
	if rec.Header().Get("ETag") != p.ETag || p.Revision != 1 || len(p.Items) < 3 || p.RecipeID != "drama-proof-slice-manga-v1" || len(p.StageCounts) != 5 {
		t.Fatal(p)
	}
	path := base + "/" + p.ID
	for _, method := range []string{"PATCH", "DELETE"} {
		c.call(method, path, "{}", "", true, 428, nil)
		c.call(method, path, "{}", `W/"999"`, true, 412, nil)
	}
	c.call("PATCH", path, `{"title":"Morning"}`, p.ETag, true, 200, &p)
	if p.Title != "Morning" || p.Revision != 2 {
		t.Fatal(p)
	}
	var it apitypes.DramaStageItemDTO
	c.call("POST", path+"/items", `{"stage":"shot","title":"phone","variables_json":{"aspect_ratio":"4:3"}}`, "", true, 201, &it)
	ip := path + "/items/" + it.ID
	c.call("PATCH", ip, `{"status":"approved","position":9}`, "", true, 200, &it)
	if it.Status != "approved" || it.Position != 9 {
		t.Fatal(it)
	}
	c.call("POST", path+"/items", `{"stage":"shot","title":"private /Users/test/file"}`, "", true, 400, nil)
	c.call("GET", path, "", "", false, 200, &p)
	if p.Revision != 4 || p.StageCounts["shot"].Approved != 1 || p.StageCounts["shot"].Ready != 1 {
		t.Fatal(p)
	}
	var list apitypes.ListDramaProjectsResponse
	c.call("GET", base, "", "", false, 200, &list)
	if len(list.Items) != 1 || len(list.Items[0].Items) != len(p.Items) {
		t.Fatal("incomplete list")
	}
	c.call("DELETE", ip, "", "", true, 200, nil)
	c.call("DELETE", path, "", p.ETag, true, 412, nil)
	c.call("GET", path, "", "", false, 200, &p)
	c.call("DELETE", path, "", p.ETag, true, 200, nil)
	c.call("GET", path, "", "", false, 404, nil)
	var n int
	if e := v.Store().DB().QueryRow("SELECT COUNT(*) FROM drama_stage_items").Scan(&n); e != nil || n != 0 {
		t.Fatal(n, e)
	}
}

func TestM6DemoAndPack(t *testing.T) {
	v := m5Vault(t)
	svc := &vaultMockService{newMockService(), v}
	c := studioClient{t, httpapi.NewServer(svc, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})}
	var first, again apitypes.SeedDramaDemoResponse
	const seed = "drama/projects:seed-demo"
	c.call("POST", seed, "", "", true, 200, &first)
	c.call("POST", seed, "", "", true, 200, &again)
	if first.Reused || !again.Reused || first.Project.ID != again.Project.ID || len(first.Project.Items) != 7 || first.Project.Title != "《雨夜代号：深渊》Ep.01" {
		t.Fatal("demo seed or reuse")
	}
	p := first.Project
	for _, stage := range domain.DramaStages {
		if p.StageCounts[stage].Total == 0 {
			t.Fatalf("empty stage %s", stage)
		}
	}
	for _, it := range p.Items {
		if !strings.HasPrefix(it.SolutionRef, "promptrepo://official/") || len(it.CompiledOutput) < 20 || len(it.VariablesJSON) < 3 {
			t.Fatal(it)
		}
	}
	base := "drama/projects/" + p.ID
	for _, target := range []string{"eikona_scaena", "midjourney", "flux", "kling_seedance", "comfyui", "storyboard_csv", "production_markdown"} {
		var res apitypes.CompileExportResponse
		c.call("POST", base+":compile-export", `{"target":"`+target+`","item_ids":["`+p.Items[0].ID+`"]}`, "", false, 200, &res)
		if res.ItemCount != 1 || res.Warnings == nil || res.ProjectID != p.ID {
			t.Fatal(res)
		}
	}
	c.call("POST", base+":export-pack", "{}", "", false, 403, nil)
	c.call("POST", "packs:import", "", "", false, 403, nil)
	rec := c.call("POST", base+":export-pack", `{"name":"雨夜","license":"internal"}`, "", true, 200, nil)
	if !strings.Contains(rec.Header().Get("Content-Disposition"), ".weftpack") || rec.Header().Get("Content-Type") != "application/zip" {
		t.Fatal(rec.Header())
	}
	archive := rec.Body.Bytes()
	zr, e := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if e != nil {
		t.Fatal(e)
	}
	f, e := zr.Open("manifest.json")
	if e != nil {
		t.Fatal(e)
	}
	manifest, e := io.ReadAll(f)
	f.Close()
	if e != nil {
		t.Fatal(e)
	}
	assertNoHostPathLeak(t, "pack", string(manifest))
	var m pack.Manifest
	if e = json.Unmarshal(manifest, &m); e != nil {
		t.Fatal(e)
	}
	if m.Schema != pack.SchemaVersionV2 || m.PackMeta == nil || m.PackMeta.Name != "雨夜" || len(m.DramaProjects) != 1 || len(m.DramaStageItems) != 7 || len(m.Assets) != 4 || len(m.Collections) != 1 || len(zr.File) != 5 {
		t.Fatal("incorrect dependency closure", len(m.Assets), len(zr.File))
	}
	dest := m5Vault(t)
	target := studioClient{t, httpapi.NewServer(&vaultMockService{newMockService(), dest}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})}
	// Force collisions in both ID namespaces, then verify the card references resolve.
	victim := m.Assets[0]
	_, e = dest.Store().CreateAsset(t.Context(), domain.Asset{ID: victim.ID, Title: "occupied"}, domain.BlobMeta{SHA256: strings.Repeat("0", 64), MIME: "image/png", Size: 1})
	if e != nil {
		t.Fatal(e)
	}
	_, e = dest.CreateCollection(t.Context(), domain.Collection{ID: m.Collections[0].ID, Kind: domain.CollectionBoard, Name: "occupied"})
	if e != nil {
		t.Fatal(e)
	}
	dry := target.upload(archive, true)
	if !dry.DryRun || dry.ImportedItems != 7 || dry.ImportedProjects != 1 {
		t.Fatal(dry)
	}
	ps, e := dest.ListDramaProjects(t.Context())
	if e != nil || len(ps) != 0 {
		t.Fatal(ps, e)
	}
	full := target.upload(archive, false)
	if full.ImportedAssets != 4 || full.ImportedCollections != 1 || full.ImportedProjects != 1 || full.ImportedItems != 7 || full.Issues == nil {
		t.Fatal(full)
	}
	imported, e := dest.GetDramaProject(t.Context(), p.ID)
	if e != nil {
		t.Fatal(e)
	}
	for _, it := range imported.Items {
		if it.KitCollectionID != "" {
			if it.KitCollectionID == m.Collections[0].ID {
				t.Fatal("kit ID collision")
			}
			col, e := dest.GetCollection(t.Context(), it.KitCollectionID)
			if e != nil || len(col.Items) != 4 {
				t.Fatal(col, e)
			}
		}
		for _, id := range it.LinkedAssetIDs {
			if id == victim.ID {
				t.Fatal("asset ID collision")
			}
			if _, e := dest.GetAsset(t.Context(), id); e != nil {
				t.Fatal(e)
			}
		}
	}
}

func TestM6ImportV1AndExportPrivacy(t *testing.T) {
	v := m5Vault(t)
	c := studioClient{t, httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{DataDir: t.TempDir(), APIToken: "owner"})}
	asset, _, e := v.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: bytes.NewReader(makeVaultTestPNG(t, 32, 32, false)), Rights: domain.RightsUserPrivate})
	if e != nil {
		t.Fatal(e)
	}
	p, e := v.CreateDramaProject(t.Context(), domain.DramaProject{Title: "Private reference", Items: []domain.DramaStageItem{{Stage: "shot", Title: "shot", LinkedAssetIDs: []string{asset.ID}}}})
	if e != nil {
		t.Fatal(e)
	}
	for _, include := range []bool{false, true} {
		body := `{}`
		want := 0
		if include {
			body = `{"include_private":true}`
			want = 1
		}
		rec := c.call("POST", "drama/projects/"+p.ID+":export-pack", body, "", true, 200, nil)
		zr, e := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len()))
		if e != nil {
			t.Fatal(e)
		}
		f, e := zr.Open("manifest.json")
		if e != nil {
			t.Fatal(e)
		}
		var m pack.Manifest
		e = json.NewDecoder(f).Decode(&m)
		f.Close()
		if e != nil || len(m.DramaStageItems) != 1 || len(m.DramaStageItems[0].LinkedAssetIDs) != want || len(m.Assets) != want || len(zr.File) != 1+want {
			t.Fatal("private dependency selection", include, e)
		}
	}
	pk, e := pack.NewPackerFromService(v)
	if e != nil {
		t.Fatal(e)
	}
	var archive bytes.Buffer
	if _, e = pk.ExportToWriter(t.Context(), &archive, pack.ExportOptions{IncludePrivate: true}); e != nil {
		t.Fatal(e)
	}
	res := c.upload(archive.Bytes(), false)
	if res.Schema != pack.SchemaVersion || res.DeduplicatedAssets != 1 || res.ImportedProjects != 0 {
		t.Fatal(res)
	}
}

func TestM6MarketAndAnalytics(t *testing.T) {
	v := m5Vault(t)
	dir := t.TempDir()
	c := studioClient{t, httpapi.NewServer(&vaultMockService{newMockService(), v}, httpapi.Options{DataDir: dir, APIToken: "owner"})}
	var cat apitypes.RemoteCatalogResponse
	const market = "remotes/builtin-weft-market"
	c.call("GET", market+"/catalog", "", "", false, 200, &cat)
	if !cat.Source.Builtin || len(cat.Items) != 6 {
		t.Fatal(cat.Source)
	}
	c.call("POST", market+":sync", "{}", "", false, 403, nil)
	var sync apitypes.SyncRemoteSourceResponse
	c.call("POST", market+":sync", "{}", "", true, 200, &sync)
	if sync.Source.LastSyncAt == "" || !sync.Synced {
		t.Fatal(sync)
	}
	for _, bad := range []string{`{"kind":"git","url":"-u"}`, `{"kind":"git","url":"file:///tmp/template"}`, `{"kind":"registry_http","url":"http://10.0.0.1"}`} {
		c.call("POST", "remotes", bad, "", true, 400, nil)
	}
	var remote apitypes.RemoteSourceDTO
	credential := strings.Repeat("synthetic", 3)
	request, _ := json.Marshal(apitypes.CreateRemoteSourceRequest{Name: "Feed", URL: "https://example.org/catalog", Kind: "registry_http", AuthMode: "header", Token: credential})
	rec := c.call("POST", "remotes", string(request), "", true, 201, &remote)
	if !remote.HasToken || strings.Contains(rec.Body.String(), credential) {
		t.Fatal("credential exposure")
	}
	f, e := os.Stat(filepath.Join(dir, "remote_credentials.json"))
	if e != nil || f.Mode().Perm() != 0600 {
		t.Fatal(f, e)
	}
	listed := c.call("GET", "remotes", "", "", false, 200, nil)
	if strings.Contains(listed.Body.String(), credential) {
		t.Fatal("list credential exposure")
	}
	var res apitypes.InstallRemoteItemResponse
	c.call("POST", market+":install", `{"item_id":"`+cat.Items[0].ID+`","create_drama_project":true}`, "", true, 200, &res)
	if !res.Installed || res.DramaProjectID == "" {
		t.Fatal(res)
	}
	var p apitypes.DramaProjectDTO
	c.call("GET", "drama/projects/"+res.DramaProjectID, "", "", false, 200, &p)
	if len(p.Items) != cat.Items[0].RolesCount || p.Genre != "vertical_short" {
		t.Fatal(p)
	}
	var installedCat apitypes.RemoteCatalogResponse
	c.call("GET", market+"/catalog", "", "", false, 200, &installedCat)
	if !installedCat.Items[0].Installed {
		t.Fatal("installed project missing from catalog state")
	}
	var sample apitypes.SeedSamplesResponse
	c.call("POST", "vault/samples:seed", "", "", true, 200, &sample)
	now := time.Now().UTC()
	for i, when := range []time.Time{now, now.AddDate(0, 0, -13), now.AddDate(0, 0, -20)} {
		_, e := v.Store().DB().Exec(`INSERT INTO render_evidence(id,output_asset_id,solution_ref,role,locale,template_digest,variables_redacted_json,variables_digest,qa_status,created_at) VALUES(?,?,?,'main','en','digest','{}','digest','approved',?)`, string(rune('a'+i)), sample.CreatedAssets[0].ID, "promptrepo://official/video/kit@1.0.0", when.Format(time.RFC3339Nano))
		if e != nil {
			t.Fatal(e)
		}
	}
	var a apitypes.OverviewAnalyticsResponse
	c.call("GET", "analytics/overview?repo_id=official", "", "", false, 200, &a)
	if a.ActiveProject == nil || a.ActiveProject.ID != p.ID || a.Summary.DramaCompletionPct != 100 || a.Summary.RemoteSourceCount != 2 || a.Summary.RemotePackCount != 6 || a.Summary.VaultAssetCount != 8 || a.VaultQA.Approved != 7 || a.Summary.EvidenceCount != 3 || len(a.EvidenceTrend) != 14 || a.EvidenceTrend[0].Total != 1 || a.EvidenceTrend[13].Approved != 1 || a.EvidenceTrend[13].Date != now.Format(time.DateOnly) || a.TemplateCategories == nil || a.VaultSpectrum == nil {
		t.Fatal(a)
	}
	c.call("DELETE", "remotes/"+remote.ID, "", "", true, 200, nil)
	raw, e := os.ReadFile(filepath.Join(dir, "remote_credentials.json"))
	if e != nil || bytes.Contains(raw, []byte(credential)) {
		t.Fatal("credential removal")
	}
}

func TestM6SolutionFork(t *testing.T) {
	reg := registry.NewAdapter(registry.LookupOptions{})
	if found, _ := reg.CheckAvailability(); !found {
		t.Skip("template-registry unavailable")
	}
	dir := t.TempDir()
	svc, e := kernel.NewService(kernel.ServiceConfig{DataDir: dir, Registry: reg, DisableWatch: true, Vault: m5Vault(t)})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	srcRoot, dstRoot := t.TempDir(), t.TempDir()
	for id, root := range map[string]string{"original": srcRoot, "destination": dstRoot} {
		if _, e := svc.RegisterTrustedLocalRepo(t.Context(), root, kernel.RegisterRepoInput{ID: id, Scaffold: true}); e != nil {
			t.Fatal(e)
		}
	}
	src, _, e := svc.CreateSolution(t.Context(), kernel.CreateSolutionInput{RepoID: "original", Package: "image", ID: "source-beta", Title: "Source", Summary: "source prompt"})
	if e != nil {
		t.Fatal(e)
	}
	c := studioClient{t, httpapi.NewServer(svc, httpapi.Options{DataDir: dir, APIToken: "owner"})}
	const path = "repos/original/solutions/image/source-beta:fork"
	c.call("POST", path, "{}", "", false, 403, nil)
	c.call("POST", path, `{"new_id":"../escape"}`, "", true, 400, nil)
	outside := t.TempDir()
	if e := os.MkdirAll(filepath.Join(dstRoot, "solutions"), 0755); e != nil {
		t.Fatal(e)
	}
	if e := os.Symlink(outside, filepath.Join(dstRoot, "solutions", "linked")); e != nil {
		t.Fatal(e)
	}
	c.call("POST", path, `{"target_repo_id":"destination","new_package":"linked","new_id":"denied-beta"}`, "", true, 403, nil)
	var fork apitypes.ForkSolutionResponse
	body := `{"target_repo_id":"destination","new_id":"copy-beta","title":"Copied"}`
	c.call("POST", path, body, "", true, 201, &fork)
	c.call("POST", path, body, "", true, 409, nil)
	v := svc.Vault()
	var feedItems = []apitypes.RemoteCatalogItemDTO{{ID: "sample", Title: "Source", Name: "Source", SolutionRef: src.Key.Ref(src.Version)}}
	feed, _ := json.Marshal(feedItems)
	remote, err := v.CreateRemoteSource(t.Context(), domain.RemoteSource{Name: "Sample", Kind: "registry_http", URL: "https://example.org/catalog", CachedCatalogJSON: feed})
	if err != nil {
		t.Fatal(err)
	}
	var installed apitypes.InstallRemoteItemResponse
	c.call("POST", "remotes/"+remote.ID+":install", `{"item_id":"sample","new_id":"installed-beta","target_repo_id":"destination"}`, "", true, 200, &installed)
	if !installed.Installed || installed.Kind != "solution" || installed.RepoID != "destination" {
		t.Fatal(installed)
	}
	k := domain.SolutionKey{Repo: "destination", Package: "image", ID: "copy-beta"}
	copy, e := svc.GetSolution(t.Context(), k)
	if e != nil || fork.SolutionRef != k.Ref(src.Version) || copy.Locales["en"].Title != "Copied" || len(copy.Roles) != 1 || copy.Roles[0].Contract == nil {
		t.Fatal(copy, e)
	}
	prompt := func(root, id string) []byte {
		b, e := os.ReadFile(filepath.Join(root, "solutions", "image", id, "prompts/main.en.md"))
		if e != nil {
			t.Fatal(e)
		}
		return b
	}
	if !slices.Equal(prompt(srcRoot, "source-beta"), prompt(dstRoot, "copy-beta")) {
		t.Fatal("prompt changed")
	}
}

func TestM6OfficialDemoBindings(t *testing.T) {
	root := os.Getenv("WEFT_TEST_OFFICIAL_REPO")
	if root == "" {
		t.Skip("set WEFT_TEST_OFFICIAL_REPO to check the upstream templates")
	}
	svc, e := kernel.NewService(kernel.ServiceConfig{DataDir: t.TempDir(), DisableWatch: true})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	if _, e = svc.RegisterTrustedLocalRepo(t.Context(), root, kernel.RegisterRepoInput{ID: "official"}); e != nil {
		t.Fatal(e)
	}
	for _, it := range drama.Demo(domain.Collection{}).Items {
		key, version, e := remotes.ParseSolutionRef(it.SolutionRef)
		if e != nil {
			t.Fatal(e)
		}
		sol, e := svc.GetSolution(t.Context(), key)
		if e != nil || sol.Version != version {
			t.Fatal(key, version, e)
		}
		var vars map[string]any
		if e = json.Unmarshal(it.VariablesJSON, &vars); e != nil {
			t.Fatal(e)
		}
		res, e := svc.Preview(t.Context(), kernel.PreviewInput{Key: key, Role: it.Role, Locale: it.Locale, Variables: vars})
		if e != nil || !res.Ready || res.Rendered == "" {
			t.Errorf("%s %s: %v issues=%v", key.ID, it.Role, e, res.Issues)
		}
	}
}
