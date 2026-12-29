package prototype

import (
	"context"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const proseTestReply = fenceTestCard + "\n\n## Checkout redesign for indie packs\n\nShow a calm two-step flow."

func TestProseTitle(t *testing.T) {
	long := strings.Repeat("长", maxDerivedTitleRunes+20)
	cases := []struct {
		name, title, prompt, want string
	}{
		{"typed title is kept", "Atlas SaaS", "anything", "Atlas SaaS"},
		{"typed title is trimmed", "  Atlas SaaS \t", "", "Atlas SaaS"},
		{"blank stays blank for the store check", "   ", proseTestReply, ""},
		{"a long typed title is never shortened", long, "", long},
		{"fence marker falls back to the prompt prose", "```weft-ui", proseTestReply, "Checkout redesign for indie packs"},
		{"tilde fence marker too", "~~~json", proseTestReply, "Checkout redesign for indie packs"},
		{"title that carries a whole card", fenceTestCard + "\nAfter the card", "", "After the card"},
		{"multi-line title keeps its first line", "# First line\nsecond line", "", "First line"},
		{"only a card anywhere", "```weft-ui", fenceTestCard, untitledPrototype},
		{"fence marker and empty prompt", "```weft-ui", "", untitledPrototype},
		{"a derived title is capped", "```weft-ui", fenceTestCard + "\n" + long, strings.Repeat("长", maxDerivedTitleRunes) + "…"},
	}
	for _, tc := range cases {
		if got := proseTitle(tc.title, tc.prompt); got != tc.want {
			t.Errorf("%s: proseTitle(%q, …) = %q, want %q", tc.name, tc.title, got, tc.want)
		}
	}
}

func TestStripFencedBlocksHandlesEveryFenceShape(t *testing.T) {
	md := strings.Join([]string{
		"keep one",
		"~~~json",
		"# not a heading",
		"~~~",
		"keep two",
		"  ```bash",
		"  # install",
		"  ```",
		"keep three",
		"````md",
		"```",
		"inner",
		"```",
		"````",
		"keep four",
		"```x``` stray inline code line",
		"keep five",
		"```weft-ui",
		`{"kind":"metrics"`,
	}, "\n")
	want := "keep one\nkeep two\nkeep three\nkeep four\nkeep five"
	if got := stripFencedBlocks(md); got != want {
		t.Fatalf("stripFencedBlocks =\n%q\nwant\n%q", got, want)
	}
	if got := stripFencedBlocks("  plain text \n"); got != "plain text" {
		t.Fatalf("text without a fence must only be trimmed, got %q", got)
	}
}

func TestFirstProseLineIgnoresHashtagsAndBareHeadingMarks(t *testing.T) {
	doc := "###\n\n#launch is not a heading marker\n"
	if got := firstProseLine(doc); got != "#launch is not a heading marker" {
		t.Fatalf("firstProseLine = %q", got)
	}
}

// A reply saved from the agent thread opens with a ```weft-ui card. Its first line used to become the
// prototype title, so the starter screens printed the fence marker as the <h1> and the card JSON as
// body text.
func TestCreatePrototypeFromAgentReplyKeepsFencedCardOutOfStarterScreens(t *testing.T) {
	ctx := context.Background()
	svc := newTestProtoService(t)

	p, err := svc.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
		Title:   "```weft-ui",
		Summary: proseTestReply,
		Prompt:  proseTestReply,
		Locale:  "en",
	})
	if err != nil {
		t.Fatalf("CreatePrototype: %v", err)
	}
	if p.Title != "Checkout redesign for indie packs" {
		t.Fatalf("title = %q, want the first prose line of the reply", p.Title)
	}
	if strings.Contains(p.Summary, "```") || strings.Contains(p.Summary, "weft-ui") || strings.Contains(p.Summary, "asset-compare") {
		t.Fatalf("summary leaks the card: %q", p.Summary)
	}
	if len(p.Screens) == 0 {
		t.Fatal("expected starter screens")
	}
	for _, sc := range p.Screens {
		for _, leak := range []string{"```", "weft-ui", "asset-compare", "#205544"} {
			if strings.Contains(sc.HTML, leak) {
				t.Errorf("screen %q leaks %q", sc.Slug, leak)
			}
		}
		if !strings.Contains(sc.HTML, "Checkout redesign for indie packs") {
			t.Errorf("screen %q does not show the derived title", sc.Slug)
		}
	}
	// The full reply stays available as the revision prompt for later regeneration.
	revs, err := svc.store.ListPrototypeRevisions(ctx, p.Screens[0].ID, 10)
	if err != nil || len(revs) == 0 {
		t.Fatalf("ListPrototypeRevisions: %d revisions, err=%v", len(revs), err)
	}
	if !strings.Contains(revs[0].Prompt, "weft-ui") {
		t.Errorf("revision prompt lost the original reply: %q", revs[0].Prompt)
	}
}

func TestBuildStarterScreensStripsFencedCardFromTitleAndBrief(t *testing.T) {
	for _, kind := range []domain.ArtifactKind{domain.ArtifactPrototype, domain.ArtifactDeck, domain.ArtifactMicroTool} {
		specs, _ := BuildStarterScreens("```weft-ui", proseTestReply, kind, domain.DeviceDesktop, "en", nil)
		if len(specs) == 0 {
			t.Fatalf("%s: no screens", kind)
		}
		for _, sp := range specs {
			for _, leak := range []string{"```", "weft-ui", "asset-compare"} {
				if strings.Contains(sp.HTML, leak) {
					t.Errorf("%s/%s leaks %q", kind, sp.Slug, leak)
				}
			}
		}
	}
}

func TestSanitizePrototypeDisplayCleansLegacyWeftUiAndMdxLeaks(t *testing.T) {
	t.Run("extracts top-level JSON title from legacy weft-ui record", func(t *testing.T) {
		rawSummary := "```weft-ui\n{\"kind\":\"asset-compare\",\"title\":\"Rainy Neon Palette\",\"items\":[{\"id\":\"a1\",\"title\":\"Shot A\"}]}\n```"
		title, summary := SanitizePrototypeDisplay("```weft-ui", rawSummary)
		if title != "Rainy Neon Palette" {
			t.Fatalf("title = %q, want Rainy Neon Palette", title)
		}
		if summary != "" {
			t.Fatalf("summary = %q, want empty", summary)
		}
	})

	t.Run("falls back cleanly when legacy weft-ui JSON has no top-level title", func(t *testing.T) {
		rawSummary := "```weft-ui\n{\"items\":[{\"colors\":[\"#205544\"],\"id\":\"ast_01\"}]}"
		title, summary := SanitizePrototypeDisplay("```weft-ui", rawSummary)
		if title != untitledPrototype {
			t.Fatalf("title = %q, want %q", title, untitledPrototype)
		}
		if summary != "" {
			t.Fatalf("summary = %q, want empty", summary)
		}
	})

	t.Run("strips MDX Intelligent UI tags and preserves surrounding prose", func(t *testing.T) {
		rawSummary := "<MetricGrid title=\"Q4 Revenue\">\n  <Metric label=\"ARR\" value=\"$1.2M\" />\n</MetricGrid>\nExecutive checkout flow."
		title, summary := SanitizePrototypeDisplay("<MetricGrid title=\"Q4 Revenue\">", rawSummary)
		if title != "Executive checkout flow." {
			t.Fatalf("title = %q, want prose summary line", title)
		}
		if summary != "Executive checkout flow." {
			t.Fatalf("summary = %q, want clean prose", summary)
		}
	})

	t.Run("keeps clean user-authored title untouched", func(t *testing.T) {
		title, summary := SanitizePrototypeDisplay("Live Synergy Checkout", "Two-step checkout prototype.")
		if title != "Live Synergy Checkout" || summary != "Two-step checkout prototype." {
			t.Fatalf("got (%q, %q)", title, summary)
		}
	})
}
