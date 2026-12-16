package prototype

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func newTestProtoService(t *testing.T) *Service {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "weft.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	c, err := cas.New(dir)
	if err != nil {
		t.Fatalf("new cas: %v", err)
	}
	return NewService(Config{Store: st, CAS: c})
}

func TestObserveAutoFixPatchAndRestoreLoop(t *testing.T) {
	ctx := context.Background()
	svc := newTestProtoService(t)

	seedFalse := false
	proto, err := svc.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
		Title:       "Creator Checkout Flow",
		Summary:     "Minimal checkout preview for indie software packs.",
		SeedStarter: &seedFalse,
	})
	if err != nil {
		t.Fatalf("CreatePrototype: %v", err)
	}

	brokenHTML := `<!-- weft-tweaks: [{"key":"radius","label":"Radius","kind":"range","css_var":"--ds-radius-md","default":10,"min":4,"max":20,"unit":"px"}] -->
<html><head>
<script src="https://cdn.example.com/app.js"></script>
<link rel="stylesheet" href="https://cdn.example.com/styles.css">
</head><body>
<div class="hero" style="width:1600px">
  <img src="hero-cover.png">
  <button></button>
  <p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>
  <a href="#screen:missing" data-weft-nav="checkot">Continue</a>
</div>
</body></html>`

	sc, err := svc.AddScreen(ctx, proto.ID, apitypes.CreatePrototypeScreenRequest{
		Title: "Checkout",
		Slug:  "checkout",
		HTML:  brokenHTML,
	})
	if err != nil {
		t.Fatalf("AddScreen: %v", err)
	}

	// 1. Record real live rendered DOM telemetry showing overflow + runtime error + low contrast
	obsRep, err := svc.RecordObservation(ctx, proto.ID, sc.ID, domain.ScreenObservation{
		Device:             "mobile",
		PreviewState:       "default",
		ViewportWidth:      390,
		ViewportHeight:     844,
		ScrollWidth:        1600,
		ScrollHeight:       900,
		HorizontalOverflow: true,
		OverflowSelectors:  []string{"body > div.hero"},
		RuntimeErrors:      []domain.ScreenRuntimeError{{Kind: "error", Message: "ReferenceError: foo is not defined", Line: 12}},
		ContrastSamples:    []domain.ScreenContrastSample{{Selector: "body > div.hero > p", Text: "Lorem ipsum", Foreground: "rgb(180,180,180)", Background: "rgb(255,255,255)", Ratio: 1.9, PassesAA: false}},
	})
	if err != nil {
		t.Fatalf("RecordObservation: %v", err)
	}
	if obsRep.Critique.Mode != "observed_live" {
		t.Fatalf("expected observed_live critique mode, got %q", obsRep.Critique.Mode)
	}
	if obsRep.LiveObservation == nil || !obsRep.LiveObservation.HorizontalOverflow || obsRep.LiveObservationStale {
		t.Fatalf("expected fresh live observation overflow recorded (stale=%v)", obsRep.LiveObservationStale)
	}
	// Verify subsequent ObserveScreen still treats observation as fresh on the same HTML blob
	obsAgain, err := svc.ObserveScreen(ctx, proto.ID, sc.ID)
	if err != nil {
		t.Fatalf("ObserveScreen: %v", err)
	}
	if obsAgain.LiveObservationStale || obsAgain.Critique.Mode != "observed_live" {
		t.Fatalf("expected fresh observed_live on ObserveScreen, stale=%v mode=%s", obsAgain.LiveObservationStale, obsAgain.Critique.Mode)
	}
	if obsRep.Critique.Composite >= 8.0 {
		t.Fatalf("expected broken screen composite < 8.0, got %.1f", obsRep.Critique.Composite)
	}

	// 2. Run deterministic AutoFix & re-verify
	fixRes, err := svc.AutoFixScreen(ctx, proto.ID, sc.ID, false)
	if err != nil {
		t.Fatalf("AutoFixScreen: %v", err)
	}
	if len(fixRes.AppliedFixes) < 6 {
		t.Fatalf("expected >= 6 applied fixes, got %d: %v", len(fixRes.AppliedFixes), fixRes.AppliedFixes)
	}
	if fixRes.AfterScore <= fixRes.BeforeScore {
		t.Fatalf("expected score improvement: before=%.1f after=%.1f", fixRes.BeforeScore, fixRes.AfterScore)
	}
	if !strings.Contains(fixRes.Screen.HTML, "weft-tweaks:") {
		t.Fatalf("expected weft-tweaks comment preserved after autofix")
	}
	if strings.Contains(fixRes.Screen.HTML, "cdn.example.com") {
		t.Fatalf("expected external CDN tags removed")
	}
	if !strings.Contains(fixRes.Screen.HTML, `data-weft-nav="checkout"`) {
		t.Fatalf("expected broken nav link repaired to checkout, html=%s", fixRes.Screen.HTML)
	}
	if !strings.Contains(fixRes.Screen.HTML, `body > div.hero > p{color:var(--ds-ink`) {
		t.Fatalf("expected child-combinator contrast override in autofix HTML, got: %s", fixRes.Screen.HTML)
	}
	if !strings.Contains(fixRes.Screen.HTML, `body > div.hero{max-width:100%!important`) {
		t.Fatalf("expected child-combinator overflow override in autofix HTML, got: %s", fixRes.Screen.HTML)
	}
	if strings.Contains(strings.ToLower(fixRes.Screen.HTML), "lorem ipsum") {
		t.Fatalf("expected Lorem ipsum replaced")
	}

	// 3. Surgical patch: verify mismatch returns actionable error, then valid patch succeeds
	_, _, _, err = svc.EditScreen(ctx, proto.ID, sc.ID, apitypes.EditPrototypeScreenRequest{
		Edits: []apitypes.ScreenEditPatchDTO{{OldText: "NON_EXISTENT_SNIPPET", NewText: "x"}},
	})
	if err == nil {
		t.Fatalf("expected error on non-matching surgical patch")
	}
	patchedSc, _, mode, err := svc.EditScreen(ctx, proto.ID, sc.ID, apitypes.EditPrototypeScreenRequest{
		Prompt: "Update CTA label",
		Edits:  []apitypes.ScreenEditPatchDTO{{OldText: ">Continue</a>", NewText: ">Complete Order</a>"}},
	})
	if err != nil {
		t.Fatalf("surgical EditScreen failed: %v", err)
	}
	if mode != "surgical_patch" || !strings.Contains(patchedSc.HTML, "Complete Order") {
		t.Fatalf("unexpected surgical edit result: mode=%s", mode)
	}

	// 4. Restore back to revision 1 (non-destructive)
	restoredSc, restoreRev, err := svc.RestoreRevision(ctx, proto.ID, sc.ID, "", 1)
	if err != nil {
		t.Fatalf("RestoreRevision: %v", err)
	}
	if !strings.Contains(restoredSc.HTML, "cdn.example.com") {
		t.Fatalf("expected revision 1 HTML restored")
	}
	if restoreRev.RevisionNo != 4 || restoredSc.Revision <= patchedSc.Revision {
		t.Fatalf("expected restore to create revision_no=4 and screen revision > %d, got rev_no=%d screen_rev=%d", patchedSc.Revision, restoreRev.RevisionNo, restoredSc.Revision)
	}

	// 5. DiffRevisions between v1 and v3 shows real added & removed HTML lines
	diff, err := svc.DiffRevisions(ctx, proto.ID, sc.ID, 1, 3)
	if err != nil {
		t.Fatalf("DiffRevisions: %v", err)
	}
	if diff.AddedLines == 0 || diff.RemovedLines == 0 || len(diff.Lines) == 0 {
		t.Fatalf("expected non-empty line diff between v1 and v3, got %+v", diff)
	}
}

func TestSynthesizePrototypeFromProjectPRD(t *testing.T) {
	ctx := context.Background()
	svc := newTestProtoService(t)
	proj, err := svc.store.CreateProject(ctx, domain.CreatorProject{
		Title:   "Indie Studio Launch",
		Summary: "Streamlined release showcase for creative tools.",
		Stage:   domain.ProjectBuilding,
		MarkdownDoc: `# Indie Studio Launch

Welcome to our focused creator launch experience.

## Pricing & Bundles

- Starter Pack for solo makers
- Team Kit with full handoff files

## Release Checklist

- [ ] Run live WCAG contrast check
- [x] Export DESIGN.md tokens
`,
	}, nil)
	if err != nil {
		t.Fatalf("CreateProject: %v", err)
	}

	proto, err := svc.SynthesizeFromProject(ctx, proj.ID, apitypes.SynthesizePrototypeFromProjectRequest{
		DeviceType: "desktop",
	})
	if err != nil {
		t.Fatalf("SynthesizeFromProject: %v", err)
	}
	if proto.ProjectID != proj.ID {
		t.Fatalf("expected prototype linked to project %s, got %s", proj.ID, proto.ProjectID)
	}
	if len(proto.Screens) != 3 {
		t.Fatalf("expected 3 synthesized screens (Overview + 2 H2 sections), got %d", len(proto.Screens))
	}
	if len(proto.Flow) != 2 {
		t.Fatalf("expected 2 wired flow edges between 3 screens, got %d", len(proto.Flow))
	}
	for _, sc := range proto.Screens {
		if sc.Critique == nil || sc.Critique.Composite < 9.0 {
			t.Fatalf("expected high-quality synthesized screen %q (>= 9.0), got %+v", sc.Title, sc.Critique)
		}
		if !strings.Contains(sc.HTML, "var(--ds-") || !strings.Contains(sc.HTML, "weft-tweaks:") {
			t.Fatalf("expected tokens and weft-tweaks in synthesized screen %q", sc.Title)
		}
	}
}
