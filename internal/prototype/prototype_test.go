package prototype_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestPaletteExtractionWCAGAndDesignMD(t *testing.T) {
	assets := []domain.Asset{
		{ID: "ast_1", Title: "Warm Poster", Blob: &domain.BlobMeta{Palette: []string{"#F9F6F0", "#C84B31", "#2D4263"}}},
		{ID: "ast_2", Title: "Editorial Card", Blob: &domain.BlobMeta{Palette: []string{"#FAF9F6", "#1E293B"}}},
	}
	ds := prototype.ExtractFromAssets("Moodboard Test", assets, "zh-CN")
	if ds.SourceKind != domain.DesignSourceMoodboard {
		t.Fatalf("SourceKind = %q, want moodboard", ds.SourceKind)
	}
	ratio := prototype.ContrastRatio(ds.Tokens.Colors["ink"], ds.Tokens.Colors["bg"])
	if ratio < 4.5 {
		t.Fatalf("ink/bg contrast ratio = %.2f, want >= 4.5", ratio)
	}
	if !strings.Contains(ds.TokensCSS, "--ds-accent:") || !strings.Contains(ds.DesignMD, "## 2. Color Tokens") {
		t.Fatalf("unexpected compiled DESIGN.md / tokens.css")
	}

	name, _, parsed := prototype.ParseDesignMD(ds.DesignMD)
	if name != "Moodboard Test" || parsed.Colors["bg"] == "" {
		t.Fatalf("ParseDesignMD failed: name=%q parsed=%+v", name, parsed)
	}
}

func TestCompilerStripsExternalScriptsAndInjectsBridge(t *testing.T) {
	raw := `<!doctype html><html><head><script src="https://cdn.tailwindcss.com"></script></head><body class="flex flex-col gap-4"><img src="weft://asset/ast_42" alt="demo"><button data-weft-nav="pricing">Go</button></body></html>`
	ds := prototype.BuiltinDesignSystems()[0]
	res := prototype.CompileScreenHTML(raw, &ds, map[string]any{"--ds-accent": "#1F6F5C"}, prototype.CompileOptions{
		BridgeNonce:   "nonce123",
		IncludeBridge: true,
		AssetURLFunc:  func(id string) string { return "http://127.0.0.1:9999/m/cap_" + id },
	})
	if res.StrippedExternalScripts != 1 {
		t.Fatalf("StrippedExternalScripts = %d, want 1", res.StrippedExternalScripts)
	}
	if !res.CompatCSSActive {
		t.Fatalf("expected CompatCSSActive=true for tailwind classes / stripped script")
	}
	if strings.Contains(res.HTML, "cdn.tailwindcss.com") {
		t.Fatalf("external CDN script survived compilation")
	}
	if !strings.Contains(res.HTML, "http://127.0.0.1:9999/m/cap_ast_42") {
		t.Fatalf("weft://asset/ was not rewritten")
	}
	if !strings.Contains(res.HTML, `window.__WEFT_BRIDGE_NONCE__="nonce123"`) || !strings.Contains(res.HTML, "--ds-accent: #1F6F5C") {
		t.Fatalf("bridge nonce or tweaks override missing")
	}
}

func TestPrototypeServiceLifecycleVariantsCritiqueAndHandoff(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(tmp, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	c, err := cas.New(tmp)
	if err != nil {
		t.Fatal(err)
	}
	svc := prototype.NewService(prototype.Config{Store: st, CAS: c})

	p, err := svc.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
		Title:        "Atlas SaaS",
		ArtifactKind: "prototype",
		DeviceType:   "desktop",
		Prompt:       "Calm workspace dashboard with pricing upgrade flow",
		Locale:       "en",
	})
	if err != nil {
		t.Fatalf("CreatePrototype: %v", err)
	}
	if len(p.Screens) != 2 || len(p.Flow) != 2 {
		t.Fatalf("expected 2 starter screens & 2 flow edges, got screens=%d flow=%d", len(p.Screens), len(p.Flow))
	}
	if len(p.Screens[0].TweaksSchema) < 2 {
		t.Fatalf("expected parsed tweaks schema, got %+v", p.Screens[0].TweaksSchema)
	}

	// Pin annotation + surgical edit
	if _, err := st.CreatePrototypeAnnotation(ctx, domain.PrototypeAnnotation{
		PrototypeID: p.ID, ScreenID: p.Screens[0].ID, Selector: ".hero h1", ElementLabel: "Headline",
		XPct: 20, YPct: 30, Body: "Tighten hero typography", Status: domain.AnnotationQueued,
	}); err != nil {
		t.Fatal(err)
	}
	_, resolved, _, err := svc.EditScreen(ctx, p.ID, p.Screens[0].ID, apitypes.EditPrototypeScreenRequest{
		Prompt: "Apply queued notes", ApplyQueuedPins: true,
	})
	if err != nil || resolved != 1 {
		t.Fatalf("EditScreen resolved=%d err=%v", resolved, err)
	}

	// Variants + promote
	vars, err := svc.GenerateVariants(ctx, p.ID, p.Screens[0].ID, apitypes.GenerateVariantsRequest{
		Count: 2, CreativeRange: "explore", Aspects: []string{"layout", "typography"},
	})
	if err != nil || len(vars) != 2 {
		t.Fatalf("GenerateVariants: len=%d err=%v", len(vars), err)
	}
	promoted, err := svc.PromoteVariant(ctx, p.ID, vars[0].ID)
	if err != nil || promoted.ID != p.Screens[0].ID {
		t.Fatalf("PromoteVariant: %+v err=%v", promoted, err)
	}

	// Deterministic critique
	rep, err := svc.CritiqueScreen(ctx, p.ID, p.Screens[0].ID)
	if err != nil || rep.Composite < 8.0 {
		t.Fatalf("CritiqueScreen: %+v err=%v", rep, err)
	}

	// Engineering handoff bundle
	handoffDir := filepath.Join(tmp, "handoff")
	res, err := svc.ExportHandoff(ctx, p.ID, handoffDir)
	if err != nil {
		t.Fatalf("ExportHandoff: %v", err)
	}
	for _, wantFile := range []string{"DESIGN.md", "tokens.css", "PROTOTYPE.md", "flow.json"} {
		if _, err := os.Stat(filepath.Join(handoffDir, wantFile)); err != nil {
			t.Fatalf("missing handoff file %s: %v", wantFile, err)
		}
		if res.Files[wantFile] == "" {
			t.Fatalf("empty handoff response content for %s", wantFile)
		}
	}
}
