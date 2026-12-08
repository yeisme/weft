package deploy_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/deploy"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func setupTestVault(t *testing.T) (string, *ingest.Service, *agent.Credentials, *events.Hub, domain.CreatorProject) {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	creds := agent.NewCredentials(dir)

	svg := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="#F7F5F1"/><circle cx="40" cy="40" r="24" fill="#D95D39"/></svg>`
	a, _, err := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "mark.svg",
		Reader:       strings.NewReader(svg),
		Title:        "Swiss Mark",
		Summary:      "Geometric vector mark",
		Stage:        domain.StageMonetized,
		Rights:       domain.RightsLicensed,
	})
	if err != nil {
		t.Fatal(err)
	}
	_, _ = vaultSvc.Store().UpsertTranslation(ctx, domain.ContentTranslation{
		EntityType: "asset", EntityID: a.ID, Locale: "zh-CN",
		Title: "瑞士几何印记", Summary: "矢量几何印记参考", ProviderMode: "manual",
	})
	proj, err := vaultSvc.Store().CreateProject(ctx, domain.CreatorProject{
		Slug:         "swiss-kit",
		Title:        "Swiss Design Kit",
		Summary:      "Warm paper design pack",
		Stage:        domain.ProjectMonetized,
		MarkdownDoc:  "# Notes\n- Emblem: " + domain.FormatAssetRef("Swiss Mark", a.ID) + "\n- Task: @[Check spacing](weft://task/tsk_demo1)\n",
		CoverAssetID: a.ID,
		LicenseTier:  domain.LicenseCommercial,
		PriceCents:   4900,
		Currency:     "USD",
		Tags:         []string{"swiss", "design"},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = vaultSvc.Store().LinkProjectAsset(ctx, proj.ID, a.ID, domain.RolePackItem, 0)
	_, _ = vaultSvc.Store().UpsertTranslation(ctx, domain.ContentTranslation{
		EntityType: "project", EntityID: proj.ID, Locale: "zh-CN",
		Title: "瑞士设计工具包", Summary: "暖纸风格精选设计包",
		MarkdownDoc: "# 说明\n- 印记：" + domain.FormatAssetRef("瑞士几何印记", a.ID), ProviderMode: "manual",
	})
	return dir, vaultSvc, creds, hub, proj
}

func TestVercelConnectDeployAndShowcaseBackfill(t *testing.T) {
	ctx := context.Background()
	dir, vaultSvc, creds, hub, proj := setupTestVault(t)
	sub, _ := hub.Subscribe(ctx, 0)
	defer sub.Cancel()

	const secretToken = "vcp_test_secret_token_do_not_leak_98765"
	var gotDeployTeam string
	var gotFiles int

	mockVercel := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+secretToken {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"error":{"message":"invalid token"}}`))
			return
		}
		switch r.URL.Path {
		case "/v2/user":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"user": map[string]any{"id": "usr_1", "username": "weftcreator", "name": "Weft Creator"},
			})
		case "/v2/teams":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"teams": []map[string]any{{"id": "team_studio", "slug": "studio", "name": "Weft Studio Team"}},
			})
		case "/v13/deployments":
			gotDeployTeam = r.URL.Query().Get("teamId")
			var payload struct {
				Name  string `json:"name"`
				Files []struct {
					File     string `json:"file"`
					Encoding string `json:"encoding"`
				} `json:"files"`
			}
			_ = json.NewDecoder(r.Body).Decode(&payload)
			gotFiles = len(payload.Files)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id":           "dpl_123",
				"url":          payload.Name + ".vercel.app",
				"inspectorUrl": "https://vercel.com/studio/" + payload.Name + "/dpl_123",
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockVercel.Close()

	eng := deploy.NewEngine(deploy.Config{
		Store:         vaultSvc.Store(),
		Vault:         vaultSvc,
		Creds:         creds,
		Hub:           hub,
		DataDir:       dir,
		HTTPClient:    mockVercel.Client(),
		VercelAPIBase: mockVercel.URL,
		LookPath:      func(string) (string, error) { return "", os.ErrNotExist },
		UserHomeDir:   func() (string, error) { return dir, nil },
		UserConfigDir: func() (string, error) { return dir, nil },
		Getenv:        func(string) string { return "" },
	})

	// 1. Initially disconnected, CLI missing fallback works cleanly
	providers := eng.ListProviders(ctx)
	if len(providers) != 2 || providers[0].Connected || providers[0].AuthSource != "none" {
		t.Fatalf("initial providers = %+v", providers)
	}
	cliResp, err := eng.StartCLILogin(ctx, "vercel")
	if err != nil || cliResp.Started || cliResp.CLIInstalled || cliResp.Status != "cli_missing" {
		t.Fatalf("cli-login missing fallback = (%+v, %v)", cliResp, err)
	}

	// 2. Connect via token -> verifies /v2/user + /v2/teams, stores in 0600 credentials
	st, err := eng.ConnectProvider(ctx, "vercel", secretToken, "team_studio")
	if err != nil {
		t.Fatalf("ConnectProvider(vercel): %v", err)
	}
	if !st.Connected || st.AuthSource != "token" || st.AccountLabel != "weftcreator" || st.SelectedAccountID != "team_studio" || len(st.Accounts) != 2 {
		t.Fatalf("unexpected vercel status: %+v", st)
	}
	// Verify token never leaks in JSON DTO
	rawStatus, _ := json.Marshal(st)
	if strings.Contains(string(rawStatus), secretToken) {
		t.Fatalf("plaintext Vercel token leaked in status DTO!")
	}
	// Verify 0600 file permissions on provider_credentials.json
	credInfo, err := os.Stat(filepath.Join(dir, "provider_credentials.json"))
	if err != nil || credInfo.Mode().Perm() != 0o600 {
		t.Fatalf("provider_credentials.json mode = %v err=%v", credInfo, err)
	}

	// 3. Run 1-click project deploy -> verifies Vercel v13 upload, SSE progress, DB row, and showcase_url backfill!
	dep, err := eng.Run(ctx, apitypes.DeployRunRequest{
		Provider:   "vercel",
		TargetKind: "project",
		ProjectID:  proj.ID,
		SiteName:   "swiss-kit-demo",
		Locale:     "bilingual",
	})
	if err != nil {
		t.Fatalf("Run(vercel): %v", err)
	}
	if dep.Status != domain.DeployReady || dep.URL != "https://swiss-kit-demo.vercel.app" || gotDeployTeam != "team_studio" || gotFiles < 2 {
		t.Fatalf("unexpected deploy result: dep=%+v team=%q files=%d", dep, gotDeployTeam, gotFiles)
	}
	updatedProj, err := vaultSvc.Store().GetProject(ctx, proj.ID)
	if err != nil || updatedProj.ShowcaseURL != "https://swiss-kit-demo.vercel.app" {
		t.Fatalf("expected showcase_url backfill, got %q err=%v", updatedProj.ShowcaseURL, err)
	}

	// Verify SSE deploy.progress event emitted
	gotDeploySSE := false
	deadline := time.After(300 * time.Millisecond)
	for !gotDeploySSE {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventDeployProgress {
				if strings.Contains(string(ev.Data), secretToken) {
					t.Fatal("plaintext token leaked into deploy.progress SSE!")
				}
				gotDeploySSE = true
			}
		case <-deadline:
			t.Fatal("timed out waiting for deploy.progress SSE event")
		}
	}

	// 4. Disconnect removes stored token
	disc, err := eng.DisconnectProvider("vercel")
	if err != nil || !disc.Disconnected {
		t.Fatalf("DisconnectProvider: %+v %v", disc, err)
	}
	hasTok, _ := creds.HasToken(deploy.CredKeyVercel)
	if hasTok {
		t.Fatal("expected vercel token deleted from credential store")
	}
}

func TestCloudflareConnectDeployAndCLIAuthDetection(t *testing.T) {
	ctx := context.Background()
	dir, vaultSvc, creds, hub, proj := setupTestVault(t)
	const cfToken = "cf_secret_api_token_xyz_12345"
	var createdProj, uploadedDeploy bool

	mockCF := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+cfToken {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"success":false}`))
			return
		}
		switch r.URL.Path {
		case "/client/v4/user/tokens/verify":
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]any{"id": "tok_1", "status": "active"}})
		case "/client/v4/accounts":
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": []map[string]any{{"id": "acc_cf_42", "name": "Creator Cloudflare"}}})
		case "/client/v4/accounts/acc_cf_42/pages/projects":
			createdProj = true
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]any{"name": "weft-cf-site"}})
		case "/client/v4/accounts/acc_cf_42/pages/projects/weft-cf-site/deployments":
			uploadedDeploy = true
			if err := r.ParseMultipartForm(8 << 20); err != nil {
				t.Errorf("ParseMultipartForm: %v", err)
			}
			if r.FormValue("manifest") == "" {
				t.Errorf("expected Cloudflare Pages manifest form field")
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]any{"id": "cfd_9", "url": "https://weft-cf-site.pages.dev"}})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockCF.Close()

	// Seed a fake wrangler CLI auth file in temp home dir to verify local CLI session detection.
	wranglerCfg := filepath.Join(dir, ".wrangler", "config", "default.toml")
	_ = os.MkdirAll(filepath.Dir(wranglerCfg), 0o700)
	_ = os.WriteFile(wranglerCfg, []byte("oauth_token = \"local_cli_oauth_demo\"\n"), 0o600)

	eng := deploy.NewEngine(deploy.Config{
		Store:             vaultSvc.Store(),
		Vault:             vaultSvc,
		Creds:             creds,
		Hub:               hub,
		DataDir:           dir,
		HTTPClient:        mockCF.Client(),
		CloudflareAPIBase: mockCF.URL,
		LookPath:          func(string) (string, error) { return "", os.ErrNotExist },
		UserHomeDir:       func() (string, error) { return dir, nil },
		UserConfigDir:     func() (string, error) { return dir, nil },
		Getenv:            func(string) string { return "" },
	})

	// Local CLI session detected without leaking token
	provs := eng.ListProviders(ctx)
	if !provs[1].Connected || provs[1].AuthSource != "cli" {
		t.Fatalf("expected cloudflare cli auth detected, got %+v", provs[1])
	}
	rawProvs, _ := json.Marshal(provs)
	if strings.Contains(string(rawProvs), "local_cli_oauth_demo") {
		t.Fatal("wrangler oauth token leaked in provider status!")
	}

	// Connect via API token overrides CLI with explicit token + accounts
	st, err := eng.ConnectProvider(ctx, "cloudflare", cfToken, "")
	if err != nil {
		t.Fatalf("ConnectProvider(cloudflare): %v", err)
	}
	if !st.Connected || st.AuthSource != "token" || st.SelectedAccountID != "acc_cf_42" || st.AccountLabel != "Creator Cloudflare" {
		t.Fatalf("unexpected cf status: %+v", st)
	}

	dep, err := eng.Run(ctx, apitypes.DeployRunRequest{
		Provider:   "cloudflare",
		TargetKind: "project",
		ProjectID:  proj.ID,
		SiteName:   "weft-cf-site",
		Locale:     "bilingual",
	})
	if err != nil {
		t.Fatalf("Run(cloudflare): %v", err)
	}
	if !createdProj || !uploadedDeploy || dep.Status != domain.DeployReady || dep.URL != "https://weft-cf-site.pages.dev" {
		t.Fatalf("unexpected cf deploy: created=%v uploaded=%v dep=%+v", createdProj, uploadedDeploy, dep)
	}
	updatedProj, _ := vaultSvc.Store().GetProject(ctx, proj.ID)
	if updatedProj.ShowcaseURL != "https://weft-cf-site.pages.dev" {
		t.Fatalf("expected Cloudflare showcase_url backfill, got %q", updatedProj.ShowcaseURL)
	}
}

func TestOfflineBundleZipHubAndProjectInvariants(t *testing.T) {
	ctx := context.Background()
	dir, vaultSvc, creds, hub, proj := setupTestVault(t)
	eng := deploy.NewEngine(deploy.Config{
		Store:         vaultSvc.Store(),
		Vault:         vaultSvc,
		Creds:         creds,
		Hub:           hub,
		DataDir:       dir,
		LookPath:      func(string) (string, error) { return "", os.ErrNotExist },
		UserHomeDir:   func() (string, error) { return dir, nil },
		UserConfigDir: func() (string, error) { return dir, nil },
		Getenv:        func(string) string { return "" },
	})

	checkZip := func(name string, opts deploy.BundleOptions, wantSnippets []string) {
		t.Helper()
		fname, raw, _, err := eng.BuildDeployZip(ctx, opts)
		if err != nil || !strings.HasSuffix(fname, ".zip") || len(raw) == 0 {
			t.Fatalf("%s BuildDeployZip: fname=%q len=%d err=%v", name, fname, len(raw), err)
		}
		zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
		if err != nil {
			t.Fatalf("%s invalid zip: %v", name, err)
		}
		files := map[string]string{}
		for _, f := range zr.File {
			rc, _ := f.Open()
			b, _ := io.ReadAll(rc)
			_ = rc.Close()
			files[f.Name] = string(b)
		}
		for _, reqFile := range []string{"index.html", "vercel.json", "wrangler.toml", "README.deploy.md"} {
			if files[reqFile] == "" {
				t.Fatalf("%s missing required zip entry %q", name, reqFile)
			}
		}
		html := files["index.html"]
		for _, forbidden := range []string{"allow-same-origin", "<script", "/Users/", "weft://asset/", "weft://task/"} {
			if strings.Contains(html, forbidden) {
				t.Fatalf("%s index.html contains forbidden substring %q", name, forbidden)
			}
		}
		if strings.Contains(files["vercel.json"], "allow-same-origin") {
			t.Fatalf("%s vercel.json contains allow-same-origin", name)
		}
		for _, want := range wantSnippets {
			if !strings.Contains(html, want) {
				t.Fatalf("%s index.html missing expected snippet %q", name, want)
			}
		}
	}

	checkZip("hub", deploy.BundleOptions{TargetKind: domain.DeployTargetHub, Locale: "bilingual"}, []string{
		"weft-lang-zh", "weft-lang-en", "hub-filter-monetized", "瑞士设计工具包", "Swiss Design Kit",
	})
	checkZip("project", deploy.BundleOptions{TargetKind: domain.DeployTargetProject, ProjectID: proj.ID, Locale: "bilingual"}, []string{
		"weft-lang-zh", "weft-lang-en", "瑞士设计工具包", "Swiss Design Kit", "Check spacing",
	})

	// Run offline bundle deployment records history cleanly without any cloud credentials
	dep, err := eng.Run(ctx, apitypes.DeployRunRequest{
		Provider:   "bundle",
		TargetKind: "hub",
		Locale:     "bilingual",
	})
	if err != nil || dep.Status != domain.DeployReady || dep.Provider != domain.DeployProviderBundle {
		t.Fatalf("offline bundle Run = (%+v, %v)", dep, err)
	}
	hist, err := vaultSvc.Store().ListDeployments(ctx, 10)
	if err != nil || len(hist) != 1 || hist[0].ID != dep.ID {
		t.Fatalf("ListDeployments = (%+v, %v)", hist, err)
	}
}
