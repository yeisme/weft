package skills

import (
	"regexp"
	"strings"
	"testing"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func skillAssets() []domain.Asset {
	return []domain.Asset{
		{ID: "ast_1", Title: "Bell", Stage: domain.StageSpark, Language: "typescript", Excerpt: "export const a = 1"},
		{ID: "ast_2", Title: "Grid", Stage: domain.StageSpark, Language: "typescript", Excerpt: "export const b = 2"},
		{ID: "ast_3", Title: "Door", Stage: domain.StageCurated, Language: "python", Excerpt: "print(1)"},
		{ID: "ast_4", Title: "Wind", Stage: domain.StageCurated, Language: "go", Excerpt: "package main"},
		{ID: "ast_5", Title: "Fold", Stage: domain.StageCurated, Language: "css", Excerpt: "a { color: red }"},
	}
}

func skillRun(slug string, proj *domain.CreatorProject, zh bool, assets []domain.Asset) (string, []domain.AgentProposal) {
	return withoutModel(domain.AgentProfile{Slug: slug, Name: "Own"}, apitypes.RunSkillRequest{}, assets, proj, zh)
}

// The tags that fit the most assets are the ones proposed, and the same ones every time.
func TestTagProposalsAreTheSameEveryTime(t *testing.T) {
	var first string
	for range 20 {
		_, props := skillRun("auto-tagger", nil, false, skillAssets())
		var titles []string
		for _, p := range props {
			titles = append(titles, p.Title)
		}
		got := strings.Join(titles, "|")
		if first == "" {
			first = got
		}
		if got != first {
			t.Fatalf("another run proposes something else:\n%s\n%s", first, got)
		}
	}
	if !strings.HasPrefix(first, "Add #lang:typescript to 2 assets|") {
		t.Fatalf("the tag that fits the most assets does not come first: %s", first)
	}
}

// A plan is headings and three boxes to tick. It never takes the place of what somebody has written.
func TestAPlanIsAddedToADocument(t *testing.T) {
	written := "# Autumn issue\n\nEverything I know about paper."
	proj := &domain.CreatorProject{ID: "prj_1", Title: "Autumn issue", MarkdownDoc: written}
	_, props := skillRun("realize-blueprint", proj, false, skillAssets()[:1])
	p := props[0]
	if _, replaces := p.PatchPayload["markdown_doc"]; replaces {
		t.Fatal("the plan would replace the document")
	}
	added, _ := p.PatchPayload["append_md"].(string)
	doc, err := proposedDoc(written, "", added)
	if err != nil || !strings.HasPrefix(doc, written) || !strings.Contains(doc, "@[Bell](weft://asset/ast_1)") {
		t.Fatalf("doc = %q, %v", doc, err)
	}
	if strings.TrimSpace(doc) != strings.TrimSpace(p.AfterText) || p.BeforeText != written {
		t.Fatalf("what is shown is not what is done:\n%q\n%q", p.AfterText, doc)
	}
	for _, empty := range []*domain.CreatorProject{nil, {ID: "prj_2", Title: "New"}} {
		_, props = skillRun("realize-blueprint", empty, false, skillAssets()[:1])
		if whole, _ := props[0].PatchPayload["markdown_doc"].(string); !strings.HasPrefix(whole, "# ") {
			t.Fatalf("a new document has no title: %q", whole)
		}
	}
}

func TestSkillsSpeakToPeople(t *testing.T) {
	ours := regexp.MustCompile("%!|prj_|`|实体|推进|构筑|落地|变现|蓝图|待打标|(?i:blueprint|monetize|vault|metadata|\\.weftpack)")
	proj := &domain.CreatorProject{ID: "prj_1", Title: "Issue", MarkdownDoc: "# Issue", Assets: make([]domain.ProjectAsset, 2)}
	for _, zh := range []bool{true, false} {
		for _, slug := range []string{"auto-tagger", "realize-blueprint", "monetize-pack", "ai-session-digest", "distill-sparks", "own"} {
			for _, with := range []*domain.CreatorProject{nil, proj} {
				for _, assets := range [][]domain.Asset{nil, skillAssets()[:1], skillAssets()} {
					said, props := skillRun(slug, with, zh, assets)
					for _, p := range props {
						said += "\n" + p.Title + "\n" + p.Summary
						if p.ID == "" || p.Kind == "" || p.Title == "" {
							t.Fatalf("%s: a proposal without a name: %+v", slug, p)
						}
					}
					if hit := ours.FindString(said); hit != "" {
						t.Errorf("%s: speaks of our parts (%s): %q", slug, hit, said)
					}
					if han := strings.ContainsFunc(said, func(r rune) bool { return unicode.Is(unicode.Han, r) }); han != zh && !(zh && slug == "own" && len(assets) == 0) {
						t.Errorf("%s: the other language: %q", slug, said)
					}
				}
			}
		}
	}
}
