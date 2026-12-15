package httpapi

import (
	"strings"
	"testing"
)

func TestStorefrontNotesRenderHighlightsAndEscapedCallouts(t *testing.T) {
	notes := storefrontNotes("==warm==\n\n> [!warning]- <script>alert(1)</script>\n> Keep it grounded.", nil, "Unavailable")
	if len(notes) != 2 || notes[0].Lines[0] != "<mark>warm</mark>" {
		t.Fatalf("unexpected notes: %+v", notes)
	}
	if notes[1].Kind != "callout" || notes[1].Tone != "warning" || !strings.Contains(notes[1].Title, "<script>") || !strings.Contains(notes[1].Lines[0], "Keep it grounded.") {
		t.Fatalf("unexpected callout: %+v", notes[1])
	}
}
