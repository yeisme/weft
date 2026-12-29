package acp

import (
	"regexp"
	"strings"
	"testing"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
)

// Everything the built-in Agent can say without a model, in one language, with nothing, one and many of each thing.
func allNativeWords(locale string) map[string]string {
	w := wordsFor(locale)
	doc := &domain.CreatorProject{ID: "prj_1", Title: "Titel", Stage: domain.ProjectBuilding, Assets: make([]domain.ProjectAsset, 3)}
	bad := map[string]any{"runtime_errors": []any{"x", "y"}, "broken_images": []any{"z"}, "horizontal_overflow": true}
	return map[string]string{
		"waits":        w.waits(),
		"read only":    w.readOnly(),
		"mended":       w.screenMended("Home", 6.2, 8.9, 3, 2),
		"mended all":   w.screenMended("Home", 6.2, 10, 1, 0),
		"screen":       w.screenSeen("Home", 7.4, 6, 2, bad),
		"screen one":   w.screenSeen("Home", 7.4, 1, 1, map[string]any{}),
		"screen fine":  w.screenSeen("Home", 10, 0, 0, nil),
		"canvas":       w.canvas(18, 9, 8, 6),
		"canvas one":   w.canvas(1, 0, 0, 1),
		"canvas empty": w.canvas(0, 0, 0, 0),
		"added":        w.docAdded("Titel"),
		"doc":          w.doc(doc, "# A\n\none two", 2, 3, 4, [][]string{{"", "Titel"}, {"", "A"}, {"", "B"}}),
		"doc bare":     w.doc(&domain.CreatorProject{ID: "prj_2", Title: "Titel", Stage: domain.ProjectIdea}, "", 0, 0, 0, nil),
		"found":        w.found("grid", 3),
		"found one":    w.found("grid", 1),
		"found none":   w.found("grid", 0),
		"folder":       w.folderMade("Mood"),
		"task":         w.taskMade("Check it"),
		"prototype":    w.prototypeMade("Shop"),
		"overview":     w.overview(12, 3, 2, 1, 1),
		"overview few": w.overview(1, 0, 0, 0, 0),
		"only tasks":   w.overview(0, 0, 0, 0, 5),
		"nothing":      w.overview(0, 0, 0, 0, 0),
		"no model":     w.noModel(),
	}
}

// The first person to read these has no key yet, so they are the first thing Weft says to them.
func TestNativeWordsAreForPeople(t *testing.T) {
	ours := regexp.MustCompile("prj_|weft_|`|###|\\*\\*|DOM|ID|节点|实体|提案|视口|溢出|工作台|离线|待打标|%!|BYOK|CLI|(?i)telemetry|proposal|synthesi|deterministic|offline")
	for _, locale := range []string{"zh-CN", "en"} {
		for name, said := range allNativeWords(locale) {
			if said == "" || !strings.HasSuffix(said, "\n") || strings.Contains(said, "  ") {
				t.Errorf("%s, %s: not a sentence of its own: %q", locale, name, said)
			}
			if hit := ours.FindString(said); hit != "" {
				t.Errorf("%s, %s: speaks of our parts (%s): %q", locale, name, hit, said)
			}
			if han := strings.ContainsFunc(said, func(r rune) bool { return unicode.Is(unicode.Han, r) }); han != (locale == "zh-CN") {
				t.Errorf("%s, %s: the other language: %q", locale, name, said)
			}
		}
	}
}

func TestNativeWordsCount(t *testing.T) {
	zh, en := allNativeWords("zh-CN"), allNativeWords("en")
	for _, want := range []struct{ said, words string }{
		{zh["canvas"], "画布上有 18 张卡片、9 条连线。8 处叠在一起。6 张没有和别的连上。\n"},
		{en["canvas"], "The canvas holds 18 cards and 9 lines. 8 pairs overlap. 6 cards are not connected.\n"},
		{en["canvas one"], "The canvas holds 1 card.\n"},
		{zh["overview"], "现在有 12 份素材、2 篇文档、1 个原型。1 个任务还没做完。3 份素材没有标签。\n"},
		{en["overview"], "You have 12 assets, 2 documents and 1 prototype. 1 task is open. 3 assets have no tags.\n"},
		{en["only tasks"], "5 tasks are open.\n"},
		{zh["screen"], "「Home」现在 7.4 分，满分 10。查出 6 处问题，右边的「检查」里一条条列着。还有 2 条批注没处理。打开来看：2 个脚本报错、内容比画面宽、1 张图打不开。\n"},
		{en["screen"], "“Home” scores 7.4 out of 10. 6 things were found, listed under “Check” on the right. 2 notes are still open. When opened: 2 scripts failed, the content is wider than the screen and 1 picture did not load.\n"},
		{zh["doc"], "「Titel」标着「实现中」，写了 8 字，用到 3 份素材、有 4 个任务。\n\n分成：A、B。\n\n清单里有 5 条，做完了 2 条。没做完的可以变成任务。\n"},
		{en["doc"], "“Titel” is marked “Building” and has 8 characters, with 3 assets and 4 tasks.\n\nIts parts: A, B.\n\nIts checklist has 5 items, 2 of them done. The rest can become tasks.\n"},
		{zh["doc bare"], "「Titel」标着「构想」，写了 0 字。\n"},
	} {
		if want.said != want.words {
			t.Errorf("got  %q\nwant %q", want.said, want.words)
		}
	}
}
