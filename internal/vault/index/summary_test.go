package index

import (
	"slices"
	"testing"
)

func TestSiteOfNamesTheAddressPeopleKnow(t *testing.T) {
	for raw, want := range map[string]string{
		"https://www.are.na/block/1":   "are.na",
		"HTTP://Skillbay.dev:8080/a?b": "skillbay.dev",
		" https://type.today/ ":        "type.today",
		"":                             "",
		"file:///Users/me/a.png":       "",
		"are.na/block/1":               "",
		"https://":                     "",
		"http://[::1":                  "",
	} {
		if got := siteOf(raw); got != want {
			t.Errorf("siteOf(%q) = %q, want %q", raw, got, want)
		}
	}
}

func TestColorsOfAPlaceCanBeToldApart(t *testing.T) {
	palettes := [][]rgb{
		{{250, 249, 245}, {37, 40, 94}, {24, 24, 23}},
		{{255, 255, 255}, {40, 44, 98}, {29, 29, 28}},
		{{42, 49, 34}, {49, 68, 43}},
	}
	tally := colorTally{}
	for _, p := range palettes {
		tally.add(p)
	}
	got := tally.top(8)
	// The two whites leave one, the two near-blacks and the dark green that looks like them leave one, the two blues one.
	if want := []string{"#FAF9F5", "#181817", "#25285E", "#31442B"}; !slices.Equal(got, want) {
		t.Fatalf("top = %v, want %v", got, want)
	}
	other := colorTally{}
	for i := len(palettes) - 1; i >= 0; i-- {
		other.add(palettes[i])
	}
	if !slices.Equal(other.top(8), got) {
		t.Fatalf("the order they came in changed the answer: %v and %v", other.top(8), got)
	}
	if short := tally.top(2); !slices.Equal(short, got[:2]) {
		t.Fatalf("top(2) = %v", short)
	}
}
