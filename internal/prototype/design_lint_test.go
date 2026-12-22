package prototype

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestLintPrototypeScreenAll18DeterministicRulesAndByteIdentical(t *testing.T) {
	ds := BuiltinDesignSystems()[0]
	p := domain.Prototype{ID: "prt_lint_1", Title: "Lint Demo"}
	sc := domain.PrototypeScreen{ID: "scr_lint_1", PrototypeID: p.ID, Revision: 2}

	// Build HTML intentionally triggering all 18 deterministic rules.
	deepDivs := strings.Repeat("<div>", 14) + "deep" + strings.Repeat("</div>", 14)
	badHTML := `<!doctype html>
<html>
<head>
  <style>
    body {
      font-family: "CustomBrandFont";
      font-size: 10px;
      background: linear-gradient(135deg, #7c3aed, #a855f7);
    }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); width: 1600px; }
    .c1 { border-radius: 18px; color: #123456; }
    .c2 { border-radius: 22px; }
    .c3 { border-radius: 26px; }
    .c4 { border-radius: 30px; }
  </style>
</head>
<body>
  <h1>🚀 Launch Dashboard</h1>
  <p>Lorem ipsum dolor sit amet</p>
  <p>中文排版测试<br>，孤立标点</p>
  <div style="color:#cccccc; background-color:#ffffff;">Low contrast</div>
  <img src="hero.png">
  <button style="width:20px;height:20px;"></button>
  <div class="grid">
    <div class="card">1</div><div class="card">2</div><div class="card">3</div>
    <div class="card">4</div><div class="card">5</div><div class="card">6</div>
  </div>
  ` + deepDivs + `
</body>
</html>`

	obs := &domain.ScreenObservation{
		ViewportWidth:      1280,
		ScrollWidth:        1640,
		HorizontalOverflow: true,
		OverflowSelectors:  []string{".grid"},
		ContrastSamples: []domain.ScreenContrastSample{
			{Selector: ".muted", Foreground: "#BBBBBB", Background: "#FFFFFF", Ratio: 1.9, PassesAA: false},
		},
	}

	rep1 := LintPrototypeScreen(p, sc, badHTML, obs, &ds)
	rep2 := LintPrototypeScreen(p, sc, badHTML, obs, &ds)

	b1, _ := json.Marshal(rep1)
	b2, _ := json.Marshal(rep2)
	if !bytes.Equal(b1, b2) {
		t.Fatalf("deterministic lint must be byte-identical across runs")
	}
	if rep1.Schema != domain.SchemaDesignLintV1 || !rep1.Deterministic || rep1.Passed {
		t.Fatalf("unexpected report header: schema=%q det=%v passed=%v score=%.2f", rep1.Schema, rep1.Deterministic, rep1.Passed, rep1.CompositeScore)
	}

	found := map[string]domain.DesignLintIssue{}
	for _, iss := range rep1.Issues {
		if iss.Channel != "deterministic" {
			t.Errorf("expected channel=deterministic, got %q for %s", iss.Channel, iss.RuleID)
		}
		found[iss.RuleID] = iss
	}

	expectedRules := []string{
		"antislop.purple_glow",
		"antislop.rounded_card_wall",
		"antislop.three_card_row",
		"antislop.lorem_placeholder",
		"antislop.emoji_chrome",
		"a11y.wcag_contrast",
		"a11y.unlabeled_control",
		"a11y.missing_alt",
		"a11y.small_touch_target",
		"a11y.missing_viewport",
		"typography.cjk_orphan_punctuation",
		"typography.font_fallback",
		"typography.tiny_body_text",
		"layout.horizontal_overflow",
		"layout.excessive_nesting",
		"layout.mixed_sibling_radius",
		"brand.off_palette_hex",
		"states.missing_empty_error",
	}
	for _, ruleID := range expectedRules {
		if _, ok := found[ruleID]; !ok {
			t.Errorf("expected deterministic rule %q to fire", ruleID)
		}
	}
	if found["a11y.missing_viewport"].AutoFix == nil || !found["a11y.missing_viewport"].AutoFix.Supported {
		t.Errorf("expected AutoFix proposal on a11y.missing_viewport")
	}
}

func TestLintAdvisoryNeverMutatesDeterministicGate(t *testing.T) {
	ds := BuiltinDesignSystems()[0]
	p := domain.Prototype{ID: "prt_clean", Title: "Clean"}
	sc := domain.PrototypeScreen{ID: "scr_clean", PrototypeID: p.ID, Revision: 1, States: []string{"default", "empty", "error"}}
	cleanHTML := `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: "Inter", sans-serif; font-size: 16px; background: var(--ds-bg); color: var(--ds-ink); }
    .panel { border-radius: 10px; }
  </style>
</head>
<body>
  <main>
    <h1>Editorial Overview</h1>
    <img src="cover.png" alt="Cover visual">
    <button type="button">Continue</button>
  </main>
</body>
</html>`

	rep := LintPrototypeScreen(p, sc, cleanHTML, nil, &ds)
	if !rep.Passed || rep.CompositeScore < 9.5 {
		t.Fatalf("expected clean screen to pass, got passed=%v score=%.2f issues=%+v", rep.Passed, rep.CompositeScore, rep.Issues)
	}

	withAdv := AttachAdvisoryIssues(rep, []domain.DesignLintIssue{
		{RuleID: "vlm.visual_balance", Severity: "error", Category: "layout", Locator: "main", Message: "Consider stronger hero contrast"},
	})
	if withAdv.Passed != rep.Passed || withAdv.CompositeScore != rep.CompositeScore {
		t.Fatalf("advisory issue mutated deterministic gate: before=(%v,%.2f) after=(%v,%.2f)",
			rep.Passed, rep.CompositeScore, withAdv.Passed, withAdv.CompositeScore)
	}
	if len(withAdv.Issues) != len(rep.Issues)+1 || withAdv.Issues[len(withAdv.Issues)-1].Channel != "advisory" {
		t.Fatalf("expected advisory issue appended with channel=advisory")
	}
}
