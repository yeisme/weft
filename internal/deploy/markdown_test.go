package deploy

import "testing"

func TestCompileNotesEditorialMarkdown(t *testing.T) {
	notes := compileNotes("==warm==\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n> [!tip]+ Try it\n> Carefully.", nil, "Unavailable")
	if len(notes) != 3 || notes[0].Lines[0] != "==warm==" || notes[1].Kind != "table" || len(notes[1].Table) != 2 || notes[2].Kind != "callout" || notes[2].Tone != "tip" {
		t.Fatalf("unexpected parsed notes: %+v", notes)
	}
	if got := string(deployInlineHTML(`<script>alert(1)</script> ==safe==`)); got != "&lt;script&gt;alert(1)&lt;/script&gt; <mark>safe</mark>" {
		t.Fatalf("unsafe markdown rendering: %q", got)
	}
}
