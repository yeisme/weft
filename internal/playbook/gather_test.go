package playbook

import (
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestGatheredDocument(t *testing.T) {
	patterns := []domain.PatternCard{{Title: "Two prices", Summary: "One plan each side.", UserFlow: []string{"Look", "Choose"}}}
	assets := []domain.Asset{{ID: "ast_1", Title: "Bell", Summary: "A bell\nof brass"}, {ID: "ast_2", Title: "Door", Stage: domain.StageSpark}}
	tags := map[string]int{"paper": 1, "grid": 3, "brass": 3}
	want := "# 价格 合集\n\n## 模式\n\n### Two prices\n\nOne plan each side.\n\n1. Look\n2. Choose\n" +
		"\n## 素材\n\n- @[Bell](weft://asset/ast_1)：A bell of brass\n- @[Door](weft://asset/ast_2)\n" +
		"\n## 常一起出现的标签\n\n```weft-ui\n{\"items\":[{\"label\":\"brass\",\"value\":3},{\"label\":\"grid\",\"value\":3},{\"label\":\"paper\",\"value\":1}],\"kind\":\"bar-chart\"}\n```\n"
	for range 20 { // the same tags in the same order every time
		if got := gatheredDoc("价格 合集", patterns, assets, tags, true); got != want {
			t.Fatalf("got  %q\nwant %q", got, want)
		}
	}
	if got := gatheredDoc("x", nil, nil, nil, false); got != "# x\n\nThere are no assets or patterns for this yet.\n" {
		t.Fatalf("empty: %q", got)
	}
	if en := gatheredDoc("Prices, gathered", patterns, assets, tags, false); strings.ContainsAny(en, "素模常：") {
		t.Fatalf("the other language: %q", en)
	}
}
