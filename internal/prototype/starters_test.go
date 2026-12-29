package prototype

import (
	"regexp"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

var (
	unfilledRe  = regexp.MustCompile(`@[a-z][a-z0-9_]*@`)
	notSeenRe   = regexp.MustCompile(`(?is)<!--.*?-->|<style.*?</style>|<script.*?</script>|<[^>]+>`)
	latinWordRe = regexp.MustCompile(`[A-Za-z]{3,}`)
)

// The first screens are what somebody sees of a prototype before anything else: they have no boxes, pass the design
// check they are judged with, in each design system, and speak one language.
func TestStarterScreensPassTheirOwnCheckAndSpeakOneLanguage(t *testing.T) {
	kinds := []domain.ArtifactKind{domain.ArtifactPrototype, domain.ArtifactDeck, domain.ArtifactDecisionRoom, domain.ArtifactVisualKit, domain.ArtifactMicroTool}
	for _, kind := range kinds {
		for locale, title := range map[string]string{"zh-CN": "共享厨房", "en": "Shared kitchen"} {
			specs, flow := BuildStarterScreens(title, "", kind, domain.DeviceDesktop, locale, nil)
			if kind == domain.ArtifactPrototype && (len(specs) != 2 || len(flow) != 2) {
				t.Fatalf("%s: %d screens, %d ways between them", kind, len(specs), len(flow))
			}
			slugs := map[string]bool{}
			for _, sp := range specs {
				slugs[sp.Slug] = true
			}
			for _, sp := range specs {
				name := string(kind) + "/" + sp.Slug + "/" + locale
				if left := unfilledRe.FindString(sp.HTML); left != "" {
					t.Errorf("%s: %s was not filled in", name, left)
				}
				if !strings.Contains(sp.HTML, `<html lang="`+locale+`">`) || !strings.Contains(sp.HTML, title) {
					t.Errorf("%s: does not say its language and its name", name)
				}
				if len(ParseTweaksSchema(sp.HTML)) < 2 {
					t.Errorf("%s: fewer than two things to tweak", name)
				}
				for _, target := range ExtractNavTargets(sp.HTML) {
					if !slugs[target] {
						t.Errorf("%s: leads to %q, which is no screen", name, target)
					}
				}
				seen := notSeenRe.ReplaceAllString(sp.HTML, " ")
				if locale == "zh-CN" {
					if word := latinWordRe.FindString(seen); word != "" {
						t.Errorf("%s: %q stands among Chinese words", name, word)
					}
				} else if hasCJK(seen) {
					t.Errorf("%s: Chinese among English words", name)
				}
				for _, ds := range BuiltinDesignSystems() {
					rep := LintPrototypeScreen(domain.Prototype{ID: "prt", ArtifactKind: kind}, domain.PrototypeScreen{ID: "scr", States: sp.States}, sp.HTML, nil, &ds)
					for _, issue := range rep.Issues {
						if issue.Severity != "info" {
							t.Errorf("%s in %s: %s %s", name, ds.Name, issue.RuleID, issue.Message)
						}
					}
				}
			}
		}
	}
}

func TestStarterFollowsTheLanguageSomebodyWritesIn(t *testing.T) {
	for _, c := range []struct {
		locale, title string
		chinese       bool
	}{{"", "共享厨房", true}, {"", "Shared kitchen", false}, {"en", "共享厨房", false}, {"zh-CN", "Shared kitchen", true}} {
		specs, _ := BuildStarterScreens(c.title, "", domain.ArtifactPrototype, domain.DeviceDesktop, c.locale, nil)
		if got := strings.Contains(specs[0].HTML, "这周要做的"); got != c.chinese {
			t.Errorf("locale %q, title %q: Chinese is %v", c.locale, c.title, got)
		}
	}
}

func TestStarterTweaksBeginAtTheAccentOfItsDesignSystem(t *testing.T) {
	for _, ds := range BuiltinDesignSystems() {
		specs, _ := BuildStarterScreens("厨房", "", domain.ArtifactPrototype, domain.DeviceDesktop, "zh-CN", &ds)
		for _, field := range ParseTweaksSchema(specs[0].HTML) {
			if field.CSSVar == "--ds-accent" && field.Default != normalizeHex(ds.Tokens.Colors["accent"]) {
				t.Errorf("%s: the tweak begins at %v, the accent is %s", ds.Name, field.Default, ds.Tokens.Colors["accent"])
			}
		}
	}
}

func TestProseWordsKeepWhatIsSaidAndDropHowItIsMarked(t *testing.T) {
	for line, want := range map[string]string{
		"开头一句[^1]，公式 $a^2$，再提 #排版 和 [[暖纸|暖纸系统]]。":        "开头一句，公式 a^2，再提 #排版 和 暖纸系统。",
		"**粗的** 和 `代码`、[链接](https://a.b)、==高亮==":         "粗的 和 代码、链接、高亮",
		"看 @[封面](weft://asset/a) 和 @[收尾](weft://task/t)": "看 封面 和 收尾",
		"It costs $20 or $30.": "It costs $20 or $30.",
		"> [!tip] 先看暗色":        "先看暗色",
		"[TOC]":                "",
		"[^1]: 写在下面的话":         "",
		"---":                  "",
		"| a | b |":            "",
		"<Checklist>":          "",
	} {
		if got := proseWords(line); got != want {
			t.Errorf("%q: got %q, want %q", line, got, want)
		}
	}
}

// Nothing is made up around what a document says: no figures, no tasks, no sentence about the screen itself.
func TestScreenOfASectionHoldsWhatIsWrittenThere(t *testing.T) {
	doc := "# 厨房\n\n一张能做饭的桌子。\n\n[TOC]\n\n$$\nE = mc^2\n$$\n\n## 怎么订\n\n- 选时间\n- **付定金**\n\n## 开张前\n\n@[灶台](weft://asset/ast_1)\n\n- [x] 装好灶台\n- [ ] 写好说明\n"
	all := parsePRDSections("厨房", "", doc)
	if len(all) != 3 {
		t.Fatalf("got %d sections: %+v", len(all), all)
	}
	page := func(i int) string {
		return renderPRDSectionScreenHTML("厨房", all[i], all, i, all[(i+1)%len(all)], true, nil)
	}
	first, second, third := notSeenRe.ReplaceAllString(page(0), " "), notSeenRe.ReplaceAllString(page(1), " "), page(2)
	for _, want := range []string{"一张能做饭的桌子。", "里面有什么", "怎么订", "接着看：怎么订"} {
		if !strings.Contains(first, want) {
			t.Errorf("the first screen does not say %q", want)
		}
	}
	if !strings.Contains(second, "付定金") || strings.Contains(second, "**") || strings.Contains(second, "要做的") {
		t.Errorf("the second screen: %s", strings.Join(strings.Fields(second), " "))
	}
	if !strings.Contains(third, `<span data-done>1</span> / 2`) || !strings.Contains(third, `<img src="weft://asset/ast_1" alt="灶台">`) {
		t.Errorf("the third screen does not count what is done or show its picture")
	}
	if strings.Contains(page(0), "ast_1") || strings.Contains(first, "mc") {
		t.Errorf("the first screen shows what belongs to another, or a formula as words")
	}
	for _, words := range []string{first, second} {
		if strings.Contains(words, "%") || unfilledRe.MatchString(words) || latinWordRe.MatchString(words) {
			t.Errorf("made-up or left-over words: %s", strings.Join(strings.Fields(words), " "))
		}
	}
}

func TestBlocksWithoutAModelSpeakOneLanguage(t *testing.T) {
	ds := BuiltinDesignSystems()[0]
	first, _ := BuildStarterScreens("厨房", "", domain.ArtifactPrototype, domain.DeviceDesktop, "zh-CN", &ds)
	out, said := ApplyOfflineStructuralEdit(first[0].HTML, "加顶部、首屏、指标、价格、表单、表格、步骤和常见问题", nil)
	for _, kind := range []string{"navbar", "hero", "kpi", "pricing", "form", "table", "timeline", "faq"} {
		if !strings.Contains(out, `data-weft-block="`+kind+`"`) {
			t.Errorf("no %s", kind)
		}
	}
	if word := latinWordRe.FindString(notSeenRe.ReplaceAllString(out+said, " ")); word != "" {
		t.Errorf("%q stands among Chinese words", word)
	}
	for _, issue := range LintPrototypeScreen(domain.Prototype{ID: "prt"}, domain.PrototypeScreen{ID: "scr", States: first[0].States}, out, nil, &ds).Issues {
		if issue.Severity != "info" {
			t.Errorf("%s %s", issue.RuleID, issue.Message)
		}
	}
}
