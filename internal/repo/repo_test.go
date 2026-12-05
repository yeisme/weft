package repo

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/promptrepo"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/registry"
)

const officialRepoDir = "/Users/yeisme/workspace/yeisme-agent-templates/data/yeisme-prompt-templates"

func requireOfficialRepo(t *testing.T) {
	t.Helper()
	info, err := os.Stat(filepath.Join(officialRepoDir, "catalog.json"))
	if err != nil || info.IsDir() {
		t.Skipf("official repository not present at %s", officialRepoDir)
	}
}

func TestLoadOfficialRepoStrict(t *testing.T) {
	requireOfficialRepo(t)
	ctx := context.Background()

	syncRes, err := LoadCatalogStrict(ctx, "official", officialRepoDir)
	if err != nil {
		t.Fatalf("LoadCatalogStrict failed: %v", err)
	}
	if len(syncRes.Catalog.Solutions) < 104 {
		t.Fatalf("expected at least 104 official solutions, got %d", len(syncRes.Catalog.Solutions))
	}

	// Register into an isolated Store and verify Reader operations.
	dataDir := t.TempDir()
	reg := registry.NewAdapter(registry.LookupOptions{})
	store, err := NewStore(StoreConfig{DataDir: dataDir, Registry: reg})
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	summary, err := store.RegisterTrustedLocal(ctx, officialRepoDir, RegisterInput{ID: "official"})
	if err != nil {
		t.Fatalf("RegisterTrustedLocal: %v", err)
	}
	summaryJSON, _ := json.Marshal(summary)
	if strings.Contains(string(summaryJSON), officialRepoDir) || strings.Contains(string(summaryJSON), "/Users/") {
		t.Fatalf("RepoSummary leaked host path: %s", string(summaryJSON))
	}

	reader := NewReader(store, reg)
	page, err := reader.ListSolutions(ctx, "official", ListQuery{})
	if err != nil {
		t.Fatalf("ListSolutions: %v", err)
	}
	if page.Total < 104 || len(page.Items) != page.Total {
		t.Fatalf("unexpected page: total=%d len=%d", page.Total, len(page.Items))
	}

	// Hydrate solution with realtexture_recipe extension + contract + mirror.
	rtSol, err := reader.GetSolution(ctx, domain.SolutionKey{Repo: "official", Package: "image", ID: "eikona-human-realtexture"})
	if err != nil {
		t.Fatalf("GetSolution(eikona-human-realtexture): %v", err)
	}
	if _, ok := rtSol.Extensions["realtexture_recipe"]; !ok {
		t.Fatalf("expected realtexture_recipe extension block, got keys: %v", rtSol.Extensions)
	}
	if rtSol.Revision.Merkle == "" || !strings.HasPrefix(rtSol.Revision.Value, "rev:") {
		t.Fatalf("expected Merkle revision, got %+v", rtSol.Revision)
	}
	if len(rtSol.Roles) == 0 || rtSol.Roles[0].Contract == nil {
		t.Fatalf("expected hydrated role with contract, got %+v", rtSol.Roles)
	}
	if !rtSol.Roles[0].Contract.DigestFresh {
		t.Errorf("expected DigestFresh=true for official unmodified solution, got false")
	}

	// Hydrate solution with refsheet_spec extension.
	refSol, err := reader.GetSolution(ctx, domain.SolutionKey{Repo: "official", Package: "image", ID: "yunwan-character-refsheet"})
	if err != nil {
		t.Fatalf("GetSolution(yunwan-character-refsheet): %v", err)
	}
	if _, ok := refSol.Extensions["refsheet_spec"]; !ok {
		t.Fatalf("expected refsheet_spec extension block, got keys: %v", refSol.Extensions)
	}

	// Hydrate solution with fixtures and tutorials.
	resSol, err := reader.GetSolution(ctx, domain.SolutionKey{Repo: "official", Package: "research", ID: "evidence-research-brief"})
	if err != nil {
		t.Fatalf("GetSolution(evidence-research-brief): %v", err)
	}
	if len(resSol.Roles) == 0 {
		t.Fatal("expected at least 1 role for evidence-research-brief")
	}
	if resSol.Roles[0].Fixtures.Total == 0 {
		t.Errorf("expected discovered fixtures for evidence-research-brief, got 0")
	}
	if len(resSol.Roles[0].Tutorials) == 0 {
		t.Errorf("expected discovered tutorials for evidence-research-brief, got 0")
	}

	// Multi-role solution with legacy registered zh-CN templates.
	multiSol, err := reader.GetSolution(ctx, domain.SolutionKey{Repo: "official", Package: "audio", ID: "podcast-narration"})
	if err != nil {
		t.Fatalf("GetSolution(podcast-narration): %v", err)
	}
	if len(multiSol.Roles) < 2 {
		t.Fatalf("expected >=2 roles for podcast-narration, got %d", len(multiSol.Roles))
	}
	var sawLegacyZH bool
	for _, r := range multiSol.Roles {
		if r.Mirror.State == domain.MirrorLegacyRegisteredZH {
			sawLegacyZH = true
		}
	}
	if !sawLegacyZH {
		t.Errorf("expected legacy_registered_zh mirror state on podcast-narration, roles=%+v", multiSol.Roles)
	}

	// Verify ZERO host absolute paths in hydrated solutions.
	for _, s := range []domain.Solution{rtSol, refSol, resSol, multiSol} {
		raw, _ := json.Marshal(s)
		if strings.Contains(string(raw), officialRepoDir) || strings.Contains(string(raw), "/Users/") {
			t.Errorf("Solution %s/%s leaked host absolute path", s.Key.Package, s.Key.ID)
		}
	}

	// Verify all 104 listed solution summaries are free of host absolute paths.
	listJSON, _ := json.Marshal(page.Items)
	if strings.Contains(string(listJSON), officialRepoDir) || strings.Contains(string(listJSON), "/Users/") {
		t.Fatalf("ListSolutions output leaked host absolute path")
	}

	// Verify CheckRepo runs both template-registry catalog validate and consumer strict decode.
	if found, _ := reg.CheckAvailability(); found {
		chk, err := reader.CheckRepo(ctx, "official")
		if err != nil {
			t.Fatalf("CheckRepo: %v", err)
		}
		if !chk.OK || !chk.CatalogValidate.OK || !chk.ConsumerStrict.OK {
			t.Fatalf("CheckRepo failed: %+v", chk)
		}
		chkJSON, _ := json.Marshal(chk)
		if strings.Contains(string(chkJSON), officialRepoDir) {
			t.Fatalf("CheckResult leaked host path: %s", string(chkJSON))
		}
	}
}

func TestDynamicFacetsIncludesDesignGraphBeta(t *testing.T) {
	requireOfficialRepo(t)
	ctx := context.Background()

	syncRes, err := LoadCatalogStrict(ctx, "official", officialRepoDir)
	if err != nil {
		t.Fatalf("LoadCatalogStrict: %v", err)
	}
	facets := AggregateFacets(syncRes.Catalog)

	hasBucket := func(buckets []domain.FacetBucket, want string) bool {
		for _, b := range buckets {
			if b.Value == want && b.Count > 0 {
				return true
			}
		}
		return false
	}

	if !hasBucket(facets.Categories, "design") {
		t.Errorf("expected dynamic category facet 'design', got %+v", facets.Categories)
	}
	if !hasBucket(facets.Categories, "graph") {
		t.Errorf("expected dynamic category facet 'graph', got %+v", facets.Categories)
	}
	if !hasBucket(facets.Maturities, "beta") {
		t.Errorf("expected dynamic maturity facet 'beta', got %+v", facets.Maturities)
	}
	if !hasBucket(facets.Maturities, "exploratory") {
		t.Errorf("expected dynamic maturity facet 'exploratory', got %+v", facets.Maturities)
	}
}

func TestPromptRenderMatchesConsumer(t *testing.T) {
	inputs := []promptrepo.InputDefinition{
		{Name: "subject", Type: promptrepo.InputTypeString, Required: true},
		{Name: "style", Type: promptrepo.InputTypeEnum, Required: false, Default: "cinematic", Enum: []any{"cinematic", "editorial"}},
		{Name: "count", Type: promptrepo.InputTypeInteger, Required: false, Default: 2},
	}

	// 1. Single-pass rendering with ZERO double-expansion and ZERO ${var} substitution.
	tmpl := "Subject: {{subject}}\nStyle: {{style}}\nCount: {{count}}\nLiteral: ${subject} and literal dollars"
	values := map[string]any{
		"subject": "hero with {{style}} and ${count}",
	}
	got, err := RenderTemplateBody(tmpl, inputs, values)
	if err != nil {
		t.Fatalf("RenderTemplateBody: %v", err)
	}
	wantConsumer, err := promptrepo.RenderTemplate(promptrepo.RenderRequest{
		Template: tmpl,
		Inputs:   inputs,
		Values:   values,
	})
	if err != nil {
		t.Fatalf("promptrepo.RenderTemplate: %v", err)
	}
	if !got.Ready || got.Rendered != wantConsumer.RenderedBody {
		t.Fatalf("preview diverged from consumer:\ngot:  %q (ready=%v)\nwant: %q (ready=%v)", got.Rendered, got.Ready, wantConsumer.RenderedBody, wantConsumer.Ready)
	}
	// Confirm zero double-expansion and zero ${var} replacement!
	if !strings.Contains(got.Rendered, "Subject: hero with {{style}} and ${count}") {
		t.Fatalf("double-expansion detected in rendered output: %q", got.Rendered)
	}
	if !strings.Contains(got.Rendered, "Literal: ${subject}") {
		t.Fatalf("unexpected ${var} substitution in rendered output: %q", got.Rendered)
	}

	// 2. Missing required input + invalid enum value -> Ready=false with exact consumer diagnostics.
	badRes, err := RenderTemplateBody(tmpl, inputs, map[string]any{"style": "watercolor"})
	if err != nil {
		t.Fatalf("RenderTemplateBody bad values: %v", err)
	}
	if badRes.Ready {
		t.Fatal("expected Ready=false for missing required input and invalid enum")
	}
	if !slices.Contains(badRes.Missing, "subject") {
		t.Errorf("expected 'subject' in Missing, got %v", badRes.Missing)
	}
	if len(badRes.Issues) < 2 {
		t.Errorf("expected >=2 issues (missing subject + invalid enum), got %+v", badRes.Issues)
	}
}

func TestConsistencyDetection(t *testing.T) {
	body := "Hello {{subject}}, tone={{tone}}, undeclared={{secret_hint}}, ignore=${not_a_var}."
	contract := &domain.ContractView{
		Role:   "main",
		Locale: "en",
		Inputs: []domain.InputSpec{
			{Name: "subject", Type: domain.InputTypeString, Required: true},
			{Name: "tone", Type: domain.InputTypeEnum, Enum: []any{}}, // invalid: empty enum
			{Name: "unused_field", Type: domain.InputTypeInteger},
			{Name: "api_key", Type: domain.InputTypeString, Sensitive: true, Sensitivity: "sensitive", Default: "bad"}, // invalid: sensitive with default
		},
	}

	c := ComputeConsistency(body, contract)

	// Confirm ${not_a_var} is NOT in Used or Undeclared!
	if slices.Contains(c.Used, "not_a_var") || slices.Contains(c.Undeclared, "not_a_var") {
		t.Fatalf("${var} must never be treated as placeholder: %+v", c)
	}
	if !slices.Equal(c.Undeclared, []string{"secret_hint"}) {
		t.Errorf("Undeclared = %v, want [secret_hint]", c.Undeclared)
	}
	if !slices.Equal(c.Unused, []string{"api_key", "unused_field"}) {
		t.Errorf("Unused = %v, want [api_key unused_field]", c.Unused)
	}
	if len(c.TypeWarnings) < 2 {
		t.Errorf("expected >=2 type warnings (empty enum + sensitive default), got %v", c.TypeWarnings)
	}
}

func TestRepoStoreAllowlistAndAtomicSave(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	allowedBase := t.TempDir()
	repoDir := filepath.Join(allowedBase, "my-templates")
	if err := os.MkdirAll(repoDir, 0o755); err != nil {
		t.Fatal(err)
	}
	repoMeta := `{"schema_version":"promptrepo.repository.v0.1","id":"team-repo","name":"Team Templates","default_locale":"en","taxonomy_version":"v1"}`
	if err := os.WriteFile(filepath.Join(repoDir, "repository.json"), []byte(repoMeta), 0o644); err != nil {
		t.Fatal(err)
	}

	store, err := NewStore(StoreConfig{
		DataDir:      dataDir,
		AllowedRoots: map[string]string{"workspace": allowedBase},
	})
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	// Reject unknown alias and path traversal.
	if _, err := store.Register(ctx, RegisterInput{RootAlias: "evil", RelSubdir: "my-templates"}); err == nil {
		t.Fatal("expected PATH_DENIED for un-allowlisted root_alias")
	}
	if _, err := store.Register(ctx, RegisterInput{RootAlias: "workspace", RelSubdir: "../outside"}); err == nil {
		t.Fatal("expected PATH_DENIED for traversal RelSubdir")
	}
	// Reject bad SSH host / remote path.
	if _, err := store.Register(ctx, RegisterInput{RootAlias: "workspace", RelSubdir: "my-templates", RemoteHost: "-oProxyCommand=id"}); err == nil {
		t.Fatal("expected error for invalid SSH host")
	}
	if _, err := store.Register(ctx, RegisterInput{RootAlias: "workspace", RelSubdir: "my-templates", RemoteHost: "s101", RemoteRef: "/tmp;id"}); err == nil {
		t.Fatal("expected error for invalid remote path")
	}

	// Valid registration succeeds and persists repos.json with 0600 permissions.
	sum, err := store.Register(ctx, RegisterInput{
		RootAlias: "workspace",
		RelSubdir: "my-templates",
	})
	if err != nil {
		t.Fatalf("Register valid: %v", err)
	}
	if sum.ID != "team-repo" || sum.DisplayLabel != "Team Templates" {
		t.Fatalf("unexpected RepoSummary: %+v", sum)
	}

	if runtime.GOOS != "windows" {
		info, err := os.Stat(filepath.Join(dataDir, reposFileName))
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0o600 {
			t.Errorf("repos.json perm = %o, want 0600", info.Mode().Perm())
		}
	}

	// Reload store from disk and confirm persistence.
	reloaded, err := NewStore(StoreConfig{DataDir: dataDir})
	if err != nil {
		t.Fatalf("reload NewStore: %v", err)
	}
	if len(reloaded.List()) != 1 || reloaded.List()[0].ID != "team-repo" {
		t.Fatalf("reloaded repos = %+v, want [team-repo]", reloaded.List())
	}
}
