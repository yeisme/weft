package workpage

import (
	"strings"
	"testing"
)

func TestPublishedReferences(t *testing.T) {
	names := map[string]string{"a.one": "Proof"}
	raw := "@[old](weft://asset/a.one) ![secret](weft://asset/b) [secret](WEFT://asset/b#section) @[work](weft://project/prj_a) weft://task/tsk_a"
	view := PublicMarkdown(raw, names, false, false)
	if !strings.Contains(view, "@[Proof](weft://asset/a.one)") || !strings.Contains(view, "work") || strings.Contains(view, "secret") || strings.Contains(view, "tsk_a") {
		t.Fatal(view)
	}
	plain := PublicMarkdown(raw, names, true, true)
	if !strings.HasPrefix(plain, "Proof ") || strings.Contains(plain, "weft://") || strings.Count(plain, missingAsset(true)) != 2 {
		t.Fatal(plain)
	}
	for _, text := range []string{"---\nA paragraph\n---\n", "---\n# Heading\n---\n"} {
		if got := withoutProperties(text); got != text {
			t.Errorf("prose lost: %q", got)
		}
	}
}

func TestOnlyTheApprovedPairTravels(t *testing.T) {
	const pair = "{\"type\":\"asset-compare\",\"items\":[{\"id\":\"a\",\"title\":\"One\",\"media\":\"image\"},{\"id\":\"b\",\"title\":\"Two\",\"media\":\"video\"},{\"id\":\"c\",\"title\":\"Private alternative\"}]}"
	text := "~~~weft-ui\n[" + pair + ",{\"kind\":\"callout\",\"body\":\"Keep this note\"}]\n~~~"
	for _, allowed := range []map[string]string{{"a": "One", "b": "Two"}, {"b": "Two"}} {
		got := PublicMarkdown(text, allowed, false, false)
		if !strings.Contains(got, "Keep this note") || strings.Contains(got, "Private alternative") || strings.Contains(got, "One") != (len(allowed) == 2) {
			t.Errorf("unexpected public comparison: %s", got)
		}
	}
	for _, key := range []string{"blocks", "components"} {
		nested := "~~~weft-ui\n{\"" + key + "\":[" + strings.Replace(pair, "\"type\"", "\"component\"", 1) + "]}\n~~~"
		if got := PublicMarkdown(nested, nil, false, false); strings.Contains(got, "One") {
			t.Errorf("nested comparison exposed metadata: %s", got)
		}
	}
	if got := PublicMarkdown("~~~weft-ui\n"+pair[:len(pair)-1], nil, false, false); strings.Contains(got, "Private alternative") {
		t.Fatal("incomplete comparison exposed metadata")
	}
}

func TestNestedFencesStayCode(t *testing.T) {
	lines := []string{"~~~~md", "~~~~go", "weft://asset/a", "~~~~", "weft://asset/b"}
	var outside []int
	eachOutside(lines, func(i int) { outside = append(outside, i) })
	if len(outside) != 1 || outside[0] != 4 {
		t.Fatalf("outside %v", outside)
	}
}
