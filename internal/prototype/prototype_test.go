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

func TestOfflineStructuralEditVisibleBlocksThemesHeadlineAndDiff(t *testing.T) {
	baseHTML := `<!-- weft-tweaks: [{"key":"radius","label":"Radius","kind":"range","css_var":"--ds-radius-md","default":12,"min":4,"max":24,"unit":"px"}] -->
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Demo</title>
</head>
<body>
  <main class="shell">
    <h1>Initial Title</h1>
    <button type="button" data-weft-nav="pricing">Go Pricing</button>
  </main>
</body>
</html>`

	cases := []struct {
		name      string
		prompt    string
		wantSnips []string
	}{
		{
			name:      "kpi metrics block (zh)",
			prompt:    "插入核心指标 KPI 卡片区",
			wantSnips: []string{`data-weft-block="kpi"`, `data-kpi-range="30d"`, `weft-tweaks:`, `data-weft-nav="pricing"`, `weft-revision-note:`},
		},
		{
			name:      "pricing block (en)",
			prompt:    "Insert pricing comparison tiers",
			wantSnips: []string{`data-weft-block="pricing"`, `data-billing-toggle`, `data-month=`},
		},
		{
			name:      "interactive form (zh)",
			prompt:    "增加注册登录表单",
			wantSnips: []string{`data-weft-block="form"`, `<form`, `type="email"`, `weft-blk-label`},
		},
		{
			name:      "dark theme + headline update",
			prompt:    "标题改为：极光工作台，切换为暗色表面并增大圆角",
			wantSnips: []string{`<h1>极光工作台</h1>`, `data-weft-theme-override="dark"`, `data-weft-radius="rounded"`, `weft-tweaks:`},
		},
		{
			name:      "english headline rename + table + timeline + faq + navbar",
			prompt:    "title: Mission Control; add navbar, table, timeline and faq",
			wantSnips: []string{`<h1>Mission Control</h1>`, `data-weft-block="navbar"`, `data-weft-block="table"`, `data-weft-block="timeline"`, `data-weft-block="faq"`},
		},
		{
			name:      "freeform creative prompt fallback renders visible card",
			prompt:    "加入一个实时协作点赞互动区",
			wantSnips: []string{`data-weft-block="custom-feature"`, `加入一个实时协作点赞互动区`, `data-custom-toggle`},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out, summary := prototype.ApplyOfflineStructuralEdit(baseHTML, tc.prompt, nil)
			if out == baseHTML {
				t.Fatalf("expected visible HTML transformation for %q", tc.prompt)
			}
			if strings.TrimSpace(summary) == "" {
				t.Fatalf("expected non-empty summary for %q", tc.prompt)
			}
			for _, snip := range tc.wantSnips {
				if !strings.Contains(out, snip) {
					t.Fatalf("prompt %q output missing %q", tc.prompt, snip)
				}
			}
		})
	}

	// End-to-end service EditScreen offline path -> verify non-empty DiffRevisions and Critique >= 8.5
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
		Title: "Offline Edit Suite", ArtifactKind: "prototype", DeviceType: "desktop",
	})
	if err != nil {
		t.Fatal(err)
	}
	scID := p.Screens[0].ID

	upd, _, mode, err := svc.EditScreen(ctx, p.ID, scID, apitypes.EditPrototypeScreenRequest{
		Prompt: "插入定价方案并切换暗色表面",
	})
	if err != nil {
		t.Fatalf("EditScreen offline: %v", err)
	}
	if mode != "offline_surgical" {
		t.Fatalf("mode = %q, want offline_surgical", mode)
	}
	if !strings.Contains(upd.HTML, `data-weft-block="pricing"`) || !strings.Contains(upd.HTML, `data-weft-theme-override="dark"`) {
		t.Fatalf("offline EditScreen did not insert visible pricing + dark theme")
	}
	if !strings.Contains(upd.HTML, "weft-tweaks:") {
		t.Fatalf("weft-tweaks declaration lost during offline edit")
	}

	diff, err := svc.DiffRevisions(ctx, p.ID, scID, 0, 0)
	if err != nil {
		t.Fatalf("DiffRevisions: %v", err)
	}
	if diff.AddedLines < 5 || len(diff.Lines) == 0 {
		t.Fatalf("expected substantial line diff after structural edit, got +%d/-%d (%d rows)", diff.AddedLines, diff.RemovedLines, len(diff.Lines))
	}

	rep, err := svc.CritiqueScreen(ctx, p.ID, scID)
	if err != nil || rep.Composite < 8.5 {
		t.Fatalf("CritiqueScreen after offline structural edit = %.1f (err=%v), issues=%+v", rep.Composite, err, rep.Issues)
	}
}

// A pasted ```weft-ui card (or any fenced block) is machine data, not prose: its body must
// never surface as paragraphs, headings or summary text in a prototype synthesized from a project.
func TestSynthesizeFromProjectSkipsFencedBlocks(t *testing.T) {
	const (
		card     = "```weft-ui\n{\"kind\":\"asset-compare\",\"items\":[{\"colors\":[\"#205544\"],\"title\":\"x\"}]}\n```"
		sentence = "Keep the palette stable across every scene."
	)
	cases := []struct {
		name, summary, doc string
	}{
		{
			name:    "weft-ui fence inside a section",
			summary: "Launch continuity board.",
			doc:     "# Continuity Board\n\n## Continuity\n\n" + sentence + "\n\n" + card + "\n\n- Review hero shots\n\n## Delivery\n\n- Export the handoff\n",
		},
		{
			name:    "tilde fence with json info string hides heading-like lines",
			summary: "Launch continuity board.",
			doc:     "## Continuity\n\n" + sentence + "\n\n~~~json\n{\"kind\":\"asset-compare\",\"colors\":[\"#205544\"]}\n# not a heading\n- not a bullet\n~~~\n\n- Review hero shots\n",
		},
		{
			name:    "longer fence is not closed by a shorter inner fence",
			summary: "Launch continuity board.",
			doc:     "## Continuity\n\n" + sentence + "\n\n````md\n```weft-ui\n{\"kind\":\"asset-compare\",\"colors\":[\"#205544\"]}\n```\nstill code\n````\n\n- Review hero shots\n",
		},
		{
			name:    "summary that opens with a fence",
			summary: card + "\nLaunch continuity board.",
			doc:     "## Continuity\n\n" + sentence + "\n\n- Review hero shots\n",
		},
		{
			name:    "summary that is only a fence",
			summary: card,
			doc:     "## Continuity\n\n" + sentence + "\n\n- Review hero shots\n",
		},
		{
			name:    "unterminated fence swallows the rest of the document",
			summary: "Launch continuity board.",
			doc:     "## Continuity\n\n" + sentence + "\n\n```weft-ui\n{\"kind\":\"asset-compare\",\"colors\":[\"#205544\"]}\n## Hidden heading\n- hidden bullet\n",
		},
	}
	leaks := []string{"```", "~~~", "weft-ui", "asset-compare", "#205544", "not a heading", "not a bullet", "still code", "Hidden heading", "hidden bullet"}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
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
			proj, err := st.CreateProject(ctx, domain.CreatorProject{
				Title: "Continuity Board", Summary: tc.summary, Stage: domain.ProjectBuilding, MarkdownDoc: tc.doc,
			}, nil)
			if err != nil {
				t.Fatalf("CreateProject: %v", err)
			}
			proto, err := svc.SynthesizeFromProject(ctx, proj.ID, apitypes.SynthesizePrototypeFromProjectRequest{DeviceType: "desktop"})
			if err != nil {
				t.Fatalf("SynthesizeFromProject: %v", err)
			}
			check := func(where, text string) {
				t.Helper()
				for _, leak := range leaks {
					if strings.Contains(text, leak) {
						t.Errorf("%s leaks fenced content %q", where, leak)
					}
				}
			}
			check("prototype summary", proto.Summary)
			sawSentence := false
			for _, sc := range proto.Screens {
				check("screen title "+sc.Slug, sc.Title)
				check("screen html "+sc.Slug, sc.HTML)
				sawSentence = sawSentence || strings.Contains(sc.HTML, sentence)
			}
			if !sawSentence {
				t.Errorf("prose around the fence was dropped: %q missing from every screen", sentence)
			}
		})
	}
}
