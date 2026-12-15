package httpapi

import (
	"strings"
	"testing"
)

func TestStorefrontNotesRenderHighlightsAndEscapedCallouts(t *testing.T) {
	notes := storefrontNotes("==warm==\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n> [!warning]- <script>alert(1)</script>\n> Keep it grounded.", nil, "Unavailable")
	if len(notes) != 3 || notes[0].Lines[0] != "==warm==" || notes[1].Kind != "table" || len(notes[1].Table) != 2 {
		t.Fatalf("unexpected notes: %+v", notes)
	}
	if notes[2].Kind != "callout" || notes[2].Tone != "warning" || !strings.Contains(notes[2].Title, "<script>") || !strings.Contains(notes[2].Lines[0], "Keep it grounded.") {
		t.Fatalf("unexpected callout: %+v", notes[2])
	}
	if got := string(showcaseInline(`==warm== <script>`)); got != `<mark>warm</mark> &lt;script&gt;` {
		t.Fatalf("unsafe or missing inline rendering: %q", got)
	}
}
