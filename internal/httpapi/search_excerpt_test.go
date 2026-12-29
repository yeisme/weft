package httpapi

import (
	"strings"
	"testing"
)

func TestExcerptsAreWhatOneReads(t *testing.T) {
	long := strings.Repeat("纸张和油墨。", 12)
	for _, c := range []struct{ name, text, term, want string }{
		{"a mention is its name", "先看 @[网格参考](weft://asset/ast_01MB) 再动手", "网格", "先看 网格参考 再动手"},
		{"a bare address says nothing", "封面 weft://asset/ast_01MB 在这里", "封面", "封面 在这里"},
		{"marks go", "## 公式\n\n- [ ] **先算** `x`\n\n> 一句话", "公式", "公式 先算 x 一句话"},
		{"links between documents", "见 [[秋季发布|发布计划]] 和 [[清单]]", "清单", "见 发布计划 和 清单"},
		{"a code asset stays code", "const grid = columns * 12", "grid", "const grid = columns * 12"},
	} {
		if got := makeSearchSnippet(c.text, []string{c.term}, 160); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
	// The cut never falls into an address.
	cut := makeSearchSnippet(long+"@[网格参考](weft://asset/ast_01MB055STPP9NY38YN4S7SSZYA)"+long, []string{"网格"}, 60)
	if strings.Contains(cut, "ast_") || strings.ContainsAny(cut, "[]()") || !strings.Contains(cut, "网格参考") {
		t.Errorf("a piece of an address: %q", cut)
	}
}
